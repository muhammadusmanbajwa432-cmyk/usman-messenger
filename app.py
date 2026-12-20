import asyncio
import json
import logging
import mimetypes
import os
import re
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote, unquote

from fastapi import FastAPI, File, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
import uvicorn

from server import db as store
from server import realtime, ui_data

logger = logging.getLogger(__name__)

MAX_UPLOAD_BYTES = 25 * 1024 * 1024
INLINE_SAFE_PREFIXES = ("image/", "audio/", "video/")
INLINE_UNSAFE_TYPES = {"image/svg+xml", "text/html", "application/xhtml+xml", "application/javascript", "text/javascript"}


ROOT = Path(__file__).resolve().parent
PORT = int(os.environ.get("PORT", "3000"))
COOKIE_NAME = "usman_session"
app = FastAPI()
templates = Jinja2Templates(directory=str(ROOT / "templates"))
hub = realtime.create_hub()
ring_tasks = {}

# Long enough for a tab to reconnect after Vercel ends its connection.
DISCONNECT_GRACE_SECONDS = 8
RING_SECONDS = 30
STALE_RING_SECONDS = 45
MAX_CALL_SECONDS = 4 * 60 * 60


def _clean(value):
    if isinstance(value, dict):
        return {key: _clean(item) for key, item in value.items() if item is not None}
    if isinstance(value, list):
        return [_clean(item) for item in value]
    return value


def _json(data, status_code=200):
    return JSONResponse(_clean(data), status_code=status_code)


def _token_from_request(request):
    header = request.headers.get("authorization", "")
    if header.lower().startswith("bearer "):
        return header[7:].strip()
    return request.cookies.get(COOKIE_NAME)


def _csrf_ok(request):
    if request.headers.get("x-requested-with") == "UsmanMessenger":
        return True
    origin = request.headers.get("origin")
    expected_host = (request.headers.get("x-forwarded-host") or request.headers.get("host") or "").strip()
    if origin and expected_host:
        from urllib.parse import urlparse
        return urlparse(origin).netloc == expected_host
    return False


def _set_cookie(response, token, max_age=2592000):
    response.headers.append(
        "set-cookie",
        f"{COOKIE_NAME}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={max_age}",
    )


def _clear_cookie(response):
    _set_cookie(response, "", 0)


async def _body(request):
    if not request.headers.get("content-type", "").lower().startswith("application/json"):
        return {}
    content_length = request.headers.get("content-length")
    if content_length and int(content_length) > 5 * 1024 * 1024:
        raise store.AppError("Request entity too large.", 413)
    try:
        value = await request.json()
    except Exception as exc:
        raise store.AppError("Invalid JSON request body.", 400) from exc
    return value if isinstance(value, dict) else {}


def _require_auth(request, mutating=False):
    header = request.headers.get("authorization", "")
    has_bearer = header.lower().startswith("bearer ") and bool(header[7:].strip())
    token = _token_from_request(request)
    if not token:
        raise store.AppError("Authentication required. Please sign in.", 401)
    if not has_bearer and mutating and not _csrf_ok(request):
        raise store.AppError("Invalid request origin.", 403)
    user = store.authenticate_token(token)
    if not user:
        raise store.AppError("Authentication required. Please sign in.", 401)
    return user, token


@app.exception_handler(store.AppError)
async def app_error_handler(_request, exc):
    return _json({"error": str(exc)}, exc.status_code)


@app.exception_handler(Exception)
async def unhandled_error_handler(request, exc):
    logger.error("Unhandled error on %s %s", request.method, request.url.path, exc_info=exc)
    return _json({"error": "Something went wrong on the server. Please try again."}, 500)


async def online_user_set():
    return await hub.online_users()


async def send_to_user(user_id, payload):
    await hub.send(user_id, _clean(payload))


async def broadcast_call_logs(user_ids):
    for user_id in set(user_ids):
        await send_to_user(user_id, {"type": "calls:updated", "calls": store.list_calls_for_user(user_id)})


async def broadcast_presence(user_id, is_online):
    online = await online_user_set()
    summary = store.get_registered_user_by_id(user_id, online)
    for peer_id in store.list_conversation_peer_ids_for_user(user_id):
        await send_to_user(peer_id, {
            "type": "user:presence", "userId": user_id, "isOnline": is_online,
            "lastSeen": summary.get("lastSeen") if summary else None,
        })


async def notify_delivery_updates(items):
    notified = set()
    online = await online_user_set()
    for item in items:
        key = (item["senderId"], item["conversationId"])
        if key in notified:
            continue
        notified.add(key)
        conv = store.get_conversation_for_user(item["conversationId"], item["senderId"], online)
        if conv:
            await send_to_user(item["senderId"], {"type": "conversation:updated", "conversation": conv})


def _cancel_task(tasks, key):
    task = tasks.pop(key, None)
    if task:
        task.cancel()


def _seconds_since(timestamp):
    started = datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
    return (datetime.now(timezone.utc) - started).total_seconds()


async def _close_call(call, reason):
    """End a call whose participant is gone, and tell both sides."""
    _cancel_task(ring_tasks, call["id"])
    next_status = "missed" if call["status"] == "ringing" else "ended"
    duration = None
    if call["status"] == "connected" and call.get("answeredAt"):
        duration = max(1, round(_seconds_since(call["answeredAt"])))
    store.update_call_status(call["id"], next_status, {"endedAt": store.now_iso(), "durationSeconds": duration})
    participants = [call["callerId"], call["calleeId"]]
    for participant in participants:
        await send_to_user(participant, {"type": "call:ended", "callId": call["id"], "reason": reason, "durationSeconds": duration})
    await broadcast_call_logs(participants)


async def _is_stale(call):
    age = _seconds_since(call["startedAt"])
    if call["status"] == "ringing":
        return age > STALE_RING_SECONDS
    if age > MAX_CALL_SECONDS:
        return True
    participants = {call["callerId"], call["calleeId"]}
    if participants <= await online_user_set():
        return False
    # Someone may only be reconnecting, so look again before giving up on them.
    await asyncio.sleep(DISCONNECT_GRACE_SECONDS)
    return not participants <= await online_user_set()


async def _active_call(user_id):
    """The user's current call, after closing calls left open by a lost instance."""
    while call := store.get_active_call_for_user(user_id):
        if not await _is_stale(call):
            return store.get_active_call_for_user(user_id)
        await _close_call(call, "disconnected")
    return None


async def _handle_disconnect(user_id):
    await asyncio.sleep(DISCONNECT_GRACE_SECONDS)
    if user_id in await online_user_set():
        return
    store.touch_user_last_seen(user_id)
    await broadcast_presence(user_id, False)
    call = store.get_active_call_for_user(user_id)
    if call:
        await _close_call(call, "disconnected")


async def _heartbeat(socket, user_id):
    while True:
        await asyncio.sleep(realtime.HEARTBEAT_SECONDS)
        await hub.refresh(user_id, socket)
        try:
            await socket.send_json({"type": "ping"})
        except (RuntimeError, WebSocketDisconnect):
            return


async def _ring_timeout(call_id, caller_id, callee_id):
    try:
        await asyncio.sleep(RING_SECONDS)
        call = store.get_call_by_id(call_id)
        if not call or call["status"] != "ringing":
            return
        store.update_call_status(call_id, "missed", {"endedAt": store.now_iso()})
        await send_to_user(caller_id, {"type": "call:missed", "callId": call_id, "reason": "no_answer"})
        await send_to_user(callee_id, {"type": "call:missed", "callId": call_id, "reason": "timeout"})
        await broadcast_call_logs([caller_id, callee_id])
    except asyncio.CancelledError:
        return
    finally:
        ring_tasks.pop(call_id, None)


async def _handle_ws_message(socket, user_id, message):
    kind = str(message.get("type") or "")
    if kind == "message:ack":
        message_id = message.get("messageId")
        if isinstance(message_id, str) and message_id:
            await notify_delivery_updates(store.mark_pending_messages_delivered_for_user(user_id, [message_id]))
        return
    if kind == "call:initiate":
        target = message.get("targetUserId", "").strip() if isinstance(message.get("targetUserId"), str) else ""
        conversation_id = message.get("conversationId") if isinstance(message.get("conversationId"), str) else None
        call_type = "video" if message.get("callType") == "video" else "audio"
        if not target or target == user_id:
            await socket.send_json({"type": "call:error", "error": "Valid recipient required for call."})
            return
        online = await online_user_set()
        callee = store.get_registered_user_by_id(target, online)
        if not callee:
            await socket.send_json({"type": "call:error", "error": "Recipient account not found."})
            return
        if await _active_call(user_id):
            await socket.send_json({"type": "call:error", "error": "You already have an active call."})
            return
        if await _active_call(target):
            busy = store.create_call_record({"callerId": user_id, "calleeId": target, "conversationId": conversation_id, "callType": call_type})
            store.update_call_status(busy["id"], "busy", {"endedAt": store.now_iso()})
            await socket.send_json({"type": "call:rejected", "callId": busy["id"], "reason": "busy", "message": f"{callee['displayName']} is on another call."})
            await broadcast_call_logs([user_id, target])
            return
        call = store.create_call_record({"callerId": user_id, "calleeId": target, "conversationId": conversation_id, "callType": call_type})
        caller = store.get_registered_user_by_id(user_id, online)
        await send_to_user(target, {"type": "call:incoming", "callId": call["id"], "caller": caller, "conversationId": conversation_id, "callType": call_type})
        await send_to_user(user_id, {"type": "call:ringing", "callId": call["id"], "callee": callee,
                                     "conversationId": conversation_id, "callType": call_type, "recipientOnline": target in online})
        ring_tasks[call["id"]] = asyncio.create_task(_ring_timeout(call["id"], user_id, target))
        return
    if kind in ("call:accept", "call:reject", "call:cancel", "call:end"):
        call_id = message.get("callId", "") if isinstance(message.get("callId"), str) else ""
        call = store.get_call_by_id(call_id)
        if not call:
            return
        caller_id, callee_id, status = call["callerId"], call["calleeId"], call["status"]
        if kind == "call:accept":
            if callee_id != user_id or status != "ringing":
                return
            _cancel_task(ring_tasks, call_id)
            store.update_call_status(call_id, "connected", {"answeredAt": store.now_iso()})
            await send_to_user(caller_id, {"type": "call:accepted", "callId": call_id, "peerUserId": callee_id})
            await send_to_user(callee_id, {"type": "call:accepted", "callId": call_id, "peerUserId": caller_id})
            return
        if kind == "call:reject":
            if callee_id != user_id or status != "ringing":
                return
            _cancel_task(ring_tasks, call_id)
            store.update_call_status(call_id, "rejected", {"endedAt": store.now_iso()})
            await send_to_user(caller_id, {"type": "call:rejected", "callId": call_id, "reason": "declined", "message": "Call declined by recipient."})
            await send_to_user(callee_id, {"type": "call:ended", "callId": call_id, "reason": "declined"})
            await broadcast_call_logs([caller_id, callee_id])
            return
        if kind == "call:cancel":
            if caller_id != user_id or status != "ringing":
                return
            _cancel_task(ring_tasks, call_id)
            store.update_call_status(call_id, "cancelled", {"endedAt": store.now_iso()})
            for uid in (callee_id, caller_id):
                await send_to_user(uid, {"type": "call:ended", "callId": call_id, "reason": "cancelled"})
            await broadcast_call_logs([caller_id, callee_id])
            return
        if kind == "call:end":
            if user_id not in (caller_id, callee_id) or status not in ("ringing", "connected"):
                return
            _cancel_task(ring_tasks, call_id)
            now = datetime.now(timezone.utc)
            next_status, duration = ("cancelled", None) if status == "ringing" else ("ended", None)
            if status == "connected" and call.get("answeredAt"):
                answered = datetime.fromisoformat(call["answeredAt"].replace("Z", "+00:00"))
                duration = max(1, round((now - answered).total_seconds()))
            store.update_call_status(call_id, next_status, {"endedAt": store.now_iso(), "durationSeconds": duration})
            peer = callee_id if caller_id == user_id else caller_id
            event = {"type": "call:ended", "callId": call_id, "reason": next_status, "durationSeconds": duration}
            await send_to_user(peer, event)
            await send_to_user(user_id, event)
            await broadcast_call_logs([caller_id, callee_id])
        return
    if kind in ("webrtc:offer", "webrtc:answer", "webrtc:ice"):
        call = store.get_call_by_id(message.get("callId", ""))
        if not call or call["status"] != "connected" or user_id not in (call["callerId"], call["calleeId"]):
            return
        peer = call["calleeId"] if call["callerId"] == user_id else call["callerId"]
        await send_to_user(peer, {"type": kind, "callId": call["id"], "fromUserId": user_id,
                                  "sdp": message.get("sdp"), "candidate": message.get("candidate")})


@app.websocket("/ws")
async def websocket_endpoint(socket: WebSocket):
    await socket.accept()
    user_id = None
    heartbeat = None
    try:
        try:
            first = await asyncio.wait_for(socket.receive_text(), timeout=10)
            auth = json.loads(first)
        except (asyncio.TimeoutError, json.JSONDecodeError):
            await socket.close(code=4001, reason="Authentication timeout")
            return
        if auth.get("type") != "auth":
            await socket.send_json({"type": "error", "error": "Authenticate first."})
            await socket.close(code=4001, reason="Authentication timeout")
            return
        user = store.authenticate_token(auth.get("token"))
        if not user:
            await socket.send_json({"type": "auth:error", "error": "Invalid or expired session."})
            await socket.close(code=4003, reason="Unauthorized")
            return
        user_id = user["id"]
        was_offline = user_id not in await online_user_set()
        await hub.connect(user_id, socket)
        heartbeat = asyncio.create_task(_heartbeat(socket, user_id))
        await socket.send_json({"type": "auth:ok", "userId": user_id})
        await notify_delivery_updates(store.mark_pending_messages_delivered_for_user(user_id))
        active = store.get_active_call_for_user(user_id)
        if active and active["status"] == "ringing" and active["calleeId"] == user_id and not await _is_stale(active):
            caller = store.get_registered_user_by_id(active["callerId"], await online_user_set())
            if caller:
                await socket.send_json({"type": "call:incoming", "callId": active["id"], "caller": caller,
                                        "conversationId": active.get("conversationId"), "callType": active["callType"]})
        if was_offline:
            await broadcast_presence(user_id, True)
        while True:
            raw = await socket.receive_text()
            try:
                message = json.loads(raw)
            except json.JSONDecodeError:
                continue
            if isinstance(message, dict):
                await _handle_ws_message(socket, user_id, message)
    except WebSocketDisconnect:
        pass
    finally:
        if heartbeat:
            heartbeat.cancel()
        if user_id:
            await hub.disconnect(user_id, socket)
            await _handle_disconnect(user_id)


@app.get("/api/usernames/check")
async def username_check(request: Request):
    raw = request.query_params.get("username", "")
    caller = store.authenticate_token(_token_from_request(request))
    return _json(store.check_username_availability(raw, caller["id"] if caller else None))


@app.get("/api/auth/session")
async def auth_session(request: Request):
    token = _token_from_request(request)
    context = store.authenticated_session_context(token)
    if not context:
        response = _json({"error": "No active session."}, 401)
        if request.cookies.get(COOKIE_NAME) and not request.headers.get("authorization"):
            _clear_cookie(response)
        return response
    return _json(context)


@app.post("/api/auth/register")
async def auth_register(request: Request):
    result = store.register_user(await _body(request))
    response = _json(result, 201)
    _set_cookie(response, result["token"])
    for owner_id in store.list_contact_owner_ids_for_phone(store.phone_digits_only(result["user"]["phone"])):
        await send_to_user(owner_id, {"type": "contacts:updated", "contacts": store.list_contacts(owner_id, "", await online_user_set())})
    return response


@app.post("/api/auth/login")
async def auth_login(request: Request):
    result = store.login_user(await _body(request))
    response = _json(result)
    _set_cookie(response, result["token"])
    return response


@app.post("/api/auth/logout")
async def auth_logout(request: Request):
    _, token = _require_auth(request, True)
    store.logout_session(token)
    response = _json({"ok": True})
    _clear_cookie(response)
    return response


@app.get("/api/invites/{code}")
async def invite_details(code: str):
    result = store.get_invite_details(unquote(code))
    if not result:
        raise store.AppError("Invite link not found or expired.", 404)
    return _json(result)


@app.get("/api/bootstrap")
async def bootstrap(request: Request):
    user, _ = _require_auth(request)
    online = await online_user_set()
    online.add(user["id"])
    await notify_delivery_updates(store.mark_pending_messages_delivered_for_user(user["id"]))
    data = {"user": user, "contacts": store.list_contacts(user["id"], "", online),
            "conversations": store.list_conversations_for_user(user["id"], online),
            "calls": store.list_calls_for_user(user["id"]), **store.get_user_settings(user["id"])}
    return _json(data)


@app.get("/api/users/search")
async def users_search(request: Request):
    user, _ = _require_auth(request)
    return _json({"users": store.search_registered_users(user["id"], request.query_params.get("q", ""), await online_user_set())})


@app.get("/api/contacts")
async def contacts_list(request: Request):
    user, _ = _require_auth(request)
    return _json({"contacts": store.list_contacts(user["id"], request.query_params.get("q", ""), await online_user_set())})


@app.post("/api/contacts")
async def contacts_create(request: Request):
    user, _ = _require_auth(request, True)
    contact = store.create_contact(user["id"], await _body(request), await online_user_set())
    return _json({"contact": contact, "conversations": store.list_conversations_for_user(user["id"], await online_user_set())}, 201)


@app.patch("/api/contacts/{contact_id}")
async def contacts_update(contact_id: str, request: Request):
    user, _ = _require_auth(request, True)
    contact = store.update_contact(user["id"], contact_id, await _body(request), await online_user_set())
    return _json({"contact": contact, "conversations": store.list_conversations_for_user(user["id"], await online_user_set())})


@app.delete("/api/contacts/{contact_id}")
async def contacts_delete(contact_id: str, request: Request):
    user, _ = _require_auth(request, True)
    result = store.delete_contact(user["id"], contact_id)
    return _json({**result, "conversations": store.list_conversations_for_user(user["id"], await online_user_set())})


@app.post("/api/contacts/{contact_id}/invite")
async def contacts_invite(contact_id: str, request: Request):
    user, _ = _require_auth(request, True)
    return _json(store.create_invite_for_contact(user["id"], contact_id), 201)


@app.get("/api/conversations")
async def conversations_list(request: Request):
    user, _ = _require_auth(request)
    return _json({"conversations": store.list_conversations_for_user(user["id"], await online_user_set())})


@app.post("/api/conversations")
async def conversations_create(request: Request):
    user, _ = _require_auth(request, True)
    data, online = await _body(request), await online_user_set()
    if data.get("isGroup"):
        conv = store.create_group_conversation(user["id"], data, online)
    else:
        conv = store.open_or_create_direct_conversation(user["id"], data, online)
    for peer_id in conv["participantIds"]:
        if peer_id != user["id"]:
            peer_conv = store.get_conversation_for_user(conv["id"], peer_id, online)
            if peer_conv:
                await send_to_user(peer_id, {"type": "conversation:updated", "conversation": peer_conv})
    return _json({"conversation": conv}, 201)


@app.patch("/api/conversations/{conversation_id}")
async def conversations_update(conversation_id: str, request: Request):
    user, _ = _require_auth(request, True)
    conv = store.update_conversation_flags_for_user(user["id"], conversation_id, await _body(request), await online_user_set())
    return _json({"conversation": conv})


@app.post("/api/conversations/{conversation_id}/read")
async def conversations_read(conversation_id: str, request: Request):
    user, _ = _require_auth(request, True)
    online = await online_user_set()
    result = store.mark_conversation_read_by_user(user["id"], conversation_id, online)
    for sender in {item["senderId"] for item in result["newlyReadBySenders"]}:
        conv = store.get_conversation_for_user(conversation_id, sender, online)
        if conv:
            await send_to_user(sender, {"type": "conversation:updated", "conversation": conv})
    return _json({"conversation": result["conversation"]})


@app.post("/api/conversations/{conversation_id}/unread")
async def conversations_unread(conversation_id: str, request: Request):
    user, _ = _require_auth(request, True)
    return _json({"conversation": store.mark_conversation_unread_by_user(user["id"], conversation_id, await online_user_set())})


@app.post("/api/conversations/mark-all-read")
async def conversations_all_read(request: Request):
    user, _ = _require_auth(request, True)
    online = await online_user_set()
    result = store.mark_all_conversations_read_by_user(user["id"], online)
    for item in result["newlyReadBySenders"]:
        conv = store.get_conversation_for_user(item["conversationId"], item["senderId"], online)
        if conv:
            await send_to_user(item["senderId"], {"type": "conversation:updated", "conversation": conv})
    return _json({"conversations": result["conversations"]})


@app.post("/api/conversations/{conversation_id}/messages")
async def messages_send(conversation_id: str, request: Request):
    user, _ = _require_auth(request, True)
    online = await online_user_set()
    result = store.send_message_from_user(user["id"], conversation_id, await _body(request), online)
    for recipient_id in result["recipientIds"]:
        conv = store.get_conversation_for_user(conversation_id, recipient_id, online)
        if conv:
            await send_to_user(recipient_id, {"type": "message:new", "conversationId": conversation_id,
                                              "messageId": result["messageId"], "conversation": conv})
    saved = next(message for message in result["senderConversation"]["messages"] if message["id"] == result["messageId"])
    return _json({"message": saved, "conversation": result["senderConversation"]}, 201)


@app.post("/api/messages/{message_id}/react")
async def messages_react(message_id: str, request: Request):
    user, _ = _require_auth(request, True)
    data = await _body(request)
    emoji = data.get("emoji") if isinstance(data.get("emoji"), str) else ""
    if not emoji:
        raise store.AppError("Emoji is required.")
    online = await online_user_set()
    result = store.toggle_message_reaction_for_user(user["id"], message_id, emoji, online)
    if not result:
        raise store.AppError("Message not found.", 404)
    for peer_id in result["participantIds"]:
        if peer_id != user["id"]:
            conv = store.get_conversation_for_user(result["conversationId"], peer_id, online)
            if conv:
                await send_to_user(peer_id, {"type": "conversation:updated", "conversation": conv})
    return _json({"conversation": result["conversation"]})


@app.post("/api/messages/{message_id}/star")
async def messages_star(message_id: str, request: Request):
    user, _ = _require_auth(request, True)
    conv = store.toggle_message_star_for_user(user["id"], message_id, await online_user_set())
    if not conv:
        raise store.AppError("Message not found.", 404)
    return _json({"conversation": conv})


@app.get("/api/calls")
async def calls_list(request: Request):
    user, _ = _require_auth(request)
    return _json({"calls": store.list_calls_for_user(user["id"])})


@app.delete("/api/calls")
async def calls_clear(request: Request):
    user, _ = _require_auth(request, True)
    store.clear_calls_for_user(user["id"])
    return _json({"calls": []})


@app.patch("/api/settings")
async def settings_update(request: Request):
    user, _ = _require_auth(request, True)
    return _json(store.update_user_settings(user["id"], await _body(request)))


@app.patch("/api/account/username")
async def account_username_update(request: Request):
    user, _ = _require_auth(request, True)
    result = store.change_user_username(user["id"], await _body(request))
    if not result["unchanged"]:
        online = await online_user_set()
        await send_to_user(user["id"], {"type": "account:updated", "user": result["user"],
                                        "settings": result["settings"], "isDarkMode": result["isDarkMode"]})
        for owner_id in store.list_contact_owner_ids_for_phone(store.phone_digits_only(result["user"]["phone"])):
            await send_to_user(owner_id, {"type": "contacts:updated", "contacts": store.list_contacts(owner_id, "", online)})
        for peer_id in store.list_conversation_peer_ids_for_user(user["id"]):
            for conv in store.list_conversations_for_user(peer_id, online):
                if user["id"] in conv["participantIds"]:
                    await send_to_user(peer_id, {"type": "conversation:updated", "conversation": conv})
    return _json(result)


def _format_file_size(num_bytes: int) -> str:
    if num_bytes < 1024:
        return f"{num_bytes} B"
    if num_bytes < 1024 * 1024:
        return f"{num_bytes / 1024:.1f} KB"
    return f"{num_bytes / (1024 * 1024):.1f} MB"


@app.post("/api/uploads")
async def upload_file(request: Request, file: UploadFile = File(...)):
    user, _ = _require_auth(request, True)
    original_name = Path(file.filename or "file").name.strip() or "file"
    safe_ext = re.sub(r"[^A-Za-z0-9.]", "", Path(original_name).suffix)[:16]
    file_id = store.uid("upl")
    stored_name = f"{file_id}{safe_ext}"
    store.UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    target_path = (store.UPLOADS_DIR / stored_name).resolve()
    if not target_path.is_relative_to(store.UPLOADS_DIR.resolve()):
        raise store.AppError("Invalid filename.", 400)

    total = 0
    try:
        with target_path.open("wb") as out:
            while True:
                chunk = await file.read(1024 * 256)
                if not chunk:
                    break
                total += len(chunk)
                if total > MAX_UPLOAD_BYTES:
                    raise store.AppError("File exceeds the 25 MB upload limit.", 413)
                out.write(chunk)
    except Exception:
        if target_path.exists():
            target_path.unlink(missing_ok=True)
        raise

    if total == 0:
        target_path.unlink(missing_ok=True)
        raise store.AppError("Cannot upload an empty file.", 400)

    guessed_type, _ = mimetypes.guess_type(original_name)
    content_type = (file.content_type or guessed_type or "application/octet-stream").split(";")[0].strip().lower()
    if content_type == "application/octet-stream" and guessed_type:
        content_type = guessed_type.lower()

    store.create_upload_record(user["id"], file_id, original_name, stored_name, content_type, total)
    is_image = content_type.startswith("image/") and content_type not in INLINE_UNSAFE_TYPES
    return _json(
        {
            "fileId": file_id,
            "url": f"/api/uploads/{file_id}",
            "fileName": original_name,
            "fileSize": _format_file_size(total),
            "sizeBytes": total,
            "mimeType": content_type,
            "isImage": is_image,
        },
        201,
    )


@app.get("/api/uploads/{file_id}")
async def serve_upload(file_id: str, request: Request):
    _require_auth(request)
    record = store.get_upload_record(file_id)
    if not record:
        raise store.AppError("File not found.", 404)
    file_path = (store.UPLOADS_DIR / record["storedName"]).resolve()
    if not file_path.is_relative_to(store.UPLOADS_DIR.resolve()) or not file_path.is_file():
        raise store.AppError("File missing on server.", 404)

    ctype = record["contentType"]
    force_download = request.query_params.get("download") == "1"
    allow_inline = (
        not force_download
        and ctype not in INLINE_UNSAFE_TYPES
        and (ctype.startswith(INLINE_SAFE_PREFIXES) or ctype == "application/pdf")
    )
    disp = "inline" if allow_inline else "attachment"
    encoded_name = quote(record["originalName"])
    headers = {
        "Content-Disposition": f"{disp}; filename*=UTF-8''{encoded_name}",
        "X-Content-Type-Options": "nosniff",
    }
    return FileResponse(file_path, media_type=ctype, headers=headers)


@app.on_event("startup")
async def startup():
    store.get_db()


if (ROOT / "static").exists():
    app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")


@app.get("/{path:path}")
async def frontend(request: Request, path: str = ""):
    token = _token_from_request(request)
    user = store.authenticate_token(token) if token else None
    if not user:
        invite = request.query_params.get("invite")
        invite_info = store.get_invite_details(unquote(invite)) if invite else None
        return templates.TemplateResponse(
            request,
            "auth.html",
            {
                "invite_code": invite,
                "invite_info": invite_info,
                "is_dark_mode": True,
            },
        )

    online = await online_user_set()
    online.add(user["id"])
    contacts = store.list_contacts(user["id"], "", online)
    conversations = store.list_conversations_for_user(user["id"], online)
    calls = store.list_calls_for_user(user["id"])
    settings_data = store.get_user_settings(user["id"])
    total_unread = sum(c.get("unreadCount", 0) for c in conversations)

    initial_state = _clean({
        "user": user,
        "token": token,
        "contacts": contacts,
        "conversations": conversations,
        "calls": calls,
        "channels": ui_data.INITIAL_CHANNELS,
        "statusUpdates": ui_data.INITIAL_STATUS_UPDATES,
        "emojiCategories": ui_data.EMOJI_CATEGORIES,
        "quickReactions": ui_data.QUICK_REACTIONS,
        **settings_data,
    })

    return templates.TemplateResponse(
        request,
        "app.html",
        {
            "user": user,
            "contacts": contacts,
            "conversations": conversations,
            "calls": calls,
            "channels": ui_data.INITIAL_CHANNELS,
            "communities": ui_data.INITIAL_COMMUNITIES,
            "status_updates": ui_data.INITIAL_STATUS_UPDATES,
            "emoji_categories": ui_data.EMOJI_CATEGORIES,
            "quick_reactions": ui_data.QUICK_REACTIONS,
            "total_unread": total_unread,
            "is_dark_mode": settings_data.get("isDarkMode", True),
            # Escaped so user text such as "</script>" cannot break out of the script tag.
            "initial_state_json": json.dumps(initial_state).replace("<", "\\u003c"),
        },
    )


if __name__ == "__main__":
    uvicorn.run("app:app", host="0.0.0.0", port=PORT, reload=False)
