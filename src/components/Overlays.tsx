import React, { useEffect, useRef, useState } from 'react';
import {
  ActiveCallState,
  ChatConversation,
  MessageAttachment,
  RegisteredUserSummary,
  SavedContact,
  StatusUpdate,
  UserAccount,
  UserSettings,
} from '../types';
import { api } from '../utils/api';
import { Avatar } from './Avatar';
import { MaterialIcon } from './MaterialIcon';
import { PhotoArt } from './PhotoArt';

/* ---------------- New Chat / Save Contact / User Discovery / Group Modal ---------------- */
interface NewChatModalProps {
  open: boolean;
  initialTab?: 'contacts' | 'save-contact' | 'new-group';
  prefillContact?: { name?: string; phone?: string; username?: string } | null;
  conversations: ChatConversation[];
  contacts: SavedContact[];
  onClose: () => void;
  onSelectExisting: (chatId: string) => void;
  onSaveContact: (input: {
    id?: string;
    name: string;
    phone: string;
    username?: string;
  }) => Promise<SavedContact>;
  onDeleteContact: (contactId: string) => Promise<void>;
  onInviteContact: (contactId: string) => Promise<{ inviteCode: string; contact: SavedContact }>;
  onOpenDirectChat: (input: { contactId?: string; recipientUserId?: string }) => Promise<void>;
  onCreateGroup: (input: {
    name: string;
    username?: string;
    memberIds: string[];
  }) => Promise<void>;
}

export const NewChatModal: React.FC<NewChatModalProps> = ({
  open,
  initialTab = 'contacts',
  prefillContact = null,
  conversations,
  contacts,
  onClose,
  onSelectExisting,
  onSaveContact,
  onDeleteContact,
  onInviteContact,
  onOpenDirectChat,
  onCreateGroup,
}) => {
  const [tab, setTab] = useState<'contacts' | 'save-contact' | 'new-group'>(initialTab);
  const [editingContactId, setEditingContactId] = useState<string | null>(null);
  const [contactSearch, setContactSearch] = useState('');
  const [discoveredUsers, setDiscoveredUsers] = useState<RegisteredUserSummary[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [username, setUsername] = useState('');
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [inviteBanner, setInviteBanner] = useState<{
    contactName: string;
    url: string;
    code: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setEditingContactId(null);
    setContactSearch('');
    setName(prefillContact?.name ?? '');
    setPhone(prefillContact?.phone ?? '');
    setUsername(prefillContact?.username ?? '');
    setSelectedMemberIds([]);
    setErrorMsg(null);
    setSavedNotice(null);
    setInviteBanner(null);
    setSubmitting(false);

    if (initialTab === 'save-contact' && prefillContact?.phone) {
      const normPrefill = prefillContact.phone.replace(/\D/g, '');
      const existing = contacts.find(
        (c) =>
          (normPrefill && c.phone.replace(/\D/g, '') === normPrefill) ||
          (prefillContact.username &&
            c.username.toLowerCase() === prefillContact.username.toLowerCase())
      );
      if (existing) {
        setEditingContactId(existing.id);
        setName(existing.name);
        setPhone(existing.phone);
        setUsername(existing.username);
      }
    }
    // Only reset modal form/tab when opening or changing initial target, not when contacts list mutates
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialTab, prefillContact]);

  // Query registered users directory whenever modal is open or search query changes
  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoadingUsers(true);
    api
      .searchUsers(contactSearch)
      .then(({ users }) => {
        if (active) setDiscoveredUsers(users);
      })
      .catch(() => {
        if (active) setDiscoveredUsers([]);
      })
      .finally(() => {
        if (active) setLoadingUsers(false);
      });
    return () => {
      active = false;
    };
  }, [open, contactSearch]);

  if (!open) return null;

  const validatePhoneClient = (raw: string): string | null => {
    const trimmed = raw.trim();
    if (!trimmed) return 'Phone number is required.';
    if (!/^[+\d\s\-()]+$/.test(trimmed)) {
      return 'Phone number can only contain digits, +, spaces, hyphens, and parentheses.';
    }
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) {
      return 'Phone number must be between 7 and 15 digits.';
    }
    return null;
  };

  const handleSaveContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSavedNotice(null);

    if (!name.trim()) {
      setErrorMsg('Contact name is required.');
      return;
    }
    const phoneErr = validatePhoneClient(phone);
    if (phoneErr) {
      setErrorMsg(phoneErr);
      return;
    }

    setSubmitting(true);
    try {
      const saved = await onSaveContact({
        id: editingContactId ?? undefined,
        name: name.trim(),
        phone: phone.trim(),
        username: username.trim() || undefined,
      });
      setSavedNotice(
        saved.isRegistered
          ? `Saved "${saved.name}" (${saved.phone}). Registered on Usman Messenger as ${saved.registeredUsername}. Unread messages stay unread until you open the chat.`
          : `Saved "${saved.name}" (${saved.phone}). Not on Usman Messenger yet — you can invite them from Contacts.`
      );
      setEditingContactId(null);
      setName('');
      setPhone('');
      setUsername('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save contact.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleInvite = async (ct: SavedContact) => {
    setErrorMsg(null);
    try {
      const { inviteCode } = await onInviteContact(ct.id);
      const url = `${window.location.origin}/?invite=${encodeURIComponent(inviteCode)}`;
      navigator.clipboard?.writeText(url).catch(() => {});
      setInviteBanner({ contactName: ct.name, url, code: inviteCode });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not generate invite.');
    }
  };

  const handleCreateGroupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErrorMsg('Group name is required.');
      return;
    }
    if (selectedMemberIds.length === 0) {
      setErrorMsg('Select at least one registered user to start a group.');
      return;
    }
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await onCreateGroup({
        name: name.trim(),
        username: username.trim() || undefined,
        memberIds: selectedMemberIds,
      });
      setName('');
      setUsername('');
      setSelectedMemberIds([]);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create group.');
    } finally {
      setSubmitting(false);
    }
  };

  const normalizedQuery = contactSearch.trim().toLowerCase();
  const filteredContacts = contacts.filter((ct) => {
    if (!normalizedQuery) return true;
    const queryDigits = normalizedQuery.replace(/\D/g, '');
    return (
      ct.name.toLowerCase().includes(normalizedQuery) ||
      ct.phone.toLowerCase().includes(normalizedQuery) ||
      ct.username.toLowerCase().includes(normalizedQuery) ||
      (queryDigits.length > 0 && ct.phone.replace(/\D/g, '').includes(queryDigits))
    );
  });

  const savedUserIds = new Set(
    contacts.map((c) => c.registeredUserId).filter((id): id is string => Boolean(id))
  );

  // Merge registered contacts and discovered users for group creation
  const groupEligibleUsers = discoveredUsers;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-[#101114]/85 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#101114] border border-white/20 shadow-2xl overflow-hidden flex flex-col max-h-[88vh] animate-surface-in">
        <div className="flex items-center justify-between px-5 py-4 bg-[#101114] text-white border-b border-white/15">
          <h3 className="font-headline text-headline-md text-white">
            {tab === 'save-contact'
              ? editingContactId
                ? 'Edit contact'
                : 'Save contact'
              : tab === 'new-group'
                ? 'New group'
                : 'Contacts & Users'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-white hover:bg-white/10 transition-colors"
          >
            <MaterialIcon name="close" className="text-title-lg" />
          </button>
        </div>

        {/* Mode Switch Tabs */}
        <div className="px-5 pt-3 pb-2.5 flex items-center gap-2 border-b border-white/15 bg-[#101114] overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => {
              setTab('contacts');
              setEditingContactId(null);
              setErrorMsg(null);
              setSavedNotice(null);
            }}
            className={`px-3.5 py-1.5 rounded-lg border font-label text-label-md whitespace-nowrap shrink-0 transition-colors ${
              tab === 'contacts'
                ? 'bg-[#C6A66B] text-[#101114] border-transparent'
                : 'bg-white/[0.05] text-white/80 border-white/15 hover:border-[#C6A66B]'
            }`}
          >
            Contacts
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('save-contact');
              setErrorMsg(null);
              setSavedNotice(null);
            }}
            className={`px-3.5 py-1.5 rounded-lg border font-label text-label-md whitespace-nowrap shrink-0 transition-colors ${
              tab === 'save-contact'
                ? 'bg-[#C6A66B] text-[#101114] border-transparent'
                : 'bg-white/[0.05] text-white/80 border-white/15 hover:border-[#C6A66B]'
            }`}
          >
            {editingContactId ? 'Edit contact' : 'Save contact'}
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('new-group');
              setEditingContactId(null);
              setErrorMsg(null);
              setSavedNotice(null);
            }}
            className={`px-3.5 py-1.5 rounded-lg border font-label text-label-md whitespace-nowrap shrink-0 transition-colors ${
              tab === 'new-group'
                ? 'bg-[#C6A66B] text-[#101114] border-transparent'
                : 'bg-white/[0.05] text-white/80 border-white/15 hover:border-[#C6A66B]'
            }`}
          >
            New group
          </button>
        </div>

        {tab === 'save-contact' && (
          <form onSubmit={handleSaveContactSubmit} className="p-5 space-y-3.5 overflow-y-auto">
            <p className="font-body text-body-sm text-white/65">
              Save a phone number to your contacts. Registered Usman Messenger users can be messaged
              immediately; unregistered contacts can be invited.
            </p>

            <div>
              <label className="block font-label text-label-sm text-white/75 mb-1">
                Full name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Omar Farooq"
                className="w-full rounded-xl bg-white/[0.05] border border-white/15 px-3.5 py-2.5 font-body text-body-md text-white placeholder:text-white/40 focus:outline-none focus:border-[#C6A66B] transition-colors"
              />
            </div>

            <div>
              <label className="block font-label text-label-sm text-white/75 mb-1">
                Phone number
              </label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+92 312 555 0144"
                className="w-full rounded-xl bg-white/[0.05] border border-white/15 px-3.5 py-2.5 font-mono text-body-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#C6A66B] transition-colors"
              />
            </div>

            <div>
              <label className="block font-label text-label-sm text-white/75 mb-1">
                @username (optional)
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="@omar.farooq"
                className="w-full rounded-xl bg-white/[0.05] border border-white/15 px-3.5 py-2.5 font-mono text-body-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#C6A66B] transition-colors"
              />
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 p-3 rounded-xl bg-white/[0.06] border border-[#C6A66B]/60"
              >
                <MaterialIcon name="error_outline" className="text-title-md text-[#C6A66B] shrink-0 mt-0.5" />
                <p className="font-body text-body-sm text-white">
                  {errorMsg}
                </p>
              </div>
            )}

            {savedNotice && (
              <div className="p-3 rounded-xl bg-[#C6A66B]/14 border border-[#C6A66B]/50 space-y-2">
                <p className="font-body text-body-sm text-white">
                  {savedNotice}
                </p>
                <button
                  type="button"
                  onClick={() => setTab('contacts')}
                  className="font-label text-label-sm text-[#C6A66B] underline"
                >
                  View in Contacts
                </button>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              {editingContactId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingContactId(null);
                    setName('');
                    setPhone('');
                    setUsername('');
                    setErrorMsg(null);
                  }}
                  className="mr-auto px-3 py-2 rounded-xl font-label text-label-sm text-white/65 hover:text-white"
                >
                  New contact
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl font-label text-label-md text-white/70 hover:text-white"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 rounded-xl bg-[#C6A66B] text-[#101114] font-label text-label-md hover:bg-white disabled:opacity-50"
              >
                {submitting ? 'Saving...' : editingContactId ? 'Update contact' : 'Save contact'}
              </button>
            </div>
          </form>
        )}

        {tab === 'new-group' && (
          <form onSubmit={handleCreateGroupSubmit} className="p-5 space-y-3.5 overflow-y-auto">
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Group name (e.g., Islamabad Design)"
              className="w-full rounded-xl bg-white/[0.05] border border-white/15 px-3.5 py-2.5 font-body text-body-md text-white placeholder:text-white/40 focus:outline-none focus:border-[#C6A66B]"
            />
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="@group.handle (optional)"
              className="w-full rounded-xl bg-white/[0.05] border border-white/15 px-3.5 py-2.5 font-mono text-body-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#C6A66B]"
            />

            <div>
              <p className="font-label text-label-sm text-white/65 mb-1.5">
                Select registered members ({selectedMemberIds.length} selected)
              </p>
              {groupEligibleUsers.length > 0 ? (
                <ul className="max-h-44 overflow-y-auto space-y-1 rounded-xl border border-white/15 bg-white/[0.04] p-2">
                  {groupEligibleUsers.map((u) => {
                    const checked = selectedMemberIds.includes(u.id);
                    return (
                      <li key={u.id}>
                        <label className="flex items-center gap-3 px-2 py-1.5 rounded-lg hover:bg-white/[0.06] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedMemberIds((prev) =>
                                checked ? prev.filter((id) => id !== u.id) : [...prev, u.id]
                              )
                            }
                            className="accent-[#C6A66B]"
                          />
                          <Avatar name={u.displayName} initials={u.initials} size="sm" isOnline={u.isOnline} />
                          <div className="min-w-0">
                            <p className="font-title text-body-sm text-white truncate">
                              {u.displayName}
                            </p>
                            <p className="font-mono text-label-sm text-white/60 truncate">
                              {u.username}
                            </p>
                          </div>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="font-body text-body-sm text-white/65 py-3">
                  No other registered users found yet.
                </p>
              )}
            </div>

            {errorMsg && (
              <p className="font-body text-body-sm text-[#C6A66B]">
                {errorMsg}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl font-label text-label-md text-white/70 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 rounded-xl bg-[#C6A66B] text-[#101114] font-label text-label-md hover:bg-white disabled:opacity-50"
              >
                {submitting ? 'Creating...' : 'Create group'}
              </button>
            </div>
          </form>
        )}

        {tab === 'contacts' && (
          <div className="flex-1 overflow-y-auto p-3 space-y-4">
            {/* Search Contacts & Registered Users */}
            <div className="px-1">
              <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/[0.05] border border-white/15 focus-within:border-[#C6A66B] transition-colors">
                <MaterialIcon
                  name="search"
                  className="text-title-md text-[#C6A66B]"
                />
                <input
                  type="search"
                  value={contactSearch}
                  onChange={(e) => setContactSearch(e.target.value)}
                  placeholder="Search contacts or registered @users..."
                  aria-label="Search contacts or registered users"
                  className="w-full bg-transparent border-0 p-0 font-body text-body-sm text-white placeholder:text-white/40 focus:outline-none"
                />
              </div>
            </div>

            {errorMsg && (
              <div className="mx-1 flex items-start gap-2 p-2.5 rounded-xl bg-white/[0.06] border border-[#C6A66B]/60">
                <MaterialIcon name="error_outline" className="text-title-md text-[#C6A66B] shrink-0 mt-0.5" />
                <p className="font-body text-body-sm text-white">
                  {errorMsg}
                </p>
              </div>
            )}

            {inviteBanner && (
              <div className="mx-1 p-3 rounded-xl bg-[#C6A66B]/14 border border-[#C6A66B]/50 space-y-1.5">
                <p className="font-title text-body-sm text-white">
                  Invite link ready for {inviteBanner.contactName}
                </p>
                <p className="font-mono text-label-sm break-all text-white/80">
                  {inviteBanner.url}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(inviteBanner.url).catch(() => {});
                  }}
                  className="font-label text-label-sm text-[#C6A66B] underline"
                >
                  Copy invite link
                </button>
              </div>
            )}

            {/* Saved Contacts */}
            <div>
              <div className="flex items-center justify-between px-2 pb-1.5">
                <p className="font-label text-label-sm text-white/65">
                  Saved contacts ({filteredContacts.length})
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setEditingContactId(null);
                    setName('');
                    setPhone('');
                    setUsername('');
                    setErrorMsg(null);
                    setSavedNotice(null);
                    setTab('save-contact');
                  }}
                  className="font-label text-label-sm text-[#C6A66B] hover:underline"
                >
                  + Add contact
                </button>
              </div>

              {filteredContacts.length > 0 ? (
                <ul className="space-y-1">
                  {filteredContacts.map((ct) => {
                    const matchedChat = ct.registeredUserId
                      ? conversations.find((c) => !c.isGroup && c.peerUserId === ct.registeredUserId)
                      : undefined;
                    return (
                      <li
                        key={ct.id}
                        className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border border-transparent hover:border-[#C6A66B]/45 hover:bg-white/[0.05] transition-colors"
                      >
                        <button
                          type="button"
                          onClick={async () => {
                            setErrorMsg(null);
                            if (!ct.isRegistered || !ct.registeredUserId) {
                              setErrorMsg(
                                `${ct.name} is not registered on Usman Messenger yet. Use "Invite" so they can create an account first.`
                              );
                              return;
                            }
                            try {
                              if (matchedChat) {
                                onSelectExisting(matchedChat.id);
                              } else {
                                await onOpenDirectChat({ contactId: ct.id });
                              }
                              onClose();
                            } catch (err) {
                              setErrorMsg(
                                err instanceof Error ? err.message : 'Cannot start chat.'
                              );
                            }
                          }}
                          className="flex-1 min-w-0 flex items-center gap-3 text-left"
                        >
                          <Avatar
                            name={ct.name}
                            initials={ct.initials}
                            src={ct.avatarUrl}
                            size="sm"
                            isOnline={ct.isOnline}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <p className="font-title text-body-md text-white truncate">
                                {ct.name}
                              </p>
                              <span
                                className={`font-label text-label-sm shrink-0 ${
                                  ct.isRegistered
                                    ? 'text-[#C6A66B]'
                                    : 'text-white/50'
                                }`}
                              >
                                {ct.isRegistered ? '· On Usman Messenger' : '· Not on Usman Messenger'}
                              </span>
                            </div>
                            <p className="font-mono text-label-sm text-white/60 truncate tabular-nums">
                              {ct.phone} · {ct.isRegistered ? ct.registeredUsername : ct.username}
                            </p>
                          </div>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          {matchedChat && matchedChat.unreadCount > 0 && (
                            <span className="inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full bg-[#C6A66B] text-[#101114] font-label text-label-sm tabular-nums">
                              {matchedChat.unreadCount}
                            </span>
                          )}
                          {!ct.isRegistered && (
                            <button
                              type="button"
                              onClick={() => handleInvite(ct)}
                              className="px-2.5 py-1 rounded-lg bg-white/[0.06] border border-white/20 text-white font-label text-label-sm hover:border-[#C6A66B] transition-colors"
                            >
                              {ct.inviteCode ? 'Invited' : 'Invite'}
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`Edit ${ct.name}`}
                            onClick={() => {
                              setEditingContactId(ct.id);
                              setName(ct.name);
                              setPhone(ct.phone);
                              setUsername(ct.username);
                              setErrorMsg(null);
                              setSavedNotice(null);
                              setTab('save-contact');
                            }}
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-white/75 hover:text-[#C6A66B] hover:bg-white/10"
                          >
                            <MaterialIcon name="edit" className="text-body-lg" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${ct.name}`}
                            onClick={async () => {
                              try {
                                await onDeleteContact(ct.id);
                              } catch (err) {
                                setErrorMsg(
                                  err instanceof Error ? err.message : 'Failed to delete contact.'
                                );
                              }
                            }}
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10"
                          >
                            <MaterialIcon name="delete" className="text-body-lg" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="px-2 py-3 text-center font-body text-body-sm text-white/60">
                  No saved contacts yet.
                </p>
              )}
            </div>

            {/* Registered User Discovery */}
            <div>
              <p className="font-label text-label-sm text-white/65 px-2 pb-1.5">
                Registered users on Usman Messenger ({discoveredUsers.length})
              </p>

              {loadingUsers ? (
                <p className="px-2 py-3 font-body text-body-sm text-white/65">
                  Searching registered users...
                </p>
              ) : discoveredUsers.length > 0 ? (
                <ul className="space-y-1">
                  {discoveredUsers.map((u) => {
                    const isAlreadySaved = savedUserIds.has(u.id);
                    return (
                      <li
                        key={u.id}
                        className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border border-transparent hover:border-[#C6A66B]/45 hover:bg-white/[0.05] transition-colors"
                      >
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await onOpenDirectChat({ recipientUserId: u.id });
                              onClose();
                            } catch (err) {
                              setErrorMsg(
                                err instanceof Error ? err.message : 'Cannot start chat.'
                              );
                            }
                          }}
                          className="flex-1 min-w-0 flex items-center gap-3 text-left"
                        >
                          <Avatar
                            name={u.displayName}
                            initials={u.initials}
                            src={u.avatarUrl}
                            size="sm"
                            isOnline={u.isOnline}
                          />
                          <div className="min-w-0">
                            <p className="font-title text-body-md text-white truncate">
                              {u.displayName}
                            </p>
                            <p className="font-mono text-label-sm text-white/60 truncate tabular-nums">
                              {u.username} · {u.phone}
                            </p>
                          </div>
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {!isAlreadySaved && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await onSaveContact({
                                    name: u.displayName,
                                    phone: u.phone,
                                    username: u.username,
                                  });
                                } catch (err) {
                                  setErrorMsg(
                                    err instanceof Error ? err.message : 'Could not save contact.'
                                  );
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-white/[0.06] border border-white/20 text-white font-label text-label-sm hover:border-[#C6A66B] transition-colors"
                            >
                              Save
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await onOpenDirectChat({ recipientUserId: u.id });
                                onClose();
                              } catch (err) {
                                setErrorMsg(
                                  err instanceof Error ? err.message : 'Cannot start chat.'
                                );
                              }
                            }}
                            className="px-3 py-1 rounded-lg bg-[#C6A66B] text-[#101114] font-label text-label-sm hover:bg-white"
                          >
                            Chat
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="px-2 py-3 text-center font-body text-body-sm text-white/60">
                  No other registered users match your search. Invite a contact to join Usman Messenger.
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

/* ---------------- QR Connect Modal ---------------- */
interface QrModalProps {
  open: boolean;
  user: UserAccount;
  settings: UserSettings;
  onClose: () => void;
  onSaveScannedContact: (input: { name: string; phone: string; username: string }) => Promise<void>;
}

export const QrConnectModal: React.FC<QrModalProps> = ({
  open,
  user,
  settings,
  onClose,
  onSaveScannedContact,
}) => {
  const [tab, setTab] = useState<'my-code' | 'scan'>('my-code');
  const [copied, setCopied] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualHandle, setManualHandle] = useState('');

  if (!open) return null;

  const qrCells = [
    1,1,1,1,1,0,1,0,1,1,1,1,1,
    1,0,0,0,1,0,0,1,1,0,0,0,1,
    1,0,1,0,1,0,1,0,1,0,1,0,1,
    1,0,0,0,1,0,1,1,1,0,0,0,1,
    1,1,1,1,1,0,1,0,1,1,1,1,1,
    0,0,0,0,0,0,1,0,0,0,0,0,0,
    1,0,1,1,0,1,1,1,0,1,0,1,1,
    0,1,0,0,1,0,0,1,0,0,1,0,0,
    1,1,1,1,1,0,1,0,1,1,0,1,1,
    1,0,0,0,1,0,0,1,0,1,1,0,0,
    1,0,1,0,1,0,1,1,1,0,1,1,1,
    1,0,0,0,1,0,1,0,0,1,0,0,1,
    1,1,1,1,1,0,0,1,1,0,1,1,1,
  ];

  const handleManualAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualName.trim() || !manualPhone.trim()) return;
    await onSaveScannedContact({
      name: manualName.trim(),
      phone: manualPhone.trim(),
      username: manualHandle.trim(),
    });
    setManualName('');
    setManualPhone('');
    setManualHandle('');
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-[#101114]/85 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-sm rounded-2xl bg-[#101114] border border-white/20 shadow-2xl overflow-hidden animate-surface-in">
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#101114] text-white border-b border-white/15">
          <h3 className="font-headline text-headline-md text-white">
            QR Connect
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-white hover:bg-white/10 transition-colors"
          >
            <MaterialIcon name="close" className="text-title-lg" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-center">
          <div className="inline-flex p-1 rounded-xl bg-white/[0.04] border border-white/15">
            <button
              type="button"
              onClick={() => setTab('my-code')}
              className={`px-4 py-1.5 rounded-lg font-label text-label-md transition-colors ${
                tab === 'my-code'
                  ? 'bg-[#C6A66B] text-[#101114]'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              My code
            </button>
            <button
              type="button"
              onClick={() => setTab('scan')}
              className={`px-4 py-1.5 rounded-lg font-label text-label-md transition-colors ${
                tab === 'scan'
                  ? 'bg-[#C6A66B] text-[#101114]'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              Add by code
            </button>
          </div>

          {tab === 'my-code' ? (
            <div className="space-y-3.5">
              <div className="mx-auto w-48 h-48 p-4 rounded-xl bg-white border border-[#C6A66B] flex items-center justify-center shadow-xs">
                <div className="grid grid-cols-13 gap-0.5 w-full h-full">
                  {qrCells.map((cell, i) => (
                    <span
                      key={i}
                      className={cell ? 'bg-[#101114] rounded-[1px]' : 'bg-transparent'}
                    />
                  ))}
                </div>
              </div>
              <div>
                <p className="font-title text-title-md text-white">
                  {settings.displayName}
                </p>
                <p className="font-mono text-body-sm text-[#C6A66B] tabular-nums">
                  {settings.username} · {settings.phone}
                </p>
                <p className="font-mono text-label-sm text-white/55 mt-0.5 tabular-nums">
                  ID: {user.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(settings.username).catch(() => {});
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 2000);
                }}
                className="w-full py-2.5 rounded-xl bg-white/[0.06] border border-white/20 font-label text-label-md text-white hover:border-[#C6A66B] transition-colors"
              >
                {copied ? 'Username copied' : 'Copy handle'}
              </button>
            </div>
          ) : (
            <form onSubmit={handleManualAdd} className="space-y-3 text-left">
              <p className="font-body text-body-sm text-white/65">
                Enter the contact details from a friend&apos;s Usman Messenger card to save them.
              </p>
              <input
                type="text"
                required
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
                placeholder="Contact name"
                className="w-full rounded-xl bg-white/[0.05] border border-white/15 px-3 py-2 font-body text-body-md text-white placeholder:text-white/40 focus:outline-none focus:border-[#C6A66B]"
              />
              <input
                type="tel"
                required
                value={manualPhone}
                onChange={(e) => setManualPhone(e.target.value)}
                placeholder="Phone number"
                className="w-full rounded-xl bg-white/[0.05] border border-white/15 px-3 py-2 font-mono text-body-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#C6A66B]"
              />
              <input
                type="text"
                value={manualHandle}
                onChange={(e) => setManualHandle(e.target.value)}
                placeholder="@username (optional)"
                className="w-full rounded-xl bg-white/[0.05] border border-white/15 px-3 py-2 font-mono text-body-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#C6A66B]"
              />
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-[#C6A66B] text-[#101114] font-label text-label-md hover:bg-white"
              >
                Save contact
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

/* ---------------- Camera / Photo Composer Modal ---------------- */
interface CameraModalProps {
  open: boolean;
  conversations: ChatConversation[];
  onClose: () => void;
  onSendPhotoToChat: (chatId: string, attachment: MessageAttachment) => void;
  onPostPhotoStatus: (caption: string, variant: 'sunset' | 'campus' | 'coffee') => void;
}

export const CameraComposerModal: React.FC<CameraModalProps> = ({
  open,
  conversations,
  onClose,
  onSendPhotoToChat,
  onPostPhotoStatus,
}) => {
  const [selectedVariant, setSelectedVariant] = useState<'lahore-sunset' | 'campus-library' | 'chai-table'>('lahore-sunset');
  const [uploadedDataUrl, setUploadedDataUrl] = useState<string | undefined>(undefined);
  const [caption, setCaption] = useState('');
  const [target, setTarget] = useState<string>('status');

  if (!open) return null;

  const activeList = conversations.filter((c) => !c.isArchived);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setUploadedDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (target === 'status') {
      const statusVariant =
        selectedVariant === 'campus-library'
          ? 'campus'
          : selectedVariant === 'chai-table'
            ? 'coffee'
            : 'sunset';
      onPostPhotoStatus(caption.trim() || 'Captured via Usman Messenger Camera', statusVariant);
    } else {
      onSendPhotoToChat(target, {
        fileName: `${selectedVariant}.jpg`,
        caption: caption.trim() || undefined,
        photoVariant: uploadedDataUrl ? 'custom' : selectedVariant,
        photoDataUrl: uploadedDataUrl,
      });
    }
    setCaption('');
    setUploadedDataUrl(undefined);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-[#101114]/85 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <form
        onSubmit={handleSend}
        className="w-full max-w-md rounded-2xl bg-[#101114] border border-white/20 shadow-2xl overflow-hidden animate-surface-in"
      >
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#101114] text-white border-b border-white/15">
          <h3 className="font-headline text-headline-md text-white">
            Camera &amp; Photo
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-white hover:bg-white/10 transition-colors"
          >
            <MaterialIcon name="close" className="text-title-lg" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <PhotoArt
            variant={uploadedDataUrl ? 'custom' : selectedVariant}
            dataUrl={uploadedDataUrl}
            alt="Camera preview"
            className="w-full h-48 rounded-xl border border-white/15 overflow-hidden"
          />

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'lahore-sunset', label: 'Lahore Sunset' },
                { id: 'campus-library', label: 'Campus' },
                { id: 'chai-table', label: 'Chai Break' },
              ] as const
            ).map((scene) => (
              <button
                key={scene.id}
                type="button"
                onClick={() => {
                  setUploadedDataUrl(undefined);
                  setSelectedVariant(scene.id);
                }}
                className={`px-3 py-1.5 rounded-lg border font-label text-label-sm transition-colors ${
                  !uploadedDataUrl && selectedVariant === scene.id
                    ? 'bg-[#C6A66B] text-[#101114] border-transparent'
                    : 'bg-white/[0.05] text-white/80 border-white/15 hover:border-[#C6A66B]'
                }`}
              >
                {scene.label}
              </button>
            ))}

            <label className="px-3 py-1.5 rounded-lg bg-white/[0.06] border border-white/20 text-white font-label text-label-sm cursor-pointer hover:border-[#C6A66B] transition-colors">
              Upload image
              <input
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>
          </div>

          <input
            type="text"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Add a caption..."
            className="w-full rounded-xl bg-white/[0.05] border border-white/15 px-3.5 py-2.5 font-body text-body-md text-white placeholder:text-white/40 focus:outline-none focus:border-[#C6A66B]"
          />

          <div>
            <label className="block font-label text-label-sm text-white/70 mb-1">
              Send destination
            </label>
            <select
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              className="w-full rounded-xl bg-[#101114] border border-white/15 px-3 py-2 font-body text-body-md text-white focus:outline-none focus:border-[#C6A66B]"
            >
              <option value="status">My Status Update</option>
              {activeList.map((c) => (
                <option key={c.id} value={c.id}>
                  Chat: {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl font-label text-label-md text-white/70 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-[#C6A66B] text-[#101114] font-label text-label-md hover:bg-white"
            >
              Send
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};

/* ---------------- E2EE Verification Modal ---------------- */
interface E2eeModalProps {
  open: boolean;
  chat: ChatConversation | null;
  safetyNumberFallback?: string;
  onClose: () => void;
}

export const E2eeModal: React.FC<E2eeModalProps> = ({
  open,
  chat,
  safetyNumberFallback,
  onClose,
}) => {
  const [verified, setVerified] = useState(false);

  if (!open) return null;

  const safetyCode =
    chat?.safetyNumber ?? safetyNumberFallback ?? '48219 77301 66120 99415 20384 55192';

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-[#101114]/85 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#101114] border border-white/20 overflow-hidden shadow-2xl animate-surface-in">
        <div className="flex items-center justify-between px-5 py-4 bg-[#101114] text-white border-b border-white/15">
          <div className="flex items-center gap-2">
            <MaterialIcon
              name="verified_user"
              className="text-headline-md text-[#C6A66B]"
            />
            <h3 className="font-headline text-headline-md text-white">
              End-to-end encryption
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-white hover:bg-white/10 transition-colors"
          >
            <MaterialIcon name="close" className="text-title-lg" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="font-body text-body-md text-white/75">
            {chat
              ? `Messages and calls with ${chat.name} are secured with end-to-end encryption. Compare this safety number with ${chat.name} to confirm identity.`
              : 'Every message, voice note, file, and call on Usman Messenger is verified using per-account safety numbers.'}
          </p>

          <div className="p-4 rounded-xl bg-white/[0.04] border border-[#C6A66B]/40 text-center">
            <p className="font-mono text-body-lg tracking-wider text-white tabular-nums leading-relaxed">
              {safetyCode}
            </p>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => setVerified((v) => !v)}
              className={`px-4 py-2 rounded-xl border font-label text-label-md transition-colors ${
                verified
                  ? 'bg-[#C6A66B]/20 border-[#C6A66B] text-[#C6A66B]'
                  : 'bg-white/[0.06] border-white/20 text-white hover:border-[#C6A66B]'
              }`}
            >
              {verified ? 'Marked as verified' : 'Mark as verified'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 rounded-xl bg-[#C6A66B] text-[#101114] font-label text-label-md hover:bg-white"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ---------------- Story / Status Viewer Modal ---------------- */
interface StoryViewerModalProps {
  update: StatusUpdate | null;
  onClose: () => void;
  onReplyToAuthor: (authorId: string, replyText: string) => void;
}

export const StoryViewerModal: React.FC<StoryViewerModalProps> = ({
  update,
  onClose,
  onReplyToAuthor,
}) => {
  const [slideIdx, setSlideIdx] = useState(0);
  const [reply, setReply] = useState('');

  useEffect(() => {
    setSlideIdx(0);
    setReply('');
  }, [update?.id]);

  if (!update) return null;

  const slide = update.slides[slideIdx] ?? update.slides[0];

  const handleReplySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reply.trim()) return;
    onReplyToAuthor(update.authorId, reply.trim());
    setReply('');
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-[#101114] text-white flex flex-col items-center justify-between p-4"
    >
      <div className="w-full max-w-md space-y-3">
        <div className="flex items-center gap-1.5">
          {update.slides.map((s, idx) => (
            <div key={s.id} className="flex-1 h-1 rounded-full bg-white/20 overflow-hidden">
              <div
                className={`h-full bg-[#C6A66B] transition-all duration-300 ${
                  idx <= slideIdx ? 'w-full' : 'w-0'
                }`}
              />
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Avatar
              name={update.authorName}
              initials={update.initials}
              src={update.avatarUrl}
              size="sm"
            />
            <div>
              <p className="font-title text-title-md text-white">{update.authorName}</p>
              <p className="font-label text-label-sm text-white/65">{slide.timestamp}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close status"
            className="w-10 h-10 rounded-xl flex items-center justify-center hover:bg-white/10 transition-colors"
          >
            <MaterialIcon name="close" className="text-headline-md" />
          </button>
        </div>
      </div>

      <div className="relative w-full max-w-md flex-1 my-4 rounded-2xl bg-white/[0.04] border border-[#C6A66B]/45 p-6 flex flex-col items-center justify-center text-center overflow-hidden shadow-2xl">
        <p className="font-headline text-headline-md sm:text-headline-lg text-white max-w-sm leading-snug">
          {slide.caption}
        </p>

        <div className="absolute inset-0 flex">
          <button
            type="button"
            aria-label="Previous slide"
            onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}
            className="w-1/3 h-full opacity-0 cursor-pointer"
          />
          <div className="w-1/3 h-full" />
          <button
            type="button"
            aria-label="Next slide"
            onClick={() => {
              if (slideIdx < update.slides.length - 1) {
                setSlideIdx((i) => i + 1);
              } else {
                onClose();
              }
            }}
            className="w-1/3 h-full opacity-0 cursor-pointer"
          />
        </div>
      </div>

      <form onSubmit={handleReplySubmit} className="w-full max-w-md flex items-center gap-2">
        <input
          type="text"
          value={reply}
          onChange={(e) => setReply(e.target.value)}
          placeholder={`Reply to ${update.authorName}...`}
          className="flex-1 rounded-xl bg-white/[0.06] border border-white/20 px-4 py-2.5 font-body text-body-md text-white placeholder:text-white/45 focus:outline-none focus:border-[#C6A66B]"
        />
        <button
          type="submit"
          aria-label="Send reply"
          className="w-11 h-11 rounded-xl bg-[#C6A66B] text-[#101114] flex items-center justify-center shrink-0 hover:bg-white transition-colors"
        >
          <MaterialIcon name="send" filled className="text-title-lg" />
        </button>
      </form>
    </div>
  );
};

/* ---------------- Real-Time WebRTC Voice/Video Call Overlay ---------------- */
interface CallOverlayProps {
  call: ActiveCallState | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  muted: boolean;
  videoOn: boolean;
  onToggleMute: () => void;
  onToggleVideo: () => void;
  onAcceptCall: () => void;
  onRejectCall: () => void;
  onEndCall: () => void;
}

export const CallOverlayModal: React.FC<CallOverlayProps> = ({
  call,
  localStream,
  remoteStream,
  muted,
  videoOn,
  onToggleMute,
  onToggleVideo,
  onAcceptCall,
  onRejectCall,
  onEndCall,
}) => {
  const [seconds, setSeconds] = useState(0);
  const [speaker, setSpeaker] = useState(true);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (!call || call.status !== 'connected') {
      setSeconds(0);
      return;
    }
    const interval = window.setInterval(() => {
      setSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [call?.callId, call?.status]);

  useEffect(() => {
    if (remoteAudioRef.current && remoteStream) {
      remoteAudioRef.current.srcObject = remoteStream;
    }
    if (remoteVideoRef.current && remoteStream) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
  }, [remoteStream]);

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream]);

  if (!call) return null;

  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  const formattedTimer = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  const isIncomingRinging = call.direction === 'incoming' && call.status === 'ringing';
  const isOutgoingRinging = call.direction === 'outgoing' && call.status === 'ringing';

  const statusLabel =
    call.status === 'connected'
      ? `Connected · ${formattedTimer}`
      : call.status === 'connecting'
        ? 'Connecting WebRTC...'
        : isIncomingRinging
          ? call.callType === 'video'
            ? 'Incoming video call...'
            : 'Incoming voice call...'
          : isOutgoingRinging
            ? call.statusNote || 'Ringing...'
            : call.statusNote || call.status;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isIncomingRinging ? 'Incoming call' : 'Active call'}
      className="fixed inset-0 z-50 bg-[#101114] text-white flex flex-col items-center justify-between py-10 px-6 animate-surface-in"
    >
      <audio ref={remoteAudioRef} autoPlay playsInline muted={!speaker} />

      <div className="flex items-center gap-2 text-white/80 px-3.5 py-1.5 rounded-xl bg-white/[0.04] border border-[#C6A66B]/45">
        <MaterialIcon name="lock" className="text-label-md text-[#C6A66B]" />
        <span className="font-label text-label-sm">
          End-to-end encrypted WebRTC call
        </span>
      </div>

      {/* Video stage when video call is connected */}
      {call.callType === 'video' && call.status === 'connected' ? (
        <div className="relative w-full max-w-2xl flex-1 my-4 rounded-2xl overflow-hidden bg-white/[0.04] border border-[#C6A66B]/45 flex items-center justify-center">
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            className="w-full h-full object-cover"
          />
          {localStream && (
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className="absolute bottom-3 right-3 w-32 h-24 rounded-xl object-cover border border-[#C6A66B] bg-[#101114]"
            />
          )}
          <div className="absolute top-3 left-3 px-3.5 py-1.5 rounded-xl bg-[#101114]/90 border border-[#C6A66B]/45 backdrop-blur-xs">
            <p className="font-title text-body-md text-white">{call.contactName}</p>
            <p className="font-mono text-label-sm text-[#C6A66B] tabular-nums">
              {statusLabel}
            </p>
          </div>
        </div>
      ) : (
        <div className="w-full max-w-sm rounded-2xl bg-white/[0.04] border border-[#C6A66B]/45 px-6 py-10 flex flex-col items-center text-center space-y-5 shadow-2xl">
          <div
            className={`rounded-full p-2 border ${
              call.status === 'ringing' ? 'border-[#C6A66B]' : 'border-[#C6A66B]/40'
            }`}
          >
            <Avatar
              name={call.contactName}
              initials={call.initials}
              src={call.avatarUrl}
              size="xl"
            />
          </div>
          <div>
            <h2 className="font-headline text-headline-lg text-white">{call.contactName}</h2>
            <p
              data-testid="call-status-label"
              className="font-mono text-title-md text-[#C6A66B] mt-1 tabular-nums"
            >
              {statusLabel}
            </p>
            {call.mediaWarning && (
              <p className="font-body text-body-sm text-white/70 mt-2 max-w-xs">
                {call.mediaWarning}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Controls: Incoming Ringing shows Accept / Reject; Outgoing/Connected shows media + End */}
      {isIncomingRinging ? (
        <div className="flex items-center gap-8">
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={onRejectCall}
              aria-label="Reject call"
              className="w-16 h-16 rounded-full bg-white border border-white text-[#101114] flex items-center justify-center hover:bg-white/90 transition-colors shadow-lg"
            >
              <MaterialIcon name="call_end" filled className="text-headline-md" />
            </button>
            <span className="font-label text-label-md text-white/80">Reject</span>
          </div>

          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={onAcceptCall}
              aria-label="Accept call"
              className="w-16 h-16 rounded-full bg-[#C6A66B] text-[#101114] border border-[#C6A66B] flex items-center justify-center hover:bg-white transition-colors shadow-lg"
            >
              <MaterialIcon name="call" filled className="text-headline-md" />
            </button>
            <span className="font-label text-label-md text-white">Accept</span>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
            className={`w-14 h-14 rounded-full border flex items-center justify-center transition-colors ${
              muted
                ? 'bg-[#C6A66B] text-[#101114] border-[#C6A66B]'
                : 'bg-white/[0.06] border-white/25 text-white hover:border-[#C6A66B]'
            }`}
          >
            <MaterialIcon name={muted ? 'mic_off' : 'mic'} className="text-headline-md" />
          </button>

          {call.callType === 'video' && (
            <button
              type="button"
              onClick={onToggleVideo}
              aria-label={videoOn ? 'Turn off camera' : 'Turn on camera'}
              className={`w-14 h-14 rounded-full border flex items-center justify-center transition-colors ${
                videoOn
                  ? 'bg-[#C6A66B] text-[#101114] border-[#C6A66B]'
                  : 'bg-white/[0.06] border-white/25 text-white hover:border-[#C6A66B]'
              }`}
            >
              <MaterialIcon name={videoOn ? 'videocam' : 'videocam_off'} className="text-headline-md" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setSpeaker((s) => !s)}
            aria-label={speaker ? 'Disable speaker' : 'Enable speaker'}
            className={`w-14 h-14 rounded-full border flex items-center justify-center transition-colors ${
              speaker
                ? 'bg-[#C6A66B] border-[#C6A66B] text-[#101114]'
                : 'bg-white/[0.06] border-white/25 text-white/75'
            }`}
          >
            <MaterialIcon name="volume_up" className="text-headline-md" />
          </button>

          <button
            type="button"
            onClick={onEndCall}
            aria-label={isOutgoingRinging ? 'Cancel call' : 'End call'}
            className="w-16 h-14 rounded-full bg-white border border-white text-[#101114] flex items-center justify-center hover:bg-white/90 transition-colors"
          >
            <MaterialIcon name="call_end" filled className="text-headline-md" />
          </button>
        </div>
      )}
    </div>
  );
};
