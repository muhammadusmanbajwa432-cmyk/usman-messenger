"""Realtime delivery and presence, shared between server instances through Redis.

Each instance keeps its own open WebSockets. Events are published to one Redis
channel and every instance forwards them to the sockets it holds. Without
REDIS_URL (local development) everything stays inside this process.
"""

import asyncio
import json
import logging
import os
import time
import uuid
from typing import Any, Optional

import redis.asyncio as redis
from redis.asyncio.retry import Retry
from redis.backoff import ExponentialBackoff
from redis.exceptions import ConnectionError as RedisConnectionError
from redis.exceptions import RedisError
from redis.exceptions import TimeoutError as RedisTimeoutError
from starlette.websockets import WebSocket, WebSocketDisconnect, WebSocketState

logger = logging.getLogger(__name__)

CHANNEL = "usman:events"
ONLINE_KEY = "usman:online"
HEARTBEAT_SECONDS = 25
# An instance that dies without cleanup stops refreshing, so its users expire.
PRESENCE_TTL_SECONDS = 70
SUBSCRIBE_TIMEOUT_SECONDS = 5
RECONNECT_DELAY_SECONDS = 1


class RealtimeHub:
    def __init__(self, redis_url: str = "") -> None:
        self._sockets: dict[str, dict[WebSocket, str]] = {}
        self._socket_tokens: dict[WebSocket, str] = {}
        self._listener: Optional[asyncio.Task] = None
        self._subscribed = asyncio.Event()
        self._redis: Optional[redis.Redis] = None
        if redis_url:
            self._redis = redis.from_url(
                redis_url,
                decode_responses=True,
                socket_connect_timeout=5,
                socket_timeout=5,
                max_connections=10,
                # Connections can go stale while an instance is frozen.
                retry=Retry(ExponentialBackoff(cap=1, base=0.1), 2),
                retry_on_error=[RedisConnectionError, RedisTimeoutError],
            )

    # Connections and presence

    async def connect(self, user_id: str, socket: WebSocket, token_hash: str = "") -> None:
        self._sockets.setdefault(user_id, {})[socket] = f"{user_id}|{uuid.uuid4().hex}"
        self._socket_tokens[socket] = token_hash
        if not self._redis:
            return
        if self._listener is None or self._listener.done():
            self._subscribed.clear()
            self._listener = asyncio.create_task(self._listen())
        try:
            await asyncio.wait_for(self._subscribed.wait(), SUBSCRIBE_TIMEOUT_SECONDS)
        except asyncio.TimeoutError:
            logger.warning("Redis subscription is not ready; live events may be delayed")
        await self.refresh(user_id, socket)

    async def refresh(self, user_id: str, socket: WebSocket) -> None:
        member = self._sockets.get(user_id, {}).get(socket)
        if not self._redis or not member:
            return
        try:
            await self._redis.zadd(ONLINE_KEY, {member: time.time() + PRESENCE_TTL_SECONDS})
        except RedisError:
            logger.exception("Could not refresh presence")

    async def disconnect(self, user_id: str, socket: WebSocket) -> None:
        sockets = self._sockets.get(user_id, {})
        member = sockets.pop(socket, None)
        self._socket_tokens.pop(socket, None)
        if not sockets:
            self._sockets.pop(user_id, None)
        if not self._redis:
            return
        # Nothing to forward to: do not leave a subscription on an idle instance.
        if not self._sockets and self._listener:
            self._listener.cancel()
            self._listener = None
        if member:
            try:
                await self._redis.zrem(ONLINE_KEY, member)
            except RedisError:
                logger.exception("Could not clear presence")

    async def close_user_sockets(self, user_id: str) -> None:
        await self.close_session_sockets(user_id)

    async def close_session_sockets(self, user_id: str, token_hash: str = "") -> None:
        for socket in list(self._sockets.get(user_id, {})):
            if token_hash and self._socket_tokens.get(socket) != token_hash:
                continue
            try:
                await socket.close(code=1000, reason="Signed out")
            except (RuntimeError, WebSocketDisconnect):
                logger.debug("Socket already closed during sign out")

    async def presence_snapshot(self) -> tuple[set[str], bool]:
        local = set(self._sockets)
        if not self._redis:
            return local, True
        now = time.time()
        try:
            async with self._redis.pipeline(transaction=False) as pipe:
                pipe.zremrangebyscore(ONLINE_KEY, "-inf", now)
                pipe.zrangebyscore(ONLINE_KEY, now, "+inf")
                _, members = await pipe.execute()
        except RedisError:
            logger.exception("Could not read presence")
            return local, False
        return local | {member.partition("|")[0] for member in members}, True

    async def online_users(self) -> set[str]:
        users, _ = await self.presence_snapshot()
        return users

    # Events

    async def send(self, user_id: str, payload: dict[str, Any]) -> None:
        """Deliver to every open tab of a user, on whichever instance holds it."""
        if self._redis:
            try:
                event = json.dumps({"userId": user_id, "payload": payload})
                if await self._redis.publish(CHANNEL, event) or user_id not in self._sockets:
                    return
            except RedisError:
                logger.exception("Could not publish event; delivering to local sockets only")
        await self._send_local(user_id, payload)

    async def _send_local(self, user_id: str, payload: dict[str, Any]) -> None:
        if payload.get("type") == "session:revoked":
            await self.close_session_sockets(user_id, payload.get("tokenHash", ""))
            return
        for socket in list(self._sockets.get(user_id, ())):
            if socket.client_state == WebSocketState.DISCONNECTED:
                continue
            try:
                await socket.send_json(payload)
            except (RuntimeError, WebSocketDisconnect):
                logger.debug("Socket closed while sending")

    async def _forward(self, data: str) -> None:
        try:
            event = json.loads(data)
            user_id, payload = event["userId"], event["payload"]
        except (ValueError, KeyError, TypeError):
            logger.warning("Ignored a malformed realtime event")
            return
        await self._send_local(user_id, payload)

    async def _listen(self) -> None:
        missed_events = False
        while True:
            try:
                async with self._redis.pubsub() as pubsub:
                    await pubsub.subscribe(CHANNEL)
                    awaiting_pong = False
                    while True:
                        message = await pubsub.get_message(timeout=HEARTBEAT_SECONDS)
                        if message is None:
                            if awaiting_pong:
                                raise RedisConnectionError("Redis stopped responding")
                            await pubsub.ping()
                            awaiting_pong = True
                            continue
                        awaiting_pong = False
                        if message["type"] == "subscribe":
                            self._subscribed.set()
                            if missed_events:
                                missed_events = False
                                for user_id in list(self._sockets):
                                    await self._send_local(user_id, {"type": "resync"})
                        elif message["type"] == "message":
                            await self._forward(message["data"])
            except (RedisError, OSError):
                logger.exception("Redis subscription dropped; reconnecting")
                self._subscribed.clear()
                missed_events = True
                await asyncio.sleep(RECONNECT_DELAY_SECONDS)


def create_hub() -> RealtimeHub:
    url = (os.environ.get("REDIS_URL") or os.environ.get("KV_URL") or "").strip()
    if not url and os.environ.get("VERCEL"):
        logger.warning("REDIS_URL is not set: live messages will not reach users on other instances")
    return RealtimeHub(url)
