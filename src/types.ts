export type NavDestination = 'chats' | 'updates' | 'communities' | 'calls' | 'settings';

export type ChatFilter = 'all' | 'unread' | 'favorites' | 'groups';

export type MessageStatus = 'sent' | 'delivered' | 'read';

export type MessageKind = 'text' | 'voice' | 'document' | 'photo' | 'order';

export interface UserAccount {
  id: string;
  displayName: string;
  username: string;
  phone: string;
  about: string;
  avatarUrl?: string;
  initials: string;
  safetyNumber: string;
  createdAt: string;
}

export interface RegisteredUserSummary {
  id: string;
  displayName: string;
  username: string;
  phone: string;
  about: string;
  avatarUrl?: string;
  initials: string;
  isOnline: boolean;
  lastSeen?: string;
  safetyNumber: string;
}

export interface SavedContact {
  id: string;
  name: string;
  phone: string;
  username: string;
  about?: string;
  avatarUrl?: string;
  initials: string;
  createdAt: string;
  isRegistered: boolean;
  registeredUserId?: string;
  registeredUsername?: string;
  registeredDisplayName?: string;
  isOnline?: boolean;
  inviteCode?: string;
  inviteCreatedAt?: string;
}

export interface MessageAttachment {
  fileName?: string;
  fileSize?: string;
  durationSeconds?: number;
  waveform?: number[];
  caption?: string;
  photoVariant?: 'lahore-sunset' | 'campus-library' | 'chai-table' | 'custom';
  photoDataUrl?: string;
  orderNumber?: string;
  orderItems?: string;
  orderStatus?: string;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  isMe: boolean;
  kind: MessageKind;
  text: string;
  timestamp: string;
  createdAt?: string;
  status: MessageStatus;
  readLocally?: boolean;
  attachment?: MessageAttachment;
  replyTo?: {
    id: string;
    senderName: string;
    snippet: string;
  };
  reactions?: string[];
  starred?: boolean;
}

export interface ChatPreviewIcon {
  type: 'document' | 'voice' | 'photo';
  label?: string;
}

export interface ChatConversation {
  id: string;
  peerUserId?: string;
  participantIds: string[];
  name: string;
  username: string;
  avatarUrl?: string;
  initials: string;
  about: string;
  phone: string;
  isSavedContact?: boolean;
  isOnline?: boolean;
  lastSeen?: string;
  isPinned?: boolean;
  isFavorite?: boolean;
  isGroup?: boolean;
  isVerifiedBusiness?: boolean;
  isMuted?: boolean;
  isArchived?: boolean;
  unreadCount: number;
  lastMessageTime: string;
  lastMessageText: string;
  lastMessageSender?: string;
  lastMessageStatus?: MessageStatus;
  lastMessageMedia?: ChatPreviewIcon;
  membersCount?: number;
  safetyNumber: string;
  messages: ChatMessage[];
}

export interface StatusUpdate {
  id: string;
  authorId: string;
  authorName: string;
  username: string;
  avatarUrl?: string;
  initials: string;
  timestamp: string;
  viewed: boolean;
  slides: {
    id: string;
    caption: string;
    backgroundGradient: string;
    visualVariant: 'sunset' | 'coffee' | 'campus' | 'code' | 'note';
    timestamp: string;
  }[];
}

export interface ChannelItem {
  id: string;
  name: string;
  handle: string;
  followers: string;
  verified: boolean;
  followed: boolean;
  latestPost: string;
  latestTime: string;
  initials: string;
  accentColor: string;
}

export interface CommunityGroup {
  id: string;
  name: string;
  lastMessage: string;
  timestamp: string;
  unreadCount: number;
  isAnnouncement?: boolean;
  linkedChatId?: string;
}

export interface CommunityItem {
  id: string;
  name: string;
  description: string;
  memberCount: number;
  initials: string;
  groups: CommunityGroup[];
}

export interface CallEntry {
  id: string;
  contactId: string;
  conversationId?: string;
  peerUserId: string;
  contactName: string;
  avatarUrl?: string;
  initials: string;
  direction: 'incoming' | 'outgoing' | 'missed';
  callType: 'audio' | 'video';
  status: 'ringing' | 'connected' | 'ended' | 'rejected' | 'missed' | 'cancelled' | 'busy';
  timestamp: string;
  duration?: string;
}

export interface UserSettings {
  displayName: string;
  username: string;
  about: string;
  phone: string;
  readReceipts: boolean;
  lastSeenVisibility: 'Everyone' | 'Contacts' | 'Nobody';
  disappearingTimer: 'Off' | '24 hours' | '7 days' | '90 days';
  messageTones: boolean;
  groupNotifications: boolean;
  showPreviews: boolean;
  cacheSizeMb: number;
}

export interface ActiveCallState {
  callId?: string;
  peerUserId: string;
  conversationId?: string;
  contactName: string;
  avatarUrl?: string;
  initials: string;
  callType: 'audio' | 'video';
  direction: 'outgoing' | 'incoming';
  status: 'ringing' | 'connecting' | 'connected' | 'rejected' | 'missed' | 'ended';
  statusNote?: string;
  mediaWarning?: string;
}
