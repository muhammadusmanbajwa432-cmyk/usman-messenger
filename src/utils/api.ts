import type {
  CallEntry,
  ChatConversation,
  ChatMessage,
  MessageAttachment,
  MessageKind,
  RegisteredUserSummary,
  SavedContact,
  UserAccount,
  UserSettings,
} from '../types';

// Auth bearer token held strictly in JS memory (never localStorage/sessionStorage)
let memoryAuthToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'UsmanMessenger',
    ...((options?.headers as Record<string, string>) ?? {}),
  };

  if (memoryAuthToken) {
    headers.Authorization = `Bearer ${memoryAuthToken}`;
  }

  const res = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers,
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export interface AuthResponse {
  user: UserAccount;
  token: string;
  settings: UserSettings;
  isDarkMode: boolean;
}

export interface UsernameAvailabilityResponse {
  valid: boolean;
  available: boolean;
  normalized: string;
  isCurrent?: boolean;
  reason?: string;
}

export const api = {
  getSession: () => requestJson<AuthResponse>('/api/auth/session'),

  checkUsernameAvailability: (username: string) =>
    requestJson<UsernameAvailabilityResponse>(
      `/api/usernames/check?username=${encodeURIComponent(username)}`
    ),
  register: (input: {
    displayName: string;
    phone: string;
    username: string;
    password: string;
    about?: string;
    inviteCode?: string;
  }) =>
    requestJson<AuthResponse>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  login: (input: { identifier: string; password: string }) =>
    requestJson<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  logout: () =>
    requestJson<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    }),

  getInvite: (code: string) =>
    requestJson<{ phone: string; inviterName: string; contactName: string }>(
      `/api/invites/${encodeURIComponent(code)}`
    ),

  bootstrap: () =>
    requestJson<{
      user: UserAccount;
      contacts: SavedContact[];
      conversations: ChatConversation[];
      calls: CallEntry[];
      settings: UserSettings;
      isDarkMode: boolean;
    }>('/api/bootstrap'),

  searchUsers: (q = '') =>
    requestJson<{ users: RegisteredUserSummary[] }>(
      `/api/users/search${q ? `?q=${encodeURIComponent(q)}` : ''}`
    ),

  listContacts: (q = '') =>
    requestJson<{ contacts: SavedContact[] }>(
      `/api/contacts${q ? `?q=${encodeURIComponent(q)}` : ''}`
    ),

  createContact: (input: {
    name: string;
    phone: string;
    username?: string;
    about?: string;
  }) =>
    requestJson<{
      contact: SavedContact;
      conversations: ChatConversation[];
    }>('/api/contacts', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  updateContact: (
    contactId: string,
    input: { name: string; phone: string; username?: string; about?: string }
  ) =>
    requestJson<{
      contact: SavedContact;
      conversations: ChatConversation[];
    }>(`/api/contacts/${encodeURIComponent(contactId)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),

  deleteContact: (contactId: string) =>
    requestJson<{ deleted: boolean; conversations: ChatConversation[] }>(
      `/api/contacts/${encodeURIComponent(contactId)}`,
      { method: 'DELETE' }
    ),

  createInvite: (contactId: string) =>
    requestJson<{ inviteCode: string; contact: SavedContact }>(
      `/api/contacts/${encodeURIComponent(contactId)}/invite`,
      { method: 'POST' }
    ),

  openDirectConversation: (input: { recipientUserId?: string; contactId?: string }) =>
    requestJson<{ conversation: ChatConversation }>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({ ...input, isGroup: false }),
    }),

  createGroupConversation: (input: {
    name: string;
    username?: string;
    memberIds: string[];
  }) =>
    requestJson<{ conversation: ChatConversation }>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({ ...input, isGroup: true }),
    }),

  updateConversationFlags: (
    chatId: string,
    patch: Partial<{
      isPinned: boolean;
      isMuted: boolean;
      isFavorite: boolean;
      isArchived: boolean;
    }>
  ) =>
    requestJson<{ conversation: ChatConversation }>(
      `/api/conversations/${encodeURIComponent(chatId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    ),

  markConversationRead: (chatId: string) =>
    requestJson<{ conversation: ChatConversation }>(
      `/api/conversations/${encodeURIComponent(chatId)}/read`,
      { method: 'POST' }
    ),

  markConversationUnread: (chatId: string) =>
    requestJson<{ conversation: ChatConversation }>(
      `/api/conversations/${encodeURIComponent(chatId)}/unread`,
      { method: 'POST' }
    ),

  markAllRead: () =>
    requestJson<{ conversations: ChatConversation[] }>(
      '/api/conversations/mark-all-read',
      { method: 'POST' }
    ),

  sendMessage: (
    chatId: string,
    payload: {
      kind: MessageKind;
      text: string;
      attachment?: MessageAttachment;
      replyTo?: ChatMessage['replyTo'];
    }
  ) =>
    requestJson<{ message: ChatMessage; conversation: ChatConversation }>(
      `/api/conversations/${encodeURIComponent(chatId)}/messages`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  toggleReaction: (messageId: string, emoji: string) =>
    requestJson<{ conversation: ChatConversation }>(
      `/api/messages/${encodeURIComponent(messageId)}/react`,
      {
        method: 'POST',
        body: JSON.stringify({ emoji }),
      }
    ),

  toggleStar: (messageId: string) =>
    requestJson<{ conversation: ChatConversation }>(
      `/api/messages/${encodeURIComponent(messageId)}/star`,
      { method: 'POST' }
    ),

  listCalls: () => requestJson<{ calls: CallEntry[] }>('/api/calls'),

  clearCalls: () =>
    requestJson<{ calls: CallEntry[] }>('/api/calls', {
      method: 'DELETE',
    }),

  updateSettings: (patch: Partial<UserSettings> & { isDarkMode?: boolean }) =>
    requestJson<{ user: UserAccount; settings: UserSettings; isDarkMode: boolean }>(
      '/api/settings',
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    ),

  changeUsername: (input: { newUsername: string; password: string }) =>
    requestJson<{
      user: UserAccount;
      settings: UserSettings;
      isDarkMode: boolean;
      unchanged: boolean;
    }>('/api/account/username', {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
};
