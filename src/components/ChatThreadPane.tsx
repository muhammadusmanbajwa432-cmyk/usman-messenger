import React, { useEffect, useRef, useState } from 'react';
import { ChatConversation, ChatMessage, MessageAttachment, MessageKind } from '../types';
import { Avatar } from './Avatar';
import { BrandLogo } from './BrandLogo';
import { MaterialIcon } from './MaterialIcon';
import { PhotoArt } from './PhotoArt';

interface ChatThreadPaneProps {
  chat: ChatConversation | null;
  onBack: () => void;
  onSendMessage: (
    chatId: string,
    payload: {
      kind: MessageKind;
      text: string;
      attachment?: MessageAttachment;
      replyTo?: ChatMessage['replyTo'];
    }
  ) => void;
  onReactMessage: (chatId: string, messageId: string, emoji: string) => void;
  onToggleStarMessage: (chatId: string, messageId: string) => void;
  onStartCall: (chat: ChatConversation, callType: 'audio' | 'video') => void;
  onOpenE2ee: (chat: ChatConversation) => void;
  onTogglePin: (chatId: string) => void;
  onToggleMute: (chatId: string) => void;
  onToggleFavorite: (chatId: string) => void;
  onToggleArchive: (chatId: string) => void;
  onOpenNewChat: () => void;
  onOpenSaveContact: (prefill?: { name?: string; phone?: string; username?: string }) => void;
  onOpenQr: () => void;
}

const QUICK_EMOJIS = ['👍', '❤️', '😂', '🙏', '🔥', '☕', '✨'];

export const ChatThreadPane: React.FC<ChatThreadPaneProps> = ({
  chat,
  onBack,
  onSendMessage,
  onReactMessage,
  onToggleStarMessage,
  onStartCall,
  onOpenE2ee,
  onTogglePin,
  onToggleMute,
  onToggleFavorite,
  onToggleArchive,
  onOpenNewChat,
  onOpenSaveContact,
  onOpenQr,
}) => {
  const [draft, setDraft] = useState('');
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showEmojiBar, setShowEmojiBar] = useState(false);
  const [showInfoDrawer, setShowInfoDrawer] = useState(false);
  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
  const [voiceProgress, setVoiceProgress] = useState<Record<string, number>>({});
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [lightboxImage, setLightboxImage] = useState<{
    title: string;
    variant?: MessageAttachment['photoVariant'];
    dataUrl?: string;
  } | null>(null);
  const [toastText, setToastText] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDraft('');
    setReplyingTo(null);
    setShowAttachMenu(false);
    setShowEmojiBar(false);
    setShowInfoDrawer(false);
    setPlayingVoiceId(null);
    setIsRecording(false);
    setRecordSeconds(0);
  }, [chat?.id]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chat?.messages.length]);

  useEffect(() => {
    if (!playingVoiceId) return;
    const interval = window.setInterval(() => {
      setVoiceProgress((prev) => {
        const current = prev[playingVoiceId] ?? 0;
        if (current >= 100) {
          setPlayingVoiceId(null);
          return { ...prev, [playingVoiceId]: 0 };
        }
        return { ...prev, [playingVoiceId]: Math.min(100, current + 5) };
      });
    }, 250);
    return () => window.clearInterval(interval);
  }, [playingVoiceId]);

  useEffect(() => {
    if (!isRecording) return;
    const interval = window.setInterval(() => {
      setRecordSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isRecording]);

  const showToast = (msg: string) => {
    setToastText(msg);
    window.setTimeout(() => setToastText(null), 2600);
  };

  if (!chat) {
    return (
      <div className="hidden md:flex flex-1 flex-col items-center justify-center bg-[#101114] p-10 text-center">
        <div className="mb-5">
          <BrandLogo size="xl" />
        </div>
        <h2 className="font-headline text-headline-lg text-white">
          Usman Messenger
        </h2>
        <p className="font-label text-label-md tracking-wide text-[#C6A66B] mt-1 mb-3">
          Private. Secure. Connected.
        </p>
        <p className="font-body text-body-md text-white/65 max-w-md mb-6">
          Select a conversation on the left to read messages, play voice notes, or start a call.
        </p>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onOpenNewChat}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#C6A66B] text-[#101114] font-label text-label-lg hover:bg-white transition-colors whitespace-nowrap"
          >
            <MaterialIcon name="edit_square" className="text-title-md" />
            <span>New chat</span>
          </button>
          <button
            type="button"
            onClick={onOpenQr}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white/[0.06] border border-white/20 text-white font-label text-label-lg hover:border-[#C6A66B] transition-colors whitespace-nowrap"
          >
            <MaterialIcon name="qr_code_scanner" className="text-title-md text-[#C6A66B]" />
            <span>Scan QR</span>
          </button>
        </div>
      </div>
    );
  }

  const handleSendText = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSendMessage(chat.id, {
      kind: 'text',
      text: trimmed,
      replyTo: replyingTo
        ? {
            id: replyingTo.id,
            senderName: replyingTo.isMe ? 'You' : replyingTo.senderName,
            snippet: replyingTo.text,
          }
        : undefined,
    });
    setDraft('');
    setReplyingTo(null);
    setShowEmojiBar(false);
  };

  const handleSendQuickPhoto = (variant: 'lahore-sunset' | 'campus-library' | 'chai-table', label: string) => {
    onSendMessage(chat.id, {
      kind: 'photo',
      text: `${label}.jpg`,
      attachment: {
        fileName: `${label}.jpg`,
        caption: label.replace(/_/g, ' '),
        photoVariant: variant,
      },
    });
    setShowAttachMenu(false);
  };

  const handleSendDocument = () => {
    onSendMessage(chat.id, {
      kind: 'document',
      text: 'Project_Brief_2026.pdf',
      attachment: {
        fileName: 'Project_Brief_2026.pdf',
        fileSize: '1.2 MB · 8 pages',
      },
    });
    setShowAttachMenu(false);
  };

  const handleFinishRecording = () => {
    const duration = Math.max(2, recordSeconds);
    const mins = Math.floor(duration / 60);
    const secs = String(duration % 60).padStart(2, '0');
    onSendMessage(chat.id, {
      kind: 'voice',
      text: `Voice note (${mins}:${secs})`,
      attachment: {
        durationSeconds: duration,
        waveform: [30, 58, 82, 46, 70, 92, 42, 64, 78, 52, 86, 40, 62, 74, 48, 58, 36, 44, 54, 30],
      },
    });
    setIsRecording(false);
    setRecordSeconds(0);
  };

  const subtitleText = chat.isOnline
    ? 'Online'
    : chat.isGroup
      ? `${chat.membersCount ?? 12} members`
      : chat.lastSeen || chat.username;

  return (
    <div className="relative flex flex-1 h-full min-w-0 bg-[#101114]">
      <div className="flex-1 flex flex-col min-w-0 h-full">
        {/* Conversation Header */}
        <header className="sticky top-0 z-20 flex items-center justify-between gap-3 px-3 md:px-5 py-2.5 bg-[#101114] text-white border-b border-white/15">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to chats"
              className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-xl text-white hover:bg-white/10 transition-colors"
            >
              <MaterialIcon name="arrow_back" className="text-headline-md" />
            </button>

            <button
              type="button"
              onClick={() => setShowInfoDrawer((v) => !v)}
              className="flex items-center gap-3 min-w-0 text-left rounded-xl py-1 px-1.5 hover:bg-white/[0.06] transition-colors"
            >
              <Avatar
                name={chat.name}
                initials={chat.initials}
                src={chat.avatarUrl}
                size="sm"
                isOnline={chat.isOnline}
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <h2 className="font-title text-title-md text-white truncate">
                    {chat.name}
                  </h2>
                  {chat.isVerifiedBusiness && (
                    <MaterialIcon
                      name="verified"
                      filled
                      label="Verified business"
                      className="text-body-md text-[#C6A66B] shrink-0"
                    />
                  )}
                </div>
                <p className="font-label text-label-sm text-white/65 truncate">
                  {subtitleText}
                </p>
              </div>
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {!chat.isGroup && chat.peerUserId && (
              <>
                <button
                  type="button"
                  onClick={() => onStartCall(chat, 'video')}
                  aria-label="Start video call"
                  className="inline-flex items-center justify-center w-10 h-10 rounded-xl text-white hover:bg-white/10 hover:text-[#C6A66B] transition-colors"
                >
                  <MaterialIcon name="videocam" className="text-headline-md" />
                </button>
                <button
                  type="button"
                  onClick={() => onStartCall(chat, 'audio')}
                  aria-label="Start voice call"
                  className="inline-flex items-center justify-center w-10 h-10 rounded-xl text-white hover:bg-white/10 hover:text-[#C6A66B] transition-colors"
                >
                  <MaterialIcon name="call" className="text-headline-md" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setShowInfoDrawer((v) => !v)}
              aria-label="Conversation info"
              className="inline-flex items-center justify-center w-10 h-10 rounded-xl text-white hover:bg-white/10 hover:text-[#C6A66B] transition-colors"
            >
              <MaterialIcon name="info" className="text-headline-md" />
            </button>
          </div>
        </header>

        {/* Messages Scroll Area */}
        <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-3 chat-wallpaper-light dark:chat-wallpaper-dark">
          {/* E2EE Verification Notice */}
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => onOpenE2ee(chat)}
              className="inline-flex items-center gap-2 max-w-md px-4 py-2 rounded-xl bg-[#101114] border border-white/15 text-center hover:border-[#C6A66B]/60 transition-colors shadow-xs"
            >
              <MaterialIcon
                name="lock"
                className="text-label-md text-[#C6A66B] shrink-0"
              />
              <span className="font-body text-body-sm text-white/80">
                Messages and calls are end-to-end encrypted. Tap to verify safety number.
              </span>
            </button>
          </div>

          <div className="flex justify-center py-1">
            <span className="px-3 py-1 rounded-lg bg-[#101114] border border-white/15 font-label text-label-sm text-white/75">
              Today
            </span>
          </div>

          {chat.messages.map((msg) => {
            const isPlaying = playingVoiceId === msg.id;
            const progress = voiceProgress[msg.id] ?? 0;
            const durationSecs = msg.attachment?.durationSeconds ?? 42;
            const currentSecs = Math.round((progress / 100) * durationSecs);
            const formatDuration = (s: number) =>
              `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

            return (
              <div
                key={msg.id}
                className={`group flex flex-col ${msg.isMe ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`relative max-w-[85%] sm:max-w-[72%] rounded-2xl px-3.5 py-2.5 shadow-xs transition-colors ${
                    msg.isMe
                      ? 'bg-[#C6A66B]/16 text-white border border-[#C6A66B]/45 rounded-br-sm'
                      : 'bg-white/[0.07] dark:bg-white text-white dark:text-[#101114] border border-white/15 rounded-bl-sm'
                  }`}
                >
                  {!msg.isMe && chat.isGroup && (
                    <p className="font-label text-label-sm text-[#C6A66B] dark:text-[#101114] mb-1">
                      {msg.senderName}
                    </p>
                  )}

                  {msg.replyTo && (
                    <div
                      className={`mb-2 px-2.5 py-1.5 rounded-lg text-body-sm border ${
                        msg.isMe
                          ? 'bg-[#101114]/60 border-[#C6A66B]/30 text-white'
                          : 'bg-[#101114]/60 dark:bg-[#101114]/5 border-white/15 dark:border-[#101114]/15 text-white/85 dark:text-[#101114]/85'
                      }`}
                    >
                      <p className="font-label text-label-sm text-[#C6A66B] dark:text-[#101114]">
                        {msg.replyTo.senderName}
                      </p>
                      <p className="truncate opacity-85">{msg.replyTo.snippet}</p>
                    </div>
                  )}

                  {/* Voice Note Bubble */}
                  {msg.kind === 'voice' && (
                    <div className="flex items-center gap-3 min-w-[220px] sm:min-w-[250px] py-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          setPlayingVoiceId(isPlaying ? null : msg.id)
                        }
                        aria-label={isPlaying ? 'Pause voice note' : 'Play voice note'}
                        className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                          msg.isMe
                            ? 'bg-[#C6A66B] text-[#101114] hover:bg-white'
                            : 'bg-white/15 dark:bg-[#101114] text-white hover:bg-[#C6A66B] hover:text-[#101114]'
                        }`}
                      >
                        <MaterialIcon
                          name={isPlaying ? 'pause' : 'play_arrow'}
                          filled
                          className="text-headline-md"
                        />
                      </button>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-[3px] h-7">
                          {(msg.attachment?.waveform ?? [40, 70, 50, 85, 60, 45, 75, 55, 40, 65]).map(
                            (bar, idx, arr) => {
                              const barPct = ((idx + 1) / arr.length) * 100;
                              const active = barPct <= progress;
                              return (
                                <span
                                  key={idx}
                                  style={{ height: `${Math.max(20, bar)}%` }}
                                  className={`flex-1 rounded-full transition-colors ${
                                    active
                                      ? 'bg-[#C6A66B]'
                                      : msg.isMe
                                        ? 'bg-white/30'
                                        : 'bg-white/25 dark:bg-[#101114]/25'
                                  }`}
                                />
                              );
                            }
                          )}
                        </div>
                        <div className="flex items-center justify-between mt-1">
                          <span className="font-mono text-label-sm tabular-nums opacity-85">
                            {isPlaying || progress > 0
                              ? formatDuration(currentSecs)
                              : formatDuration(durationSecs)}
                          </span>
                          <span className="font-label text-label-sm opacity-75">Voice note</span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Document Card Bubble */}
                  {msg.kind === 'document' && (
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() =>
                          showToast(`Downloaded ${msg.attachment?.fileName ?? 'document'}`)
                        }
                        className={`w-full flex items-center gap-3 p-2.5 rounded-xl text-left border transition-colors ${
                          msg.isMe
                            ? 'bg-[#101114]/55 border-[#C6A66B]/30 hover:border-[#C6A66B] text-white'
                            : 'bg-[#101114]/55 dark:bg-[#101114]/5 border-white/15 dark:border-[#101114]/15 hover:border-[#C6A66B]'
                        }`}
                      >
                        <span
                          className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                            msg.isMe
                              ? 'bg-[#C6A66B] text-[#101114]'
                              : 'bg-white/10 dark:bg-[#101114] border border-white/15 text-[#C6A66B]'
                          }`}
                        >
                          <MaterialIcon name="description" className="text-headline-md" />
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="font-title text-body-md truncate">
                            {msg.attachment?.fileName}
                          </p>
                          <p className="font-label text-label-sm opacity-75 tabular-nums">
                            {msg.attachment?.fileSize}
                          </p>
                        </div>
                        <MaterialIcon name="download" className="text-title-lg opacity-80 shrink-0" />
                      </button>
                      {msg.text && <p className="font-body text-body-md">{msg.text}</p>}
                    </div>
                  )}

                  {/* Photo Bubble */}
                  {msg.kind === 'photo' && (
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setLightboxImage({
                            title: msg.attachment?.caption || msg.attachment?.fileName || 'Photo',
                            variant: msg.attachment?.photoVariant,
                            dataUrl: msg.attachment?.photoDataUrl,
                          })
                        }
                        className="block w-full overflow-hidden rounded-lg focus-visible:outline focus-visible:outline-2"
                      >
                        <PhotoArt
                          variant={msg.attachment?.photoVariant}
                          dataUrl={msg.attachment?.photoDataUrl}
                          alt={msg.attachment?.fileName || 'Shared photo'}
                          className="w-64 sm:w-72 h-44 rounded-lg"
                        />
                      </button>
                      {msg.attachment?.caption && (
                        <p className="font-body text-body-md">{msg.attachment.caption}</p>
                      )}
                    </div>
                  )}

                  {/* Order Card Bubble */}
                  {msg.kind === 'order' && (
                    <div className="space-y-2 min-w-[230px]">
                      <div
                        className={`p-2.5 rounded-xl border ${
                          msg.isMe
                            ? 'bg-[#101114]/55 border-[#C6A66B]/30'
                            : 'bg-[#101114]/55 dark:bg-[#101114]/5 border-white/15 dark:border-[#101114]/15'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="font-mono text-label-md text-white dark:text-[#101114]">
                            Order {msg.attachment?.orderNumber}
                          </span>
                          <span className="font-label text-label-sm text-[#C6A66B] dark:text-[#101114]">
                            {msg.attachment?.orderStatus}
                          </span>
                        </div>
                        <p className="font-body text-body-sm text-white/75 dark:text-[#101114]/75">
                          {msg.attachment?.orderItems}
                        </p>
                      </div>
                      <p className="font-body text-body-md">{msg.text}</p>
                    </div>
                  )}

                  {/* Standard Text Bubble */}
                  {msg.kind === 'text' && (
                    <p className="font-body text-body-md whitespace-pre-wrap break-words">
                      {msg.text}
                    </p>
                  )}

                  {/* Timestamp + Status */}
                  <div
                    className={`flex items-center justify-end gap-1 mt-1 ${
                      msg.isMe
                        ? 'text-white/65'
                        : 'text-white/60 dark:text-[#101114]/65'
                    }`}
                  >
                    {msg.starred && (
                      <MaterialIcon
                        name="star"
                        filled
                        className="text-[13px] text-[#C6A66B]"
                      />
                    )}
                    <span className="font-label text-label-sm tabular-nums">{msg.timestamp}</span>
                    {msg.isMe && (
                      <MaterialIcon
                        name={msg.status === 'sent' ? 'check' : 'done_all'}
                        label={
                          msg.status === 'read'
                            ? 'Read'
                            : msg.status === 'delivered'
                              ? 'Delivered'
                              : 'Sent'
                        }
                        className={`text-[15px] ${
                          msg.status === 'read' ? 'text-[#C6A66B]' : 'text-white/55'
                        }`}
                      />
                    )}
                  </div>

                  {/* Reactions Row */}
                  {msg.reactions && msg.reactions.length > 0 && (
                    <div
                      className={`flex items-center gap-1 mt-1.5 pt-1 border-t ${
                        msg.isMe
                          ? 'border-[#C6A66B]/25'
                          : 'border-white/15 dark:border-[#101114]/15'
                      }`}
                    >
                      {msg.reactions.map((r, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => onReactMessage(chat.id, msg.id, r)}
                          className={`text-sm px-1.5 py-0.5 rounded-lg border hover:scale-110 transition-transform ${
                            msg.isMe
                              ? 'bg-[#101114]/60 border-[#C6A66B]/30'
                              : 'bg-[#101114]/60 dark:bg-[#101114]/10 border-white/15 dark:border-[#101114]/20'
                          }`}
                        >
                          {r}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Message Quick Actions */}
                <div className="flex items-center gap-1 mt-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onClick={() => setReplyingTo(msg)}
                    aria-label="Reply"
                    className="p-1 rounded-full text-white/65 hover:text-white hover:bg-white/10"
                  >
                    <MaterialIcon name="reply" className="text-body-md" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onReactMessage(chat.id, msg.id, '👍')}
                    aria-label="React thumbs up"
                    className="p-1 rounded-full text-white/65 hover:text-white hover:bg-white/10"
                  >
                    <MaterialIcon name="add_reaction" className="text-body-md" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleStarMessage(chat.id, msg.id)}
                    aria-label={msg.starred ? 'Unstar message' : 'Star message'}
                    className="p-1 rounded-full text-white/65 hover:text-[#C6A66B] hover:bg-white/10"
                  >
                    <MaterialIcon name="star" filled={msg.starred} className="text-body-md" />
                  </button>
                </div>
              </div>
            );
          })}

          <div ref={messagesEndRef} />
        </div>

        {/* Composer Area */}
        <footer className="relative bg-[#101114] border-t border-white/15 px-3 sm:px-4 py-2.5">
          {/* Reply Banner */}
          {replyingTo && (
            <div className="flex items-center justify-between gap-3 mb-2 px-3 py-2 rounded-xl bg-white/[0.05] border border-[#C6A66B]/40">
              <div className="min-w-0">
                <p className="font-label text-label-sm text-[#C6A66B]">
                  Replying to {replyingTo.isMe ? 'yourself' : replyingTo.senderName}
                </p>
                <p className="font-body text-body-sm text-white/75 truncate">
                  {replyingTo.text}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReplyingTo(null)}
                aria-label="Cancel reply"
                className="p-1.5 rounded-lg text-white/65 hover:text-white hover:bg-white/10"
              >
                <MaterialIcon name="close" className="text-title-md" />
              </button>
            </div>
          )}

          {/* Quick Emoji Strip */}
          {showEmojiBar && (
            <div className="flex items-center gap-2 mb-2 px-2 py-1.5 rounded-xl bg-[#101114] border border-white/20 w-fit animate-surface-in">
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => setDraft((prev) => prev + emoji)}
                  className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-white/10 text-title-md transition-colors"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}

          {/* Attachment Popover */}
          {showAttachMenu && (
            <div className="absolute bottom-16 left-3 z-30 w-64 p-2 rounded-xl bg-[#101114] border border-white/20 shadow-2xl space-y-1 animate-surface-in">
              <button
                type="button"
                onClick={() => handleSendQuickPhoto('campus-library', 'Campus_Library')}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left font-body text-body-md text-white hover:bg-white/[0.08]"
              >
                <MaterialIcon
                  name="image"
                  className="text-title-lg text-[#C6A66B]"
                />
                <span>Send Campus Photo</span>
              </button>
              <button
                type="button"
                onClick={() => handleSendQuickPhoto('chai-table', 'Chai_Break')}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left font-body text-body-md text-white hover:bg-white/[0.08]"
              >
                <MaterialIcon
                  name="local_cafe"
                  className="text-title-lg text-[#C6A66B]"
                />
                <span>Send Chai Photo</span>
              </button>
              <button
                type="button"
                onClick={handleSendDocument}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left font-body text-body-md text-white hover:bg-white/[0.08]"
              >
                <MaterialIcon
                  name="description"
                  className="text-title-lg text-[#C6A66B]"
                />
                <span>Attach PDF Document</span>
              </button>
            </div>
          )}

          {isRecording ? (
            <div className="flex items-center justify-between gap-3 px-4 py-2 rounded-xl bg-white/[0.05] border border-[#C6A66B]">
              <div className="flex items-center gap-2.5">
                <MaterialIcon
                  name="mic"
                  filled
                  className="text-title-lg text-[#C6A66B]"
                />
                <span className="font-mono text-body-md text-white tabular-nums">
                  Recording {Math.floor(recordSeconds / 60)}:
                  {String(recordSeconds % 60).padStart(2, '0')}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsRecording(false);
                    setRecordSeconds(0);
                  }}
                  className="px-3 py-1.5 rounded-lg font-label text-label-md text-white/75 hover:bg-white/10 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleFinishRecording}
                  className="px-4 py-1.5 rounded-lg bg-[#C6A66B] text-[#101114] font-label text-label-md hover:bg-white"
                >
                  Send voice
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSendText} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowAttachMenu((v) => !v);
                  setShowEmojiBar(false);
                }}
                aria-label="Attach file"
                className="inline-flex items-center justify-center w-10 h-10 rounded-xl text-white/75 hover:text-[#C6A66B] hover:bg-white/10 shrink-0 transition-colors"
              >
                <MaterialIcon name="add_circle_outline" className="text-headline-md" />
              </button>

              <div className="flex-1 flex items-center gap-2 px-4 py-2 rounded-xl bg-white/[0.06] border border-white/15 focus-within:border-[#C6A66B] transition-colors">
                <button
                  type="button"
                  onClick={() => {
                    setShowEmojiBar((v) => !v);
                    setShowAttachMenu(false);
                  }}
                  aria-label="Insert emoji"
                  className="text-white/75 hover:text-[#C6A66B] shrink-0"
                >
                  <MaterialIcon name="mood" className="text-title-lg" />
                </button>
                <input
                  type="text"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={`Message ${chat.name}...`}
                  className="w-full bg-transparent border-0 p-0 font-body text-body-md text-white placeholder:text-white/40 focus:outline-none focus:ring-0"
                />
              </div>

              {draft.trim() ? (
                <button
                  type="submit"
                  aria-label="Send message"
                  className="inline-flex items-center justify-center w-11 h-11 rounded-xl bg-[#C6A66B] text-[#101114] hover:bg-white active:scale-[0.97] transition-all shrink-0 shadow-xs"
                >
                  <MaterialIcon name="send" filled className="text-title-lg" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setIsRecording(true);
                    setRecordSeconds(0);
                  }}
                  aria-label="Record voice note"
                  className="inline-flex items-center justify-center w-11 h-11 rounded-xl bg-white/[0.06] border border-white/15 text-white hover:border-[#C6A66B] hover:text-[#C6A66B] transition-colors shrink-0"
                >
                  <MaterialIcon name="mic" className="text-title-lg" />
                </button>
              )}
            </form>
          )}
        </footer>
      </div>

      {/* Contact / Group Info Drawer */}
      {showInfoDrawer && (
        <aside className="w-full sm:w-80 border-l border-white/15 bg-[#101114] flex flex-col overflow-y-auto absolute inset-0 sm:static z-30 animate-surface-in">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/15 bg-[#101114] text-white">
            <h3 className="font-title text-title-md text-white">
              Contact info
            </h3>
            <button
              type="button"
              onClick={() => setShowInfoDrawer(false)}
              aria-label="Close contact info"
              className="w-9 h-9 rounded-xl flex items-center justify-center text-white hover:bg-white/10"
            >
              <MaterialIcon name="close" className="text-title-lg" />
            </button>
          </div>

          <div className="p-5 flex flex-col items-center text-center border-b border-white/15">
            <Avatar
              name={chat.name}
              initials={chat.initials}
              src={chat.avatarUrl}
              size="xl"
              isOnline={chat.isOnline}
            />
            <div className="flex items-center gap-1.5 mt-3">
              <h4 className="font-headline text-headline-md text-white">
                {chat.name}
              </h4>
              {chat.isVerifiedBusiness && (
                <MaterialIcon
                  name="verified"
                  filled
                  className="text-title-md text-[#C6A66B]"
                />
              )}
            </div>
            <p className="font-mono text-body-sm text-white/65 mt-0.5 tabular-nums">
              {chat.username} · {chat.phone}
            </p>
            <p className="font-body text-body-sm text-white/65 mt-2">
              {chat.about}
            </p>

            <div className="grid grid-cols-3 gap-2 w-full mt-4">
              {!chat.isGroup && chat.peerUserId && (
                <>
                  <button
                    type="button"
                    onClick={() => onStartCall(chat, 'audio')}
                    className="flex flex-col items-center gap-1 py-2.5 rounded-xl bg-white/[0.04] border border-white/15 hover:border-[#C6A66B] transition-colors"
                  >
                    <MaterialIcon
                      name="call"
                      className="text-title-lg text-[#C6A66B]"
                    />
                    <span className="font-label text-label-sm text-white">Audio</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onStartCall(chat, 'video')}
                    className="flex flex-col items-center gap-1 py-2.5 rounded-xl bg-white/[0.04] border border-white/15 hover:border-[#C6A66B] transition-colors"
                  >
                    <MaterialIcon
                      name="videocam"
                      className="text-title-lg text-[#C6A66B]"
                    />
                    <span className="font-label text-label-sm text-white">Video</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => onOpenE2ee(chat)}
                className={`flex flex-col items-center gap-1 py-2.5 rounded-xl bg-white/[0.04] border border-white/15 hover:border-[#C6A66B] transition-colors ${
                  chat.isGroup || !chat.peerUserId ? 'col-span-3' : ''
                }`}
              >
                <MaterialIcon
                  name="verified_user"
                  className="text-title-lg text-[#C6A66B]"
                />
                <span className="font-label text-label-sm text-white">Verify</span>
              </button>
            </div>
          </div>

          <div className="p-4 space-y-1">
            {!chat.isGroup && (
              <button
                type="button"
                onClick={() =>
                  onOpenSaveContact({
                    name: chat.isSavedContact ? chat.name : '',
                    phone: chat.phone,
                    username: chat.username,
                  })
                }
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-white hover:bg-white/[0.06] transition-colors"
              >
                <span className="flex items-center gap-3 font-body text-body-md">
                  <MaterialIcon name="person_add" className="text-title-lg text-[#C6A66B]" />
                  <span>{chat.isSavedContact ? 'Edit contact' : 'Save contact'}</span>
                </span>
                <span className="font-label text-label-sm text-[#C6A66B]">
                  {chat.isSavedContact ? 'Saved' : 'Save'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onTogglePin(chat.id)}
              className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-white hover:bg-white/[0.06] transition-colors"
            >
              <span className="flex items-center gap-3 font-body text-body-md">
                <MaterialIcon name="push_pin" className="text-title-lg text-[#C6A66B]" />
                <span>Pinned conversation</span>
              </span>
              <span className="font-label text-label-sm text-[#C6A66B]">
                {chat.isPinned ? 'On' : 'Off'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onToggleFavorite(chat.id)}
              className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-white hover:bg-white/[0.06] transition-colors"
            >
              <span className="flex items-center gap-3 font-body text-body-md">
                <MaterialIcon name="star" className="text-title-lg text-[#C6A66B]" />
                <span>Favorite</span>
              </span>
              <span className="font-label text-label-sm text-[#C6A66B]">
                {chat.isFavorite ? 'Yes' : 'No'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onToggleMute(chat.id)}
              className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-white hover:bg-white/[0.06] transition-colors"
            >
              <span className="flex items-center gap-3 font-body text-body-md">
                <MaterialIcon name="notifications_off" className="text-title-lg text-[#C6A66B]" />
                <span>Mute notifications</span>
              </span>
              <span className="font-label text-label-sm text-[#C6A66B]">
                {chat.isMuted ? 'Muted' : 'Off'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onToggleArchive(chat.id)}
              className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-white/[0.06] text-white/80 hover:text-white transition-colors"
            >
              <span className="flex items-center gap-3 font-body text-body-md">
                <MaterialIcon
                  name={chat.isArchived ? 'unarchive' : 'archive'}
                  className="text-title-lg text-[#C6A66B]"
                />
                <span>{chat.isArchived ? 'Unarchive chat' : 'Archive chat'}</span>
              </span>
            </button>
          </div>
        </aside>
      )}

      {/* Photo Lightbox */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[#101114]/95 backdrop-blur-xs flex flex-col items-center justify-center p-4"
        >
          <div className="w-full max-w-2xl flex items-center justify-between text-white mb-3">
            <span className="font-title text-title-md">{lightboxImage.title}</span>
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              aria-label="Close photo preview"
              className="w-10 h-10 rounded-xl bg-white/[0.08] border border-white/20 flex items-center justify-center hover:border-[#C6A66B]"
            >
              <MaterialIcon name="close" className="text-headline-md" />
            </button>
          </div>
          <PhotoArt
            variant={lightboxImage.variant}
            dataUrl={lightboxImage.dataUrl}
            alt={lightboxImage.title}
            className="w-full max-w-2xl h-80 sm:h-96 rounded-2xl border border-[#C6A66B]/45 overflow-hidden"
          />
        </div>
      )}

      {/* Action Feedback Toast */}
      {toastText && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-[#101114] border border-[#C6A66B]/60 text-white font-body text-body-sm shadow-xl animate-surface-in">
          {toastText}
        </div>
      )}
    </div>
  );
};
