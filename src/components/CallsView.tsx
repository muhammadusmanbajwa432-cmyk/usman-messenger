import React, { useState } from 'react';
import { CallEntry } from '../types';
import { Avatar } from './Avatar';
import { MaterialIcon } from './MaterialIcon';

interface CallsViewProps {
  calls: CallEntry[];
  onStartCall: (entry: {
    peerUserId: string;
    contactId: string;
    conversationId?: string;
    contactName: string;
    avatarUrl?: string;
    initials: string;
    callType: 'audio' | 'video';
  }) => void;
  onClearCalls: () => void;
}

export const CallsView: React.FC<CallsViewProps> = ({
  calls,
  onStartCall,
  onClearCalls,
}) => {
  const [filter, setFilter] = useState<'all' | 'missed'>('all');
  const [linkCopied, setLinkCopied] = useState(false);

  const visibleCalls =
    filter === 'missed' ? calls.filter((c) => c.direction === 'missed') : calls;

  const handleCopyCallLink = () => {
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://usmanmessenger.web.app';
    const link = `${origin}/call/e2ee-8492-isl`;
    navigator.clipboard?.writeText(link).catch(() => {});
    setLinkCopied(true);
    window.setTimeout(() => setLinkCopied(false), 2500);
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-[#101114] text-white overflow-y-auto pb-24 md:pb-8">
      <header className="sticky top-0 z-20 bg-[#101114] text-white px-page-margin md:px-6 pt-4 pb-3 border-b border-white/15 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h1 className="font-headline text-headline-lg-mobile text-white tracking-tight">
            Calls
          </h1>
          {calls.length > 0 && (
            <button
              type="button"
              onClick={onClearCalls}
              className="px-3.5 py-1.5 rounded-xl border border-white/20 font-label text-label-md text-white hover:border-[#C6A66B] transition-colors"
            >
              Clear log
            </button>
          )}
        </div>

        <div className="flex items-center gap-2" role="tablist" aria-label="Call filter">
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'all'}
            onClick={() => setFilter('all')}
            className={`px-4 py-1.5 rounded-lg border font-label text-label-md transition-colors ${
              filter === 'all'
                ? 'bg-[#C6A66B] text-[#101114] border-transparent'
                : 'bg-white/[0.05] text-white/80 border-white/15 hover:border-[#C6A66B]'
            }`}
          >
            All
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'missed'}
            onClick={() => setFilter('missed')}
            className={`px-4 py-1.5 rounded-lg border font-label text-label-md transition-colors ${
              filter === 'missed'
                ? 'bg-[#C6A66B] text-[#101114] border-transparent'
                : 'bg-white/[0.05] text-white/80 border-white/15 hover:border-[#C6A66B]'
            }`}
          >
            Missed
          </button>
        </div>
      </header>

      <div className="max-w-3xl w-full mx-auto px-page-margin md:px-6 py-5 space-y-5">
        {/* Create Call Link Card */}
        <button
          type="button"
          onClick={handleCopyCallLink}
          className="w-full flex items-center gap-3.5 p-3.5 rounded-2xl bg-white/[0.04] border border-white/15 hover:border-[#C6A66B] transition-colors text-left"
        >
          <span className="w-12 h-12 rounded-xl bg-[#C6A66B] text-[#101114] flex items-center justify-center shrink-0">
            <MaterialIcon name={linkCopied ? 'check' : 'link'} className="text-headline-md" />
          </span>
          <div className="flex-1 min-w-0">
            <p className="font-title text-title-md text-white">
              {linkCopied ? 'Encrypted call link copied' : 'Create call link'}
            </p>
            <p className="font-body text-body-sm text-white/65">
              Share a one-tap E2EE link for your Usman Messenger voice or video call
            </p>
          </div>
        </button>

        {/* Recent Calls */}
        <section aria-labelledby="recent-calls-heading" className="space-y-2">
          <h2
            id="recent-calls-heading"
            className="font-label text-label-md text-white/75 px-1"
          >
            Recent
          </h2>

          {visibleCalls.length > 0 ? (
            <ul className="divide-y divide-white/10 rounded-2xl border border-white/15 bg-white/[0.04] overflow-hidden">
              {visibleCalls.map((call) => {
                const isMissed = call.direction === 'missed';
                const directionIcon =
                  call.direction === 'outgoing'
                    ? 'call_made'
                    : call.direction === 'missed'
                      ? 'call_missed'
                      : 'call_received';

                return (
                  <li
                    key={call.id}
                    className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-white/[0.05] transition-colors"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <Avatar
                        name={call.contactName}
                        initials={call.initials}
                        src={call.avatarUrl}
                      />
                      <div className="min-w-0">
                        <p
                          className={`font-title text-title-md truncate ${
                            isMissed ? 'text-[#C6A66B]' : 'text-white'
                          }`}
                        >
                          {call.contactName}
                        </p>
                        <p className="flex items-center gap-1 font-body text-body-sm text-white/65">
                          <MaterialIcon
                            name={directionIcon}
                            className={`text-body-md ${
                              isMissed ? 'text-[#C6A66B]' : 'text-white/80'
                            }`}
                          />
                          <span className="truncate tabular-nums">
                            {call.timestamp}
                            {call.duration
                              ? ` · ${call.duration}`
                              : call.status === 'rejected'
                                ? ' · Declined'
                                : call.status === 'cancelled'
                                  ? ' · Cancelled'
                                  : call.status === 'busy'
                                    ? ' · Busy'
                                    : call.status === 'ended'
                                      ? ' · Ended'
                                      : ' · Missed'}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                          onClick={() =>
                            onStartCall({
                              peerUserId: call.peerUserId,
                              contactId: call.contactId,
                              conversationId: call.conversationId,
                              contactName: call.contactName,
                              avatarUrl: call.avatarUrl,
                              initials: call.initials,
                              callType: 'audio',
                            })
                          }
                        aria-label={`Audio call ${call.contactName}`}
                        className="inline-flex items-center justify-center w-10 h-10 rounded-xl text-[#C6A66B] hover:bg-white/[0.08] transition-colors"
                      >
                        <MaterialIcon name="call" className="text-headline-md" />
                      </button>
                      <button
                        type="button"
                          onClick={() =>
                            onStartCall({
                              peerUserId: call.peerUserId,
                              contactId: call.contactId,
                              conversationId: call.conversationId,
                              contactName: call.contactName,
                              avatarUrl: call.avatarUrl,
                              initials: call.initials,
                              callType: 'video',
                            })
                          }
                        aria-label={`Video call ${call.contactName}`}
                        className="inline-flex items-center justify-center w-10 h-10 rounded-xl text-[#C6A66B] hover:bg-white/[0.08] transition-colors"
                      >
                        <MaterialIcon name="videocam" className="text-headline-md" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="py-14 text-center rounded-2xl border border-white/15 bg-white/[0.04]">
              <MaterialIcon
                name="call"
                className="text-display-lg text-[#C6A66B]/60 mb-2"
              />
              <p className="font-title text-title-md text-white">
                No {filter === 'missed' ? 'missed ' : ''}calls
              </p>
              <p className="font-body text-body-sm text-white/65 mt-1">
                Place an encrypted voice or video call from any chat.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
