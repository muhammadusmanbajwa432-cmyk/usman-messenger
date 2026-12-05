import React, { useState } from 'react';
import { ChannelItem, StatusUpdate } from '../types';
import { Avatar } from './Avatar';
import { MaterialIcon } from './MaterialIcon';

interface UpdatesViewProps {
  currentUserName: string;
  currentUserInitials: string;
  updates: StatusUpdate[];
  myStatusCount: number;
  channels: ChannelItem[];
  onViewStatus: (update: StatusUpdate) => void;
  onAddStatus: (caption: string) => void;
  onToggleFollowChannel: (channelId: string) => void;
  onOpenCamera: () => void;
}

export const UpdatesView: React.FC<UpdatesViewProps> = ({
  currentUserName,
  currentUserInitials,
  updates,
  myStatusCount,
  channels,
  onViewStatus,
  onAddStatus,
  onToggleFollowChannel,
  onOpenCamera,
}) => {
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [statusCaption, setStatusCaption] = useState('');
  const [channelSearch, setChannelSearch] = useState('');

  const recentUpdates = updates.filter((u) => !u.viewed);
  const viewedUpdates = updates.filter((u) => u.viewed);

  const filteredChannels = channels.filter(
    (c) =>
      !channelSearch.trim() ||
      c.name.toLowerCase().includes(channelSearch.trim().toLowerCase()) ||
      c.handle.toLowerCase().includes(channelSearch.trim().toLowerCase())
  );

  const handlePublish = (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusCaption.trim()) return;
    onAddStatus(statusCaption.trim());
    setStatusCaption('');
    setStatusModalOpen(false);
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-[#101114] text-white overflow-y-auto pb-24 md:pb-8">
      <header className="sticky top-0 z-20 bg-[#101114] text-white px-page-margin md:px-6 pt-4 pb-3 border-b border-white/15 flex items-center justify-between gap-3">
        <h1 className="font-headline text-headline-lg-mobile text-white tracking-tight">
          Updates
        </h1>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onOpenCamera}
            aria-label="Add photo update"
            className="inline-flex items-center justify-center w-10 h-10 rounded-xl text-white hover:bg-white/[0.08] transition-colors"
          >
            <MaterialIcon name="photo_camera" className="text-headline-md" />
          </button>
          <button
            type="button"
            onClick={() => setStatusModalOpen(true)}
            aria-label="Write text status"
            className="inline-flex items-center justify-center w-10 h-10 rounded-xl text-white hover:bg-white/[0.08] transition-colors"
          >
            <MaterialIcon name="edit" className="text-headline-md" />
          </button>
        </div>
      </header>

      <div className="max-w-3xl w-full mx-auto px-page-margin md:px-6 py-5 space-y-7">
        {/* Status Section */}
        <section aria-labelledby="status-heading" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2
              id="status-heading"
              className="font-title text-title-lg text-white"
            >
              Status
            </h2>
            <span className="font-label text-label-sm text-white/65">
              Disappears after 24 hours
            </span>
          </div>

          {/* My Status Row */}
          <button
            type="button"
            onClick={() => setStatusModalOpen(true)}
            className="w-full flex items-center gap-3.5 p-3.5 rounded-2xl bg-white/[0.04] border border-white/15 hover:border-[#C6A66B] transition-colors text-left"
          >
            <div className="relative shrink-0">
              <Avatar
                name={currentUserName}
                initials={currentUserInitials}
                ringColor={myStatusCount > 0 ? 'unread' : 'none'}
              />
              <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#C6A66B] text-[#101114] flex items-center justify-center ring-2 ring-[#101114]">
                <MaterialIcon name="add" className="text-body-md" />
              </span>
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-title text-title-md text-white">
                My status
              </p>
              <p className="font-body text-body-sm text-white/65">
                {myStatusCount > 0
                  ? `${myStatusCount} active update${myStatusCount > 1 ? 's' : ''} · Tap to add another`
                  : 'Tap to add a text or photo status update'}
              </p>
            </div>
          </button>

          {/* Recent Updates */}
          {recentUpdates.length > 0 && (
            <div className="space-y-1.5 pt-2">
              <p className="font-label text-label-md text-[#C6A66B] px-1">
                Recent updates
              </p>
              <div className="divide-y divide-white/10 rounded-2xl border border-white/15 overflow-hidden bg-white/[0.04]">
                {recentUpdates.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onViewStatus(item)}
                    className="w-full flex items-center gap-3.5 px-4 py-3 text-left hover:bg-white/[0.05] transition-colors"
                  >
                    <Avatar
                      name={item.authorName}
                      initials={item.initials}
                      src={item.avatarUrl}
                      ringColor="unread"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="font-title text-title-md text-white truncate">
                        {item.authorName}
                      </p>
                      <p className="font-body text-body-sm text-white/65">
                        {item.timestamp} · {item.slides.length} slide{item.slides.length > 1 ? 's' : ''}
                      </p>
                    </div>
                    <MaterialIcon
                      name="chevron_right"
                      className="text-title-lg text-[#C6A66B]"
                    />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Viewed Updates */}
          {viewedUpdates.length > 0 && (
            <div className="space-y-1.5 pt-2">
              <p className="font-label text-label-md text-white/65 px-1">
                Viewed updates
              </p>
              <div className="divide-y divide-white/10 rounded-2xl border border-white/15 overflow-hidden bg-white/[0.04]">
                {viewedUpdates.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onViewStatus(item)}
                    className="w-full flex items-center gap-3.5 px-4 py-3 text-left hover:bg-white/[0.05] transition-colors"
                  >
                    <Avatar
                      name={item.authorName}
                      initials={item.initials}
                      src={item.avatarUrl}
                      ringColor="viewed"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="font-title text-title-md text-white truncate">
                        {item.authorName}
                      </p>
                      <p className="font-body text-body-sm text-white/65">
                        {item.timestamp}
                      </p>
                    </div>
                    <MaterialIcon
                      name="chevron_right"
                      className="text-title-lg text-white/60"
                    />
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Channels Section */}
        <section aria-labelledby="channels-heading" className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2
                id="channels-heading"
                className="font-title text-title-lg text-white"
              >
                Channels
              </h2>
              <p className="font-body text-body-sm text-white/65">
                Stay updated on campuses, local tech, and verified roasteries.
              </p>
            </div>
            <input
              type="search"
              value={channelSearch}
              onChange={(e) => setChannelSearch(e.target.value)}
              placeholder="Filter channels..."
              aria-label="Filter channels"
              className="px-3.5 py-2 rounded-xl bg-white/[0.05] border border-white/15 font-body text-body-sm text-white placeholder:text-white/45 focus:outline-none focus:border-[#C6A66B]"
            />
          </div>

          <div className="space-y-3">
            {filteredChannels.map((ch) => (
              <div
                key={ch.id}
                className="p-4 rounded-2xl bg-white/[0.04] border border-white/15 flex flex-col gap-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-11 h-11 rounded-full bg-[#101114] border border-[#C6A66B]/60 text-white font-title text-title-md flex items-center justify-center shrink-0">
                      {ch.initials}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <p className="font-title text-title-md text-white truncate">
                          {ch.name}
                        </p>
                        {ch.verified && (
                          <MaterialIcon
                            name="verified"
                            filled
                            className="text-body-md text-[#C6A66B] shrink-0"
                          />
                        )}
                      </div>
                      <p className="font-body text-body-sm text-white/65 truncate">
                        {ch.handle} · {ch.followers}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onToggleFollowChannel(ch.id)}
                    className={`px-4 py-1.5 rounded-xl border font-label text-label-md shrink-0 whitespace-nowrap transition-colors ${
                      ch.followed
                        ? 'bg-white/[0.05] border-white/20 text-[#C6A66B] hover:border-[#C6A66B]'
                        : 'bg-[#C6A66B] border-transparent text-[#101114] hover:bg-white'
                    }`}
                  >
                    {ch.followed ? 'Following' : 'Follow'}
                  </button>
                </div>

                <div className="flex items-baseline justify-between gap-3 pt-2 border-t border-white/10">
                  <p className="font-body text-body-md text-white/90">
                    {ch.latestPost}
                  </p>
                  <span className="font-label text-label-sm text-white/60 tabular-nums shrink-0">
                    {ch.latestTime}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Add Text Status Modal */}
      {statusModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[#101114]/80 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handlePublish}
            className="w-full max-w-md rounded-2xl bg-[#101114] border border-white/20 p-5 space-y-4 shadow-2xl animate-surface-in"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-headline text-headline-md text-white">
                New status update
              </h3>
              <button
                type="button"
                onClick={() => setStatusModalOpen(false)}
                aria-label="Close"
                className="w-9 h-9 rounded-xl flex items-center justify-center text-white/75 hover:bg-white/[0.08]"
              >
                <MaterialIcon name="close" className="text-title-lg" />
              </button>
            </div>
            <textarea
              rows={4}
              value={statusCaption}
              onChange={(e) => setStatusCaption(e.target.value)}
              placeholder="Share what you are working on..."
              className="w-full rounded-xl bg-white/[0.05] border border-white/15 p-3 font-body text-body-md text-white focus:outline-none focus:border-[#C6A66B]"
              autoFocus
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setStatusModalOpen(false)}
                className="px-4 py-2 rounded-xl font-label text-label-md text-white/75 hover:bg-white/[0.08]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!statusCaption.trim()}
                className="px-5 py-2 rounded-xl bg-[#C6A66B] text-[#101114] font-label text-label-md hover:bg-white disabled:opacity-45"
              >
                Post update
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
