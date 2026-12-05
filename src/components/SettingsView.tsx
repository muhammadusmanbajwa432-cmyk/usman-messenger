import React, { useEffect, useState } from 'react';
import { UserSettings } from '../types';
import { api, UsernameAvailabilityResponse } from '../utils/api';
import { Avatar } from './Avatar';
import { BrandLogo } from './BrandLogo';
import { MaterialIcon } from './MaterialIcon';

interface SettingsViewProps {
  userId: string;
  settings: UserSettings;
  isDarkMode: boolean;
  onToggleDarkMode: () => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onChangeUsername: (input: { newUsername: string; password: string }) => Promise<void>;
  onOpenQr: () => void;
  onOpenE2ee: () => void;
  onLogout: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  userId,
  settings,
  isDarkMode,
  onToggleDarkMode,
  onUpdateSettings,
  onChangeUsername,
  onOpenQr,
  onOpenE2ee,
  onLogout,
}) => {
  const [editingProfile, setEditingProfile] = useState(false);
  const [draftName, setDraftName] = useState(settings.displayName);
  const [draftAbout, setDraftAbout] = useState(settings.about);

  const [changingUsername, setChangingUsername] = useState(false);
  const [draftUsername, setDraftUsername] = useState(settings.username);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<{
    checking: boolean;
    result: UsernameAvailabilityResponse | null;
  }>({ checking: false, result: null });
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [usernameSubmitting, setUsernameSubmitting] = useState(false);

  const [cacheNotice, setCacheNotice] = useState<string | null>(null);

  const initials = settings.displayName
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  useEffect(() => {
    if (!changingUsername) {
      setUsernameStatus({ checking: false, result: null });
      return;
    }

    const trimmed = draftUsername.trim();
    if (!trimmed) {
      setUsernameStatus({ checking: false, result: null });
      return;
    }

    let cancelled = false;
    setUsernameStatus((prev) => ({ ...prev, checking: true }));
    const timer = window.setTimeout(() => {
      api
        .checkUsernameAvailability(trimmed)
        .then((res) => {
          if (!cancelled) {
            setUsernameStatus({ checking: false, result: res });
          }
        })
        .catch(() => {
          if (!cancelled) {
            setUsernameStatus({ checking: false, result: null });
          }
        });
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [changingUsername, draftUsername]);

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftName.trim()) return;
    onUpdateSettings({
      displayName: draftName.trim(),
      about: draftAbout.trim(),
    });
    setEditingProfile(false);
  };

  const handleSubmitUsernameChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (usernameSubmitting) return;
    setUsernameError(null);
    setUsernameSubmitting(true);
    try {
      await onChangeUsername({
        newUsername: draftUsername.trim(),
        password: confirmPassword,
      });
      setConfirmPassword('');
      setChangingUsername(false);
    } catch (err) {
      setUsernameError(
        err instanceof Error
          ? err.message
          : 'Could not update username. Your existing username remains unchanged.'
      );
    } finally {
      setUsernameSubmitting(false);
    }
  };

  const handleClearCache = () => {
    onUpdateSettings({ cacheSizeMb: 12 });
    setCacheNotice('Cleared 136 MB of temporary media cache.');
    window.setTimeout(() => setCacheNotice(null), 2600);
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-[#101114] text-white overflow-y-auto pb-24 md:pb-8">
      <header className="sticky top-0 z-20 bg-[#101114] text-white px-page-margin md:px-6 pt-3.5 pb-3 border-b border-white/15 flex items-center gap-3">
        <BrandLogo size="sm" />
        <div className="min-w-0">
          <h1 className="font-headline text-title-lg text-white tracking-tight leading-tight">
            Settings
          </h1>
          <p className="font-body text-[11px] text-white/65 tracking-wide leading-tight mt-0.5">
            Usman Messenger · Private. Secure. Connected.
          </p>
        </div>
      </header>

      <div className="max-w-3xl w-full mx-auto px-page-margin md:px-6 py-5 space-y-6">
        {/* Profile Card */}
        <section className="p-4 sm:p-5 rounded-2xl bg-white/[0.04] border border-white/15 space-y-4">
          {editingProfile ? (
            <form onSubmit={handleSaveProfile} className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-title text-title-md text-white">
                  Edit profile
                </h2>
                <button
                  type="button"
                  onClick={() => setEditingProfile(false)}
                  className="font-label text-label-md text-white/70 hover:text-white"
                >
                  Cancel
                </button>
              </div>
              <div className="px-3 py-2 rounded-xl bg-white/[0.03] border border-white/10 flex items-center justify-between gap-2">
                <span className="font-body text-label-sm text-white/70">
                  Registered @username (protected)
                </span>
                <span className="font-mono text-label-md text-[#C6A66B]">
                  {settings.username}
                </span>
              </div>
              <div>
                <label className="block font-label text-label-sm text-white/85 mb-1">
                  Display name
                </label>
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  className="w-full rounded-xl bg-white/[0.05] border border-white/15 px-3 py-2 font-body text-body-md text-white focus:outline-none focus:border-[#C6A66B]"
                />
              </div>
              <div>
                <label className="block font-label text-label-sm text-white/85 mb-1">
                  About
                </label>
                <input
                  type="text"
                  value={draftAbout}
                  onChange={(e) => setDraftAbout(e.target.value)}
                  className="w-full rounded-xl bg-white/[0.05] border border-white/15 px-3 py-2 font-body text-body-md text-white focus:outline-none focus:border-[#C6A66B]"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#C6A66B] hover:bg-white text-[#101114] font-label text-label-md transition-colors"
                >
                  Save changes
                </button>
              </div>
            </form>
          ) : changingUsername ? (
            <form onSubmit={handleSubmitUsernameChange} className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <MaterialIcon name="alternate_email" className="text-title-md text-[#C6A66B]" />
                  <h2 className="font-title text-title-md text-white">
                    Change registered username
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setChangingUsername(false);
                    setUsernameError(null);
                    setConfirmPassword('');
                  }}
                  className="font-label text-label-md text-white/70 hover:text-white"
                >
                  Cancel
                </button>
              </div>
              <p className="font-body text-body-sm text-white/70">
                Your current username <span className="font-mono text-[#C6A66B]">{settings.username}</span> stays locked to your account until a new unique handle is verified and confirmed with your password.
              </p>
              <div>
                <label className="block font-label text-label-sm text-white/85 mb-1">
                  New @username
                </label>
                <input
                  type="text"
                  required
                  value={draftUsername}
                  onChange={(e) => setDraftUsername(e.target.value)}
                  placeholder="@new.username"
                  className="w-full rounded-xl bg-white/[0.05] border border-white/15 px-3 py-2 font-mono text-body-md text-white focus:outline-none focus:border-[#C6A66B]"
                />
                {draftUsername.trim().length > 0 && (
                  <div className="mt-1.5 min-h-[18px]">
                    {usernameStatus.checking ? (
                      <span className="font-body text-label-sm text-white/65">
                        Checking availability...
                      </span>
                    ) : usernameStatus.result ? (
                      usernameStatus.result.isCurrent ? (
                        <span className="font-body text-label-sm text-white/75">
                          This is already your registered @username.
                        </span>
                      ) : usernameStatus.result.valid && usernameStatus.result.available ? (
                        <span className="font-body text-label-sm text-[#C6A66B]">
                          {usernameStatus.result.normalized} is available.
                        </span>
                      ) : (
                        <span className="font-body text-label-sm text-white">
                          {usernameStatus.result.reason}
                        </span>
                      )
                    ) : null}
                  </div>
                )}
              </div>
              <div>
                <label className="block font-label text-label-sm text-white/85 mb-1">
                  Current password
                </label>
                <input
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Enter your password to confirm"
                  className="w-full rounded-xl bg-white/[0.05] border border-white/15 px-3 py-2 font-body text-body-md text-white focus:outline-none focus:border-[#C6A66B]"
                />
              </div>
              {usernameError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-white/[0.06] border border-[#C6A66B] flex items-start gap-2"
                >
                  <MaterialIcon name="error_outline" className="text-title-md text-[#C6A66B] shrink-0" />
                  <p className="font-body text-body-sm text-white">{usernameError}</p>
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="submit"
                  disabled={usernameSubmitting}
                  className="px-4 py-2 rounded-xl bg-[#C6A66B] hover:bg-white text-[#101114] font-label text-label-md transition-colors disabled:opacity-50"
                >
                  {usernameSubmitting ? 'Updating...' : 'Confirm username change'}
                </button>
              </div>
            </form>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <Avatar name={settings.displayName} initials={initials} size="lg" />
                  <div className="min-w-0">
                    <h2 className="font-title text-title-lg text-white truncate">
                      {settings.displayName}
                    </h2>
                    <p className="font-mono text-body-sm text-[#C6A66B] truncate tabular-nums">
                      {settings.username} · {settings.phone}
                    </p>
                    <p className="font-mono text-label-sm text-white/65 truncate tabular-nums">
                      User ID: {userId}
                    </p>
                    <p className="font-body text-body-sm text-white/70 truncate mt-0.5">
                      {settings.about}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={onOpenQr}
                    aria-label="My QR code"
                    className="w-10 h-10 rounded-xl flex items-center justify-center text-[#C6A66B] hover:bg-white/[0.08] transition-colors"
                  >
                    <MaterialIcon name="qr_code_2" className="text-headline-md" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftName(settings.displayName);
                      setDraftAbout(settings.about);
                      setEditingProfile(true);
                    }}
                    aria-label="Edit profile"
                    className="w-10 h-10 rounded-xl flex items-center justify-center text-[#C6A66B] hover:bg-white/[0.08] transition-colors"
                  >
                    <MaterialIcon name="edit" className="text-title-lg" />
                  </button>
                </div>
              </div>

              <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-white/75">
                  <MaterialIcon name="verified_user" className="text-title-md text-[#C6A66B]" />
                  <span className="font-body text-body-sm">
                    Permanently registered to your account ID
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDraftUsername(settings.username);
                    setConfirmPassword('');
                    setUsernameError(null);
                    setChangingUsername(true);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-white/[0.05] border border-white/15 hover:border-[#C6A66B] font-label text-label-sm text-white transition-colors"
                >
                  Change @username
                </button>
              </div>
            </>
          )}
        </section>

        {/* Appearance */}
        <section className="rounded-2xl bg-white/[0.04] border border-white/15 divide-y divide-white/10 overflow-hidden">
          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <MaterialIcon
                name={isDarkMode ? 'contrast' : 'tonality'}
                className="text-headline-md text-[#C6A66B]"
              />
              <div>
                <p className="font-title text-title-md text-white">
                  High-contrast incoming bubbles
                </p>
                <p className="font-body text-body-sm text-white/65">
                  {isDarkMode ? 'Crisp White incoming contrast active' : 'Classic Black, White & Champagne Gold active'}
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={isDarkMode}
              onClick={onToggleDarkMode}
              className={`w-12 h-7 rounded-full p-1 transition-colors flex items-center border ${
                isDarkMode
                  ? 'bg-[#C6A66B] border-[#C6A66B] justify-end'
                  : 'bg-white/[0.08] border-white/20 justify-start'
              }`}
            >
              <span
                className={`w-5 h-5 rounded-full shadow-xs ${
                  isDarkMode ? 'bg-[#101114]' : 'bg-white'
                }`}
              />
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenE2ee}
            className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/[0.05] transition-colors"
          >
            <div className="flex items-center gap-3">
              <MaterialIcon
                name="verified_user"
                className="text-headline-md text-[#C6A66B]"
              />
              <div>
                <p className="font-title text-title-md text-white">
                  Encryption &amp; safety keys
                </p>
                <p className="font-body text-body-sm text-white/65">
                  Inspect Signal-grade identity keys for your devices
                </p>
              </div>
            </div>
            <MaterialIcon
              name="chevron_right"
              className="text-title-lg text-[#C6A66B]"
            />
          </button>
        </section>

        {/* Privacy & Notifications */}
        <section className="rounded-2xl bg-white/[0.04] border border-white/15 divide-y divide-white/10">
          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div>
              <p className="font-title text-title-md text-white">
                Read receipts
              </p>
              <p className="font-body text-body-sm text-white/65">
                Show champagne gold double ticks when you open and read messages
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.readReceipts}
              onClick={() => onUpdateSettings({ readReceipts: !settings.readReceipts })}
              className={`w-12 h-7 rounded-full p-1 transition-colors flex items-center shrink-0 border ${
                settings.readReceipts
                  ? 'bg-[#C6A66B] border-transparent justify-end'
                  : 'bg-white/[0.08] border-white/20 justify-start'
              }`}
            >
              <span
                className={`w-5 h-5 rounded-full shadow-xs ${
                  settings.readReceipts ? 'bg-[#101114]' : 'bg-white'
                }`}
              />
            </button>
          </div>

          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div>
              <p className="font-title text-title-md text-white">
                Last seen &amp; online
              </p>
              <p className="font-body text-body-sm text-white/65">
                Who can see when you were last active
              </p>
            </div>
            <select
              aria-label="Last seen visibility"
              value={settings.lastSeenVisibility}
              onChange={(e) =>
                onUpdateSettings({
                  lastSeenVisibility: e.target.value as UserSettings['lastSeenVisibility'],
                })
              }
              className="rounded-xl bg-[#101114] border border-white/20 px-3 py-1.5 font-label text-label-md text-white focus:outline-none focus:border-[#C6A66B]"
            >
              <option value="Everyone">Everyone</option>
              <option value="Contacts">Contacts</option>
              <option value="Nobody">Nobody</option>
            </select>
          </div>

          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div>
              <p className="font-title text-title-md text-white">
                Default disappearing timer
              </p>
              <p className="font-body text-body-sm text-white/65">
                Auto-expire new conversations
              </p>
            </div>
            <select
              aria-label="Disappearing messages timer"
              value={settings.disappearingTimer}
              onChange={(e) =>
                onUpdateSettings({
                  disappearingTimer: e.target.value as UserSettings['disappearingTimer'],
                })
              }
              className="rounded-xl bg-[#101114] border border-white/20 px-3 py-1.5 font-label text-label-md text-white focus:outline-none focus:border-[#C6A66B]"
            >
              <option value="Off">Off</option>
              <option value="24 hours">24 hours</option>
              <option value="7 days">7 days</option>
              <option value="90 days">90 days</option>
            </select>
          </div>

          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div>
              <p className="font-title text-title-md text-white">
                Message tones
              </p>
              <p className="font-body text-body-sm text-white/65">
                Play subtle sound on incoming messages
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.messageTones}
              onClick={() => onUpdateSettings({ messageTones: !settings.messageTones })}
              className={`w-12 h-7 rounded-full p-1 transition-colors flex items-center shrink-0 border ${
                settings.messageTones
                  ? 'bg-[#C6A66B] border-transparent justify-end'
                  : 'bg-white/[0.08] border-white/20 justify-start'
              }`}
            >
              <span
                className={`w-5 h-5 rounded-full shadow-xs ${
                  settings.messageTones ? 'bg-[#101114]' : 'bg-white'
                }`}
              />
            </button>
          </div>
        </section>

        {/* Storage & Cache */}
        <section className="p-4 sm:p-5 rounded-2xl bg-white/[0.04] border border-white/15 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="font-title text-title-md text-white">
                Storage &amp; data
              </h3>
              <p className="font-body text-body-sm text-white/65 tabular-nums">
                {settings.cacheSizeMb} MB cached locally
              </p>
            </div>
            <button
              type="button"
              onClick={handleClearCache}
              className="px-4 py-1.5 rounded-xl bg-white/[0.06] border border-white/20 font-label text-label-md text-white hover:border-[#C6A66B] transition-colors"
            >
              Clear cache
            </button>
          </div>

          <div className="w-full h-2.5 rounded-full bg-white/[0.06] overflow-hidden flex border border-white/15">
            <div className="h-full bg-[#C6A66B] w-[45%]" />
            <div className="h-full bg-white w-[28%]" />
            <div className="h-full bg-white/30 w-[17%]" />
          </div>

          <div className="flex flex-wrap items-center gap-4 text-body-sm text-white/65 tabular-nums">
            <span>Photos · 68 MB</span>
            <span aria-hidden="true">·</span>
            <span>Voice Notes · 41 MB</span>
            <span aria-hidden="true">·</span>
            <span>Documents · 27 MB</span>
          </div>

          {cacheNotice && (
            <p className="font-label text-label-sm text-[#C6A66B]">
              {cacheNotice}
            </p>
          )}
        </section>

        {/* Account Session */}
        <section className="p-4 sm:p-5 rounded-2xl bg-white/[0.04] border border-white/15 flex items-center justify-between gap-3">
          <div>
            <h3 className="font-title text-title-md text-white">
              Account session
            </h3>
            <p className="font-body text-body-sm text-white/65">
              Signed in to Usman Messenger as {settings.username}
            </p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="px-4 py-2 rounded-xl bg-white/[0.08] border border-white/25 text-white font-label text-label-md hover:bg-white hover:text-[#101114] transition-colors"
          >
            Sign out
          </button>
        </section>

        <footer className="text-center py-2">
          <p className="font-label text-label-sm text-[#C6A66B]">
            Usman Messenger · Private. Secure. Connected.
          </p>
        </footer>
      </div>
    </div>
  );
};
