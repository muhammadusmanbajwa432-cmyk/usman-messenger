import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import {
  AppError,
  authenticateToken,
  changeUserUsername,
  checkUsernameAvailability,
  clearCallsForUser,
  createCallRecord,
  createContact,
  createGroupConversation,
  createInviteForContact,
  deleteContact,
  getActiveCallForUser,
  getAuthenticatedSessionContext,
  getCallById,
  getConversationForUser,
  getDb,
  getInviteDetails,
  getRegisteredUserById,
  getUserSettings,
  listCallsForUser,
  listContactOwnerIdsForPhone,
  listContacts,
  listConversationPeerIdsForUser,
  listConversationsForUser,
  loginUser,
  logoutSession,
  markAllConversationsReadByUser,
  markConversationReadByUser,
  markConversationUnreadByUser,
  markPendingMessagesDeliveredForUser,
  openOrCreateDirectConversation,
  phoneDigitsOnly,
  registerUser,
  searchRegisteredUsers,
  sendMessageFromUser,
  toggleMessageReactionForUser,
  toggleMessageStarForUser,
  touchUserLastSeen,
  updateCallStatus,
  updateContact,
  updateConversationFlagsForUser,
  updateUserSettings,
} from './server/db.ts';
import type { MessageAttachment, MessageKind, UserAccount } from './src/types.ts';

const PORT = Number(process.env.PORT) || 3000;

interface AuthedRequest extends Request {
  user?: UserAccount;
  authToken?: string;
}

interface AuthedSocket extends WebSocket {
  userId?: string;
  isAlive?: boolean;
}

const SESSION_COOKIE_NAME = 'usman_session';

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

function extractCookieToken(req: Request): string | null {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader || typeof cookieHeader !== 'string') return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === SESSION_COOKIE_NAME) {
      const rawVal = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return null;
}

function isHttpsRequest(req: Request): boolean {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return req.secure || forwardedProto === 'https';
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const attrs = isHttpsRequest(req)
    ? 'Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=2592000'
    : 'Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; ${attrs}`
  );
}

function clearSessionCookie(req: Request, res: Response): void {
  const attrs = isHttpsRequest(req)
    ? 'Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0'
    : 'Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; ${attrs}`
  );
}

function passesCookieCsrfCheck(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'UsmanMessenger') {
    return true;
  }
  const origin = req.headers.origin;
  const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim();
  if (typeof origin === 'string' && expectedHost) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === expectedHost) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

async function startServer() {
  getDb();

  const app = express();
  app.use(express.json({ limit: '5mb' }));

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  // Active WebSocket registry per userId
  const userSockets = new Map<string, Set<AuthedSocket>>();
  const ringTimeouts = new Map<string, NodeJS.Timeout>();
  const disconnectTimers = new Map<string, NodeJS.Timeout>();

  function getOnlineUserSet(): Set<string> {
    const online = new Set<string>();
    for (const [uid, sockets] of userSockets.entries()) {
      for (const s of sockets) {
        if (s.readyState === WebSocket.OPEN) {
          online.add(uid);
          break;
        }
      }
    }
    return online;
  }

  function sendToUser(userId: string, payload: Record<string, unknown>): number {
    const sockets = userSockets.get(userId);
    if (!sockets || sockets.size === 0) return 0;
    const raw = JSON.stringify(payload);
    let sentCount = 0;
    for (const sock of sockets) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(raw);
        sentCount += 1;
      }
    }
    return sentCount;
  }

  function clearRingTimeout(callId: string): void {
    const t = ringTimeouts.get(callId);
    if (t) {
      clearTimeout(t);
      ringTimeouts.delete(callId);
    }
  }

  function broadcastCallLogs(userIds: string[]): void {
    for (const uid of userIds) {
      sendToUser(uid, {
        type: 'calls:updated',
        calls: listCallsForUser(uid),
      });
    }
  }

  function broadcastPresenceToPeers(userId: string, isOnline: boolean): void {
    const onlineSet = getOnlineUserSet();
    const convs = listConversationsForUser(userId, onlineSet);
    const peerIds = new Set<string>();
    for (const c of convs) {
      for (const pid of c.participantIds) {
        if (pid !== userId) peerIds.add(pid);
      }
    }
    const userSummary = getRegisteredUserById(userId, onlineSet);
    for (const pid of peerIds) {
      sendToUser(pid, {
        type: 'user:presence',
        userId,
        isOnline,
        lastSeen: userSummary?.lastSeen,
      });
    }
  }

  function notifyDeliveryUpdates(
    deliveredItems: { conversationId: string; senderId: string; messageId: string }[]
  ): void {
    if (deliveredItems.length === 0) return;
    const onlineSet = getOnlineUserSet();
    const notifiedKeys = new Set<string>();
    for (const item of deliveredItems) {
      const key = `${item.senderId}:${item.conversationId}`;
      if (notifiedKeys.has(key)) continue;
      notifiedKeys.add(key);
      const conv = getConversationForUser(item.conversationId, item.senderId, onlineSet);
      if (conv) {
        sendToUser(item.senderId, {
          type: 'conversation:updated',
          conversation: conv,
        });
      }
    }
  }

  // Heartbeat to prune dead sockets
  const heartbeatInterval = setInterval(() => {
    for (const client of wss.clients) {
      const sock = client as AuthedSocket;
      if (sock.isAlive === false) {
        sock.terminate();
        continue;
      }
      sock.isAlive = false;
      sock.ping();
    }
  }, 25000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  wss.on('connection', (ws: AuthedSocket) => {
    ws.isAlive = true;

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    const authTimeout = setTimeout(() => {
      if (!ws.userId) {
        ws.close(4001, 'Authentication timeout');
      }
    }, 10000);

    ws.on('message', (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type ?? '');

      if (type === 'auth') {
        const token = typeof msg.token === 'string' ? msg.token : '';
        const user = authenticateToken(token);
        if (!user) {
          ws.send(JSON.stringify({ type: 'auth:error', error: 'Invalid or expired session.' }));
          ws.close(4003, 'Unauthorized');
          return;
        }

        clearTimeout(authTimeout);
        ws.userId = user.id;

        const existingDisconnectTimer = disconnectTimers.get(user.id);
        if (existingDisconnectTimer) {
          clearTimeout(existingDisconnectTimer);
          disconnectTimers.delete(user.id);
        }

        let set = userSockets.get(user.id);
        const wasOffline = !set || set.size === 0;
        if (!set) {
          set = new Set();
          userSockets.set(user.id, set);
        }
        set.add(ws);

        ws.send(JSON.stringify({ type: 'auth:ok', userId: user.id }));

        // Deliver any pending undelivered messages upon genuine user connection
        const delivered = markPendingMessagesDeliveredForUser(user.id);
        notifyDeliveryUpdates(delivered);

        // If user has a ringing incoming call waiting, deliver it now
        const activeCall = getActiveCallForUser(user.id);
        if (activeCall && activeCall.status === 'ringing' && activeCall.calleeId === user.id) {
          const caller = getRegisteredUserById(activeCall.callerId, getOnlineUserSet());
          if (caller) {
            ws.send(
              JSON.stringify({
                type: 'call:incoming',
                callId: activeCall.id,
                caller,
                conversationId: activeCall.conversationId,
                callType: activeCall.callType,
              })
            );
          }
        }

        if (wasOffline) {
          broadcastPresenceToPeers(user.id, true);
        }
        return;
      }

      // All subsequent WS messages require authentication
      const userId = ws.userId;
      if (!userId) {
        ws.send(JSON.stringify({ type: 'error', error: 'Authenticate first.' }));
        return;
      }

      if (type === 'message:ack') {
        const messageId = typeof msg.messageId === 'string' ? msg.messageId : '';
        if (!messageId) return;
        const delivered = markPendingMessagesDeliveredForUser(userId, [messageId]);
        notifyDeliveryUpdates(delivered);
        return;
      }

      /* ---------------- WebRTC Call Signaling ---------------- */
      if (type === 'call:initiate') {
        const targetUserId = typeof msg.targetUserId === 'string' ? msg.targetUserId.trim() : '';
        const rawConversationId =
          typeof msg.conversationId === 'string' ? msg.conversationId.trim() : undefined;
        const conversationId =
          rawConversationId && getConversationForUser(rawConversationId, userId)
            ? rawConversationId
            : undefined;
        const callType = msg.callType === 'video' ? 'video' : 'audio';

        if (!targetUserId || targetUserId === userId) {
          ws.send(JSON.stringify({ type: 'call:error', error: 'Valid recipient required for call.' }));
          return;
        }

        const onlineSet = getOnlineUserSet();
        const callee = getRegisteredUserById(targetUserId, onlineSet);
        if (!callee) {
          ws.send(JSON.stringify({ type: 'call:error', error: 'Recipient account not found.' }));
          return;
        }

        const callerBusy = getActiveCallForUser(userId);
        if (callerBusy) {
          ws.send(JSON.stringify({ type: 'call:error', error: 'You already have an active call.' }));
          return;
        }

        const calleeBusy = getActiveCallForUser(targetUserId);
        if (calleeBusy) {
          const busyRecord = createCallRecord({
            callerId: userId,
            calleeId: targetUserId,
            conversationId,
            callType,
          });
          updateCallStatus(busyRecord.id, 'busy', { endedAt: new Date().toISOString() });
          ws.send(
            JSON.stringify({
              type: 'call:rejected',
              callId: busyRecord.id,
              reason: 'busy',
              message: `${callee.displayName} is on another call.`,
            })
          );
          broadcastCallLogs([userId, targetUserId]);
          return;
        }

        const callRecord = createCallRecord({
          callerId: userId,
          calleeId: targetUserId,
          conversationId,
          callType,
        });

        const callerProfile = getRegisteredUserById(userId, onlineSet)!;
        const recipientDelivered = sendToUser(targetUserId, {
          type: 'call:incoming',
          callId: callRecord.id,
          caller: callerProfile,
          conversationId,
          callType,
        });

        // Caller enters Ringing state — NEVER auto-answered!
        sendToUser(userId, {
          type: 'call:ringing',
          callId: callRecord.id,
          callee,
          conversationId,
          callType,
          recipientOnline: recipientDelivered > 0,
        });

        // 30-second unanswered ring timeout -> missed call
        const timeout = setTimeout(() => {
          ringTimeouts.delete(callRecord.id);
          const latest = getCallById(callRecord.id);
          if (!latest || latest.status !== 'ringing') return;
          updateCallStatus(callRecord.id, 'missed', { endedAt: new Date().toISOString() });
          sendToUser(userId, {
            type: 'call:missed',
            callId: callRecord.id,
            reason: 'no_answer',
          });
          sendToUser(targetUserId, {
            type: 'call:missed',
            callId: callRecord.id,
            reason: 'timeout',
          });
          broadcastCallLogs([userId, targetUserId]);
        }, 30000);

        ringTimeouts.set(callRecord.id, timeout);
        return;
      }

      if (type === 'call:accept') {
        const callId = typeof msg.callId === 'string' ? msg.callId : '';
        const call = getCallById(callId);
        if (!call || call.calleeId !== userId || call.status !== 'ringing') {
          return;
        }
        clearRingTimeout(callId);
        const now = new Date().toISOString();
        updateCallStatus(callId, 'connected', { answeredAt: now });

        sendToUser(call.callerId, {
          type: 'call:accepted',
          callId,
          peerUserId: call.calleeId,
        });
        sendToUser(call.calleeId, {
          type: 'call:accepted',
          callId,
          peerUserId: call.callerId,
        });
        return;
      }

      if (type === 'call:reject') {
        const callId = typeof msg.callId === 'string' ? msg.callId : '';
        const call = getCallById(callId);
        if (!call || call.calleeId !== userId || call.status !== 'ringing') {
          return;
        }
        clearRingTimeout(callId);
        updateCallStatus(callId, 'rejected', { endedAt: new Date().toISOString() });

        sendToUser(call.callerId, {
          type: 'call:rejected',
          callId,
          reason: 'declined',
          message: 'Call declined by recipient.',
        });
        sendToUser(call.calleeId, {
          type: 'call:ended',
          callId,
          reason: 'declined',
        });
        broadcastCallLogs([call.callerId, call.calleeId]);
        return;
      }

      if (type === 'call:cancel') {
        const callId = typeof msg.callId === 'string' ? msg.callId : '';
        const call = getCallById(callId);
        if (!call || call.callerId !== userId || call.status !== 'ringing') {
          return;
        }
        clearRingTimeout(callId);
        updateCallStatus(callId, 'cancelled', { endedAt: new Date().toISOString() });

        sendToUser(call.calleeId, {
          type: 'call:ended',
          callId,
          reason: 'cancelled',
        });
        sendToUser(call.callerId, {
          type: 'call:ended',
          callId,
          reason: 'cancelled',
        });
        broadcastCallLogs([call.callerId, call.calleeId]);
        return;
      }

      if (type === 'call:end') {
        const callId = typeof msg.callId === 'string' ? msg.callId : '';
        const call = getCallById(callId);
        if (!call || (call.callerId !== userId && call.calleeId !== userId)) {
          return;
        }
        if (call.status !== 'ringing' && call.status !== 'connected') {
          return;
        }
        clearRingTimeout(callId);
        const now = new Date();
        const nextStatus = call.status === 'ringing' ? 'cancelled' : 'ended';
        let durationSeconds: number | undefined;
        if (call.status === 'connected' && call.answeredAt) {
          durationSeconds = Math.max(
            1,
            Math.round((now.getTime() - new Date(call.answeredAt).getTime()) / 1000)
          );
        }
        updateCallStatus(callId, nextStatus, {
          endedAt: now.toISOString(),
          durationSeconds,
        });

        const peerId = call.callerId === userId ? call.calleeId : call.callerId;
        sendToUser(peerId, {
          type: 'call:ended',
          callId,
          reason: nextStatus === 'cancelled' ? 'cancelled' : 'ended',
          durationSeconds,
        });
        sendToUser(userId, {
          type: 'call:ended',
          callId,
          reason: nextStatus === 'cancelled' ? 'cancelled' : 'ended',
          durationSeconds,
        });
        broadcastCallLogs([call.callerId, call.calleeId]);
        return;
      }

      // Relay WebRTC SDP Offer, SDP Answer, and ICE candidates strictly between the connected call's two participants
      if (type === 'webrtc:offer' || type === 'webrtc:answer' || type === 'webrtc:ice') {
        const callId = typeof msg.callId === 'string' ? msg.callId : '';
        const call = getCallById(callId);
        if (!call || call.status !== 'connected') {
          return;
        }
        if (call.callerId !== userId && call.calleeId !== userId) {
          return;
        }
        const peerId = call.callerId === userId ? call.calleeId : call.callerId;
        sendToUser(peerId, {
          type,
          callId,
          fromUserId: userId,
          sdp: msg.sdp,
          candidate: msg.candidate,
        });
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      const userId = ws.userId;
      if (!userId) return;

      const set = userSockets.get(userId);
      if (set) {
        set.delete(ws);
        if (set.size === 0) {
          userSockets.delete(userId);
          touchUserLastSeen(userId);
          broadcastPresenceToPeers(userId, false);

          // Grace timer for brief reconnects; otherwise cleanly end/miss orphaned active call
          const timer = setTimeout(() => {
            disconnectTimers.delete(userId);
            if (userSockets.has(userId)) return;
            const activeCall = getActiveCallForUser(userId);
            if (!activeCall) return;

            clearRingTimeout(activeCall.id);
            const now = new Date();
            const nextStatus = activeCall.status === 'ringing' ? 'missed' : 'ended';
            let durationSeconds: number | undefined;
            if (activeCall.status === 'connected' && activeCall.answeredAt) {
              durationSeconds = Math.max(
                1,
                Math.round((now.getTime() - new Date(activeCall.answeredAt).getTime()) / 1000)
              );
            }
            updateCallStatus(activeCall.id, nextStatus, {
              endedAt: now.toISOString(),
              durationSeconds,
            });
            const peerId =
              activeCall.callerId === userId ? activeCall.calleeId : activeCall.callerId;
            sendToUser(peerId, {
              type: 'call:ended',
              callId: activeCall.id,
              reason: 'disconnected',
              durationSeconds,
            });
            broadcastCallLogs([activeCall.callerId, activeCall.calleeId]);
          }, 2500);
          disconnectTimers.set(userId, timer);
        }
      }
    });
  });

  /* ---------------- Auth Middleware ---------------- */
  const requireAuth = (req: AuthedRequest, res: Response, next: NextFunction) => {
    const bearerToken = extractBearerToken(req);
    let token = bearerToken;
    if (!token) {
      const cookieToken = extractCookieToken(req);
      if (cookieToken) {
        const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase());
        if (isMutating && !passesCookieCsrfCheck(req)) {
          res.status(403).json({ error: 'Invalid request origin.' });
          return;
        }
        token = cookieToken;
      }
    }
    const user = authenticateToken(token);
    if (!user || !token) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    req.user = user;
    req.authToken = token;
    next();
  };

  /* ---------------- Public Auth, Username Check & Invite Routes ---------------- */
  app.get('/api/usernames/check', (req: Request, res: Response) => {
    const rawUsername = typeof req.query.username === 'string' ? req.query.username : '';
    const token = extractBearerToken(req) ?? extractCookieToken(req);
    const caller = authenticateToken(token);
    const result = checkUsernameAvailability(rawUsername, caller?.id);
    res.json(result);
  });

  app.get('/api/auth/session', (req: Request, res: Response) => {
    const token = extractBearerToken(req) ?? extractCookieToken(req);
    const ctx = getAuthenticatedSessionContext(token);
    if (!ctx) {
      if (extractCookieToken(req) && !extractBearerToken(req)) {
        clearSessionCookie(req, res);
      }
      res.status(401).json({ error: 'No active session.' });
      return;
    }
    res.json(ctx);
  });

  app.post('/api/auth/register', (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as {
        displayName?: string;
        phone?: string;
        username?: string;
        password?: string;
        about?: string;
        inviteCode?: string;
      };
      const result = registerUser({
        displayName: body?.displayName ?? '',
        phone: body?.phone ?? '',
        username: body?.username ?? '',
        password: body?.password ?? '',
        about: body?.about,
        inviteCode: body?.inviteCode,
      });

      setSessionCookie(req, res, result.token);

      // Notify online users who had saved this phone number that the contact is now on Usman Messenger
      const ownerIds = listContactOwnerIdsForPhone(phoneDigitsOnly(result.user.phone));
      const onlineSet = getOnlineUserSet();
      for (const ownerId of ownerIds) {
        sendToUser(ownerId, {
          type: 'contacts:updated',
          contacts: listContacts(ownerId, '', onlineSet),
        });
      }

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/login', (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as { identifier?: string; password?: string };
      const result = loginUser({
        identifier: body?.identifier ?? '',
        password: body?.password ?? '',
      });
      setSessionCookie(req, res, result.token);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res: Response) => {
    if (req.authToken) {
      logoutSession(req.authToken);
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/invites/:code', (req: Request, res: Response, next: NextFunction) => {
    try {
      const code = String(req.params.code ?? '');
      const details = getInviteDetails(code);
      if (!details) {
        throw new AppError('Invite link not found or expired.', 404);
      }
      res.json(details);
    } catch (err) {
      next(err);
    }
  });

  /* ---------------- Authenticated App Routes ---------------- */
  app.get('/api/bootstrap', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const onlineSet = getOnlineUserSet();
    onlineSet.add(user.id);

    // Deliver any messages addressed to this user now that their authenticated session fetched them
    const delivered = markPendingMessagesDeliveredForUser(user.id);
    notifyDeliveryUpdates(delivered);

    const contacts = listContacts(user.id, '', onlineSet);
    const conversations = listConversationsForUser(user.id, onlineSet);
    const calls = listCallsForUser(user.id);
    const { settings, isDarkMode } = getUserSettings(user.id);

    res.json({
      user,
      contacts,
      conversations,
      calls,
      settings,
      isDarkMode,
    });
  });

  // Discover registered users
  app.get('/api/users/search', requireAuth, (req: AuthedRequest, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const users = searchRegisteredUsers(req.user!.id, q, getOnlineUserSet());
    res.json({ users });
  });

  // Contacts CRUD & Invite
  app.get('/api/contacts', requireAuth, (req: AuthedRequest, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    res.json({ contacts: listContacts(req.user!.id, q, getOnlineUserSet()) });
  });

  app.post('/api/contacts', requireAuth, (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const body = req.body as {
        name?: string;
        phone?: string;
        username?: string;
        about?: string;
      };
      const contact = createContact(
        req.user!.id,
        {
          name: body?.name ?? '',
          phone: body?.phone ?? '',
          username: body?.username,
          about: body?.about,
        },
        getOnlineUserSet()
      );
      const conversations = listConversationsForUser(req.user!.id, getOnlineUserSet());
      res.status(201).json({ contact, conversations });
    } catch (err) {
      next(err);
    }
  });

  app.patch(
    '/api/contacts/:id',
    requireAuth,
    (req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const id = String(req.params.id ?? '');
        const body = req.body as {
          name?: string;
          phone?: string;
          username?: string;
          about?: string;
        };
        const contact = updateContact(
          req.user!.id,
          id,
          {
            name: body?.name ?? '',
            phone: body?.phone ?? '',
            username: body?.username,
            about: body?.about,
          },
          getOnlineUserSet()
        );
        const conversations = listConversationsForUser(req.user!.id, getOnlineUserSet());
        res.json({ contact, conversations });
      } catch (err) {
        next(err);
      }
    }
  );

  app.delete(
    '/api/contacts/:id',
    requireAuth,
    (req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const id = String(req.params.id ?? '');
        const result = deleteContact(req.user!.id, id);
        const conversations = listConversationsForUser(req.user!.id, getOnlineUserSet());
        res.json({ ...result, conversations });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/contacts/:id/invite',
    requireAuth,
    (req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const id = String(req.params.id ?? '');
        const { inviteCode, contact } = createInviteForContact(req.user!.id, id);
        res.status(201).json({ inviteCode, contact });
      } catch (err) {
        next(err);
      }
    }
  );

  // Conversations
  app.get('/api/conversations', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ conversations: listConversationsForUser(req.user!.id, getOnlineUserSet()) });
  });

  app.post(
    '/api/conversations',
    requireAuth,
    (req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const body = req.body as {
          recipientUserId?: string;
          contactId?: string;
          isGroup?: boolean;
          name?: string;
          username?: string;
          memberIds?: string[];
        };
        const onlineSet = getOnlineUserSet();

        const conversation = body?.isGroup
          ? createGroupConversation(
              req.user!.id,
              {
                name: body.name ?? '',
                username: body.username,
                memberIds: body.memberIds ?? [],
              },
              onlineSet
            )
          : openOrCreateDirectConversation(
              req.user!.id,
              {
                recipientUserId: body?.recipientUserId,
                contactId: body?.contactId,
              },
              onlineSet
            );

        // Notify other participants about the conversation
        for (const pid of conversation.participantIds) {
          if (pid !== req.user!.id) {
            const peerConv = getConversationForUser(conversation.id, pid, onlineSet);
            if (peerConv) {
              sendToUser(pid, { type: 'conversation:updated', conversation: peerConv });
            }
          }
        }

        res.status(201).json({ conversation });
      } catch (err) {
        next(err);
      }
    }
  );

  app.patch(
    '/api/conversations/:id',
    requireAuth,
    (req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const id = String(req.params.id ?? '');
        const body = req.body as Partial<{
          isPinned: boolean;
          isMuted: boolean;
          isFavorite: boolean;
          isArchived: boolean;
        }>;
        const conversation = updateConversationFlagsForUser(
          req.user!.id,
          id,
          body ?? {},
          getOnlineUserSet()
        );
        res.json({ conversation });
      } catch (err) {
        next(err);
      }
    }
  );

  // Explicit read-receipt endpoint: ONLY called when user manually opens chat or taps Mark as read
  app.post(
    '/api/conversations/:id/read',
    requireAuth,
    (req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const id = String(req.params.id ?? '');
        const onlineSet = getOnlineUserSet();
        const { conversation, newlyReadBySenders } = markConversationReadByUser(
          req.user!.id,
          id,
          onlineSet
        );

        const notifiedSenders = new Set<string>();
        for (const item of newlyReadBySenders) {
          if (notifiedSenders.has(item.senderId)) continue;
          notifiedSenders.add(item.senderId);
          const senderConv = getConversationForUser(item.conversationId, item.senderId, onlineSet);
          if (senderConv) {
            sendToUser(item.senderId, {
              type: 'conversation:updated',
              conversation: senderConv,
            });
          }
        }

        res.json({ conversation });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/conversations/:id/unread',
    requireAuth,
    (req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const id = String(req.params.id ?? '');
        const conversation = markConversationUnreadByUser(req.user!.id, id, getOnlineUserSet());
        res.json({ conversation });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post('/api/conversations/mark-all-read', requireAuth, (req: AuthedRequest, res: Response) => {
    const onlineSet = getOnlineUserSet();
    const { conversations, newlyReadBySenders } = markAllConversationsReadByUser(
      req.user!.id,
      onlineSet
    );
    const notifiedKeys = new Set<string>();
    for (const item of newlyReadBySenders) {
      const key = `${item.senderId}:${item.conversationId}`;
      if (notifiedKeys.has(key)) continue;
      notifiedKeys.add(key);
      const senderConv = getConversationForUser(item.conversationId, item.senderId, onlineSet);
      if (senderConv) {
        sendToUser(item.senderId, {
          type: 'conversation:updated',
          conversation: senderConv,
        });
      }
    }
    res.json({ conversations });
  });

  // Real user-to-user message send (starts as 'sent' in DB, pushed to online recipients via WebSocket)
  app.post(
    '/api/conversations/:id/messages',
    requireAuth,
    (req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const id = String(req.params.id ?? '');
        const body = req.body as {
          kind?: MessageKind;
          text?: string;
          attachment?: MessageAttachment;
          replyTo?: { id: string; senderName: string; snippet: string };
        };
        const onlineSet = getOnlineUserSet();
        const { messageId, recipientIds, senderConversation } = sendMessageFromUser(
          req.user!.id,
          id,
          {
            kind: body?.kind ?? 'text',
            text: body?.text ?? '',
            attachment: body?.attachment,
            replyTo: body?.replyTo,
          },
          onlineSet
        );

        // Push real-time message:new to every online recipient socket
        for (const rid of recipientIds) {
          const recipientConv = getConversationForUser(id, rid, onlineSet);
          if (recipientConv) {
            sendToUser(rid, {
              type: 'message:new',
              conversationId: id,
              messageId,
              conversation: recipientConv,
            });
          }
        }

        const savedMessage = senderConversation.messages.find((m) => m.id === messageId)!;
        res.status(201).json({ message: savedMessage, conversation: senderConversation });
      } catch (err) {
        next(err);
      }
    }
  );

  // Message reactions & starring
  app.post(
    '/api/messages/:messageId/react',
    requireAuth,
    (req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const messageId = String(req.params.messageId ?? '');
        const emoji = typeof req.body?.emoji === 'string' ? req.body.emoji : '';
        if (!emoji) {
          throw new AppError('Emoji is required.', 400);
        }
        const onlineSet = getOnlineUserSet();
        const result = toggleMessageReactionForUser(req.user!.id, messageId, emoji, onlineSet);
        if (!result) {
          throw new AppError('Message not found.', 404);
        }

        for (const pid of result.participantIds) {
          if (pid !== req.user!.id) {
            const peerConv = getConversationForUser(result.conversationId, pid, onlineSet);
            if (peerConv) {
              sendToUser(pid, { type: 'conversation:updated', conversation: peerConv });
            }
          }
        }

        res.json({ conversation: result.conversation });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/messages/:messageId/star',
    requireAuth,
    (req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const messageId = String(req.params.messageId ?? '');
        const conversation = toggleMessageStarForUser(
          req.user!.id,
          messageId,
          getOnlineUserSet()
        );
        if (!conversation) {
          throw new AppError('Message not found.', 404);
        }
        res.json({ conversation });
      } catch (err) {
        next(err);
      }
    }
  );

  // Calls history
  app.get('/api/calls', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ calls: listCallsForUser(req.user!.id) });
  });

  app.delete('/api/calls', requireAuth, (req: AuthedRequest, res: Response) => {
    clearCallsForUser(req.user!.id);
    res.json({ calls: [] });
  });

  // Settings persistence (never changes username)
  app.patch(
    '/api/settings',
    requireAuth,
    (req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const result = updateUserSettings(req.user!.id, req.body ?? {});
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // Explicit, password-confirmed username change endpoint
  app.patch(
    '/api/account/username',
    requireAuth,
    (req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const body = req.body as { newUsername?: string; password?: string };
        const result = changeUserUsername(req.user!.id, {
          newUsername: body?.newUsername ?? '',
          password: body?.password ?? '',
        });

        if (!result.unchanged) {
          const onlineSet = getOnlineUserSet();
          // Sync all active sessions/devices of this user
          sendToUser(req.user!.id, {
            type: 'account:updated',
            user: result.user,
            settings: result.settings,
            isDarkMode: result.isDarkMode,
          });

          // Sync contact cards for users who saved this phone number
          const ownerIds = listContactOwnerIdsForPhone(phoneDigitsOnly(result.user.phone));
          for (const ownerId of ownerIds) {
            sendToUser(ownerId, {
              type: 'contacts:updated',
              contacts: listContacts(ownerId, '', onlineSet),
            });
          }

          // Sync shared conversations for active peers
          const peerIds = listConversationPeerIdsForUser(req.user!.id);
          for (const peerId of peerIds) {
            const peerConvs = listConversationsForUser(peerId, onlineSet);
            for (const c of peerConvs) {
              if (c.participantIds.includes(req.user!.id)) {
                sendToUser(peerId, { type: 'conversation:updated', conversation: c });
              }
            }
          }
        }

        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // API Error handler
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({ error: message });
  });

  // Vite dev middleware or production static assets
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Usman Messenger server (HTTP + WebSocket) running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Usman Messenger server:', err);
  process.exit(1);
});
