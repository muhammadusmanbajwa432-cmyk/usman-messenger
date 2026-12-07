import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  CallEntry,
  ChatConversation,
  ChatMessage,
  MessageAttachment,
  MessageKind,
  MessageStatus,
  RegisteredUserSummary,
  SavedContact,
  UserAccount,
  UserSettings,
} from '../src/types.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const DB_PATH = path.resolve(DATA_DIR, 'rabt.db');

export class AppError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function normalizePhone(phone: string): string {
  const trimmed = phone.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  return hasPlus ? `+${digits}` : digits;
}

export function phoneDigitsOnly(phone: string): string {
  return phone.replace(/\D/g, '');
}

export function validatePhone(rawPhone: string): {
  valid: boolean;
  error?: string;
  normalized: string;
} {
  const trimmed = rawPhone.trim();
  if (!trimmed) {
    return { valid: false, error: 'Phone number is required.', normalized: '' };
  }
  if (!/^[+\d\s\-()]+$/.test(trimmed)) {
    return {
      valid: false,
      error: 'Phone number can only contain digits, +, spaces, hyphens, and parentheses.',
      normalized: '',
    };
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) {
    return {
      valid: false,
      error: 'Phone number must be between 7 and 15 digits.',
      normalized: '',
    };
  }
  return { valid: true, normalized: normalizePhone(trimmed) };
}

export function normalizeUsername(username: string): string {
  const trimmed = username.trim().toLowerCase().replace(/\s+/g, '.');
  if (!trimmed) return '';
  const cleaned = trimmed.replace(/[^a-z0-9._@]/g, '');
  if (!cleaned || cleaned === '@') return '';
  return cleaned.startsWith('@') ? cleaned : `@${cleaned}`;
}

export function validateUsername(rawUsername: string): {
  valid: boolean;
  error?: string;
  normalized: string;
} {
  const trimmed = typeof rawUsername === 'string' ? rawUsername.trim() : '';
  if (!trimmed) {
    return {
      valid: false,
      error: 'Username is required.',
      normalized: '',
    };
  }
  const body = trimmed.startsWith('@') ? trimmed.slice(1) : trimmed;
  if (!body || body.startsWith('@')) {
    return {
      valid: false,
      error: 'Enter a valid @username using letters, numbers, dots, or underscores.',
      normalized: '',
    };
  }
  if (/\s/.test(body)) {
    return {
      valid: false,
      error: 'Username cannot contain spaces.',
      normalized: '',
    };
  }
  if (!/^[a-zA-Z0-9._]+$/.test(body)) {
    return {
      valid: false,
      error: 'Username may only contain letters, numbers, dots, and underscores.',
      normalized: '',
    };
  }
  if (body.length < 3 || body.length > 30) {
    return {
      valid: false,
      error: 'Username must be 3 to 30 characters (letters, numbers, dots, underscores).',
      normalized: '',
    };
  }
  return { valid: true, normalized: `@${body.toLowerCase()}` };
}

export function getInitials(name: string): string {
  const initials = name
    .trim()
    .split(/\s+/)
    .map((p) => p[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return initials || 'RB';
}

function generateSafetyNumber(): string {
  const parts: string[] = [];
  for (let i = 0; i < 6; i += 1) {
    const n = crypto.randomInt(10000, 99999);
    parts.push(String(n));
  }
  return parts.join(' ');
}

function formatTimeLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatCallTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  const timeStr = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (sameDay) return `Today, ${timeStr}`;
  return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${timeStr}`;
}

function formatDurationSeconds(seconds: number | null | undefined): string | undefined {
  if (seconds === null || seconds === undefined || seconds <= 0) return undefined;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function hashPassword(password: string, saltHex?: string): { hash: string; salt: string } {
  const salt = saltHex ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  const { hash } = hashPassword(password, salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  // Detect legacy v1 schema (single-user without users table) and cleanly reset to multi-user schema
  const usersTableExists = db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'users'`)
    .get() as { name: string } | undefined;

  if (!usersTableExists) {
    db.exec(`
      DROP TABLE IF EXISTS messages;
      DROP TABLE IF EXISTS conversations;
      DROP TABLE IF EXISTS contacts;
      DROP TABLE IF EXISTS app_settings;
    `);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      username TEXT NOT NULL,
      normalized_username TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL,
      normalized_phone TEXT NOT NULL UNIQUE,
      phone_digits TEXT NOT NULL UNIQUE,
      about TEXT NOT NULL DEFAULT 'Hey there! I am using Usman Messenger.',
      avatar_url TEXT,
      initials TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      safety_number TEXT NOT NULL,
      last_seen TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_settings (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      read_receipts INTEGER NOT NULL DEFAULT 1,
      last_seen_visibility TEXT NOT NULL DEFAULT 'Everyone',
      disappearing_timer TEXT NOT NULL DEFAULT 'Off',
      message_tones INTEGER NOT NULL DEFAULT 1,
      group_notifications INTEGER NOT NULL DEFAULT 1,
      show_previews INTEGER NOT NULL DEFAULT 1,
      cache_size_mb INTEGER NOT NULL DEFAULT 24,
      is_dark_mode INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS contacts (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      normalized_phone TEXT NOT NULL,
      phone_digits TEXT NOT NULL,
      username TEXT NOT NULL,
      normalized_username TEXT NOT NULL,
      about TEXT,
      initials TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(owner_user_id, phone_digits)
    );

    CREATE TABLE IF NOT EXISTS invites (
      id TEXT PRIMARY KEY,
      inviter_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      contact_id TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
      phone TEXT NOT NULL,
      phone_digits TEXT NOT NULL,
      invite_code TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      accepted_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      UNIQUE(inviter_user_id, contact_id)
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      is_group INTEGER NOT NULL DEFAULT 0,
      title TEXT,
      username TEXT,
      about TEXT,
      direct_key TEXT UNIQUE,
      safety_number TEXT NOT NULL,
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversation_participants (
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      is_muted INTEGER NOT NULL DEFAULT 0,
      is_archived INTEGER NOT NULL DEFAULT 0,
      marked_unread INTEGER NOT NULL DEFAULT 0,
      joined_at TEXT NOT NULL,
      PRIMARY KEY (conversation_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TEXT NOT NULL,
      attachment_json TEXT,
      reply_to_json TEXT,
      seq INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS message_receipts (
      message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      delivered_at TEXT,
      opened_locally_at TEXT,
      read_at TEXT,
      PRIMARY KEY (message_id, recipient_id)
    );

    CREATE TABLE IF NOT EXISTS message_reactions (
      message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      PRIMARY KEY (message_id, user_id, emoji)
    );

    CREATE TABLE IF NOT EXISTS message_stars (
      message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (message_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS calls (
      id TEXT PRIMARY KEY,
      caller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      callee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
      call_type TEXT NOT NULL,
      status TEXT NOT NULL,
      started_at TEXT NOT NULL,
      answered_at TEXT,
      ended_at TEXT,
      duration_seconds INTEGER,
      hidden_for_caller INTEGER NOT NULL DEFAULT 0,
      hidden_for_callee INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS usernames (
      normalized_username TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      change_count INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_usernames_user_id ON usernames(user_id);

    INSERT OR IGNORE INTO usernames (
      normalized_username, username, user_id, created_at, updated_at, change_count
    )
    SELECT normalized_username, username, id, created_at, created_at, 0
    FROM users;
  `);

  dbInstance = db;
  return db;
}

function rowToUserAccount(row: Record<string, unknown>): UserAccount {
  return {
    id: String(row.id),
    displayName: String(row.display_name),
    username: String(row.username),
    phone: String(row.phone),
    about: String(row.about),
    avatarUrl: row.avatar_url ? String(row.avatar_url) : undefined,
    initials: String(row.initials),
    safetyNumber: String(row.safety_number),
    createdAt: String(row.created_at),
  };
}

function rowToRegisteredSummary(
  row: Record<string, unknown>,
  onlineSet?: Set<string>
): RegisteredUserSummary {
  const id = String(row.id);
  const isOnline = onlineSet ? onlineSet.has(id) : false;
  return {
    id,
    displayName: String(row.display_name),
    username: String(row.username),
    phone: String(row.phone),
    about: String(row.about),
    avatarUrl: row.avatar_url ? String(row.avatar_url) : undefined,
    initials: String(row.initials),
    isOnline,
    lastSeen: isOnline
      ? undefined
      : row.last_seen
        ? `Last seen ${formatCallTimestamp(String(row.last_seen))}`
        : undefined,
    safetyNumber: String(row.safety_number),
  };
}

export function getUserSettings(userId: string): {
  settings: UserSettings;
  isDarkMode: boolean;
} {
  const db = getDb();
  const userRow = db
    .prepare('SELECT display_name, username, about, phone FROM users WHERE id = ?')
    .get(userId) as Record<string, unknown> | undefined;

  if (!userRow) {
    throw new AppError('User not found.', 404);
  }

  let sRow = db
    .prepare('SELECT * FROM user_settings WHERE user_id = ?')
    .get(userId) as Record<string, unknown> | undefined;

  if (!sRow) {
    db.prepare('INSERT OR IGNORE INTO user_settings (user_id, is_dark_mode) VALUES (?, 0)').run(userId);
    sRow = db
      .prepare('SELECT * FROM user_settings WHERE user_id = ?')
      .get(userId) as Record<string, unknown>;
  }

  return {
    settings: {
      displayName: String(userRow.display_name),
      username: String(userRow.username),
      about: String(userRow.about),
      phone: String(userRow.phone),
      readReceipts: Boolean(sRow.read_receipts),
      lastSeenVisibility: String(sRow.last_seen_visibility) as UserSettings['lastSeenVisibility'],
      disappearingTimer: String(sRow.disappearing_timer) as UserSettings['disappearingTimer'],
      messageTones: Boolean(sRow.message_tones),
      groupNotifications: Boolean(sRow.group_notifications),
      showPreviews: Boolean(sRow.show_previews),
      cacheSizeMb: Number(sRow.cache_size_mb),
    },
    isDarkMode: Boolean(sRow.is_dark_mode),
  };
}

export function updateUserSettings(
  userId: string,
  patch: Partial<UserSettings> & { isDarkMode?: boolean }
): { user: UserAccount; settings: UserSettings; isDarkMode: boolean } {
  const db = getDb();
  const current = getUserSettings(userId);

  if (
    typeof patch.username === 'string' &&
    normalizeUsername(patch.username) !== current.settings.username
  ) {
    throw new AppError(
      'Usernames are permanently protected and can only be updated via the explicit username change flow.',
      400
    );
  }

  db.exec('BEGIN');
  try {
    if (typeof patch.displayName === 'string' && patch.displayName.trim()) {
      const nextName = patch.displayName.trim().slice(0, 80);
      db.prepare('UPDATE users SET display_name = ?, initials = ? WHERE id = ?').run(
        nextName,
        getInitials(nextName),
        userId
      );
    }
    if (typeof patch.about === 'string') {
      db.prepare('UPDATE users SET about = ? WHERE id = ?').run(
        patch.about.trim().slice(0, 160),
        userId
      );
    }

    const nextReadReceipts =
      typeof patch.readReceipts === 'boolean' ? patch.readReceipts : current.settings.readReceipts;
    const nextLastSeen =
      patch.lastSeenVisibility ?? current.settings.lastSeenVisibility;
    const nextDisappearing =
      patch.disappearingTimer ?? current.settings.disappearingTimer;
    const nextTones =
      typeof patch.messageTones === 'boolean' ? patch.messageTones : current.settings.messageTones;
    const nextGroupNotif =
      typeof patch.groupNotifications === 'boolean'
        ? patch.groupNotifications
        : current.settings.groupNotifications;
    const nextPreviews =
      typeof patch.showPreviews === 'boolean' ? patch.showPreviews : current.settings.showPreviews;
    const nextCache =
      typeof patch.cacheSizeMb === 'number' ? patch.cacheSizeMb : current.settings.cacheSizeMb;
    const nextDark =
      typeof patch.isDarkMode === 'boolean' ? patch.isDarkMode : current.isDarkMode;

    db.prepare(
      `UPDATE user_settings
       SET read_receipts = ?,
           last_seen_visibility = ?,
           disappearing_timer = ?,
           message_tones = ?,
           group_notifications = ?,
           show_previews = ?,
           cache_size_mb = ?,
           is_dark_mode = ?
       WHERE user_id = ?`
    ).run(
      nextReadReceipts ? 1 : 0,
      nextLastSeen,
      nextDisappearing,
      nextTones ? 1 : 0,
      nextGroupNotif ? 1 : 0,
      nextPreviews ? 1 : 0,
      nextCache,
      nextDark ? 1 : 0,
      userId
    );

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<
    string,
    unknown
  >;
  const { settings, isDarkMode } = getUserSettings(userId);
  return {
    user: rowToUserAccount(userRow),
    settings,
    isDarkMode,
  };
}

function issueSessionToken(userId: string): string {
  const db = getDb();
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const now = new Date();
  const expires = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  db.prepare(
    `INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`
  ).run(tokenHash, userId, now.toISOString(), expires.toISOString());

  return token;
}

function isSqliteUniqueConstraintError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as { code?: string; message?: string };
  return (
    record.code === 'SQLITE_CONSTRAINT_UNIQUE' ||
    record.code === 'SQLITE_CONSTRAINT_PRIMARYKEY' ||
    record.code === 'SQLITE_CONSTRAINT' ||
    (typeof record.message === 'string' && record.message.includes('UNIQUE constraint failed'))
  );
}

export function checkUsernameAvailability(
  rawUsername: string,
  excludeUserId?: string
): {
  valid: boolean;
  available: boolean;
  normalized: string;
  isCurrent?: boolean;
  reason?: string;
} {
  const db = getDb();
  const check = validateUsername(rawUsername);
  if (!check.valid) {
    return {
      valid: false,
      available: false,
      normalized: '',
      reason: check.error || 'Invalid username.',
    };
  }

  const registryOwner = db
    .prepare('SELECT user_id FROM usernames WHERE normalized_username = ? LIMIT 1')
    .get(check.normalized) as { user_id: string } | undefined;

  const userTableOwner = db
    .prepare('SELECT id FROM users WHERE normalized_username = ? LIMIT 1')
    .get(check.normalized) as { id: string } | undefined;

  const ownerId = registryOwner?.user_id ?? userTableOwner?.id;

  if (ownerId) {
    if (excludeUserId && ownerId === excludeUserId) {
      return {
        valid: true,
        available: true,
        isCurrent: true,
        normalized: check.normalized,
      };
    }
    return {
      valid: true,
      available: false,
      normalized: check.normalized,
      reason: 'This @username is already permanently registered to another account.',
    };
  }

  return {
    valid: true,
    available: true,
    normalized: check.normalized,
  };
}

export function registerUser(input: {
  displayName: string;
  phone: string;
  username: string;
  password: string;
  about?: string;
  inviteCode?: string;
}): {
  user: UserAccount;
  token: string;
  settings: UserSettings;
  isDarkMode: boolean;
} {
  const db = getDb();
  const displayName = typeof input.displayName === 'string' ? input.displayName.trim() : '';
  if (!displayName || displayName.length > 80) {
    throw new AppError('Full name is required (max 80 characters).', 400);
  }

  const phoneCheck = validatePhone(typeof input.phone === 'string' ? input.phone : '');
  if (!phoneCheck.valid) {
    throw new AppError(phoneCheck.error || 'Invalid phone number.', 400);
  }

  const usernameCheck = validateUsername(
    typeof input.username === 'string' ? input.username : ''
  );
  if (!usernameCheck.valid) {
    throw new AppError(usernameCheck.error || 'Invalid username.', 400);
  }

  const password = typeof input.password === 'string' ? input.password : '';
  if (password.length < 6) {
    throw new AppError('Password must be at least 6 characters.', 400);
  }

  const digits = phoneDigitsOnly(input.phone);
  const id = `usr_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  const { hash, salt } = hashPassword(password);
  const initials = getInitials(displayName);
  const safetyNumber = generateSafetyNumber();
  const about = input.about?.trim() || 'Hey there! I am using Usman Messenger.';

  db.exec('BEGIN IMMEDIATE');
  try {
    const existingPhone = db
      .prepare('SELECT id FROM users WHERE phone_digits = ?')
      .get(digits) as { id: string } | undefined;
    if (existingPhone) {
      throw new AppError('An account with this phone number already exists.', 409);
    }

    const existingInRegistry = db
      .prepare('SELECT user_id FROM usernames WHERE normalized_username = ?')
      .get(usernameCheck.normalized) as { user_id: string } | undefined;
    const existingInUsers = db
      .prepare('SELECT id FROM users WHERE normalized_username = ?')
      .get(usernameCheck.normalized) as { id: string } | undefined;
    if (existingInRegistry || existingInUsers) {
      throw new AppError('This @username is already permanently registered to another account.', 409);
    }

    db.prepare(
      `INSERT INTO users (
        id, display_name, username, normalized_username, phone, normalized_phone, phone_digits,
        about, avatar_url, initials, password_hash, password_salt, safety_number, last_seen, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      displayName,
      usernameCheck.normalized,
      usernameCheck.normalized,
      input.phone.trim(),
      phoneCheck.normalized,
      digits,
      about,
      initials,
      hash,
      salt,
      safetyNumber,
      now,
      now
    );

    db.prepare(
      `INSERT INTO usernames (
        normalized_username, username, user_id, created_at, updated_at, change_count
      ) VALUES (?, ?, ?, ?, ?, 0)`
    ).run(usernameCheck.normalized, usernameCheck.normalized, id, now, now);

    db.prepare('INSERT INTO user_settings (user_id, is_dark_mode) VALUES (?, 0)').run(id);

    // Mark matching invites accepted
    db.prepare(
      `UPDATE invites
       SET accepted_by_user_id = ?
       WHERE phone_digits = ? OR (? != '' AND invite_code = ?)`
    ).run(id, digits, input.inviteCode?.trim() ?? '', input.inviteCode?.trim() ?? '');

    const persistedUsername = db
      .prepare('SELECT user_id, normalized_username FROM usernames WHERE user_id = ? AND normalized_username = ?')
      .get(id, usernameCheck.normalized) as { user_id: string; normalized_username: string } | undefined;
    if (!persistedUsername) {
      throw new AppError('Could not confirm permanent username storage in database.', 500);
    }

    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback error
    }
    if (err instanceof AppError) {
      throw err;
    }
    if (isSqliteUniqueConstraintError(err)) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('phone')) {
        throw new AppError('An account with this phone number already exists.', 409);
      }
      throw new AppError('This @username is already permanently registered to another account.', 409);
    }
    throw err;
  }

  const token = issueSessionToken(id);
  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>;
  const { settings, isDarkMode } = getUserSettings(id);

  return {
    user: rowToUserAccount(userRow),
    token,
    settings,
    isDarkMode,
  };
}

export function changeUserUsername(
  userId: string,
  input: { newUsername: string; password: string }
): {
  user: UserAccount;
  settings: UserSettings;
  isDarkMode: boolean;
  unchanged: boolean;
} {
  const db = getDb();
  const password = typeof input.password === 'string' ? input.password : '';
  if (!password) {
    throw new AppError('Enter your current password to confirm changing your username.', 400);
  }

  const usernameCheck = validateUsername(
    typeof input.newUsername === 'string' ? input.newUsername : ''
  );
  if (!usernameCheck.valid) {
    throw new AppError(usernameCheck.error || 'Invalid username.', 400);
  }

  const userRow = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(userId) as Record<string, unknown> | undefined;
  if (!userRow) {
    throw new AppError('Account not found.', 404);
  }

  if (!verifyPassword(password, String(userRow.password_hash), String(userRow.password_salt))) {
    throw new AppError('Incorrect password. Your existing username remains unchanged.', 401);
  }

  const currentNormalized = String(userRow.normalized_username);
  if (usernameCheck.normalized === currentNormalized) {
    const { settings, isDarkMode } = getUserSettings(userId);
    return {
      user: rowToUserAccount(userRow),
      settings,
      isDarkMode,
      unchanged: true,
    };
  }

  const now = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    const conflictRegistry = db
      .prepare('SELECT user_id FROM usernames WHERE normalized_username = ? AND user_id != ?')
      .get(usernameCheck.normalized, userId) as { user_id: string } | undefined;
    const conflictUsers = db
      .prepare('SELECT id FROM users WHERE normalized_username = ? AND id != ?')
      .get(usernameCheck.normalized, userId) as { id: string } | undefined;

    if (conflictRegistry || conflictUsers) {
      throw new AppError(
        'This @username is already permanently registered to another account. Your original username was kept.',
        409
      );
    }

    db.prepare('UPDATE users SET username = ?, normalized_username = ? WHERE id = ?').run(
      usernameCheck.normalized,
      usernameCheck.normalized,
      userId
    );

    const existingRegistry = db
      .prepare('SELECT user_id FROM usernames WHERE user_id = ?')
      .get(userId) as { user_id: string } | undefined;

    if (existingRegistry) {
      db.prepare(
        `UPDATE usernames
         SET normalized_username = ?, username = ?, updated_at = ?, change_count = change_count + 1
         WHERE user_id = ?`
      ).run(usernameCheck.normalized, usernameCheck.normalized, now, userId);
    } else {
      db.prepare(
        `INSERT INTO usernames (
          normalized_username, username, user_id, created_at, updated_at, change_count
        ) VALUES (?, ?, ?, ?, ?, 1)`
      ).run(
        usernameCheck.normalized,
        usernameCheck.normalized,
        userId,
        String(userRow.created_at),
        now
      );
    }

    const verified = db
      .prepare('SELECT user_id, normalized_username FROM usernames WHERE user_id = ? AND normalized_username = ?')
      .get(userId, usernameCheck.normalized) as { user_id: string; normalized_username: string } | undefined;
    if (!verified) {
      throw new AppError('Could not confirm username update in database.', 500);
    }

    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    if (err instanceof AppError) {
      throw err;
    }
    if (isSqliteUniqueConstraintError(err)) {
      throw new AppError(
        'This @username is already permanently registered to another account. Your original username was kept.',
        409
      );
    }
    throw err;
  }

  const updatedRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<
    string,
    unknown
  >;
  const { settings, isDarkMode } = getUserSettings(userId);

  return {
    user: rowToUserAccount(updatedRow),
    settings,
    isDarkMode,
    unchanged: false,
  };
}

export function loginUser(input: {
  identifier: string;
  password: string;
}): {
  user: UserAccount;
  token: string;
  settings: UserSettings;
  isDarkMode: boolean;
} {
  const db = getDb();
  const identifier = typeof input.identifier === 'string' ? input.identifier.trim() : '';
  const password = typeof input.password === 'string' ? input.password : '';

  if (!identifier || !password) {
    throw new AppError('Phone number (or @username) and password are required.', 400);
  }

  const normUsername = normalizeUsername(identifier);
  const digits = phoneDigitsOnly(identifier);

  let row = db
    .prepare(
      `SELECT * FROM users
       WHERE normalized_username = ?
          OR (? != '' AND phone_digits = ?)
       LIMIT 1`
    )
    .get(normUsername, digits, digits) as Record<string, unknown> | undefined;

  if (!row && normUsername) {
    row = db
      .prepare(
        `SELECT u.* FROM usernames un
         JOIN users u ON u.id = un.user_id
         WHERE un.normalized_username = ?
         LIMIT 1`
      )
      .get(normUsername) as Record<string, unknown> | undefined;
  }

  if (!row || !verifyPassword(password, String(row.password_hash), String(row.password_salt))) {
    throw new AppError('Invalid credentials. Check your phone/@username and password.', 401);
  }

  const userId = String(row.id);

  // Self-heal username registry record if missing for any legacy row
  db.prepare(
    `INSERT OR IGNORE INTO usernames (
      normalized_username, username, user_id, created_at, updated_at, change_count
    ) VALUES (?, ?, ?, ?, ?, 0)`
  ).run(
    String(row.normalized_username),
    String(row.username),
    userId,
    String(row.created_at),
    String(row.created_at)
  );

  const token = issueSessionToken(userId);
  const { settings, isDarkMode } = getUserSettings(userId);

  return {
    user: rowToUserAccount(row),
    token,
    settings,
    isDarkMode,
  };
}

export function authenticateToken(token: string | undefined | null): UserAccount | null {
  if (!token || typeof token !== 'string') return null;
  const db = getDb();
  const tokenHash = hashToken(token.trim());
  const now = new Date().toISOString();

  const row = db
    .prepare(
      `SELECT u.*
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`
    )
    .get(tokenHash, now) as Record<string, unknown> | undefined;

  if (!row) return null;
  return rowToUserAccount(row);
}

export function getAuthenticatedSessionContext(token: string | undefined | null): {
  user: UserAccount;
  token: string;
  settings: UserSettings;
  isDarkMode: boolean;
} | null {
  const cleanToken = typeof token === 'string' ? token.trim() : '';
  if (!cleanToken) return null;
  const user = authenticateToken(cleanToken);
  if (!user) return null;
  const { settings, isDarkMode } = getUserSettings(user.id);
  return {
    user,
    token: cleanToken,
    settings,
    isDarkMode,
  };
}

export function listConversationPeerIdsForUser(userId: string): string[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT DISTINCT cp2.user_id
       FROM conversation_participants cp1
       JOIN conversation_participants cp2 ON cp2.conversation_id = cp1.conversation_id
       WHERE cp1.user_id = ? AND cp2.user_id != ?`
    )
    .all(userId, userId) as { user_id: string }[];
  return rows.map((r) => r.user_id);
}

export function logoutSession(token: string): void {
  const db = getDb();
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token.trim()));
}

export function touchUserLastSeen(userId: string): void {
  const db = getDb();
  db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(
    new Date().toISOString(),
    userId
  );
}

export function getRegisteredUserById(
  userId: string,
  onlineSet?: Set<string>
): RegisteredUserSummary | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
    | Record<string, unknown>
    | undefined;
  return row ? rowToRegisteredSummary(row, onlineSet) : null;
}

export function searchRegisteredUsers(
  currentUserId: string,
  query = '',
  onlineSet?: Set<string>
): RegisteredUserSummary[] {
  const db = getDb();
  const q = query.trim().toLowerCase();

  if (!q) {
    const rows = db
      .prepare('SELECT * FROM users WHERE id != ? ORDER BY display_name ASC LIMIT 30')
      .all(currentUserId) as Record<string, unknown>[];
    return rows.map((r) => rowToRegisteredSummary(r, onlineSet));
  }

  const like = `%${q}%`;
  const digits = phoneDigitsOnly(q);
  const digitsLike = `%${digits}%`;

  const rows = db
    .prepare(
      `SELECT * FROM users
       WHERE id != ?
         AND (
           LOWER(display_name) LIKE ?
           OR LOWER(username) LIKE ?
           OR LOWER(phone) LIKE ?
           OR LOWER(id) = ?
           OR (LENGTH(?) > 0 AND phone_digits LIKE ?)
         )
       ORDER BY display_name ASC
       LIMIT 30`
    )
    .all(currentUserId, like, like, like, q, digits, digitsLike) as Record<string, unknown>[];

  return rows.map((r) => rowToRegisteredSummary(r, onlineSet));
}

function hydrateContactRow(
  db: DatabaseSync,
  row: Record<string, unknown>,
  onlineSet?: Set<string>
): SavedContact {
  const digits = String(row.phone_digits);
  const matchedUser = db
    .prepare('SELECT * FROM users WHERE phone_digits = ? LIMIT 1')
    .get(digits) as Record<string, unknown> | undefined;

  const inviteRow = db
    .prepare('SELECT invite_code, created_at FROM invites WHERE inviter_user_id = ? AND contact_id = ?')
    .get(String(row.owner_user_id), String(row.id)) as
    | { invite_code: string; created_at: string }
    | undefined;

  const registeredUserId = matchedUser ? String(matchedUser.id) : undefined;
  const isOnline = Boolean(registeredUserId && onlineSet?.has(registeredUserId));

  return {
    id: String(row.id),
    name: String(row.name),
    phone: String(row.phone),
    username: matchedUser
      ? String(matchedUser.username)
      : String(row.username),
    about: matchedUser
      ? String(matchedUser.about)
      : row.about
        ? String(row.about)
        : undefined,
    avatarUrl: matchedUser?.avatar_url ? String(matchedUser.avatar_url) : undefined,
    initials: String(row.initials),
    createdAt: String(row.created_at),
    isRegistered: Boolean(matchedUser),
    registeredUserId,
    registeredUsername: matchedUser ? String(matchedUser.username) : undefined,
    registeredDisplayName: matchedUser ? String(matchedUser.display_name) : undefined,
    isOnline,
    inviteCode: inviteRow?.invite_code,
    inviteCreatedAt: inviteRow?.created_at,
  };
}

export function listContacts(
  ownerUserId: string,
  query = '',
  onlineSet?: Set<string>
): SavedContact[] {
  const db = getDb();
  const q = query.trim().toLowerCase();

  if (!q) {
    const rows = db
      .prepare('SELECT * FROM contacts WHERE owner_user_id = ? ORDER BY created_at DESC')
      .all(ownerUserId) as Record<string, unknown>[];
    return rows.map((r) => hydrateContactRow(db, r, onlineSet));
  }

  const like = `%${q}%`;
  const digits = phoneDigitsOnly(q);
  const digitsLike = `%${digits}%`;

  const rows = db
    .prepare(
      `SELECT * FROM contacts
       WHERE owner_user_id = ?
         AND (
           LOWER(name) LIKE ?
           OR LOWER(username) LIKE ?
           OR LOWER(phone) LIKE ?
           OR (LENGTH(?) > 0 AND phone_digits LIKE ?)
         )
       ORDER BY created_at DESC`
    )
    .all(ownerUserId, like, like, like, digits, digitsLike) as Record<string, unknown>[];

  return rows.map((r) => hydrateContactRow(db, r, onlineSet));
}

export function createContact(
  ownerUserId: string,
  input: {
    name: string;
    phone: string;
    username?: string;
    about?: string;
  },
  onlineSet?: Set<string>
): SavedContact {
  const db = getDb();
  const cleanName = typeof input.name === 'string' ? input.name.trim() : '';
  if (!cleanName || cleanName.length > 80) {
    throw new AppError('Contact name is required (max 80 characters).', 400);
  }

  const phoneCheck = validatePhone(typeof input.phone === 'string' ? input.phone : '');
  if (!phoneCheck.valid) {
    throw new AppError(phoneCheck.error || 'Invalid phone number.', 400);
  }

  const cleanPhone = input.phone.trim();
  const digits = phoneDigitsOnly(cleanPhone);

  const duplicate = db
    .prepare('SELECT id, name FROM contacts WHERE owner_user_id = ? AND phone_digits = ?')
    .get(ownerUserId, digits) as { id: string; name: string } | undefined;

  if (duplicate) {
    throw new AppError(
      `A contact with this phone number already exists (${duplicate.name}).`,
      409
    );
  }

  const cleanUsername = normalizeUsername(
    input.username?.trim() || cleanName.replace(/\s+/g, '.')
  );
  const initials = getInitials(cleanName);
  const now = new Date().toISOString();
  const id = `ct_${crypto.randomUUID()}`;
  const about = input.about?.trim() || 'Saved contact';

  // Strictly only inserts into contacts; NEVER touches message_receipts or conversation unread state!
  db.prepare(
    `INSERT INTO contacts (
      id, owner_user_id, name, phone, normalized_phone, phone_digits,
      username, normalized_username, about, initials, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    ownerUserId,
    cleanName,
    cleanPhone,
    phoneCheck.normalized,
    digits,
    cleanUsername,
    cleanUsername,
    about,
    initials,
    now,
    now
  );

  const savedRow = db.prepare('SELECT * FROM contacts WHERE id = ?').get(id) as Record<
    string,
    unknown
  >;
  return hydrateContactRow(db, savedRow, onlineSet);
}

export function updateContact(
  ownerUserId: string,
  contactId: string,
  input: {
    name: string;
    phone: string;
    username?: string;
    about?: string;
  },
  onlineSet?: Set<string>
): SavedContact {
  const db = getDb();
  const existing = db
    .prepare('SELECT * FROM contacts WHERE id = ? AND owner_user_id = ?')
    .get(contactId, ownerUserId) as Record<string, unknown> | undefined;

  if (!existing) {
    throw new AppError('Contact not found.', 404);
  }

  const cleanName = typeof input.name === 'string' ? input.name.trim() : '';
  if (!cleanName || cleanName.length > 80) {
    throw new AppError('Contact name is required (max 80 characters).', 400);
  }

  const phoneCheck = validatePhone(typeof input.phone === 'string' ? input.phone : '');
  if (!phoneCheck.valid) {
    throw new AppError(phoneCheck.error || 'Invalid phone number.', 400);
  }

  const cleanPhone = input.phone.trim();
  const digits = phoneDigitsOnly(cleanPhone);

  const duplicate = db
    .prepare(
      'SELECT id, name FROM contacts WHERE owner_user_id = ? AND phone_digits = ? AND id != ?'
    )
    .get(ownerUserId, digits, contactId) as { id: string; name: string } | undefined;

  if (duplicate) {
    throw new AppError(
      `Another contact (${duplicate.name}) already uses this phone number.`,
      409
    );
  }

  const cleanUsername = normalizeUsername(
    input.username?.trim() || String(existing.username) || cleanName.replace(/\s+/g, '.')
  );
  const initials = getInitials(cleanName);
  const now = new Date().toISOString();
  const about = input.about?.trim() || (existing.about ? String(existing.about) : 'Saved contact');

  db.prepare(
    `UPDATE contacts
     SET name = ?, phone = ?, normalized_phone = ?, phone_digits = ?,
         username = ?, normalized_username = ?, about = ?, initials = ?, updated_at = ?
     WHERE id = ? AND owner_user_id = ?`
  ).run(
    cleanName,
    cleanPhone,
    phoneCheck.normalized,
    digits,
    cleanUsername,
    cleanUsername,
    about,
    initials,
    now,
    contactId,
    ownerUserId
  );

  const updated = db.prepare('SELECT * FROM contacts WHERE id = ?').get(contactId) as Record<
    string,
    unknown
  >;
  return hydrateContactRow(db, updated, onlineSet);
}

export function deleteContact(ownerUserId: string, contactId: string): { deleted: boolean } {
  const db = getDb();
  const res = db
    .prepare('DELETE FROM contacts WHERE id = ? AND owner_user_id = ?')
    .run(contactId, ownerUserId);
  if (res.changes === 0) {
    throw new AppError('Contact not found.', 404);
  }
  return { deleted: true };
}

export function createInviteForContact(
  ownerUserId: string,
  contactId: string
): { inviteCode: string; contact: SavedContact } {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM contacts WHERE id = ? AND owner_user_id = ?')
    .get(contactId, ownerUserId) as Record<string, unknown> | undefined;

  if (!row) {
    throw new AppError('Contact not found.', 404);
  }

  const registered = db
    .prepare('SELECT id FROM users WHERE phone_digits = ?')
    .get(String(row.phone_digits)) as { id: string } | undefined;
  if (registered) {
    throw new AppError('This contact is already registered on Usman Messenger.', 400);
  }

  const existingInvite = db
    .prepare('SELECT invite_code FROM invites WHERE inviter_user_id = ? AND contact_id = ?')
    .get(ownerUserId, contactId) as { invite_code: string } | undefined;

  if (existingInvite) {
    return {
      inviteCode: existingInvite.invite_code,
      contact: hydrateContactRow(db, row),
    };
  }

  const inviteCode = `USMAN-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO invites (
      id, inviter_user_id, contact_id, phone, phone_digits, invite_code, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `inv_${crypto.randomUUID()}`,
    ownerUserId,
    contactId,
    String(row.phone),
    String(row.phone_digits),
    inviteCode,
    now
  );

  return {
    inviteCode,
    contact: hydrateContactRow(db, row),
  };
}

export function getInviteDetails(inviteCode: string): {
  phone: string;
  inviterName: string;
  contactName: string;
} | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT i.phone, u.display_name as inviter_name, c.name as contact_name
       FROM invites i
       JOIN users u ON u.id = i.inviter_user_id
       JOIN contacts c ON c.id = i.contact_id
       WHERE i.invite_code = ?`
    )
    .get(inviteCode.trim()) as
    | { phone: string; inviter_name: string; contact_name: string }
    | undefined;

  if (!row) return null;
  return {
    phone: row.phone,
    inviterName: row.inviter_name,
    contactName: row.contact_name,
  };
}

export function listContactOwnerIdsForPhone(phoneDigits: string): string[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT DISTINCT owner_user_id FROM contacts WHERE phone_digits = ?')
    .all(phoneDigits) as { owner_user_id: string }[];
  return rows.map((r) => r.owner_user_id);
}

/**
 * Resolves a conversation view for a specific authenticated user.
 * Computes genuine unread counts and sent/delivered/read statuses from message_receipts.
 */
export function getConversationForUser(
  conversationId: string,
  userId: string,
  onlineSet?: Set<string>
): ChatConversation | null {
  const db = getDb();

  const convRow = db
    .prepare(
      `SELECT c.*, cp.is_pinned, cp.is_favorite, cp.is_muted, cp.is_archived, cp.marked_unread
       FROM conversations c
       JOIN conversation_participants cp ON cp.conversation_id = c.id
       WHERE c.id = ? AND cp.user_id = ?`
    )
    .get(conversationId, userId) as Record<string, unknown> | undefined;

  if (!convRow) return null;

  const participantRows = db
    .prepare(
      `SELECT u.*
       FROM conversation_participants cp
       JOIN users u ON u.id = cp.user_id
       WHERE cp.conversation_id = ?`
    )
    .all(conversationId) as Record<string, unknown>[];

  const participantIds = participantRows.map((p) => String(p.id));
  const isGroup = Boolean(convRow.is_group);

  // User's saved contact aliases keyed by phone_digits
  const contactRows = db
    .prepare('SELECT name, phone_digits FROM contacts WHERE owner_user_id = ?')
    .all(userId) as { name: string; phone_digits: string }[];
  const contactNameByDigits = new Map<string, string>();
  for (const ct of contactRows) {
    contactNameByDigits.set(ct.phone_digits, ct.name);
  }

  let name = convRow.title ? String(convRow.title) : 'Group Chat';
  let username = convRow.username ? String(convRow.username) : '@group';
  let about = convRow.about ? String(convRow.about) : 'Usman Messenger encrypted group';
  let phone = `Group · ${participantIds.length} members`;
  let avatarUrl: string | undefined;
  let initials = getInitials(name);
  let peerUserId: string | undefined;
  let isSavedContact = false;
  let isOnline = false;
  let lastSeen: string | undefined;
  let safetyNumber = String(convRow.safety_number);

  if (!isGroup) {
    const peer = participantRows.find((p) => String(p.id) !== userId);
    if (peer) {
      peerUserId = String(peer.id);
      const savedAlias = contactNameByDigits.get(String(peer.phone_digits));
      isSavedContact = Boolean(savedAlias);
      name = savedAlias || String(peer.display_name);
      username = String(peer.username);
      about = String(peer.about);
      phone = String(peer.phone);
      avatarUrl = peer.avatar_url ? String(peer.avatar_url) : undefined;
      initials = getInitials(name);
      isOnline = Boolean(onlineSet?.has(peerUserId));
      lastSeen = isOnline
        ? undefined
        : peer.last_seen
          ? `Last seen ${formatCallTimestamp(String(peer.last_seen))}`
          : undefined;
      safetyNumber = String(peer.safety_number);
    }
  }

  const msgRows = db
    .prepare(
      `SELECT m.*, u.display_name AS sender_display_name, u.phone_digits AS sender_phone_digits
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.conversation_id = ?
       ORDER BY m.seq ASC, m.rowid ASC`
    )
    .all(conversationId) as Record<string, unknown>[];

  const receiptRows = db
    .prepare(
      `SELECT mr.*
       FROM message_receipts mr
       JOIN messages m ON m.id = mr.message_id
       WHERE m.conversation_id = ?`
    )
    .all(conversationId) as Record<string, unknown>[];

  const receiptsByMsg = new Map<string, Record<string, unknown>[]>();
  for (const r of receiptRows) {
    const mId = String(r.message_id);
    const list = receiptsByMsg.get(mId) ?? [];
    list.push(r);
    receiptsByMsg.set(mId, list);
  }

  const reactionRows = db
    .prepare(
      `SELECT mr.message_id, mr.emoji
       FROM message_reactions mr
       JOIN messages m ON m.id = mr.message_id
       WHERE m.conversation_id = ?`
    )
    .all(conversationId) as { message_id: string; emoji: string }[];

  const reactionsByMsg = new Map<string, string[]>();
  for (const r of reactionRows) {
    const list = reactionsByMsg.get(r.message_id) ?? [];
    if (!list.includes(r.emoji)) list.push(r.emoji);
    reactionsByMsg.set(r.message_id, list);
  }

  const starRows = db
    .prepare(
      `SELECT ms.message_id
       FROM message_stars ms
       JOIN messages m ON m.id = ms.message_id
       WHERE m.conversation_id = ? AND ms.user_id = ?`
    )
    .all(conversationId, userId) as { message_id: string }[];
  const starredSet = new Set(starRows.map((s) => s.message_id));

  let unreadIncomingCount = 0;

  const messages: ChatMessage[] = msgRows.map((m) => {
    const mId = String(m.id);
    const senderId = String(m.sender_id);
    const isMe = senderId === userId;
    const msgReceipts = receiptsByMsg.get(mId) ?? [];

    let status: MessageStatus = 'sent';
    let readLocally = isMe;

    if (isMe) {
      if (msgReceipts.length > 0) {
        const allRead = msgReceipts.every((r) => Boolean(r.read_at));
        const anyDeliveredOrRead = msgReceipts.some((r) => Boolean(r.delivered_at || r.read_at));
        status = allRead ? 'read' : anyDeliveredOrRead ? 'delivered' : 'sent';
      }
    } else {
      const myReceipt = msgReceipts.find((r) => String(r.recipient_id) === userId);
      readLocally = Boolean(myReceipt?.opened_locally_at);
      if (!readLocally) {
        unreadIncomingCount += 1;
      }
      status = myReceipt?.read_at
        ? 'read'
        : myReceipt?.delivered_at
          ? 'delivered'
          : 'sent';
    }

    const senderAlias =
      contactNameByDigits.get(String(m.sender_phone_digits)) ||
      String(m.sender_display_name);

    return {
      id: mId,
      senderId,
      senderName: senderAlias,
      isMe,
      kind: String(m.kind) as MessageKind,
      text: String(m.text),
      timestamp: formatTimeLabel(String(m.created_at)),
      createdAt: String(m.created_at),
      status,
      readLocally,
      attachment: m.attachment_json
        ? (JSON.parse(String(m.attachment_json)) as MessageAttachment)
        : undefined,
      replyTo: m.reply_to_json
        ? (JSON.parse(String(m.reply_to_json)) as ChatMessage['replyTo'])
        : undefined,
      reactions: reactionsByMsg.get(mId),
      starred: starredSet.has(mId),
    };
  });

  const lastMsg = messages[messages.length - 1];
  const markedUnread = Boolean(convRow.marked_unread);
  const unreadCount = markedUnread ? Math.max(1, unreadIncomingCount) : unreadIncomingCount;

  const lastMessageMedia =
    lastMsg?.kind === 'voice'
      ? ({ type: 'voice' } as const)
      : lastMsg?.kind === 'document'
        ? ({ type: 'document' } as const)
        : lastMsg?.kind === 'photo'
          ? ({ type: 'photo' } as const)
          : undefined;

  return {
    id: String(convRow.id),
    peerUserId,
    participantIds,
    name,
    username,
    avatarUrl,
    initials,
    about,
    phone,
    isSavedContact,
    isOnline,
    lastSeen,
    isPinned: Boolean(convRow.is_pinned),
    isFavorite: Boolean(convRow.is_favorite),
    isGroup,
    isVerifiedBusiness: false,
    isMuted: Boolean(convRow.is_muted),
    isArchived: Boolean(convRow.is_archived),
    unreadCount,
    lastMessageTime: lastMsg ? lastMsg.timestamp : formatTimeLabel(String(convRow.created_at)),
    lastMessageText: lastMsg
      ? isGroup && !lastMsg.isMe
        ? `${lastMsg.senderName}: ${lastMsg.text}`
        : lastMsg.text
      : 'Encrypted conversation started',
    lastMessageStatus: lastMsg && lastMsg.isMe ? lastMsg.status : undefined,
    lastMessageMedia,
    membersCount: isGroup ? participantIds.length : undefined,
    safetyNumber,
    messages,
  };
}

export function listConversationsForUser(
  userId: string,
  onlineSet?: Set<string>
): ChatConversation[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT c.id
       FROM conversations c
       JOIN conversation_participants cp ON cp.conversation_id = c.id
       WHERE cp.user_id = ?
       ORDER BY c.updated_at DESC, c.rowid DESC`
    )
    .all(userId) as { id: string }[];

  const result: ChatConversation[] = [];
  for (const row of rows) {
    const conv = getConversationForUser(row.id, userId, onlineSet);
    if (conv) result.push(conv);
  }
  return result;
}

export function openOrCreateDirectConversation(
  currentUserId: string,
  input: { recipientUserId?: string; contactId?: string },
  onlineSet?: Set<string>
): ChatConversation {
  const db = getDb();
  let recipientId = input.recipientUserId?.trim() || '';

  if (!recipientId && input.contactId) {
    const contactRow = db
      .prepare('SELECT phone_digits FROM contacts WHERE id = ? AND owner_user_id = ?')
      .get(input.contactId, currentUserId) as { phone_digits: string } | undefined;

    if (!contactRow) {
      throw new AppError('Contact not found.', 404);
    }

    const userRow = db
      .prepare('SELECT id FROM users WHERE phone_digits = ? LIMIT 1')
      .get(contactRow.phone_digits) as { id: string } | undefined;

    if (!userRow) {
      throw new AppError(
        'This contact has not created an Usman Messenger account yet. Invite them first.',
        400
      );
    }
    recipientId = userRow.id;
  }

  if (!recipientId) {
    throw new AppError('Valid recipient account is required.', 400);
  }
  if (recipientId === currentUserId) {
    throw new AppError('Cannot start a conversation with yourself.', 400);
  }

  const recipientExists = db
    .prepare('SELECT id FROM users WHERE id = ?')
    .get(recipientId) as { id: string } | undefined;
  if (!recipientExists) {
    throw new AppError('Recipient account does not exist on Usman Messenger.', 404);
  }

  const directKey = [currentUserId, recipientId].sort().join(':');
  const existing = db
    .prepare('SELECT id FROM conversations WHERE direct_key = ? LIMIT 1')
    .get(directKey) as { id: string } | undefined;

  if (existing) {
    return getConversationForUser(existing.id, currentUserId, onlineSet)!;
  }

  const convId = `conv_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  const safetyNumber = generateSafetyNumber();

  db.exec('BEGIN');
  try {
    db.prepare(
      `INSERT INTO conversations (
        id, is_group, direct_key, safety_number, created_by, created_at, updated_at
      ) VALUES (?, 0, ?, ?, ?, ?, ?)`
    ).run(convId, directKey, safetyNumber, currentUserId, now, now);

    const insertPart = db.prepare(
      `INSERT INTO conversation_participants (conversation_id, user_id, joined_at) VALUES (?, ?, ?)`
    );
    insertPart.run(convId, currentUserId, now);
    insertPart.run(convId, recipientId, now);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return getConversationForUser(convId, currentUserId, onlineSet)!;
}

export function createGroupConversation(
  currentUserId: string,
  input: { name: string; username?: string; memberIds: string[] },
  onlineSet?: Set<string>
): ChatConversation {
  const db = getDb();
  const title = typeof input.name === 'string' ? input.name.trim() : '';
  if (!title || title.length > 80) {
    throw new AppError('Group name is required (max 80 characters).', 400);
  }

  const uniqueOtherIds = Array.from(
    new Set((input.memberIds ?? []).filter((id) => id && id !== currentUserId))
  );
  if (uniqueOtherIds.length === 0) {
    throw new AppError('Select at least one registered user to create a group.', 400);
  }

  for (const uid of uniqueOtherIds) {
    const exists = db.prepare('SELECT id FROM users WHERE id = ?').get(uid) as
      | { id: string }
      | undefined;
    if (!exists) {
      throw new AppError('One or more selected group members do not have valid accounts.', 400);
    }
  }

  const convId = `grp_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  const handle = normalizeUsername(input.username?.trim() || title.replace(/\s+/g, '.'));
  const safetyNumber = generateSafetyNumber();

  db.exec('BEGIN');
  try {
    db.prepare(
      `INSERT INTO conversations (
        id, is_group, title, username, about, direct_key, safety_number, created_by, created_at, updated_at
      ) VALUES (?, 1, ?, ?, 'End-to-end encrypted group', NULL, ?, ?, ?, ?)`
    ).run(convId, title, handle, safetyNumber, currentUserId, now, now);

    const insertPart = db.prepare(
      `INSERT INTO conversation_participants (conversation_id, user_id, joined_at) VALUES (?, ?, ?)`
    );
    insertPart.run(convId, currentUserId, now);
    for (const uid of uniqueOtherIds) {
      insertPart.run(convId, uid, now);
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return getConversationForUser(convId, currentUserId, onlineSet)!;
}

export function sendMessageFromUser(
  senderId: string,
  conversationId: string,
  payload: {
    kind: MessageKind;
    text: string;
    attachment?: MessageAttachment;
    replyTo?: ChatMessage['replyTo'];
  },
  onlineSet?: Set<string>
): {
  messageId: string;
  recipientIds: string[];
  senderConversation: ChatConversation;
} {
  const db = getDb();
  const isParticipant = db
    .prepare(
      'SELECT 1 FROM conversation_participants WHERE conversation_id = ? AND user_id = ?'
    )
    .get(conversationId, senderId);
  if (!isParticipant) {
    throw new AppError('Conversation not found or access denied.', 404);
  }

  const cleanText = typeof payload.text === 'string' ? payload.text.trim() : '';
  if (!cleanText) {
    throw new AppError('Message text is required.', 400);
  }

  const participants = db
    .prepare('SELECT user_id FROM conversation_participants WHERE conversation_id = ?')
    .all(conversationId) as { user_id: string }[];
  const recipientIds = participants.map((p) => p.user_id).filter((id) => id !== senderId);

  const msgId = `msg_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  const seqRow = db
    .prepare('SELECT COALESCE(MAX(seq), 0) AS max_seq FROM messages WHERE conversation_id = ?')
    .get(conversationId) as { max_seq: number };

  db.exec('BEGIN');
  try {
    db.prepare(
      `INSERT INTO messages (
        id, conversation_id, sender_id, kind, text, created_at, attachment_json, reply_to_json, seq
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      msgId,
      conversationId,
      senderId,
      payload.kind ?? 'text',
      cleanText,
      now,
      payload.attachment ? JSON.stringify(payload.attachment) : null,
      payload.replyTo ? JSON.stringify(payload.replyTo) : null,
      seqRow.max_seq + 1
    );

    const insertReceipt = db.prepare(
      `INSERT INTO message_receipts (message_id, recipient_id, delivered_at, opened_locally_at, read_at)
       VALUES (?, ?, NULL, NULL, NULL)`
    );
    for (const rid of recipientIds) {
      insertReceipt.run(msgId, rid);
    }

    db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, conversationId);
    db.prepare(
      'UPDATE conversation_participants SET marked_unread = 0 WHERE conversation_id = ? AND user_id = ?'
    ).run(conversationId, senderId);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return {
    messageId: msgId,
    recipientIds,
    senderConversation: getConversationForUser(conversationId, senderId, onlineSet)!,
  };
}

/**
 * Marks messages genuinely delivered when the recipient's client connects / receives them.
 * Never marks messages as read.
 */
export function markPendingMessagesDeliveredForUser(
  recipientId: string,
  specificMessageIds?: string[]
): { conversationId: string; senderId: string; messageId: string }[] {
  const db = getDb();
  const now = new Date().toISOString();

  let pendingRows: { message_id: string; conversation_id: string; sender_id: string }[];
  if (specificMessageIds && specificMessageIds.length > 0) {
    const placeholders = specificMessageIds.map(() => '?').join(',');
    pendingRows = db
      .prepare(
        `SELECT mr.message_id, m.conversation_id, m.sender_id
         FROM message_receipts mr
         JOIN messages m ON m.id = mr.message_id
         WHERE mr.recipient_id = ?
           AND mr.delivered_at IS NULL
           AND mr.message_id IN (${placeholders})`
      )
      .all(recipientId, ...specificMessageIds) as {
      message_id: string;
      conversation_id: string;
      sender_id: string;
    }[];
  } else {
    pendingRows = db
      .prepare(
        `SELECT mr.message_id, m.conversation_id, m.sender_id
         FROM message_receipts mr
         JOIN messages m ON m.id = mr.message_id
         WHERE mr.recipient_id = ? AND mr.delivered_at IS NULL`
      )
      .all(recipientId) as {
      message_id: string;
      conversation_id: string;
      sender_id: string;
    }[];
  }

  if (pendingRows.length === 0) return [];

  db.exec('BEGIN');
  try {
    const updateStmt = db.prepare(
      `UPDATE message_receipts
       SET delivered_at = COALESCE(delivered_at, ?)
       WHERE message_id = ? AND recipient_id = ?`
    );
    for (const row of pendingRows) {
      updateStmt.run(now, row.message_id, recipientId);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return pendingRows.map((r) => ({
    conversationId: r.conversation_id,
    senderId: r.sender_id,
    messageId: r.message_id,
  }));
}

/**
 * Explicitly marks a conversation as read ONLY when the recipient manually opens it.
 */
export function markConversationReadByUser(
  userId: string,
  conversationId: string,
  onlineSet?: Set<string>
): {
  conversation: ChatConversation;
  newlyReadBySenders: { senderId: string; messageId: string; conversationId: string }[];
} {
  const db = getDb();
  const isParticipant = db
    .prepare(
      'SELECT 1 FROM conversation_participants WHERE conversation_id = ? AND user_id = ?'
    )
    .get(conversationId, userId);
  if (!isParticipant) {
    throw new AppError('Conversation not found.', 404);
  }

  const { settings } = getUserSettings(userId);
  const now = new Date().toISOString();

  const unreadReceipts = db
    .prepare(
      `SELECT mr.message_id, m.sender_id
       FROM message_receipts mr
       JOIN messages m ON m.id = mr.message_id
       WHERE m.conversation_id = ?
         AND mr.recipient_id = ?
         AND mr.read_at IS NULL`
    )
    .all(conversationId, userId) as { message_id: string; sender_id: string }[];

  const newlyReadBySenders: { senderId: string; messageId: string; conversationId: string }[] = [];

  db.exec('BEGIN');
  try {
    db.prepare(
      `UPDATE conversation_participants
       SET marked_unread = 0
       WHERE conversation_id = ? AND user_id = ?`
    ).run(conversationId, userId);

    if (settings.readReceipts) {
      db.prepare(
        `UPDATE message_receipts
         SET delivered_at = COALESCE(delivered_at, ?),
             opened_locally_at = COALESCE(opened_locally_at, ?),
             read_at = COALESCE(read_at, ?)
         WHERE recipient_id = ?
           AND message_id IN (SELECT id FROM messages WHERE conversation_id = ?)`
      ).run(now, now, now, userId, conversationId);

      for (const r of unreadReceipts) {
        newlyReadBySenders.push({
          senderId: r.sender_id,
          messageId: r.message_id,
          conversationId,
        });
      }
    } else {
      db.prepare(
        `UPDATE message_receipts
         SET delivered_at = COALESCE(delivered_at, ?),
             opened_locally_at = COALESCE(opened_locally_at, ?)
         WHERE recipient_id = ?
           AND message_id IN (SELECT id FROM messages WHERE conversation_id = ?)`
      ).run(now, now, userId, conversationId);
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return {
    conversation: getConversationForUser(conversationId, userId, onlineSet)!,
    newlyReadBySenders,
  };
}

export function markConversationUnreadByUser(
  userId: string,
  conversationId: string,
  onlineSet?: Set<string>
): ChatConversation {
  const db = getDb();
  const isParticipant = db
    .prepare(
      'SELECT 1 FROM conversation_participants WHERE conversation_id = ? AND user_id = ?'
    )
    .get(conversationId, userId);
  if (!isParticipant) {
    throw new AppError('Conversation not found.', 404);
  }

  db.exec('BEGIN');
  try {
    db.prepare(
      `UPDATE conversation_participants
       SET marked_unread = 1
       WHERE conversation_id = ? AND user_id = ?`
    ).run(conversationId, userId);

    const latestIncoming = db
      .prepare(
        `SELECT m.id
         FROM messages m
         WHERE m.conversation_id = ? AND m.sender_id != ?
         ORDER BY m.seq DESC, m.rowid DESC LIMIT 1`
      )
      .get(conversationId, userId) as { id: string } | undefined;

    if (latestIncoming) {
      db.prepare(
        `UPDATE message_receipts
         SET opened_locally_at = NULL
         WHERE message_id = ? AND recipient_id = ?`
      ).run(latestIncoming.id, userId);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return getConversationForUser(conversationId, userId, onlineSet)!;
}

export function markAllConversationsReadByUser(
  userId: string,
  onlineSet?: Set<string>
): {
  conversations: ChatConversation[];
  newlyReadBySenders: { senderId: string; messageId: string; conversationId: string }[];
} {
  const db = getDb();
  const convIds = db
    .prepare('SELECT conversation_id FROM conversation_participants WHERE user_id = ?')
    .all(userId) as { conversation_id: string }[];

  const newlyReadBySenders: { senderId: string; messageId: string; conversationId: string }[] = [];
  for (const row of convIds) {
    const res = markConversationReadByUser(userId, row.conversation_id, onlineSet);
    newlyReadBySenders.push(...res.newlyReadBySenders);
  }
  return {
    conversations: listConversationsForUser(userId, onlineSet),
    newlyReadBySenders,
  };
}

export function updateConversationFlagsForUser(
  userId: string,
  conversationId: string,
  patch: Partial<{
    isPinned: boolean;
    isMuted: boolean;
    isFavorite: boolean;
    isArchived: boolean;
  }>,
  onlineSet?: Set<string>
): ChatConversation {
  const db = getDb();
  const row = db
    .prepare(
      'SELECT * FROM conversation_participants WHERE conversation_id = ? AND user_id = ?'
    )
    .get(conversationId, userId) as Record<string, unknown> | undefined;
  if (!row) {
    throw new AppError('Conversation not found.', 404);
  }

  db.prepare(
    `UPDATE conversation_participants
     SET is_pinned = ?, is_muted = ?, is_favorite = ?, is_archived = ?
     WHERE conversation_id = ? AND user_id = ?`
  ).run(
    (patch.isPinned ?? Boolean(row.is_pinned)) ? 1 : 0,
    (patch.isMuted ?? Boolean(row.is_muted)) ? 1 : 0,
    (patch.isFavorite ?? Boolean(row.is_favorite)) ? 1 : 0,
    (patch.isArchived ?? Boolean(row.is_archived)) ? 1 : 0,
    conversationId,
    userId
  );

  return getConversationForUser(conversationId, userId, onlineSet)!;
}

export function toggleMessageReactionForUser(
  userId: string,
  messageId: string,
  emoji: string,
  onlineSet?: Set<string>
): { conversationId: string; participantIds: string[]; conversation: ChatConversation } | null {
  const db = getDb();
  const msg = db
    .prepare(
      `SELECT m.conversation_id
       FROM messages m
       JOIN conversation_participants cp ON cp.conversation_id = m.conversation_id
       WHERE m.id = ? AND cp.user_id = ?`
    )
    .get(messageId, userId) as { conversation_id: string } | undefined;

  if (!msg) return null;

  const existing = db
    .prepare(
      'SELECT 1 FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?'
    )
    .get(messageId, userId, emoji);

  if (existing) {
    db.prepare(
      'DELETE FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?'
    ).run(messageId, userId, emoji);
  } else {
    db.prepare(
      'INSERT INTO message_reactions (message_id, user_id, emoji) VALUES (?, ?, ?)'
    ).run(messageId, userId, emoji);
  }

  const participants = db
    .prepare('SELECT user_id FROM conversation_participants WHERE conversation_id = ?')
    .all(msg.conversation_id) as { user_id: string }[];

  return {
    conversationId: msg.conversation_id,
    participantIds: participants.map((p) => p.user_id),
    conversation: getConversationForUser(msg.conversation_id, userId, onlineSet)!,
  };
}

export function toggleMessageStarForUser(
  userId: string,
  messageId: string,
  onlineSet?: Set<string>
): ChatConversation | null {
  const db = getDb();
  const msg = db
    .prepare(
      `SELECT m.conversation_id
       FROM messages m
       JOIN conversation_participants cp ON cp.conversation_id = m.conversation_id
       WHERE m.id = ? AND cp.user_id = ?`
    )
    .get(messageId, userId) as { conversation_id: string } | undefined;

  if (!msg) return null;

  const existing = db
    .prepare('SELECT 1 FROM message_stars WHERE message_id = ? AND user_id = ?')
    .get(messageId, userId);

  if (existing) {
    db.prepare('DELETE FROM message_stars WHERE message_id = ? AND user_id = ?').run(
      messageId,
      userId
    );
  } else {
    db.prepare('INSERT INTO message_stars (message_id, user_id) VALUES (?, ?)').run(
      messageId,
      userId
    );
  }

  return getConversationForUser(msg.conversation_id, userId, onlineSet);
}

/* ---------------- Calls Persistence ---------------- */

export interface CallRecord {
  id: string;
  callerId: string;
  calleeId: string;
  conversationId?: string;
  callType: 'audio' | 'video';
  status: 'ringing' | 'connected' | 'ended' | 'rejected' | 'missed' | 'cancelled' | 'busy';
  startedAt: string;
  answeredAt?: string;
  endedAt?: string;
  durationSeconds?: number;
}

function rowToCallRecord(row: Record<string, unknown>): CallRecord {
  return {
    id: String(row.id),
    callerId: String(row.caller_id),
    calleeId: String(row.callee_id),
    conversationId: row.conversation_id ? String(row.conversation_id) : undefined,
    callType: String(row.call_type) as 'audio' | 'video',
    status: String(row.status) as CallRecord['status'],
    startedAt: String(row.started_at),
    answeredAt: row.answered_at ? String(row.answered_at) : undefined,
    endedAt: row.ended_at ? String(row.ended_at) : undefined,
    durationSeconds:
      row.duration_seconds !== null && row.duration_seconds !== undefined
        ? Number(row.duration_seconds)
        : undefined,
  };
}

export function createCallRecord(input: {
  callerId: string;
  calleeId: string;
  conversationId?: string;
  callType: 'audio' | 'video';
}): CallRecord {
  const db = getDb();
  const id = `call_${crypto.randomUUID()}`;
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO calls (
      id, caller_id, callee_id, conversation_id, call_type, status, started_at
    ) VALUES (?, ?, ?, ?, ?, 'ringing', ?)`
  ).run(id, input.callerId, input.calleeId, input.conversationId ?? null, input.callType, now);

  return getCallById(id)!;
}

export function getCallById(callId: string): CallRecord | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM calls WHERE id = ?').get(callId) as
    | Record<string, unknown>
    | undefined;
  return row ? rowToCallRecord(row) : null;
}

export function getActiveCallForUser(userId: string): CallRecord | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT * FROM calls
       WHERE (caller_id = ? OR callee_id = ?)
         AND status IN ('ringing', 'connected')
       ORDER BY started_at DESC
       LIMIT 1`
    )
    .get(userId, userId) as Record<string, unknown> | undefined;
  return row ? rowToCallRecord(row) : null;
}

export function updateCallStatus(
  callId: string,
  status: CallRecord['status'],
  options?: { answeredAt?: string; endedAt?: string; durationSeconds?: number }
): CallRecord | null {
  const db = getDb();
  const existing = getCallById(callId);
  if (!existing) return null;

  const answeredAt = options?.answeredAt ?? existing.answeredAt ?? null;
  const endedAt = options?.endedAt ?? existing.endedAt ?? null;
  const durationSeconds =
    options?.durationSeconds !== undefined
      ? options.durationSeconds
      : existing.durationSeconds ?? null;

  db.prepare(
    `UPDATE calls
     SET status = ?, answered_at = ?, ended_at = ?, duration_seconds = ?
     WHERE id = ?`
  ).run(status, answeredAt, endedAt, durationSeconds, callId);

  return getCallById(callId);
}

export function listCallsForUser(userId: string): CallEntry[] {
  const db = getDb();

  const contactRows = db
    .prepare('SELECT name, phone_digits FROM contacts WHERE owner_user_id = ?')
    .all(userId) as { name: string; phone_digits: string }[];
  const contactNameByDigits = new Map<string, string>();
  for (const ct of contactRows) {
    contactNameByDigits.set(ct.phone_digits, ct.name);
  }

  const rows = db
    .prepare(
      `SELECT c.*,
              caller.display_name AS caller_name, caller.avatar_url AS caller_avatar, caller.phone_digits AS caller_digits,
              callee.display_name AS callee_name, callee.avatar_url AS callee_avatar, callee.phone_digits AS callee_digits
       FROM calls c
       JOIN users caller ON caller.id = c.caller_id
       JOIN users callee ON callee.id = c.callee_id
       WHERE (c.caller_id = ? AND c.hidden_for_caller = 0)
          OR (c.callee_id = ? AND c.hidden_for_callee = 0)
       ORDER BY c.started_at DESC
       LIMIT 50`
    )
    .all(userId, userId) as Record<string, unknown>[];

  return rows.map((r) => {
    const isCaller = String(r.caller_id) === userId;
    const peerId = isCaller ? String(r.callee_id) : String(r.caller_id);
    const peerDigits = isCaller ? String(r.callee_digits) : String(r.caller_digits);
    const rawPeerName = isCaller ? String(r.callee_name) : String(r.caller_name);
    const peerName = contactNameByDigits.get(peerDigits) || rawPeerName;
    const peerAvatar = isCaller ? r.callee_avatar : r.caller_avatar;
    const callStatus = String(r.status) as CallEntry['status'];

    const direction: CallEntry['direction'] = isCaller
      ? 'outgoing'
      : callStatus === 'missed' || callStatus === 'cancelled'
        ? 'missed'
        : 'incoming';

    const durationLabel =
      formatDurationSeconds(
        r.duration_seconds !== null && r.duration_seconds !== undefined
          ? Number(r.duration_seconds)
          : undefined
      ) ??
      (callStatus === 'rejected'
        ? 'Declined'
        : callStatus === 'cancelled'
          ? 'Cancelled'
          : callStatus === 'busy'
            ? 'Busy'
            : undefined);

    return {
      id: String(r.id),
      contactId: r.conversation_id ? String(r.conversation_id) : peerId,
      conversationId: r.conversation_id ? String(r.conversation_id) : undefined,
      peerUserId: peerId,
      contactName: peerName,
      avatarUrl: peerAvatar ? String(peerAvatar) : undefined,
      initials: getInitials(peerName),
      direction,
      callType: String(r.call_type) as 'audio' | 'video',
      status: callStatus,
      timestamp: formatCallTimestamp(String(r.started_at)),
      duration: durationLabel,
    };
  });
}

export function clearCallsForUser(userId: string): void {
  const db = getDb();
  db.prepare(
    `UPDATE calls SET hidden_for_caller = 1 WHERE caller_id = ?`
  ).run(userId);
  db.prepare(
    `UPDATE calls SET hidden_for_callee = 1 WHERE callee_id = ?`
  ).run(userId);
}
