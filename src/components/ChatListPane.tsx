import React, { useState } from 'react';
import { ChatConversation, ChatFilter } from '../types';
import { Avatar } from './Avatar';
import { BrandLogo } from './BrandLogo';
import { MaterialIcon } from './MaterialIcon';

interface ChatListPaneProps {
  conversations: ChatConversation[];
  selectedChatId: string | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  activeFilter: ChatFilter;
  onFilterChange: (f: ChatFilter) => void;
  showArchived: boolean;
  onToggleArchived: (show: boolean) => void;
  onSelectChat: (chatId: string) => void;
  onOpenNewChat: () => void;
  onOpenSaveContact: (prefill?: { name?: string; phone?: string; username?: string }) => void;
  onOpenQr: () => void;
  onOpenCamera: () => void;
  onOpenE2ee: () => void;
  onMarkAllRead: () => void;
  onToggleDarkMode: () => void;
  isDarkMode: boolean;
  onTogglePin: (chatId: string) => void;
  onToggleMute: (chatId: string) => void;
  onToggleFavorite: (chatId: string) => void;
  onToggleArchive: (chatId: string) => void;
  onMarkChatUnread: (chatId: string) => void;
  onMarkChatRead: (chatId: string) => void;
  onOpenSettings: () => void;
}

export const ChatListPane: React.FC<ChatListPaneProps> = ({
  conversations,
  selectedChatId,
  searchQuery,
  onSearchChange,
  activeFilter,
  onFilterChange,
  showArchived,
  onToggleArchived,
  onSelectChat,
  onOpenNewChat,
  onOpenSaveContact,
  onOpenQr,
  onOpenCamera,
  onOpenE2ee,
  onMarkAllRead,
  onToggleDarkMode,
  isDarkMode,
  onTogglePin,
  onToggleMute,
  onToggleFavorite,
  onToggleArchive,
  onMarkChatUnread,
  onMarkChatRead,
  onOpenSettings,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [rowMenuId, setRowMenuId] = useState<string | null>(null);

  const archivedConversations = conversations.filter((c) => c.isArchived);
  const activePool = showArchived
    ? archivedConversations
    : conversations.filter((c) => !c.isArchived);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredConversations = activePool
    .filter((c) => {
      const matchesQuery =
        !normalizedQuery ||
        c.name.toLowerCase().includes(normalizedQuery) ||
        c.username.toLowerCase().includes(normalizedQuery) ||
        c.phone.toLowerCase().includes(normalizedQuery) ||
        c.lastMessageText.toLowerCase().includes(normalizedQuery);

      if (!matchesQuery) return false;
      if (showArchived) return true;

      if (activeFilter === 'unread') return c.unreadCount > 0;
      if (activeFilter === 'favorites') return Boolean(c.isFavorite);
      if (activeFilter === 'groups') return Boolean(c.isGroup);
      return true;
    })
    .sort((a, b) => Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned)));

  const filters: { id: ChatFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'unread', label: 'Unread' },
    { id: 'favorites', label: 'Favorites' },
    { id: 'groups', label: 'Groups' },
  ];

  return (
    <div className="relative flex flex-col h-full bg-[#101114] text-white">
      {/* Sticky Header + Search/Filter Toolbar */}
      <div className="sticky top-0 z-20">
        <header className="bg-[#101114] text-white px-page-margin pt-3.5 pb-3 border-b border-white/15">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              {showArchived ? (
                <button
                  type="button"
                  onClick={() => onToggleArchived(false)}
                  aria-label="Back to chats"
                  className="inline-flex items-center justify-center w-10 h-10 -ml-2 rounded-full text-white hover:bg-white/[0.08] transition-colors duration-150"
                >
                  <MaterialIcon name="arrow_back" className="text-headline-md" />
                </button>
              ) : (
                <BrandLogo size="sm" />
              )}
              <div className="min-w-0">
                <h1 className="font-headline text-title-lg text-white truncate tracking-tight leading-tight">
                  {showArchived ? 'Archived' : 'Usman Messenger'}
                </h1>
                {!showArchived && (
                  <p className="font-body text-[11px] text-white/65 truncate tracking-wide leading-tight mt-0.5">
                    Private. Secure. Connected.
                  </p>
                )}
              </div>
            </div>

            <div className="relative flex items-center gap-0.5 shrink-0">
              {!showArchived && (
                <button
                  type="button"
                  onClick={onOpenE2ee}
                  aria-label="End-to-end encrypted"
                  title="End-to-end encrypted"
                  className="inline-flex items-center justify-center w-10 h-10 rounded-xl text-[#C6A66B] hover:bg-white/[0.08] transition-colors duration-150"
                >
                  <MaterialIcon name="lock" className="text-title-lg" />
                </button>
              )}

              <button
                type="button"
                onClick={onOpenQr}
                aria-label="Scan QR code"
                className="inline-flex items-center justify-center w-10 h-10 rounded-xl text-white hover:bg-white/[0.08] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C6A66B] transition-colors duration-150"
              >
                <MaterialIcon name="qr_code_scanner" className="text-headline-md" />
              </button>

              <button
                type="button"
                onClick={onOpenCamera}
                aria-label="Open camera"
                className="inline-flex items-center justify-center w-10 h-10 rounded-xl text-white hover:bg-white/[0.08] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C6A66B] transition-colors duration-150"
              >
                <MaterialIcon name="photo_camera" className="text-headline-md" />
              </button>

              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-label="More options"
                aria-expanded={menuOpen}
                className="inline-flex items-center justify-center w-10 h-10 rounded-xl text-white hover:bg-white/[0.08] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C6A66B] transition-colors duration-150"
              >
                <MaterialIcon name="more_vert" className="text-headline-md" />
              </button>

              {menuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setMenuOpen(false)}
                    aria-hidden="true"
                  />
                  <div
                    role="menu"
                    className="absolute right-0 top-11 z-40 w-52 py-1.5 rounded-xl bg-[#101114] border border-white/20 text-white shadow-2xl animate-surface-in"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenSaveContact();
                      }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-left font-body text-body-md hover:bg-white/[0.08]"
                    >
                      <MaterialIcon name="person_add" className="text-title-lg text-[#C6A66B]" />
                      <span>Save contact</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenNewChat();
                      }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-left font-body text-body-md hover:bg-white/[0.08]"
                    >
                      <MaterialIcon name="group_add" className="text-title-lg text-[#C6A66B]" />
                      <span>New group or chat</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onMarkAllRead();
                      }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-left font-body text-body-md hover:bg-white/[0.08]"
                    >
                      <MaterialIcon name="done_all" className="text-title-lg text-[#C6A66B]" />
                      <span>Mark all as read</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onToggleDarkMode();
                      }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-left font-body text-body-md hover:bg-white/[0.08]"
                    >
                      <MaterialIcon
                        name={isDarkMode ? 'contrast' : 'tonality'}
                        className="text-title-lg text-[#C6A66B]"
                      />
                      <span>{isDarkMode ? 'Classic black bubbles' : 'High-contrast bubbles'}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenSettings();
                      }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-left font-body text-body-md hover:bg-white/[0.08]"
                    >
                      <MaterialIcon name="settings" className="text-title-lg text-[#C6A66B]" />
                      <span>Settings</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        <div className="bg-[#101114] px-page-margin py-3 border-b border-white/15">
          {/* Search Bar */}
          <form
            role="search"
            onSubmit={(e) => e.preventDefault()}
            className="flex items-center gap-2.5 w-full px-4 py-2.5 rounded-xl bg-white/[0.05] border border-white/15 focus-within:border-[#C6A66B] transition-colors duration-150 mb-3"
          >
            <MaterialIcon
              name="search"
              className="text-title-lg text-[#C6A66B]"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              aria-label="Search chats, usernames, or media"
              placeholder="Search chats, @usernames, or media..."
              className="w-full bg-transparent border-0 p-0 font-body text-body-md text-white placeholder:text-white/45 focus:outline-none focus:ring-0"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Clear search"
                className="text-white/70 hover:text-white"
              >
                <MaterialIcon name="close" className="text-title-md" />
              </button>
            )}
          </form>

          {/* Filter Tabs */}
          {!showArchived && (
            <div
              className="flex items-center gap-2 overflow-x-auto no-scrollbar"
              role="tablist"
              aria-label="Chat filters"
            >
              {filters.map((filter) => {
                const isSelected = activeFilter === filter.id;
                return (
                  <button
                    key={filter.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => onFilterChange(filter.id)}
                    className={`inline-flex items-center justify-center px-3.5 py-1.5 rounded-lg border shrink-0 whitespace-nowrap transition-all duration-150 ${
                      isSelected
                        ? 'bg-[#C6A66B] text-[#101114] border-transparent'
                        : 'bg-white/[0.05] text-white/80 border-white/15 hover:border-[#C6A66B] hover:text-white'
                    }`}
                  >
                    <span className="font-label text-label-md">{filter.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Scrollable Conversation List */}
      <div className="flex-1 overflow-y-auto pb-24 md:pb-24">
        {!showArchived && archivedConversations.length > 0 && activeFilter === 'all' && !normalizedQuery && (
          <button
            type="button"
            onClick={() => onToggleArchived(true)}
            className="w-full flex items-center justify-between px-page-margin py-3 hover:bg-white/[0.05] transition-colors duration-150 border-b border-white/10"
          >
            <div className="flex items-center gap-3.5">
              <span className="w-12 flex items-center justify-center text-[#C6A66B]">
                <MaterialIcon name="archive" className="text-headline-md" />
              </span>
              <span className="font-title text-title-md text-white">
                Archived
              </span>
            </div>
            <span className="font-label text-label-md text-white/70 tabular-nums">
              {archivedConversations.length}
            </span>
          </button>
        )}

        {filteredConversations.length > 0 ? (
          <ul
            className="divide-y divide-white/10"
            aria-label="Conversations"
          >
            {filteredConversations.map((chat) => {
              const isSelected = selectedChatId === chat.id;
              return (
                <li
                  key={chat.id}
                  className={`relative group transition-colors duration-150 ${
                    isSelected
                      ? 'bg-[#C6A66B]/14 ring-1 ring-inset ring-[#C6A66B]/40'
                      : 'hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center">
                    <button
                      type="button"
                      onClick={() => onSelectChat(chat.id)}
                      className="flex-1 min-w-0 flex items-center gap-3.5 px-page-margin py-3.5 min-h-[72px] text-left"
                    >
                      <Avatar
                        name={chat.name}
                        initials={chat.initials}
                        src={chat.avatarUrl}
                        isOnline={chat.isOnline}
                      />

                      <div className="flex-1 min-w-0">
                        <div className="flex items-baseline justify-between gap-2 mb-0.5">
                          <div className="flex items-center gap-1 min-w-0">
                            <span className="font-title text-title-md text-white truncate">
                              {chat.name}
                            </span>
                            {chat.isVerifiedBusiness && (
                              <MaterialIcon
                                name="verified"
                                filled
                                label="Verified business"
                                className="text-body-md text-[#C6A66B] shrink-0"
                              />
                            )}
                          </div>
                          <span
                            className={`font-label text-label-sm tabular-nums shrink-0 ${
                              chat.unreadCount > 0
                                ? 'text-[#C6A66B] font-semibold'
                                : 'text-white/60'
                            }`}
                          >
                            {chat.lastMessageTime}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <p
                            className={`flex items-center gap-1 font-body text-body-md truncate ${
                              chat.unreadCount > 0 && !chat.lastMessageMedia
                                ? 'text-white font-medium'
                                : 'text-white/65'
                            }`}
                          >
                            {chat.lastMessageStatus === 'read' && (
                              <MaterialIcon
                                name="done_all"
                                label="Read"
                                className="text-body-md text-[#C6A66B] shrink-0"
                              />
                            )}
                            {chat.lastMessageStatus === 'delivered' && (
                              <MaterialIcon
                                name="done_all"
                                label="Delivered"
                                className="text-body-md text-white/55 shrink-0"
                              />
                            )}
                            {chat.lastMessageStatus === 'sent' && (
                              <MaterialIcon
                                name="check"
                                label="Sent"
                                className="text-body-md text-white/55 shrink-0"
                              />
                            )}
                            {chat.lastMessageMedia?.type === 'document' && (
                              <MaterialIcon
                                name="description"
                                className="text-body-md text-[#C6A66B] shrink-0"
                              />
                            )}
                            {chat.lastMessageMedia?.type === 'voice' && (
                              <MaterialIcon
                                name="mic"
                                className="text-body-md text-[#C6A66B] shrink-0"
                              />
                            )}
                            {chat.lastMessageMedia?.type === 'photo' && (
                              <MaterialIcon
                                name="image"
                                className="text-body-md text-white/70 shrink-0"
                              />
                            )}
                            <span
                              className={`truncate ${
                                chat.lastMessageMedia?.type === 'voice' ? 'tabular-nums' : ''
                              }`}
                            >
                              {chat.lastMessageText}
                            </span>
                          </p>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {chat.isMuted && (
                              <MaterialIcon
                                name="notifications_off"
                                label="Muted"
                                className="text-body-md text-white/55"
                              />
                            )}
                            {chat.isPinned && (
                              <MaterialIcon
                                name="push_pin"
                                label="Pinned"
                                className="text-body-md text-[#C6A66B]"
                              />
                            )}
                            {chat.unreadCount > 0 && (
                              <span
                                role="status"
                                aria-label={`${chat.unreadCount} unread messages`}
                                className="inline-flex items-center justify-center min-w-6 h-6 px-1.5 rounded-full bg-[#C6A66B] text-[#101114] tabular-nums"
                              >
                                <span className="font-label text-label-md font-semibold">
                                  {chat.unreadCount}
                                </span>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </button>

                    {/* Quick row action menu trigger (visible on hover/focus) */}
                    <div className="relative pr-2 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                      <button
                        type="button"
                        aria-label={`Actions for ${chat.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setRowMenuId(rowMenuId === chat.id ? null : chat.id);
                        }}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-white/70 hover:bg-white/10 hover:text-white"
                      >
                        <MaterialIcon name="expand_more" className="text-title-lg" />
                      </button>

                      {rowMenuId === chat.id && (
                        <>
                          <div
                            className="fixed inset-0 z-30"
                            onClick={() => setRowMenuId(null)}
                            aria-hidden="true"
                          />
                          <div className="absolute right-2 top-9 z-40 w-48 py-1 rounded-xl bg-[#101114] border border-white/20 text-white shadow-2xl animate-surface-in">
                            {!chat.isGroup && (
                              <button
                                type="button"
                                onClick={() => {
                                  setRowMenuId(null);
                                  onOpenSaveContact({
                                    name: chat.isSavedContact ? chat.name : '',
                                    phone: chat.phone,
                                    username: chat.username,
                                  });
                                }}
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-left font-body text-body-sm hover:bg-white/[0.08]"
                              >
                                <MaterialIcon name="person_add" className="text-body-lg text-[#C6A66B]" />
                                <span>
                                  {chat.isSavedContact ? 'Edit contact' : 'Save contact'}
                                </span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setRowMenuId(null);
                                if (chat.unreadCount > 0) {
                                  onMarkChatRead(chat.id);
                                } else {
                                  onMarkChatUnread(chat.id);
                                }
                              }}
                              className="w-full flex items-center gap-2.5 px-3 py-2 text-left font-body text-body-sm hover:bg-white/[0.08]"
                            >
                              <MaterialIcon
                                name={
                                  chat.unreadCount > 0
                                    ? 'mark_chat_read'
                                    : 'mark_chat_unread'
                                }
                                className="text-body-lg text-[#C6A66B]"
                              />
                              <span>
                                {chat.unreadCount > 0
                                  ? 'Mark as read'
                                  : 'Mark as unread'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRowMenuId(null);
                                onTogglePin(chat.id);
                              }}
                              className="w-full flex items-center gap-2.5 px-3 py-2 text-left font-body text-body-sm hover:bg-white/[0.08]"
                            >
                              <MaterialIcon name="push_pin" className="text-body-lg text-[#C6A66B]" />
                              <span>{chat.isPinned ? 'Unpin chat' : 'Pin chat'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRowMenuId(null);
                                onToggleFavorite(chat.id);
                              }}
                              className="w-full flex items-center gap-2.5 px-3 py-2 text-left font-body text-body-sm hover:bg-white/[0.08]"
                            >
                              <MaterialIcon name="star" className="text-body-lg text-[#C6A66B]" />
                              <span>{chat.isFavorite ? 'Remove favorite' : 'Add to favorites'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRowMenuId(null);
                                onToggleMute(chat.id);
                              }}
                              className="w-full flex items-center gap-2.5 px-3 py-2 text-left font-body text-body-sm hover:bg-white/[0.08]"
                            >
                              <MaterialIcon
                                name={chat.isMuted ? 'notifications_active' : 'notifications_off'}
                                className="text-body-lg text-[#C6A66B]"
                              />
                              <span>{chat.isMuted ? 'Unmute' : 'Mute'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRowMenuId(null);
                                onToggleArchive(chat.id);
                              }}
                              className="w-full flex items-center gap-2.5 px-3 py-2 text-left font-body text-body-sm hover:bg-white/[0.08]"
                            >
                              <MaterialIcon
                                name={chat.isArchived ? 'unarchive' : 'archive'}
                                className="text-body-lg text-[#C6A66B]"
                              />
                              <span>{chat.isArchived ? 'Unarchive chat' : 'Archive chat'}</span>
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="flex flex-col items-center justify-center text-center px-8 py-16 gap-3">
            <span className="w-12 h-12 rounded-xl bg-white/[0.05] border border-white/15 flex items-center justify-center text-[#C6A66B]">
              <MaterialIcon name="chat_bubble_outline" className="text-headline-md" />
            </span>
            <p className="font-title text-title-md text-white">
              No matching conversations
            </p>
            <p className="font-body text-body-md text-white/65 max-w-xs">
              Try another name, @username, or clear your active filter.
            </p>
            {(activeFilter !== 'all' || searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  onFilterChange('all');
                  onSearchChange('');
                }}
                className="mt-1 px-4 py-2 rounded-xl bg-white/[0.05] border border-white/15 font-label text-label-md text-white hover:border-[#C6A66B] transition-colors"
              >
                Clear filters
              </button>
            )}
          </div>
        )}
      </div>

      {/* Floating Action Button: New Chat */}
      {!showArchived && (
        <div className="fixed bottom-20 right-4 z-20 md:absolute md:bottom-5 md:right-4">
          <button
            type="button"
            onClick={onOpenNewChat}
            aria-label="New chat"
            className="inline-flex items-center justify-center gap-2 px-4 py-3.5 rounded-xl bg-[#C6A66B] hover:bg-white text-[#101114] border border-[#C6A66B] shadow-xl active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C6A66B] transition-all duration-150"
          >
            <MaterialIcon name="edit_square" className="text-title-lg" />
            <span className="font-label text-label-lg whitespace-nowrap">New chat</span>
          </button>
        </div>
      )}
    </div>
  );
};
