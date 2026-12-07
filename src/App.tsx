import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AuthView } from './components/AuthView';
import { BrandLogo } from './components/BrandLogo';
import { CallsView } from './components/CallsView';
import { ChatListPane } from './components/ChatListPane';
import { ChatThreadPane } from './components/ChatThreadPane';
import { CommunitiesView } from './components/CommunitiesView';
import { MaterialIcon } from './components/MaterialIcon';
import {
  CallOverlayModal,
  CameraComposerModal,
  E2eeModal,
  NewChatModal,
  QrConnectModal,
  StoryViewerModal,
} from './components/Overlays';
import { SettingsView } from './components/SettingsView';
import { UpdatesView } from './components/UpdatesView';
import {
  INITIAL_CHANNELS,
  INITIAL_COMMUNITIES,
  INITIAL_USER_SETTINGS,
} from './data/initialData';
import {
  ActiveCallState,
  CallEntry,
  ChannelItem,
  ChatConversation,
  ChatFilter,
  ChatMessage,
  CommunityItem,
  MessageAttachment,
  MessageKind,
  NavDestination,
  RegisteredUserSummary,
  SavedContact,
  StatusUpdate,
  UserAccount,
  UserSettings,
} from './types';
import { api, AuthResponse, getAuthToken, setAuthToken } from './utils/api';
import { getInitials } from './utils/messagingStore';

function formatCurrentTime(): string {
  return new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export default function App() {
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [restoringSession, setRestoringSession] = useState(true);
  const [activeNav, setActiveNav] = useState<NavDestination>('chats');
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [contacts, setContacts] = useState<SavedContact[]>([]);
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<ChatFilter>('all');
  const [showArchived, setShowArchived] = useState(false);

  const [updates, setUpdates] = useState<StatusUpdate[]>([]);
  const [myStatusCount, setMyStatusCount] = useState(0);
  const [channels, setChannels] = useState<ChannelItem[]>(INITIAL_CHANNELS);
  const [communities, setCommunities] = useState<CommunityItem[]>(INITIAL_COMMUNITIES);
  const [calls, setCalls] = useState<CallEntry[]>([]);
  const [settings, setSettings] = useState<UserSettings>(INITIAL_USER_SETTINGS);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(false);

  // Modal & Overlay states
  const [newChatModalState, setNewChatModalState] = useState<{
    open: boolean;
    initialTab: 'contacts' | 'save-contact' | 'new-group';
    prefill: { name?: string; phone?: string; username?: string } | null;
  }>({ open: false, initialTab: 'contacts', prefill: null });
  const [qrOpen, setQrOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [e2eeModalChat, setE2eeModalChat] = useState<{
    open: boolean;
    chat: ChatConversation | null;
  }>({ open: false, chat: null });
  const [activeStory, setActiveStory] = useState<StatusUpdate | null>(null);

  // WebRTC & Call states
  const [activeCall, setActiveCall] = useState<ActiveCallState | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [callMuted, setCallMuted] = useState(false);
  const [callVideoOn, setCallVideoOn] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [initialInviteCode] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('invite');
  });

  // Refs for WebSocket & WebRTC callbacks without stale closures
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const activeCallRef = useRef<ActiveCallState | null>(null);
  const selectedChatIdRef = useRef<string | null>(null);
  const activeNavRef = useRef<NavDestination>('chats');

  useEffect(() => {
    activeCallRef.current = activeCall;
  }, [activeCall]);

  useEffect(() => {
    selectedChatIdRef.current = selectedChatId;
  }, [selectedChatId]);

  useEffect(() => {
    activeNavRef.current = activeNav;
  }, [activeNav]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDarkMode);
  }, [isDarkMode]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => setToastMessage(null), 3200);
  }, []);

  const replaceConversationInState = useCallback((updated: ChatConversation) => {
    setConversations((prev) => {
      const exists = prev.some((c) => c.id === updated.id);
      if (exists) {
        return prev.map((c) => (c.id === updated.id ? updated : c));
      }
      return [updated, ...prev];
    });
  }, []);

  const teardownCallMedia = useCallback(() => {
    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.oniceconnectionstatechange = null;
        pcRef.current.close();
      } catch {
        // ignore close errors
      }
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      localStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    pendingIceRef.current = [];
    setLocalStream(null);
    setRemoteStream(null);
    setCallMuted(false);
    setCallVideoOn(false);
  }, []);

  const acquireCallMedia = useCallback(async (callType: 'audio' | 'video'): Promise<{
    stream: MediaStream | null;
    warning?: string;
  }> => {
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: callType === 'video',
        });
        return { stream };
      } catch {
        // Fallback to audio-only or silent stream if camera/mic hardware is absent or denied
        if (callType === 'video') {
          try {
            const audioOnly = await navigator.mediaDevices.getUserMedia({
              audio: true,
              video: false,
            });
            return {
              stream: audioOnly,
              warning: 'Camera unavailable — connected with audio.',
            };
          } catch {
            // Fall through to silent AudioContext fallback
          }
        }
      }
    }

    try {
      const AudioContextCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioContextCtor) {
        const ctx = new AudioContextCtor();
        audioCtxRef.current = ctx;
        const dest = ctx.createMediaStreamDestination();
        return {
          stream: dest.stream,
          warning: 'Microphone/camera unavailable on this device — signaling active.',
        };
      }
    } catch {
      // ignore
    }

    return {
      stream: null,
      warning: 'Microphone/camera unavailable — receive-only WebRTC mode.',
    };
  }, []);

  const createPeerConnection = useCallback(
    async (
      callId: string,
      callType: 'audio' | 'video'
    ): Promise<RTCPeerConnection> => {
      teardownCallMedia();

      const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
      });
      pcRef.current = pc;

      const { stream, warning } = await acquireCallMedia(callType);
      if (warning) {
        setActiveCall((prev) =>
          prev && prev.callId === callId ? { ...prev, mediaWarning: warning } : prev
        );
      }

      if (stream && stream.getTracks().length > 0) {
        localStreamRef.current = stream;
        setLocalStream(stream);
        setCallVideoOn(stream.getVideoTracks().length > 0);
        for (const track of stream.getTracks()) {
          pc.addTrack(track, stream);
        }
      } else {
        pc.addTransceiver('audio', { direction: 'recvonly' });
        if (callType === 'video') {
          pc.addTransceiver('video', { direction: 'recvonly' });
        }
      }

      const incomingRemote = new MediaStream();
      setRemoteStream(incomingRemote);

      pc.ontrack = (event) => {
        if (event.streams && event.streams[0]) {
          setRemoteStream(event.streams[0]);
        } else {
          incomingRemote.addTrack(event.track);
          setRemoteStream(new MediaStream(incomingRemote.getTracks()));
        }
      };

      pc.onicecandidate = (event) => {
        if (event.candidate && wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              type: 'webrtc:ice',
              callId,
              candidate: event.candidate.toJSON(),
            })
          );
        }
      };

      const handleStateCheck = () => {
        const state = pc.connectionState;
        const iceState = pc.iceConnectionState;
        if (state === 'connected' || iceState === 'connected' || iceState === 'completed') {
          setActiveCall((prev) =>
            prev && prev.callId === callId && prev.status !== 'connected'
              ? { ...prev, status: 'connected' }
              : prev
          );
        } else if (state === 'failed' || state === 'closed') {
          setActiveCall((prev) => {
            if (prev && prev.callId === callId && wsRef.current?.readyState === WebSocket.OPEN) {
              wsRef.current.send(JSON.stringify({ type: 'call:end', callId }));
            }
            return prev;
          });
        }
      };

      pc.onconnectionstatechange = handleStateCheck;
      pc.oniceconnectionstatechange = handleStateCheck;

      return pc;
    },
    [acquireCallMedia, teardownCallMedia]
  );

  const flushPendingIce = useCallback(async (pc: RTCPeerConnection) => {
    const queued = [...pendingIceRef.current];
    pendingIceRef.current = [];
    for (const cand of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // ignore stale candidate
      }
    }
  }, []);

  const hydrateFromServer = useCallback(async () => {
    const data = await api.bootstrap();
    setCurrentUser(data.user);
    setContacts(data.contacts);
    setConversations(data.conversations);
    setCalls(data.calls);
    setSettings(data.settings);
    setIsDarkMode(data.isDarkMode);
  }, []);

  // Restore server-verified session on browser refresh without relying on localStorage/sessionStorage
  useEffect(() => {
    let cancelled = false;
    api
      .getSession()
      .then(async (session) => {
        if (cancelled) return;
        setAuthToken(session.token);
        setCurrentUser(session.user);
        setSettings(session.settings);
        setIsDarkMode(session.isDarkMode);
        try {
          await hydrateFromServer();
        } catch {
          // Will sync again once WebSocket authenticates
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAuthToken(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setRestoringSession(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [hydrateFromServer]);

  // Connect & maintain authenticated WebSocket session whenever user is signed in
  useEffect(() => {
    if (!currentUser) return;
    const token = getAuthToken();
    if (!token) return;

    let unmounted = false;

    const connectSocket = () => {
      if (unmounted) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'auth', token }));
      };

      ws.onmessage = async (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        const type = String(msg.type ?? '');

        if (type === 'auth:ok') {
          hydrateFromServer().catch(() => {});
          return;
        }

        if (type === 'message:new') {
          const conv = msg.conversation as ChatConversation | undefined;
          const convId = String(msg.conversationId ?? '');
          const messageId = String(msg.messageId ?? '');

          // Immediately acknowledge receipt on WebSocket -> marks Delivered on server (NOT Read!)
          if (messageId && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'message:ack', messageId }));
          }

          if (conv) {
            replaceConversationInState(conv);
          }

          // ONLY mark read if user currently has THIS exact conversation open & tab visible
          const isActivelyViewingThisChat =
            activeNavRef.current === 'chats' &&
            selectedChatIdRef.current === convId &&
            document.visibilityState === 'visible';

          if (isActivelyViewingThisChat && convId) {
            api
              .markConversationRead(convId)
              .then(({ conversation: readConv }) => {
                replaceConversationInState(readConv);
              })
              .catch(() => {});
          }
          return;
        }

        if (type === 'conversation:updated') {
          const conv = msg.conversation as ChatConversation | undefined;
          if (conv) {
            replaceConversationInState(conv);
          }
          return;
        }

        if (type === 'contacts:updated') {
          const updatedContacts = msg.contacts as SavedContact[] | undefined;
          if (updatedContacts) {
            setContacts(updatedContacts);
          }
          return;
        }

        if (type === 'user:presence') {
          const uid = String(msg.userId ?? '');
          const isOnline = Boolean(msg.isOnline);
          const lastSeen = typeof msg.lastSeen === 'string' ? msg.lastSeen : undefined;
          setConversations((prev) =>
            prev.map((c) =>
              c.peerUserId === uid ? { ...c, isOnline, lastSeen } : c
            )
          );
          setContacts((prev) =>
            prev.map((ct) =>
              ct.registeredUserId === uid ? { ...ct, isOnline } : ct
            )
          );
          return;
        }

        if (type === 'calls:updated') {
          const updatedCalls = msg.calls as CallEntry[] | undefined;
          if (updatedCalls) {
            setCalls(updatedCalls);
          }
          return;
        }

        if (type === 'account:updated') {
          const updatedUser = msg.user as UserAccount | undefined;
          const updatedSettings = msg.settings as UserSettings | undefined;
          if (updatedUser) {
            setCurrentUser(updatedUser);
          }
          if (updatedSettings) {
            setSettings(updatedSettings);
          }
          return;
        }

        /* ---------------- WebRTC Call Signaling Events ---------------- */
        if (type === 'call:ringing') {
          const callId = String(msg.callId ?? '');
          const recipientOnline = Boolean(msg.recipientOnline);
          setActiveCall((prev) =>
            prev
              ? {
                  ...prev,
                  callId,
                  status: 'ringing',
                  statusNote: recipientOnline
                    ? 'Ringing...'
                    : 'Calling (recipient offline — waiting for answer)...',
                }
              : prev
          );
          return;
        }

        if (type === 'call:incoming') {
          const callId = String(msg.callId ?? '');
          const caller = msg.caller as RegisteredUserSummary;
          const callType = msg.callType === 'video' ? 'video' : 'audio';
          const conversationId =
            typeof msg.conversationId === 'string' ? msg.conversationId : undefined;

          setActiveCall({
            callId,
            peerUserId: caller.id,
            conversationId,
            contactName: caller.displayName,
            avatarUrl: caller.avatarUrl,
            initials: caller.initials,
            callType,
            direction: 'incoming',
            status: 'ringing',
          });
          return;
        }

        if (type === 'call:accepted') {
          const callId = String(msg.callId ?? '');
          const current = activeCallRef.current;
          if (!current || current.callId !== callId) return;

          setActiveCall((prev) =>
            prev && prev.callId === callId ? { ...prev, status: 'connecting' } : prev
          );

          // Caller initiates WebRTC SDP Offer strictly AFTER recipient accepts
          if (current.direction === 'outgoing') {
            try {
              const pc = await createPeerConnection(callId, current.callType);
              const offer = await pc.createOffer();
              await pc.setLocalDescription(offer);
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(
                  JSON.stringify({
                    type: 'webrtc:offer',
                    callId,
                    sdp: pc.localDescription,
                  })
                );
              }
            } catch (err) {
              showToast(err instanceof Error ? err.message : 'Failed to start WebRTC');
            }
          }
          return;
        }

        if (type === 'webrtc:offer') {
          const callId = String(msg.callId ?? '');
          const sdp = msg.sdp as RTCSessionDescriptionInit;
          const current = activeCallRef.current;
          if (!current || current.callId !== callId) return;

          try {
            const pc =
              pcRef.current ?? (await createPeerConnection(callId, current.callType));
            await pc.setRemoteDescription(new RTCSessionDescription(sdp));
            await flushPendingIce(pc);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: 'webrtc:answer',
                  callId,
                  sdp: pc.localDescription,
                })
              );
            }
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'WebRTC answer error');
          }
          return;
        }

        if (type === 'webrtc:answer') {
          const callId = String(msg.callId ?? '');
          const sdp = msg.sdp as RTCSessionDescriptionInit;
          const current = activeCallRef.current;
          if (!current || current.callId !== callId || !pcRef.current) return;

          try {
            await pcRef.current.setRemoteDescription(new RTCSessionDescription(sdp));
            await flushPendingIce(pcRef.current);
          } catch {
            // ignore
          }
          return;
        }

        if (type === 'webrtc:ice') {
          const callId = String(msg.callId ?? '');
          const candidate = msg.candidate as RTCIceCandidateInit | undefined;
          const current = activeCallRef.current;
          if (!candidate || !current || current.callId !== callId) return;

          if (pcRef.current && pcRef.current.remoteDescription) {
            try {
              await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate));
            } catch {
              // ignore
            }
          } else {
            pendingIceRef.current.push(candidate);
          }
          return;
        }

        if (type === 'call:rejected') {
          const message =
            typeof msg.message === 'string' ? msg.message : 'Call declined.';
          teardownCallMedia();
          setActiveCall(null);
          showToast(message);
          api.listCalls().then((r) => setCalls(r.calls)).catch(() => {});
          return;
        }

        if (type === 'call:missed') {
          const reason = String(msg.reason ?? '');
          teardownCallMedia();
          setActiveCall(null);
          showToast(reason === 'no_answer' ? 'No answer — missed call' : 'Missed call');
          api.listCalls().then((r) => setCalls(r.calls)).catch(() => {});
          return;
        }

        if (type === 'call:ended') {
          const reason = String(msg.reason ?? 'ended');
          teardownCallMedia();
          setActiveCall(null);
          if (reason === 'cancelled') showToast('Call cancelled');
          else if (reason === 'disconnected') showToast('Call disconnected');
          else if (reason === 'declined') showToast('Call declined');
          else showToast('Call ended');
          api.listCalls().then((r) => setCalls(r.calls)).catch(() => {});
          return;
        }

        if (type === 'call:error') {
          const error = typeof msg.error === 'string' ? msg.error : 'Call failed';
          teardownCallMedia();
          setActiveCall(null);
          showToast(error);
        }
      };

      ws.onclose = () => {
        wsRef.current = null;
        if (!unmounted && getAuthToken()) {
          reconnectTimerRef.current = window.setTimeout(connectSocket, 2000);
        }
      };
    };

    connectSocket();

    return () => {
      unmounted = true;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [
    currentUser?.id,
    createPeerConnection,
    flushPendingIce,
    hydrateFromServer,
    replaceConversationInState,
    showToast,
    teardownCallMedia,
  ]);

  const handleAuthenticated = async (auth: AuthResponse) => {
    setAuthToken(auth.token);
    setCurrentUser(auth.user);
    setSettings(auth.settings);
    setIsDarkMode(auth.isDarkMode);
    setRestoringSession(false);
    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    try {
      await hydrateFromServer();
    } catch {
      showToast('Connected — syncing your chats from database...');
    }
  };

  const handleLogout = async () => {
    teardownCallMedia();
    setActiveCall(null);
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    try {
      await api.logout();
    } catch {
      // ignore
    }
    setAuthToken(null);
    setCurrentUser(null);
    setConversations([]);
    setContacts([]);
    setCalls([]);
    setSelectedChatId(null);
    setActiveNav('chats');
  };

  if (restoringSession) {
    return (
      <div className="min-h-screen w-full bg-[#101114] text-white flex flex-col items-center justify-center gap-4 p-6">
        <BrandLogo size="lg" />
        <div className="text-center space-y-1">
          <p className="font-headline text-title-lg text-white">Usman Messenger</p>
          <p className="font-body text-body-sm text-[#C6A66B]">
            Restoring your secure account...
          </p>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <AuthView
        initialInviteCode={initialInviteCode}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const totalUnreadCount = conversations
    .filter((c) => !c.isArchived)
    .reduce((sum, c) => sum + c.unreadCount, 0);

  const hasUnviewedUpdates = updates.some((u) => !u.viewed);

  const selectedChat = conversations.find((c) => c.id === selectedChatId) ?? null;

  // ONLY when the user manually opens a specific conversation does it mark unread messages as read
  const handleSelectChat = (chatId: string) => {
    setSelectedChatId(chatId);
    const target = conversations.find((c) => c.id === chatId);
    const hasUnread =
      Boolean(target && target.unreadCount > 0) ||
      Boolean(target?.messages.some((m) => !m.isMe && !m.readLocally));

    if (hasUnread) {
      api
        .markConversationRead(chatId)
        .then(({ conversation }) => {
          replaceConversationInState(conversation);
        })
        .catch((err) => {
          showToast(err instanceof Error ? err.message : 'Could not update read status');
        });
    }
  };

  const handleSendMessage = (
    chatId: string,
    payload: {
      kind: MessageKind;
      text: string;
      attachment?: MessageAttachment;
      replyTo?: ChatMessage['replyTo'];
    }
  ) => {
    api
      .sendMessage(chatId, payload)
      .then(({ conversation }) => {
        // Starts genuinely in 'sent' state until recipient's socket/session acknowledges delivery
        replaceConversationInState(conversation);
      })
      .catch((err) => {
        showToast(err instanceof Error ? err.message : 'Failed to send message');
      });
  };

  const handleReactMessage = (_chatId: string, messageId: string, emoji: string) => {
    api
      .toggleReaction(messageId, emoji)
      .then(({ conversation }) => replaceConversationInState(conversation))
      .catch(() => {});
  };

  const handleToggleStarMessage = (_chatId: string, messageId: string) => {
    api
      .toggleStar(messageId)
      .then(({ conversation }) => replaceConversationInState(conversation))
      .catch(() => {});
  };

  const handleTogglePin = (chatId: string) => {
    const current = conversations.find((c) => c.id === chatId);
    if (!current) return;
    api
      .updateConversationFlags(chatId, { isPinned: !current.isPinned })
      .then(({ conversation }) => replaceConversationInState(conversation))
      .catch(() => {});
  };

  const handleToggleMute = (chatId: string) => {
    const current = conversations.find((c) => c.id === chatId);
    if (!current) return;
    api
      .updateConversationFlags(chatId, { isMuted: !current.isMuted })
      .then(({ conversation }) => replaceConversationInState(conversation))
      .catch(() => {});
  };

  const handleToggleFavorite = (chatId: string) => {
    const current = conversations.find((c) => c.id === chatId);
    if (!current) return;
    api
      .updateConversationFlags(chatId, { isFavorite: !current.isFavorite })
      .then(({ conversation }) => replaceConversationInState(conversation))
      .catch(() => {});
  };

  const handleToggleArchive = (chatId: string) => {
    const current = conversations.find((c) => c.id === chatId);
    if (!current) return;
    api
      .updateConversationFlags(chatId, { isArchived: !current.isArchived })
      .then(({ conversation }) => {
        replaceConversationInState(conversation);
        if (selectedChatId === chatId) {
          setSelectedChatId(null);
        }
      })
      .catch(() => {});
  };

  const handleMarkAllRead = () => {
    api
      .markAllRead()
      .then(({ conversations: updatedList }) => setConversations(updatedList))
      .catch(() => {});
  };

  const handleMarkChatRead = (chatId: string) => {
    api
      .markConversationRead(chatId)
      .then(({ conversation }) => replaceConversationInState(conversation))
      .catch(() => {});
  };

  const handleMarkChatUnread = (chatId: string) => {
    api
      .markConversationUnread(chatId)
      .then(({ conversation }) => {
        replaceConversationInState(conversation);
        if (selectedChatId === chatId) {
          setSelectedChatId(null);
        }
      })
      .catch(() => {});
  };

  // Saving or updating a contact persists to SQLite and NEVER opens the chat or marks messages Read/Seen
  const handleSaveContact = async (input: {
    id?: string;
    name: string;
    phone: string;
    username?: string;
  }): Promise<SavedContact> => {
    const res = input.id
      ? await api.updateContact(input.id, {
          name: input.name,
          phone: input.phone,
          username: input.username,
        })
      : await api.createContact({
          name: input.name,
          phone: input.phone,
          username: input.username,
        });

    setContacts((prev) => {
      const exists = prev.some((c) => c.id === res.contact.id);
      return exists
        ? prev.map((c) => (c.id === res.contact.id ? res.contact : c))
        : [res.contact, ...prev];
    });
    setConversations(res.conversations);
    showToast(`Saved ${res.contact.name} (${res.contact.phone})`);
    return res.contact;
  };

  const handleDeleteContact = async (contactId: string): Promise<void> => {
    const res = await api.deleteContact(contactId);
    setContacts((prev) => prev.filter((c) => c.id !== contactId));
    setConversations(res.conversations);
    showToast('Contact deleted');
  };

  const handleInviteContact = async (
    contactId: string
  ): Promise<{ inviteCode: string; contact: SavedContact }> => {
    const res = await api.createInvite(contactId);
    setContacts((prev) =>
      prev.map((c) => (c.id === res.contact.id ? res.contact : c))
    );
    showToast(`Invite link copied for ${res.contact.name}`);
    return res;
  };

  const handleOpenDirectChat = async (input: {
    contactId?: string;
    recipientUserId?: string;
  }): Promise<void> => {
    const { conversation } = await api.openDirectConversation(input);
    replaceConversationInState(conversation);
    setActiveNav('chats');
    setShowArchived(false);
    handleSelectChat(conversation.id);
  };

  const handleCreateGroup = async (input: {
    name: string;
    username?: string;
    memberIds: string[];
  }): Promise<void> => {
    const { conversation } = await api.createGroupConversation(input);
    replaceConversationInState(conversation);
    setActiveNav('chats');
    setShowArchived(false);
    handleSelectChat(conversation.id);
  };

  /* ---------------- WebRTC Call Controls ---------------- */
  const handleInitiateCall = (params: {
    peerUserId: string;
    conversationId?: string;
    contactName: string;
    avatarUrl?: string;
    initials: string;
    callType: 'audio' | 'video';
  }) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      showToast('Signaling server connecting — please retry in a moment.');
      return;
    }

    setActiveCall({
      peerUserId: params.peerUserId,
      conversationId: params.conversationId,
      contactName: params.contactName,
      avatarUrl: params.avatarUrl,
      initials: params.initials,
      callType: params.callType,
      direction: 'outgoing',
      status: 'ringing',
      statusNote: 'Ringing...',
    });

    wsRef.current.send(
      JSON.stringify({
        type: 'call:initiate',
        targetUserId: params.peerUserId,
        conversationId: params.conversationId,
        callType: params.callType,
      })
    );
  };

  const handleAcceptIncomingCall = async () => {
    const current = activeCallRef.current;
    if (!current || !current.callId || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      return;
    }
    setActiveCall((prev) =>
      prev ? { ...prev, status: 'connecting' } : prev
    );
    try {
      await createPeerConnection(current.callId, current.callType);
    } catch {
      // handled gracefully inside createPeerConnection
    }
    wsRef.current.send(
      JSON.stringify({
        type: 'call:accept',
        callId: current.callId,
      })
    );
  };

  const handleRejectIncomingCall = () => {
    const current = activeCallRef.current;
    if (current?.callId && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'call:reject',
          callId: current.callId,
        })
      );
    }
    teardownCallMedia();
    setActiveCall(null);
  };

  const handleEndOrCancelCall = () => {
    const current = activeCallRef.current;
    if (current?.callId && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: current.status === 'ringing' && current.direction === 'outgoing'
            ? 'call:cancel'
            : 'call:end',
          callId: current.callId,
        })
      );
    }
    teardownCallMedia();
    setActiveCall(null);
  };

  const handleToggleCallMute = () => {
    if (localStreamRef.current) {
      const next = !callMuted;
      localStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = !next;
      });
      setCallMuted(next);
    } else {
      setCallMuted((m) => !m);
    }
  };

  const handleToggleCallVideo = () => {
    if (localStreamRef.current) {
      const next = !callVideoOn;
      localStreamRef.current.getVideoTracks().forEach((t) => {
        t.enabled = next;
      });
      setCallVideoOn(next);
    } else {
      setCallVideoOn((v) => !v);
    }
  };

  const handleViewStatus = (update: StatusUpdate) => {
    setActiveStory(update);
    setUpdates((prev) =>
      prev.map((u) => (u.id === update.id ? { ...u, viewed: true } : u))
    );
  };

  const handleAddStatus = (
    caption: string,
    variant: 'sunset' | 'campus' | 'coffee' | 'note' = 'note'
  ) => {
    setMyStatusCount((c) => c + 1);
    const time = formatCurrentTime();
    const initials = getInitials(settings.displayName);

    const newStatus: StatusUpdate = {
      id: `st-me-${Date.now()}`,
      authorId: currentUser.id,
      authorName: `${settings.displayName} (You)`,
      username: settings.username,
      initials,
      timestamp: 'Just now',
      viewed: false,
      slides: [
        {
          id: `slide-${Date.now()}`,
          caption,
          backgroundGradient: 'bg-[#101114]',
          visualVariant: variant,
          timestamp: time,
        },
      ],
    };
    setUpdates((prev) => [newStatus, ...prev]);
  };

  const handleToggleDarkMode = () => {
    const nextDark = !isDarkMode;
    setIsDarkMode(nextDark);
    api.updateSettings({ isDarkMode: nextDark }).catch(() => {});
  };

  const handleUpdateSettings = (patch: Partial<UserSettings>) => {
    const safePatch = { ...patch };
    delete safePatch.username;
    setSettings((prev) => ({ ...prev, ...safePatch }));
    api
      .updateSettings(safePatch)
      .then((res) => {
        setCurrentUser(res.user);
        setSettings(res.settings);
      })
      .catch((err) => {
        showToast(err instanceof Error ? err.message : 'Failed to save settings');
        hydrateFromServer().catch(() => {});
      });
  };

  const handleChangeUsername = async (input: {
    newUsername: string;
    password: string;
  }): Promise<void> => {
    const res = await api.changeUsername(input);
    setCurrentUser(res.user);
    setSettings(res.settings);
    setIsDarkMode(res.isDarkMode);
    try {
      await hydrateFromServer();
    } catch {
      // ignore hydration failure after successful commit
    }
    showToast(
      res.unchanged
        ? `${res.user.username} is already registered to your account.`
        : `Username permanently updated to ${res.user.username}`
    );
  };

  const navItems: {
    id: NavDestination;
    label: string;
    icon: string;
    badge?: number;
    dot?: boolean;
  }[] = [
    {
      id: 'chats',
      label: 'Chats',
      icon: 'chat_bubble',
      badge: totalUnreadCount > 0 ? totalUnreadCount : undefined,
    },
    {
      id: 'updates',
      label: 'Updates',
      icon: 'donut_large',
      dot: hasUnviewedUpdates,
    },
    {
      id: 'communities',
      label: 'Communities',
      icon: 'groups',
    },
    {
      id: 'calls',
      label: 'Calls',
      icon: 'call',
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: 'settings',
    },
  ];

  const hideMobileNav = activeNav === 'chats' && Boolean(selectedChat);

  return (
    <div className="h-screen w-full bg-[#101114] text-white flex overflow-hidden">
      {/* Desktop Left Navigation Rail */}
      <aside
        aria-label="Primary navigation"
        className="hidden md:flex flex-col items-center justify-between w-20 py-4 bg-[#101114] border-r border-white/15 shrink-0 text-white"
      >
        <div className="flex flex-col items-center gap-6 w-full">
          <button
            type="button"
            onClick={() => {
              setActiveNav('chats');
              setShowArchived(false);
            }}
            aria-label="Usman Messenger Home"
            title={`Usman Messenger · ${currentUser.displayName} (${currentUser.username})`}
            className="rounded-xl flex items-center justify-center hover:opacity-90 transition-opacity focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C6A66B]"
          >
            <BrandLogo size="md" />
          </button>

          <nav className="flex flex-col items-center gap-2 w-full px-1.5">
            {navItems.map((item) => {
              const isActive = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveNav(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`w-full flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl transition-colors duration-150 ${
                    isActive
                      ? 'text-white'
                      : 'text-white/70 hover:text-white'
                  }`}
                >
                  <span
                    className={`relative inline-flex items-center justify-center px-3.5 py-1.5 rounded-xl border transition-all duration-150 ${
                      isActive
                        ? 'bg-[#C6A66B] text-[#101114] border-[#C6A66B] shadow-xs'
                        : 'border-transparent hover:bg-white/[0.06]'
                    }`}
                  >
                    <MaterialIcon name={item.icon} filled={isActive} className="text-headline-md" />
                    {item.badge !== undefined && (
                      <span
                        className={`absolute -top-1 right-0 inline-flex items-center justify-center min-w-5 h-5 px-1 rounded-full font-label text-label-sm tabular-nums ${
                          isActive
                            ? 'bg-white text-[#101114]'
                            : 'bg-[#C6A66B] text-[#101114]'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                    {item.dot && (
                      <span className="absolute top-1.5 right-2.5 w-2 h-2 rounded-full bg-[#C6A66B]" />
                    )}
                  </span>
                  <span
                    className={`font-label text-label-sm truncate max-w-full whitespace-nowrap ${
                      isActive ? 'text-[#C6A66B] font-semibold' : 'text-white/75'
                    }`}
                  >
                    {item.label}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        <button
          type="button"
          onClick={handleToggleDarkMode}
          aria-label={isDarkMode ? 'Switch to Classic Black contrast' : 'Switch to White bubble contrast'}
          className="w-11 h-11 rounded-xl border border-transparent hover:border-[#C6A66B]/50 flex items-center justify-center text-white/75 hover:text-white hover:bg-white/[0.06] transition-colors"
        >
          <MaterialIcon
            name={isDarkMode ? 'contrast' : 'tonality'}
            className="text-headline-md"
          />
        </button>
      </aside>

      {/* Main Content Workspace */}
      <div className="flex-1 flex min-w-0 h-full relative">
        {activeNav === 'chats' && (
          <>
            {/* Conversation List Column */}
            <div
              className={`${
                selectedChat ? 'hidden md:block' : 'block'
              } w-full md:w-[390px] lg:w-[420px] md:border-r md:border-white/15 h-full shrink-0`}
            >
              <ChatListPane
                conversations={conversations}
                selectedChatId={selectedChatId}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                activeFilter={activeFilter}
                onFilterChange={setActiveFilter}
                showArchived={showArchived}
                onToggleArchived={setShowArchived}
                onSelectChat={handleSelectChat}
                onOpenNewChat={() =>
                  setNewChatModalState({
                    open: true,
                    initialTab: 'contacts',
                    prefill: null,
                  })
                }
                onOpenSaveContact={(prefill) =>
                  setNewChatModalState({
                    open: true,
                    initialTab: 'save-contact',
                    prefill: prefill ?? null,
                  })
                }
                onOpenQr={() => setQrOpen(true)}
                onOpenCamera={() => setCameraOpen(true)}
                onOpenE2ee={() => setE2eeModalChat({ open: true, chat: null })}
                onMarkAllRead={handleMarkAllRead}
                onToggleDarkMode={handleToggleDarkMode}
                isDarkMode={isDarkMode}
                onTogglePin={handleTogglePin}
                onToggleMute={handleToggleMute}
                onToggleFavorite={handleToggleFavorite}
                onToggleArchive={handleToggleArchive}
                onMarkChatUnread={handleMarkChatUnread}
                onMarkChatRead={handleMarkChatRead}
                onOpenSettings={() => setActiveNav('settings')}
              />
            </div>

            {/* Active Chat Thread Pane */}
            <div
              className={`${
                selectedChat ? 'flex' : 'hidden md:flex'
              } flex-1 min-w-0 h-full`}
            >
              <ChatThreadPane
                chat={selectedChat}
                onBack={() => setSelectedChatId(null)}
                onSendMessage={handleSendMessage}
                onReactMessage={handleReactMessage}
                onToggleStarMessage={handleToggleStarMessage}
                onStartCall={(chat, callType) => {
                  if (!chat.peerUserId) {
                    showToast('Calls are available for direct 1:1 chats.');
                    return;
                  }
                  handleInitiateCall({
                    peerUserId: chat.peerUserId,
                    conversationId: chat.id,
                    contactName: chat.name,
                    avatarUrl: chat.avatarUrl,
                    initials: chat.initials,
                    callType,
                  });
                }}
                onOpenE2ee={(chat) => setE2eeModalChat({ open: true, chat })}
                onTogglePin={handleTogglePin}
                onToggleMute={handleToggleMute}
                onToggleFavorite={handleToggleFavorite}
                onToggleArchive={handleToggleArchive}
                onOpenNewChat={() =>
                  setNewChatModalState({
                    open: true,
                    initialTab: 'contacts',
                    prefill: null,
                  })
                }
                onOpenSaveContact={(prefill) =>
                  setNewChatModalState({
                    open: true,
                    initialTab: 'save-contact',
                    prefill: prefill ?? null,
                  })
                }
                onOpenQr={() => setQrOpen(true)}
              />
            </div>
          </>
        )}

        {activeNav === 'updates' && (
          <UpdatesView
            currentUserName={currentUser.displayName}
            currentUserInitials={currentUser.initials}
            updates={updates}
            myStatusCount={myStatusCount}
            channels={channels}
            onViewStatus={handleViewStatus}
            onAddStatus={(caption) => handleAddStatus(caption, 'note')}
            onToggleFollowChannel={(channelId) =>
              setChannels((prev) =>
                prev.map((ch) =>
                  ch.id === channelId ? { ...ch, followed: !ch.followed } : ch
                )
              )
            }
            onOpenCamera={() => setCameraOpen(true)}
          />
        )}

        {activeNav === 'communities' && (
          <CommunitiesView
            communities={communities}
            onOpenLinkedChat={(chatId) => {
              setActiveNav('chats');
              setShowArchived(false);
              handleSelectChat(chatId);
            }}
            onCreateCommunity={(name, description) => {
              const initials = getInitials(name);
              setCommunities((prev) => [
                {
                  id: `comm-${Date.now()}`,
                  name,
                  description,
                  memberCount: 1,
                  initials: initials || 'CM',
                  groups: [
                    {
                      id: `cg-${Date.now()}`,
                      name: 'Announcements',
                      lastMessage: 'Community created. Invite members with your link.',
                      timestamp: 'Just now',
                      unreadCount: 0,
                      isAnnouncement: true,
                    },
                  ],
                },
                ...prev,
              ]);
            }}
          />
        )}

        {activeNav === 'calls' && (
          <CallsView
            calls={calls}
            onStartCall={(entry) =>
              handleInitiateCall({
                peerUserId: entry.peerUserId,
                conversationId: entry.conversationId,
                contactName: entry.contactName,
                avatarUrl: entry.avatarUrl,
                initials: entry.initials,
                callType: entry.callType,
              })
            }
            onClearCalls={() => {
              api
                .clearCalls()
                .then(({ calls: cleared }) => setCalls(cleared))
                .catch(() => {});
            }}
          />
        )}

        {activeNav === 'settings' && (
          <SettingsView
            userId={currentUser.id}
            settings={settings}
            isDarkMode={isDarkMode}
            onToggleDarkMode={handleToggleDarkMode}
            onUpdateSettings={handleUpdateSettings}
            onChangeUsername={handleChangeUsername}
            onOpenQr={() => setQrOpen(true)}
            onOpenE2ee={() => setE2eeModalChat({ open: true, chat: null })}
            onLogout={handleLogout}
          />
        )}
      </div>

      {/* Mobile Bottom Navigation Bar */}
      {!hideMobileNav && (
        <nav
          aria-label="Primary navigation"
          className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-[#101114] border-t border-white/15 px-2 py-1 text-white"
        >
          <ul className="grid grid-cols-5 items-center">
            {navItems.map((item) => {
              const isActive = activeNav === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => setActiveNav(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full min-h-[44px] flex flex-col items-center justify-center gap-0.5 py-1 min-w-0 transition-colors duration-150 ${
                      isActive
                        ? 'text-white'
                        : 'text-white/70 hover:text-white'
                    }`}
                  >
                    <span
                      className={`relative inline-flex items-center justify-center px-3.5 py-1 rounded-xl border transition-colors ${
                        isActive
                          ? 'bg-[#C6A66B] text-[#101114] border-[#C6A66B]'
                          : 'border-transparent'
                      }`}
                    >
                      <MaterialIcon
                        name={item.icon}
                        filled={isActive}
                        className="text-headline-md"
                      />
                      {item.badge !== undefined && (
                        <span
                          aria-label={`${item.badge} unread`}
                          className={`absolute -top-0.5 right-1 inline-flex items-center justify-center min-w-5 h-5 px-1 rounded-full border font-label text-label-sm tabular-nums ${
                            isActive
                              ? 'bg-white text-[#101114] border-[#101114]/20'
                              : 'bg-[#C6A66B] text-[#101114] border-[#101114]'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                      {item.dot && (
                        <span
                          aria-label="New updates"
                          className="absolute top-1 right-3 w-2 h-2 rounded-full bg-[#C6A66B]"
                        />
                      )}
                    </span>
                    <span
                      className={`font-label text-label-sm min-w-0 max-w-full truncate whitespace-nowrap ${
                        isActive ? 'text-[#C6A66B] font-semibold' : 'text-white/75'
                      }`}
                    >
                      {item.label}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
      )}

      {/* Interactive Modals & Overlays */}
      <NewChatModal
        open={newChatModalState.open}
        initialTab={newChatModalState.initialTab}
        prefillContact={newChatModalState.prefill}
        conversations={conversations}
        contacts={contacts}
        onClose={() =>
          setNewChatModalState({ open: false, initialTab: 'contacts', prefill: null })
        }
        onSelectExisting={(chatId) => {
          setActiveNav('chats');
          setShowArchived(false);
          handleSelectChat(chatId);
        }}
        onSaveContact={handleSaveContact}
        onDeleteContact={handleDeleteContact}
        onInviteContact={handleInviteContact}
        onOpenDirectChat={handleOpenDirectChat}
        onCreateGroup={handleCreateGroup}
      />

      <QrConnectModal
        open={qrOpen}
        user={currentUser}
        settings={settings}
        onClose={() => setQrOpen(false)}
        onSaveScannedContact={async (contactInput) => {
          try {
            await handleSaveContact(contactInput);
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Contact already saved');
          }
        }}
      />

      <CameraComposerModal
        open={cameraOpen}
        conversations={conversations}
        onClose={() => setCameraOpen(false)}
        onSendPhotoToChat={(chatId, attachment) => {
          setActiveNav('chats');
          setShowArchived(false);
          handleSelectChat(chatId);
          handleSendMessage(chatId, {
            kind: 'photo',
            text: attachment.fileName || 'Photo.jpg',
            attachment,
          });
        }}
        onPostPhotoStatus={(caption, variant) => {
          handleAddStatus(caption, variant);
          setActiveNav('updates');
        }}
      />

      <E2eeModal
        open={e2eeModalChat.open}
        chat={e2eeModalChat.chat}
        safetyNumberFallback={currentUser.safetyNumber}
        onClose={() => setE2eeModalChat({ open: false, chat: null })}
      />

      <StoryViewerModal
        update={activeStory}
        onClose={() => setActiveStory(null)}
        onReplyToAuthor={(authorId, replyText) => {
          const targetChat = conversations.find((c) => c.peerUserId === authorId);
          if (targetChat) {
            setActiveNav('chats');
            handleSelectChat(targetChat.id);
            handleSendMessage(targetChat.id, {
              kind: 'text',
              text: replyText,
              replyTo: {
                id: 'status-reply',
                senderName: `${targetChat.name}'s Status`,
                snippet: activeStory?.slides[0]?.caption ?? 'Status update',
              },
            });
          }
        }}
      />

      <CallOverlayModal
        call={activeCall}
        localStream={localStream}
        remoteStream={remoteStream}
        muted={callMuted}
        videoOn={callVideoOn}
        onToggleMute={handleToggleCallMute}
        onToggleVideo={handleToggleCallVideo}
        onAcceptCall={handleAcceptIncomingCall}
        onRejectCall={handleRejectIncomingCall}
        onEndCall={handleEndOrCancelCall}
      />

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-[#101114] border border-[#C6A66B]/60 text-white font-body text-body-sm shadow-xl animate-surface-in"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
