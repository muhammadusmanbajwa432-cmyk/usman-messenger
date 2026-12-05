import React, { useEffect, useState } from 'react';
import { api, AuthResponse, UsernameAvailabilityResponse } from '../utils/api';
import { BrandLogo } from './BrandLogo';
import { MaterialIcon } from './MaterialIcon';

interface AuthViewProps {
  initialInviteCode?: string | null;
  onAuthenticated: (auth: AuthResponse) => Promise<void> | void;
}

export const AuthView: React.FC<AuthViewProps> = ({
  initialInviteCode,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>(
    initialInviteCode ? 'register' : 'login'
  );
  const [identifier, setIdentifier] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [inviteInfo, setInviteInfo] = useState<{
    inviterName: string;
    phone: string;
  } | null>(null);
  const [usernameStatus, setUsernameStatus] = useState<{
    checking: boolean;
    result: UsernameAvailabilityResponse | null;
    networkError?: boolean;
  }>({ checking: false, result: null });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!initialInviteCode) return;
    api
      .getInvite(initialInviteCode)
      .then((details) => {
        setInviteInfo({ inviterName: details.inviterName, phone: details.phone });
        setPhone(details.phone);
        setDisplayName(details.contactName);
        setMode('register');
      })
      .catch(() => {});
  }, [initialInviteCode]);

  useEffect(() => {
    if (mode !== 'register') {
      setUsernameStatus({ checking: false, result: null });
      return;
    }

    const trimmed = username.trim();
    if (!trimmed) {
      setUsernameStatus({ checking: false, result: null });
      return;
    }

    let cancelled = false;
    setUsernameStatus((prev) => ({ ...prev, checking: true, networkError: false }));

    const timer = window.setTimeout(() => {
      api
        .checkUsernameAvailability(trimmed)
        .then((res) => {
          if (!cancelled) {
            setUsernameStatus({ checking: false, result: res, networkError: false });
          }
        })
        .catch(() => {
          if (!cancelled) {
            setUsernameStatus({ checking: false, result: null, networkError: true });
          }
        });
    }, 260);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [mode, username]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        const res = await api.login({
          identifier: identifier.trim(),
          password,
        });
        if (!res?.user?.id || !res?.user?.username) {
          throw new Error('Could not verify your account profile from the server. Please try again.');
        }
        await onAuthenticated(res);
      } else {
        const trimmedUsername = username.trim();
        if (usernameStatus.result && (!usernameStatus.result.valid || !usernameStatus.result.available)) {
          throw new Error(
            usernameStatus.result.reason || 'Choose a different available @username before continuing.'
          );
        }

        const res = await api.register({
          displayName: displayName.trim(),
          phone: phone.trim(),
          username: trimmedUsername,
          password,
          inviteCode: initialInviteCode ?? undefined,
        });
        if (!res?.user?.id || !res?.user?.username) {
          throw new Error('Could not confirm permanent username registration in the database.');
        }
        await onAuthenticated(res);
      }
    } catch (err) {
      const fallbackMsg =
        mode === 'register'
          ? 'Could not complete registration. Your details were preserved — check your connection and try again.'
          : 'Sign in failed. Please check your details and try again.';
      setError(err instanceof Error ? err.message : fallbackMsg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#101114] text-white flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-2xl bg-[#101114] border border-white/15 shadow-2xl overflow-hidden animate-surface-in">
        <div className="px-6 py-6 border-b border-white/15 flex items-center gap-4 bg-[#101114] text-white">
          <BrandLogo size="lg" />
          <div className="min-w-0">
            <h1 className="font-headline text-headline-md text-white tracking-tight">
              Usman Messenger
            </h1>
            <p className="font-body text-body-sm text-white/70 tracking-wide">
              Private. Secure. Connected.
            </p>
          </div>
        </div>

        <div className="p-6 space-y-5 bg-white/[0.02]">
          {inviteInfo && (
            <div className="p-3.5 rounded-xl bg-white/[0.05] border border-[#C6A66B]/45">
              <p className="font-body text-body-sm text-white">
                <strong className="font-semibold text-[#C6A66B]">{inviteInfo.inviterName}</strong> invited you to
                join Usman Messenger. Create your account below to start messaging.
              </p>
            </div>
          )}

          <div
            role="tablist"
            aria-label="Account mode"
            className="grid grid-cols-2 p-1 rounded-xl bg-[#101114] border border-white/15"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`min-h-[40px] py-2 rounded-lg font-label text-label-md whitespace-nowrap transition-all duration-150 ${
                mode === 'login'
                  ? 'bg-[#C6A66B] text-[#101114] shadow-xs'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`min-h-[40px] py-2 rounded-lg font-label text-label-md whitespace-nowrap transition-all duration-150 ${
                mode === 'register'
                  ? 'bg-[#C6A66B] text-[#101114] shadow-xs'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              Create account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'login' ? (
              <div>
                <label className="block font-label text-label-sm text-white/85 mb-1.5">
                  Phone number or @username
                </label>
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="+92 300 555 0142 or @usman"
                  className="w-full rounded-xl bg-white/[0.05] border border-white/15 px-3.5 py-2.5 font-body text-body-md text-white placeholder:text-white/40 focus:outline-none focus:border-[#C6A66B] transition-colors"
                />
              </div>
            ) : (
              <>
                <div>
                  <label className="block font-label text-label-sm text-white/85 mb-1.5">
                    Full name
                  </label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g., Zainab Khawaja"
                    className="w-full rounded-xl bg-white/[0.05] border border-white/15 px-3.5 py-2.5 font-body text-body-md text-white placeholder:text-white/40 focus:outline-none focus:border-[#C6A66B] transition-colors"
                  />
                </div>

                <div>
                  <label className="block font-label text-label-sm text-white/85 mb-1.5">
                    Phone number
                  </label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+92 321 555 0183"
                    className="w-full rounded-xl bg-white/[0.05] border border-white/15 px-3.5 py-2.5 font-mono text-body-sm tabular-nums text-white placeholder:text-white/40 focus:outline-none focus:border-[#C6A66B] transition-colors"
                  />
                </div>

                <div>
                  <label className="block font-label text-label-sm text-white/85 mb-1.5">
                    @username
                  </label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="@zainab.k"
                    className="w-full rounded-xl bg-white/[0.05] border border-white/15 px-3.5 py-2.5 font-mono text-body-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#C6A66B] transition-colors"
                  />
                  {username.trim().length > 0 && (
                    <div className="mt-1.5 flex items-center gap-1.5 min-h-[18px]">
                      {usernameStatus.checking ? (
                        <span className="font-body text-label-sm text-white/65">
                          Checking username availability...
                        </span>
                      ) : usernameStatus.result ? (
                        usernameStatus.result.valid && usernameStatus.result.available ? (
                          <>
                            <MaterialIcon
                              name="verified"
                              className="text-label-md text-[#C6A66B] shrink-0"
                            />
                            <span className="font-body text-label-sm text-[#C6A66B]">
                              {usernameStatus.result.normalized} is available and will be saved permanently.
                            </span>
                          </>
                        ) : (
                          <>
                            <MaterialIcon
                              name="block"
                              className="text-label-md text-white shrink-0"
                            />
                            <span className="font-body text-label-sm text-white/90">
                              {usernameStatus.result.reason}
                            </span>
                          </>
                        )
                      ) : usernameStatus.networkError ? (
                        <span className="font-body text-label-sm text-white/65">
                          Availability will be verified on submit.
                        </span>
                      ) : null}
                    </div>
                  )}
                </div>
              </>
            )}

            <div>
              <label className="block font-label text-label-sm text-white/85 mb-1.5">
                Password
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full rounded-xl bg-white/[0.05] border border-white/15 px-3.5 py-2.5 font-body text-body-md text-white placeholder:text-white/40 focus:outline-none focus:border-[#C6A66B] transition-colors"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-white/[0.06] border border-[#C6A66B] flex items-start gap-2.5"
              >
                <MaterialIcon name="error_outline" className="text-title-md text-[#C6A66B] shrink-0 mt-0.5" />
                <p className="font-body text-body-sm text-white">
                  {error}
                </p>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[44px] py-2.5 rounded-xl bg-[#C6A66B] hover:bg-white text-[#101114] font-label text-label-lg active:scale-[0.99] transition-all duration-150 disabled:opacity-50"
            >
              {submitting
                ? mode === 'login'
                  ? 'Signing in...'
                  : 'Registering & saving...'
                : mode === 'login'
                  ? 'Sign in'
                  : 'Create account'}
            </button>
          </form>

          <div className="flex items-center justify-center gap-2 text-white/70 pt-3 border-t border-white/10">
            <MaterialIcon name="lock" className="text-label-md text-[#C6A66B]" />
            <span className="font-label text-label-sm">
              Unique User ID &amp; permanent username stored in database
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
