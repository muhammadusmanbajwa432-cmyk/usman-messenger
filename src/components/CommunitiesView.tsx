import React, { useState } from 'react';
import { CommunityItem } from '../types';
import { MaterialIcon } from './MaterialIcon';

interface CommunitiesViewProps {
  communities: CommunityItem[];
  onOpenLinkedChat: (chatId: string) => void;
  onCreateCommunity: (name: string, description: string) => void;
}

export const CommunitiesView: React.FC<CommunitiesViewProps> = ({
  communities,
  onOpenLinkedChat,
  onCreateCommunity,
}) => {
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [selectedGroupBanner, setSelectedGroupBanner] = useState<string | null>(null);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    onCreateCommunity(
      newName.trim(),
      newDesc.trim() || 'Community announcements and shared discussion rooms.'
    );
    setNewName('');
    setNewDesc('');
    setCreateOpen(false);
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-[#101114] text-white overflow-y-auto pb-24 md:pb-8">
      <header className="sticky top-0 z-20 bg-[#101114] text-white px-page-margin md:px-6 pt-4 pb-3 border-b border-white/15 flex items-center justify-between gap-3">
        <h1 className="font-headline text-headline-lg-mobile text-white tracking-tight">
          Communities
        </h1>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C6A66B] text-[#101114] font-label text-label-md hover:bg-white transition-colors whitespace-nowrap shrink-0"
        >
          <MaterialIcon name="add" className="text-title-md" />
          <span>New community</span>
        </button>
      </header>

      <div className="max-w-3xl w-full mx-auto px-page-margin md:px-6 py-5 space-y-5">
        {selectedGroupBanner && (
          <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-white/[0.04] border border-white/15">
            <p className="font-body text-body-sm text-white">
              {selectedGroupBanner}
            </p>
            <button
              type="button"
              onClick={() => setSelectedGroupBanner(null)}
              className="font-label text-label-sm text-[#C6A66B] hover:underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {communities.map((comm) => (
          <section
            key={comm.id}
            className="rounded-2xl border border-white/15 bg-white/[0.04] overflow-hidden"
          >
            <div className="p-4 flex items-start gap-3.5 border-b border-white/10 bg-white/[0.03]">
              <span className="w-12 h-12 rounded-xl bg-[#C6A66B] text-[#101114] font-title text-title-md flex items-center justify-center shrink-0">
                {comm.initials}
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="font-title text-title-lg text-white truncate">
                    {comm.name}
                  </h2>
                  <span className="font-label text-label-sm text-white/65 tabular-nums shrink-0">
                    {comm.memberCount} members
                  </span>
                </div>
                <p className="font-body text-body-sm text-white/65 mt-0.5">
                  {comm.description}
                </p>
              </div>
            </div>

            <ul className="divide-y divide-white/10">
              {comm.groups.map((grp) => (
                <li key={grp.id}>
                  <button
                    type="button"
                    onClick={() => {
                      if (grp.linkedChatId) {
                        onOpenLinkedChat(grp.linkedChatId);
                      } else {
                        setSelectedGroupBanner(
                          `Opened ${grp.name} inside ${comm.name} — latest: "${grp.lastMessage}"`
                        );
                      }
                    }}
                    className="w-full flex items-center gap-3.5 px-4 py-3.5 text-left hover:bg-white/[0.05] transition-colors"
                  >
                    <span
                      className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                        grp.isAnnouncement
                          ? 'bg-[#C6A66B] border-[#C6A66B] text-[#101114]'
                          : 'bg-white/[0.05] border-white/15 text-[#C6A66B]'
                      }`}
                    >
                      <MaterialIcon
                        name={grp.isAnnouncement ? 'campaign' : 'forum'}
                        className="text-title-lg"
                      />
                    </span>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-title text-title-md text-white truncate">
                          {grp.name}
                        </span>
                        <span className="font-label text-label-sm text-white/60 tabular-nums shrink-0">
                          {grp.timestamp}
                        </span>
                      </div>
                      <p className="font-body text-body-sm text-white/65 truncate mt-0.5">
                        {grp.lastMessage}
                      </p>
                    </div>

                    {grp.unreadCount > 0 && (
                      <span className="inline-flex items-center justify-center min-w-6 h-6 px-1.5 rounded-full bg-[#C6A66B] text-[#101114] font-label text-label-md font-semibold tabular-nums shrink-0">
                        {grp.unreadCount}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[#101114]/80 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleCreate}
            className="w-full max-w-md rounded-2xl bg-[#101114] border border-white/20 p-5 space-y-4 shadow-2xl animate-surface-in"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-headline text-headline-md text-white">
                Create community
              </h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close"
                className="w-9 h-9 rounded-xl flex items-center justify-center text-white/75 hover:bg-white/[0.08]"
              >
                <MaterialIcon name="close" className="text-title-lg" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block font-label text-label-md text-white/85 mb-1">
                  Community name
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g., Islamabad Cycling Club"
                  className="w-full rounded-xl bg-white/[0.05] border border-white/15 px-3 py-2.5 font-body text-body-md text-white focus:outline-none focus:border-[#C6A66B]"
                  autoFocus
                />
              </div>
              <div>
                <label className="block font-label text-label-md text-white/85 mb-1">
                  Description
                </label>
                <textarea
                  rows={3}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="What brings members together?"
                  className="w-full rounded-xl bg-white/[0.05] border border-white/15 px-3 py-2 font-body text-body-md text-white focus:outline-none focus:border-[#C6A66B]"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 rounded-xl font-label text-label-md text-white/75"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-[#C6A66B] text-[#101114] font-label text-label-md hover:bg-white"
              >
                Create
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
