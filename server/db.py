import hashlib
import hmac
import json
import os
import re
import secrets
import tempfile
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

from server import database


ROOT = Path(__file__).resolve().parent.parent
if os.environ.get("USMAN_DATA_DIR"):
    DATA_DIR = Path(os.environ["USMAN_DATA_DIR"]).expanduser()
elif os.environ.get("VERCEL"):
    DATA_DIR = Path(tempfile.gettempdir()) / "usman-messenger"
else:
    DATA_DIR = ROOT / ".data"
DB_PATH = DATA_DIR / "rabt.db"
UPLOADS_DIR = DATA_DIR / "uploads"


class AppError(Exception):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code


_db = None


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def uid(prefix):
    return f"{prefix}_{uuid.uuid4()}"


def normalize_phone(phone):
    trimmed = (phone or "").strip()
    digits = re.sub(r"\D", "", trimmed)
    if not digits:
        return ""
    return ("+" if trimmed.startswith("+") else "") + digits


def phone_digits_only(phone):
    return re.sub(r"\D", "", phone or "")


def validate_phone(raw_phone):
    trimmed = (raw_phone or "").strip()
    if not trimmed:
        return False, "Phone number is required.", ""
    if not re.fullmatch(r"[+\d\s\-()]+", trimmed):
        return False, "Phone number can only contain digits, +, spaces, hyphens, and parentheses.", ""
    digits = phone_digits_only(trimmed)
    if not 7 <= len(digits) <= 15:
        return False, "Phone number must be between 7 and 15 digits.", ""
    return True, None, normalize_phone(trimmed)


def normalize_username(username):
    trimmed = re.sub(r"\s+", ".", (username or "").strip().lower())
    if not trimmed:
        return ""
    cleaned = re.sub(r"[^a-z0-9._@]", "", trimmed)
    if not cleaned or cleaned == "@":
        return ""
    return cleaned if cleaned.startswith("@") else f"@{cleaned}"


def validate_username(raw_username):
    trimmed = raw_username.strip() if isinstance(raw_username, str) else ""
    if not trimmed:
        return False, "Username is required.", ""
    body = trimmed[1:] if trimmed.startswith("@") else trimmed
    if not body or body.startswith("@"):
        return False, "Enter a valid @username using letters, numbers, dots, or underscores.", ""
    if re.search(r"\s", body):
        return False, "Username cannot contain spaces.", ""
    if not re.fullmatch(r"[a-zA-Z0-9._]+", body):
        return False, "Username may only contain letters, numbers, dots, and underscores.", ""
    if not 3 <= len(body) <= 30:
        return False, "Username must be 3 to 30 characters (letters, numbers, dots, underscores).", ""
    return True, None, f"@{body.lower()}"


def get_initials(name):
    initials = "".join(part[0] for part in (name or "").strip().split() if part)[:2].upper()
    return initials or "RB"


def _format_call_timestamp(value):
    try:
        date = datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone()
    except (ValueError, AttributeError):
        return "recently"
    now = datetime.now().astimezone()
    if date > now:
        return "recently"
    time_label = date.strftime("%I:%M %p").lstrip("0")
    if date.date() == now.date():
        return f"Today, {time_label}"
    return f"{date.strftime('%b')} {date.day}, {time_label}"


def _format_time_label(value):
    try:
        date = datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone()
    except (ValueError, AttributeError):
        return value
    return date.strftime("%I:%M %p").lstrip("0")


def _format_duration(seconds):
    if seconds is None or seconds <= 0:
        return None
    mins, secs = divmod(int(seconds), 60)
    return f"{mins}m {secs}s" if mins else f"{secs}s"


def _password_hash(password, salt_hex=None):
    salt = salt_hex or secrets.token_bytes(16).hex()
    value = hashlib.scrypt(password.encode(), salt=salt.encode(), n=16384, r=8, p=1, dklen=64)
    return value.hex(), salt


def _verify_password(password, stored_hash, salt):
    derived, _ = _password_hash(password, salt)
    return hmac.compare_digest(bytes.fromhex(derived), bytes.fromhex(stored_hash))


SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, display_name TEXT NOT NULL, username TEXT NOT NULL,
  normalized_username TEXT NOT NULL UNIQUE, phone TEXT NOT NULL,
  normalized_phone TEXT NOT NULL UNIQUE, phone_digits TEXT NOT NULL UNIQUE,
  about TEXT NOT NULL DEFAULT 'Hey there! I am using Usman Messenger.',
  avatar_url TEXT, initials TEXT NOT NULL, password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL, safety_number TEXT NOT NULL, last_seen TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS user_settings (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  read_receipts INTEGER NOT NULL DEFAULT 1, last_seen_visibility TEXT NOT NULL DEFAULT 'Everyone',
  disappearing_timer TEXT NOT NULL DEFAULT 'Off', message_tones INTEGER NOT NULL DEFAULT 1,
  group_notifications INTEGER NOT NULL DEFAULT 1, show_previews INTEGER NOT NULL DEFAULT 1,
  cache_size_mb INTEGER NOT NULL DEFAULT 24, is_dark_mode INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY, owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL, phone TEXT NOT NULL, normalized_phone TEXT NOT NULL,
  phone_digits TEXT NOT NULL, username TEXT NOT NULL, normalized_username TEXT NOT NULL,
  about TEXT, initials TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE(owner_user_id, phone_digits)
);
CREATE TABLE IF NOT EXISTS invites (
  id TEXT PRIMARY KEY, inviter_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact_id TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE, phone TEXT NOT NULL,
  phone_digits TEXT NOT NULL, invite_code TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL,
  accepted_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE(inviter_user_id, contact_id)
);
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY, is_group INTEGER NOT NULL DEFAULT 0, title TEXT, username TEXT,
  about TEXT, direct_key TEXT UNIQUE, safety_number TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS conversation_participants (
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  is_pinned INTEGER NOT NULL DEFAULT 0, is_favorite INTEGER NOT NULL DEFAULT 0,
  is_muted INTEGER NOT NULL DEFAULT 0, is_archived INTEGER NOT NULL DEFAULT 0,
  marked_unread INTEGER NOT NULL DEFAULT 0, joined_at TEXT NOT NULL,
  PRIMARY KEY (conversation_id, user_id)
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL,
  text TEXT NOT NULL, created_at TEXT NOT NULL, attachment_json TEXT, reply_to_json TEXT,
  seq INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS message_receipts (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  delivered_at TEXT, opened_locally_at TEXT, read_at TEXT,
  PRIMARY KEY (message_id, recipient_id)
);
CREATE TABLE IF NOT EXISTS message_reactions (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, emoji TEXT NOT NULL,
  PRIMARY KEY (message_id, user_id, emoji)
);
CREATE TABLE IF NOT EXISTS message_stars (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (message_id, user_id)
);
CREATE TABLE IF NOT EXISTS calls (
  id TEXT PRIMARY KEY, caller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  callee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
  call_type TEXT NOT NULL, status TEXT NOT NULL, started_at TEXT NOT NULL,
  answered_at TEXT, ended_at TEXT, duration_seconds INTEGER,
  hidden_for_caller INTEGER NOT NULL DEFAULT 0, hidden_for_callee INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS usernames (
  normalized_username TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, change_count INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS uploads (
  id TEXT PRIMARY KEY, owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL, stored_name TEXT NOT NULL, content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL, created_at TEXT NOT NULL, image_data BYTEA
);
CREATE INDEX IF NOT EXISTS idx_usernames_user_id ON usernames(user_id);
CREATE INDEX IF NOT EXISTS idx_participants_user_id ON conversation_participants(user_id);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, seq);
CREATE INDEX IF NOT EXISTS idx_receipts_recipient ON message_receipts(recipient_id);
CREATE INDEX IF NOT EXISTS idx_contacts_phone_digits ON contacts(phone_digits);
CREATE INDEX IF NOT EXISTS idx_calls_caller ON calls(caller_id);
CREATE INDEX IF NOT EXISTS idx_calls_callee ON calls(callee_id);
INSERT INTO usernames (normalized_username, username, user_id, created_at, updated_at, change_count)
  SELECT normalized_username, username, id, created_at, created_at, 0 FROM users WHERE true
  ON CONFLICT DO NOTHING;
"""


def get_db():
    global _db
    if _db is None:
        db = database.connect(DB_PATH)
        db.create_schema(SCHEMA)
        _db = db
    return _db


def _user(row):
    return {
        "id": row["id"], "displayName": row["display_name"], "username": row["username"],
        "phone": row["phone"], "about": row["about"], "avatarUrl": row["avatar_url"],
        "initials": row["initials"], "safetyNumber": row["safety_number"], "createdAt": row["created_at"],
    }


def _registered_user(row, online_set=None):
    online = bool(online_set and row["id"] in online_set)
    return {
        "id": row["id"], "displayName": row["display_name"], "username": row["username"],
        "phone": row["phone"], "about": row["about"], "avatarUrl": row["avatar_url"],
        "initials": row["initials"], "isOnline": online,
        "lastSeen": None if online or not row["last_seen"] else f"Last seen {_format_call_timestamp(row['last_seen'])}",
        "lastSeenAt": None if online else row["last_seen"],
        "safetyNumber": row["safety_number"],
    }


def _can_view_presence(owner_user_id, viewer_user_id):
    if owner_user_id == viewer_user_id:
        return True
    db = get_db()
    row = db.execute(
        "SELECT last_seen_visibility FROM user_settings WHERE user_id=?",
        (owner_user_id,),
    ).fetchone()
    visibility = row["last_seen_visibility"] if row else "Everyone"
    if visibility == "Everyone":
        return True
    if visibility != "Contacts":
        return False
    return bool(db.execute("""SELECT 1 FROM contacts c
        JOIN users viewer ON viewer.id=?
        JOIN users owner ON owner.id=c.owner_user_id
        WHERE c.owner_user_id=? AND c.phone_digits=viewer.phone_digits LIMIT 1""",
        (viewer_user_id, owner_user_id)).fetchone())


def can_view_presence(owner_user_id, viewer_user_id):
    return _can_view_presence(owner_user_id, viewer_user_id)


def get_user_settings(user_id):
    db = get_db()
    user = db.execute("SELECT display_name, username, about, phone FROM users WHERE id=?", (user_id,)).fetchone()
    if not user:
        raise AppError("User not found.", 404)
    settings = db.execute("SELECT * FROM user_settings WHERE user_id=?", (user_id,)).fetchone()
    if not settings:
        db.execute("INSERT INTO user_settings (user_id, is_dark_mode) VALUES (?, 0) ON CONFLICT DO NOTHING", (user_id,))
        db.commit()
        settings = db.execute("SELECT * FROM user_settings WHERE user_id=?", (user_id,)).fetchone()
    return {
        "settings": {
            "displayName": user["display_name"], "username": user["username"], "about": user["about"],
            "phone": user["phone"], "readReceipts": bool(settings["read_receipts"]),
            "lastSeenVisibility": settings["last_seen_visibility"], "disappearingTimer": settings["disappearing_timer"],
            "messageTones": bool(settings["message_tones"]), "groupNotifications": bool(settings["group_notifications"]),
            "showPreviews": bool(settings["show_previews"]), "cacheSizeMb": settings["cache_size_mb"],
            "isDarkMode": bool(settings["is_dark_mode"]),
        },
        "isDarkMode": bool(settings["is_dark_mode"]),
    }


def update_user_settings(user_id, patch):
    db = get_db()
    current = get_user_settings(user_id)
    if isinstance(patch.get("username"), str) and normalize_username(patch["username"]) != current["settings"]["username"]:
        raise AppError("Usernames are permanently protected and can only be updated via the explicit username change flow.")
    db.execute("BEGIN")
    try:
        display_name = patch.get("displayName")
        if isinstance(display_name, str) and display_name.strip():
            display_name = display_name.strip()[:80]
            db.execute("UPDATE users SET display_name=?, initials=? WHERE id=?", (display_name, get_initials(display_name), user_id))
        about = patch.get("about")
        if isinstance(about, str):
            db.execute("UPDATE users SET about=? WHERE id=?", (about.strip()[:160], user_id))
        s = current["settings"]
        boolean_value = lambda key, fallback: patch[key] if isinstance(patch.get(key), bool) else fallback
        last_seen = patch.get("lastSeenVisibility")
        if last_seen is not None and last_seen not in ("Everyone", "Contacts", "Nobody"):
            raise AppError("Last seen visibility must be Everyone, Contacts, or Nobody.")
        disappearing = patch.get("disappearingTimer")
        cache_size = patch.get("cacheSizeMb")
        vals = (
            int(boolean_value("readReceipts", s["readReceipts"])),
            last_seen if last_seen is not None else s["lastSeenVisibility"],
            disappearing if disappearing is not None else s["disappearingTimer"],
            int(boolean_value("messageTones", s["messageTones"])),
            int(boolean_value("groupNotifications", s["groupNotifications"])),
            int(boolean_value("showPreviews", s["showPreviews"])),
            cache_size if isinstance(cache_size, (int, float)) and not isinstance(cache_size, bool) else s["cacheSizeMb"],
            int(boolean_value("isDarkMode", current["isDarkMode"])),
            user_id,
        )
        db.execute("""UPDATE user_settings SET read_receipts=?, last_seen_visibility=?, disappearing_timer=?,
            message_tones=?, group_notifications=?, show_previews=?, cache_size_mb=?, is_dark_mode=? WHERE user_id=?""", vals)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return {"user": _user(db.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone()), **get_user_settings(user_id)}


def _issue_session(user_id):
    token = secrets.token_hex(32)
    db = get_db()
    db.execute("INSERT INTO sessions VALUES (?, ?, ?, ?)", (
        hashlib.sha256(token.encode()).hexdigest(), user_id, now_iso(),
        (datetime.now(timezone.utc) + timedelta(days=30)).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
    ))
    db.commit()
    return token


def check_username_availability(raw_username, exclude_user_id=None):
    valid, error, normalized = validate_username(raw_username)
    if not valid:
        return {"valid": False, "available": False, "normalized": "", "reason": error or "Invalid username."}
    db = get_db()
    row = db.execute("SELECT user_id FROM usernames WHERE normalized_username=? LIMIT 1", (normalized,)).fetchone()
    if not row:
        row = db.execute("SELECT id AS user_id FROM users WHERE normalized_username=? LIMIT 1", (normalized,)).fetchone()
    if row:
        if exclude_user_id and row["user_id"] == exclude_user_id:
            return {"valid": True, "available": True, "isCurrent": True, "normalized": normalized}
        return {"valid": True, "available": False, "normalized": normalized, "reason": "This @username is already permanently registered to another account."}
    return {"valid": True, "available": True, "normalized": normalized}


def register_user(data):
    db = get_db()
    display = data.get("displayName", "").strip() if isinstance(data.get("displayName"), str) else ""
    if not display or len(display) > 80:
        raise AppError("Full name is required (max 80 characters).")
    phone = data.get("phone", "")
    valid, error, normalized_phone = validate_phone(phone if isinstance(phone, str) else "")
    if not valid:
        raise AppError(error or "Invalid phone number.")
    valid, error, normalized_username = validate_username(data.get("username", ""))
    if not valid:
        raise AppError(error or "Invalid username.")
    password = data.get("password", "")
    if not isinstance(password, str) or len(password) < 6:
        raise AppError("Password must be at least 6 characters.")
    digits = phone_digits_only(phone)
    user_id, now = uid("usr"), now_iso()
    password_hash, salt = _password_hash(password)
    about = (data.get("about") or "").strip() or "Hey there! I am using Usman Messenger."
    db.begin_write()
    try:
        if db.execute("SELECT 1 FROM users WHERE phone_digits=?", (digits,)).fetchone():
            raise AppError("An account with this phone number already exists.", 409)
        if db.execute("SELECT 1 FROM usernames WHERE normalized_username=?", (normalized_username,)).fetchone() or db.execute("SELECT 1 FROM users WHERE normalized_username=?", (normalized_username,)).fetchone():
            raise AppError("This @username is already permanently registered to another account.", 409)
        safety = " ".join(str(secrets.randbelow(89999) + 10000) for _ in range(6))
        db.execute("""INSERT INTO users (id, display_name, username, normalized_username, phone, normalized_phone,
            phone_digits, about, avatar_url, initials, password_hash, password_salt, safety_number, last_seen, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)""",
            (user_id, display, normalized_username, normalized_username, phone.strip(), normalized_phone, digits,
             about, get_initials(display), password_hash, salt, safety, now, now))
        db.execute("INSERT INTO usernames VALUES (?, ?, ?, ?, ?, 0)", (normalized_username, normalized_username, user_id, now, now))
        db.execute("INSERT INTO user_settings (user_id, is_dark_mode) VALUES (?, 0)", (user_id,))
        invite = (data.get("inviteCode") or "").strip()
        db.execute("UPDATE invites SET accepted_by_user_id=? WHERE phone_digits=? OR (? != '' AND invite_code=?)",
                   (user_id, digits, invite, invite))
        db.commit()
    except database.INTEGRITY_ERRORS as exc:
        db.rollback()
        raise AppError("An account with this phone number or @username already exists.", 409) from exc
    except Exception:
        db.rollback()
        raise
    token = _issue_session(user_id)
    return {"user": _user(db.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone()),
            "token": token, **get_user_settings(user_id)}


def change_user_username(user_id, data):
    db = get_db()
    password = data.get("password", "") if isinstance(data.get("password"), str) else ""
    if not password:
        raise AppError("Enter your current password to confirm changing your username.")
    valid, error, normalized = validate_username(data.get("newUsername", ""))
    if not valid:
        raise AppError(error or "Invalid username.")
    row = db.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone()
    if not row:
        raise AppError("Account not found.", 404)
    if not _verify_password(password, row["password_hash"], row["password_salt"]):
        raise AppError("Incorrect password. Your existing username remains unchanged.", 401)
    if normalized == row["normalized_username"]:
        return {"user": _user(row), **get_user_settings(user_id), "unchanged": True}
    now = now_iso()
    db.begin_write()
    try:
        if db.execute("SELECT 1 FROM usernames WHERE normalized_username=? AND user_id!=?", (normalized, user_id)).fetchone() or db.execute("SELECT 1 FROM users WHERE normalized_username=? AND id!=?", (normalized, user_id)).fetchone():
            raise AppError("This @username is already permanently registered to another account. Your original username was kept.", 409)
        db.execute("UPDATE users SET username=?, normalized_username=? WHERE id=?", (normalized, normalized, user_id))
        reg = db.execute("SELECT 1 FROM usernames WHERE user_id=?", (user_id,)).fetchone()
        if reg:
            db.execute("UPDATE usernames SET normalized_username=?, username=?, updated_at=?, change_count=change_count+1 WHERE user_id=?", (normalized, normalized, now, user_id))
        else:
            db.execute("INSERT INTO usernames VALUES (?, ?, ?, ?, ?, 1)", (normalized, normalized, user_id, row["created_at"], now))
        db.commit()
    except database.INTEGRITY_ERRORS as exc:
        db.rollback()
        raise AppError("This @username is already registered to another account. Your original username was kept.", 409) from exc
    except Exception:
        db.rollback()
        raise
    row = db.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone()
    return {"user": _user(row), **get_user_settings(user_id), "unchanged": False}


def login_user(data):
    db = get_db()
    identifier = data.get("identifier", "").strip() if isinstance(data.get("identifier"), str) else ""
    password = data.get("password", "") if isinstance(data.get("password"), str) else ""
    if not identifier or not password:
        raise AppError("Phone number (or @username) and password are required.")
    username = normalize_username(identifier)
    digits = phone_digits_only(identifier)
    row = db.execute("SELECT * FROM users WHERE normalized_username=? OR (? != '' AND phone_digits=?) LIMIT 1", (username, digits, digits)).fetchone()
    if not row and username:
        row = db.execute("SELECT u.* FROM usernames un JOIN users u ON u.id=un.user_id WHERE un.normalized_username=? LIMIT 1", (username,)).fetchone()
    if not row or not _verify_password(password, row["password_hash"], row["password_salt"]):
        raise AppError("Invalid credentials. Check your phone/@username and password.", 401)
    db.execute("INSERT INTO usernames VALUES (?, ?, ?, ?, ?, 0) ON CONFLICT DO NOTHING", (row["normalized_username"], row["username"], row["id"], row["created_at"], row["created_at"]))
    db.commit()
    return {"user": _user(row), "token": _issue_session(row["id"]), **get_user_settings(row["id"])}


def authenticate_token(token):
    if not token or not isinstance(token, str):
        return None
    token_hash = hashlib.sha256(token.strip().encode()).hexdigest()
    row = get_db().execute("""SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id
        WHERE s.token_hash=? AND s.expires_at>?""", (token_hash, now_iso())).fetchone()
    return _user(row) if row else None


def authenticated_session_context(token):
    token = token.strip() if isinstance(token, str) else ""
    user = authenticate_token(token)
    return {"user": user, "token": token, **get_user_settings(user["id"])} if user else None


def logout_session(token):
    get_db().execute("DELETE FROM sessions WHERE token_hash=?", (hashlib.sha256(token.strip().encode()).hexdigest(),))
    get_db().commit()


def touch_user_last_seen(user_id):
    get_db().execute("UPDATE users SET last_seen=? WHERE id=?", (now_iso(), user_id))
    get_db().commit()


def save_profile_avatar(user_id, file_id, stored_name, content_type, size_bytes, image_data):
    db = get_db()
    now = now_iso()
    db.begin_write()
    try:
        db.execute("""INSERT INTO uploads
            (id, owner_user_id, original_name, stored_name, content_type, size_bytes, created_at, image_data)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (file_id, user_id, stored_name, stored_name, content_type, size_bytes, now, image_data))
        db.execute("UPDATE users SET avatar_url=? WHERE id=?", (f"/api/profile/avatar/{file_id}", user_id))
        row = db.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone()
        if not row:
            raise AppError("User not found.", 404)
        db.commit()
        return _user(row)
    except Exception:
        db.rollback()
        raise


def get_profile_avatar(file_id):
    row = get_db().execute("""SELECT up.image_data, up.content_type
        FROM uploads up JOIN users u ON u.id=up.owner_user_id
        WHERE up.id=? AND up.image_data IS NOT NULL
        AND u.avatar_url=? LIMIT 1""",
        (file_id, f"/api/profile/avatar/{file_id}")).fetchone()
    if not row:
        return None
    return {"data": row["image_data"], "contentType": row["content_type"]}


def remove_profile_avatar(user_id):
    db = get_db()
    row = db.execute("SELECT avatar_url FROM users WHERE id=?", (user_id,)).fetchone()
    if not row:
        raise AppError("User not found.", 404)
    avatar_url = row["avatar_url"] or ""
    is_legacy_upload = avatar_url.startswith("/api/uploads/")
    is_profile_upload = avatar_url.startswith("/api/profile/avatar/")
    file_id = avatar_url.rsplit("/", 1)[-1] if is_legacy_upload or is_profile_upload else ""
    db.begin_write()
    try:
        db.execute("UPDATE users SET avatar_url=NULL WHERE id=?", (user_id,))
        upload = db.execute(
            "SELECT stored_name, image_data FROM uploads WHERE id=? AND owner_user_id=?",
            (file_id, user_id),
        ).fetchone() if file_id else None
        if upload:
            db.execute("DELETE FROM uploads WHERE id=? AND owner_user_id=?", (file_id, user_id))
        updated = db.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone()
        db.commit()
        old_file = upload["stored_name"] if upload and upload["image_data"] is None else None
        return _user(updated), old_file
    except Exception:
        db.rollback()
        raise


def get_registered_user_by_id(user_id, online_set=None):
    row = get_db().execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone()
    return _registered_user(row, online_set) if row else None


def list_conversation_peer_ids_for_user(user_id):
    return [r["user_id"] for r in get_db().execute("""SELECT DISTINCT cp2.user_id
        FROM conversation_participants cp1 JOIN conversation_participants cp2 ON cp2.conversation_id=cp1.conversation_id
        WHERE cp1.user_id=? AND cp2.user_id!=?""", (user_id, user_id)).fetchall()]


def search_registered_users(current_user_id, query=""):
    db = get_db()
    q = query.strip().lower()
    if not q:
        return []
    escaped = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    like = f"%{escaped}%"
    rows = db.execute("""SELECT id, display_name, username, avatar_url, initials
        FROM users WHERE id!=? AND
        (LOWER(display_name) LIKE ? ESCAPE '\\' OR LOWER(username) LIKE ? ESCAPE '\\')
        ORDER BY display_name ASC LIMIT 20""",
        (current_user_id, like, like)).fetchall()
    return [
        {
            "id": row["id"],
            "displayName": row["display_name"],
            "username": row["username"],
            "avatarUrl": row["avatar_url"],
            "initials": row["initials"],
        }
        for row in rows
    ]


def _hydrate_contact(row, online_set=None):
    db = get_db()
    matched = db.execute("SELECT * FROM users WHERE phone_digits=? LIMIT 1", (row["phone_digits"],)).fetchone()
    invite = db.execute("SELECT invite_code, created_at FROM invites WHERE inviter_user_id=? AND contact_id=?",
                        (row["owner_user_id"], row["id"])).fetchone()
    online = bool(
        matched
        and online_set
        and matched["id"] in online_set
        and _can_view_presence(matched["id"], row["owner_user_id"])
    )
    return {
        "id": row["id"], "name": row["name"], "phone": row["phone"],
        "username": matched["username"] if matched else row["username"],
        "about": matched["about"] if matched else row["about"],
        "avatarUrl": matched["avatar_url"] if matched else None, "initials": row["initials"],
        "createdAt": row["created_at"], "isRegistered": bool(matched),
        "registeredUserId": matched["id"] if matched else None,
        "registeredUsername": matched["username"] if matched else None,
        "registeredDisplayName": matched["display_name"] if matched else None,
        "isOnline": online, "inviteCode": invite["invite_code"] if invite else None,
        "inviteCreatedAt": invite["created_at"] if invite else None,
    }


def list_contacts(owner_user_id, query="", online_set=None):
    db = get_db()
    q = query.strip().lower()
    if not q:
        rows = db.execute("SELECT * FROM contacts WHERE owner_user_id=? ORDER BY created_at DESC", (owner_user_id,)).fetchall()
    else:
        like, digits = f"%{q}%", phone_digits_only(q)
        rows = db.execute("""SELECT * FROM contacts WHERE owner_user_id=? AND
            (LOWER(name) LIKE ? OR LOWER(username) LIKE ? OR LOWER(phone) LIKE ?
            OR (LENGTH(?)>0 AND phone_digits LIKE ?)) ORDER BY created_at DESC""",
            (owner_user_id, like, like, like, digits, f"%{digits}%")).fetchall()
    return [_hydrate_contact(row, online_set) for row in rows]


def create_contact(owner_user_id, data, online_set=None):
    db = get_db()
    name = data.get("name", "").strip() if isinstance(data.get("name"), str) else ""
    if not name or len(name) > 80:
        raise AppError("Contact name is required (max 80 characters).")
    phone = data.get("phone", "")
    valid, error, normalized = validate_phone(phone if isinstance(phone, str) else "")
    if not valid:
        raise AppError(error or "Invalid phone number.")
    digits = phone_digits_only(phone)
    duplicate = db.execute("SELECT name FROM contacts WHERE owner_user_id=? AND phone_digits=?", (owner_user_id, digits)).fetchone()
    if duplicate:
        raise AppError(f"A contact with this phone number already exists ({duplicate['name']}).", 409)
    username = normalize_username((data.get("username") or "").strip() or re.sub(r"\s+", ".", name))
    now, contact_id = now_iso(), uid("ct")
    db.execute("""INSERT INTO contacts (id, owner_user_id, name, phone, normalized_phone, phone_digits,
        username, normalized_username, about, initials, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (contact_id, owner_user_id, name, phone.strip(), normalized, digits, username, username,
         (data.get("about") or "").strip() or "Saved contact", get_initials(name), now, now))
    db.commit()
    return _hydrate_contact(db.execute("SELECT * FROM contacts WHERE id=?", (contact_id,)).fetchone(), online_set)


def update_contact(owner_user_id, contact_id, data, online_set=None):
    db = get_db()
    existing = db.execute("SELECT * FROM contacts WHERE id=? AND owner_user_id=?", (contact_id, owner_user_id)).fetchone()
    if not existing:
        raise AppError("Contact not found.", 404)
    name = data.get("name", "").strip() if isinstance(data.get("name"), str) else ""
    if not name or len(name) > 80:
        raise AppError("Contact name is required (max 80 characters).")
    phone = data.get("phone", "")
    valid, error, normalized = validate_phone(phone if isinstance(phone, str) else "")
    if not valid:
        raise AppError(error or "Invalid phone number.")
    digits = phone_digits_only(phone)
    duplicate = db.execute("SELECT name FROM contacts WHERE owner_user_id=? AND phone_digits=? AND id!=?", (owner_user_id, digits, contact_id)).fetchone()
    if duplicate:
        raise AppError(f"Another contact ({duplicate['name']}) already uses this phone number.", 409)
    username = normalize_username((data.get("username") or "").strip() or existing["username"] or re.sub(r"\s+", ".", name))
    about = (data.get("about") or "").strip() or existing["about"] or "Saved contact"
    db.execute("""UPDATE contacts SET name=?, phone=?, normalized_phone=?, phone_digits=?, username=?,
        normalized_username=?, about=?, initials=?, updated_at=? WHERE id=? AND owner_user_id=?""",
        (name, phone.strip(), normalized, digits, username, username, about, get_initials(name), now_iso(), contact_id, owner_user_id))
    db.commit()
    return _hydrate_contact(db.execute("SELECT * FROM contacts WHERE id=?", (contact_id,)).fetchone(), online_set)


def delete_contact(owner_user_id, contact_id):
    cur = get_db().execute("DELETE FROM contacts WHERE id=? AND owner_user_id=?", (contact_id, owner_user_id))
    get_db().commit()
    if not cur.rowcount:
        raise AppError("Contact not found.", 404)
    return {"deleted": True}


def create_invite_for_contact(owner_user_id, contact_id):
    db = get_db()
    row = db.execute("SELECT * FROM contacts WHERE id=? AND owner_user_id=?", (contact_id, owner_user_id)).fetchone()
    if not row:
        raise AppError("Contact not found.", 404)
    if db.execute("SELECT 1 FROM users WHERE phone_digits=?", (row["phone_digits"],)).fetchone():
        raise AppError("This contact is already registered on Usman Messenger.")
    existing = db.execute("SELECT invite_code FROM invites WHERE inviter_user_id=? AND contact_id=?", (owner_user_id, contact_id)).fetchone()
    if existing:
        return {"inviteCode": existing["invite_code"], "contact": _hydrate_contact(row)}
    code = "USMAN-" + secrets.token_hex(4).upper()
    db.execute("""INSERT INTO invites (id, inviter_user_id, contact_id, phone, phone_digits, invite_code, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)""", (uid("inv"), owner_user_id, contact_id, row["phone"], row["phone_digits"], code, now_iso()))
    db.commit()
    return {"inviteCode": code, "contact": _hydrate_contact(row)}


def get_invite_details(code):
    row = get_db().execute("""SELECT i.phone, u.display_name AS inviter_name, c.name AS contact_name
        FROM invites i JOIN users u ON u.id=i.inviter_user_id JOIN contacts c ON c.id=i.contact_id
        WHERE i.invite_code=?""", (code.strip(),)).fetchone()
    return {"phone": row["phone"], "inviterName": row["inviter_name"], "contactName": row["contact_name"]} if row else None


def list_contact_owner_ids_for_phone(digits):
    return [r["owner_user_id"] for r in get_db().execute("SELECT DISTINCT owner_user_id FROM contacts WHERE phone_digits=?", (digits,)).fetchall()]


def _safety_number():
    return " ".join(str(secrets.randbelow(89999) + 10000) for _ in range(6))


def get_conversation_for_user(conversation_id, user_id, online_set=None):
    db = get_db()
    conv = db.execute("""SELECT c.*, cp.is_pinned, cp.is_favorite, cp.is_muted, cp.is_archived, cp.marked_unread
        FROM conversations c JOIN conversation_participants cp ON cp.conversation_id=c.id
        WHERE c.id=? AND cp.user_id=?""", (conversation_id, user_id)).fetchone()
    if not conv:
        return None
    participants = db.execute("""SELECT u.* FROM conversation_participants cp JOIN users u ON u.id=cp.user_id
        WHERE cp.conversation_id=?""", (conversation_id,)).fetchall()
    participant_ids = [p["id"] for p in participants]
    is_group = bool(conv["is_group"])
    aliases = {r["phone_digits"]: r["name"] for r in db.execute("SELECT name, phone_digits FROM contacts WHERE owner_user_id=?", (user_id,)).fetchall()}
    name = conv["title"] or "Group Chat"
    username = conv["username"] or "@group"
    about = conv["about"] or "Usman Messenger encrypted group"
    phone = f"Group · {len(participant_ids)} members"
    avatar = None
    peer_id = None
    saved = online = False
    last_seen = None
    last_seen_at = None
    safety = conv["safety_number"]
    if not is_group:
        peer = next((p for p in participants if p["id"] != user_id), None)
        if peer:
            peer_id = peer["id"]
            name = aliases.get(peer["phone_digits"]) or peer["display_name"]
            saved = peer["phone_digits"] in aliases
            username, about, phone, avatar = peer["username"], peer["about"], peer["phone"], peer["avatar_url"]
            presence_visible = _can_view_presence(peer_id, user_id)
            online = presence_visible and bool(online_set and peer_id in online_set)
            if presence_visible and not online:
                last_seen_at = peer["last_seen"]
                last_seen = None if not last_seen_at else f"Last seen {_format_call_timestamp(last_seen_at)}"
            safety = peer["safety_number"]
    msg_rows = db.execute("""SELECT m.*, u.display_name AS sender_display_name, u.phone_digits AS sender_phone_digits
        FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.conversation_id=?
        ORDER BY m.seq ASC, m.created_at ASC, m.id ASC""", (conversation_id,)).fetchall()
    receipt_rows = db.execute("""SELECT mr.* FROM message_receipts mr JOIN messages m ON m.id=mr.message_id
        WHERE m.conversation_id=?""", (conversation_id,)).fetchall()
    receipts = {}
    for r in receipt_rows:
        receipts.setdefault(r["message_id"], []).append(r)
    reactions = {}
    for r in db.execute("""SELECT mr.message_id, mr.emoji FROM message_reactions mr JOIN messages m ON m.id=mr.message_id
        WHERE m.conversation_id=?""", (conversation_id,)).fetchall():
        if r["emoji"] not in reactions.setdefault(r["message_id"], []):
            reactions[r["message_id"]].append(r["emoji"])
    starred = {r["message_id"] for r in db.execute("""SELECT ms.message_id FROM message_stars ms
        JOIN messages m ON m.id=ms.message_id WHERE m.conversation_id=? AND ms.user_id=?""", (conversation_id, user_id)).fetchall()}
    messages = []
    unread_count = 0
    for m in msg_rows:
        mid, sender = m["id"], m["sender_id"]
        is_me = sender == user_id
        msg_receipts = receipts.get(mid, [])
        status, locally_read = "sent", is_me
        if is_me and msg_receipts:
            all_read = all(r["read_at"] for r in msg_receipts)
            any_delivered = any(r["delivered_at"] or r["read_at"] for r in msg_receipts)
            status = "read" if all_read else "delivered" if any_delivered else "sent"
        elif not is_me:
            mine = next((r for r in msg_receipts if r["recipient_id"] == user_id), None)
            locally_read = bool(mine and mine["opened_locally_at"])
            if not locally_read:
                unread_count += 1
            status = "read" if mine and mine["read_at"] else "delivered" if mine and mine["delivered_at"] else "sent"
        message = {
            "id": mid, "senderId": sender,
            "senderName": aliases.get(m["sender_phone_digits"]) or m["sender_display_name"],
            "isMe": is_me, "kind": m["kind"], "text": m["text"],
            "timestamp": _format_time_label(m["created_at"]), "createdAt": m["created_at"],
            "status": status, "readLocally": locally_read,
            "attachment": json.loads(m["attachment_json"]) if m["attachment_json"] else None,
            "replyTo": json.loads(m["reply_to_json"]) if m["reply_to_json"] else None,
            "reactions": reactions.get(mid), "starred": mid in starred,
        }
        messages.append(message)
    last = messages[-1] if messages else None
    if conv["marked_unread"]:
        unread_count = max(1, unread_count)
    media_type = {"voice": "voice", "document": "document", "photo": "photo"}.get(last["kind"]) if last else None
    last_preview = "Encrypted conversation started"
    if last:
        raw_text = last["text"] or ""
        if not raw_text:
            att = last.get("attachment") or {}
            raw_text = {
                "photo": "📷 Photo",
                "document": f"📎 {att.get('fileName') or 'File'}",
                "voice": "🎤 Voice message",
                "order": f"📦 Order {att.get('orderNumber') or ''}".strip(),
            }.get(last["kind"], "Attachment")
        last_preview = f"{last['senderName']}: {raw_text}" if is_group and not last["isMe"] else raw_text
    return {
        "id": conv["id"], "peerUserId": peer_id, "participantIds": participant_ids,
        "name": name, "username": username, "avatarUrl": avatar, "initials": get_initials(name),
        "about": about, "phone": phone if is_group or saved else None,
        "isSavedContact": saved, "isOnline": online,
        "lastSeen": last_seen, "lastSeenAt": last_seen_at,
        "isPinned": bool(conv["is_pinned"]), "isFavorite": bool(conv["is_favorite"]), "isGroup": is_group,
        "isVerifiedBusiness": False, "isMuted": bool(conv["is_muted"]), "isArchived": bool(conv["is_archived"]),
        "unreadCount": unread_count, "lastMessageTime": last["timestamp"] if last else _format_time_label(conv["created_at"]),
        "lastMessageText": last_preview,
        "lastMessageStatus": last["status"] if last and last["isMe"] else None,
        "lastMessageMedia": {"type": media_type} if media_type else None,
        "membersCount": len(participant_ids) if is_group else None, "safetyNumber": safety, "messages": messages,
    }


def list_conversations_for_user(user_id, online_set=None):
    rows = get_db().execute("""SELECT c.id FROM conversations c JOIN conversation_participants cp ON cp.conversation_id=c.id
        WHERE cp.user_id=? ORDER BY c.updated_at DESC, c.created_at DESC, c.id DESC""", (user_id,)).fetchall()
    return [c for r in rows if (c := get_conversation_for_user(r["id"], user_id, online_set))]


def open_or_create_direct_conversation(current_user_id, data, online_set=None):
    db = get_db()
    recipient_id = (data.get("recipientUserId") or data.get("peerUserId") or "").strip()
    if not recipient_id and data.get("contactId"):
        contact = db.execute("SELECT phone_digits FROM contacts WHERE id=? AND owner_user_id=?", (data["contactId"], current_user_id)).fetchone()
        if not contact:
            raise AppError("Contact not found.", 404)
        user = db.execute("SELECT id FROM users WHERE phone_digits=? LIMIT 1", (contact["phone_digits"],)).fetchone()
        if not user:
            raise AppError("This contact has not created an Usman Messenger account yet. Invite them first.")
        recipient_id = user["id"]
    if not recipient_id:
        raise AppError("Valid recipient account is required.")
    if recipient_id == current_user_id:
        raise AppError("Cannot start a conversation with yourself.")
    if not db.execute("SELECT id FROM users WHERE id=?", (recipient_id,)).fetchone():
        raise AppError("Recipient account does not exist on Usman Messenger.", 404)
    key = ":".join(sorted((current_user_id, recipient_id)))
    existing = db.execute("SELECT id FROM conversations WHERE direct_key=? LIMIT 1", (key,)).fetchone()
    if existing:
        return get_conversation_for_user(existing["id"], current_user_id, online_set)
    conv_id, now = uid("conv"), now_iso()
    db.execute("BEGIN")
    try:
        db.execute("""INSERT INTO conversations (id, is_group, direct_key, safety_number, created_by, created_at, updated_at)
            VALUES (?, 0, ?, ?, ?, ?, ?)""", (conv_id, key, _safety_number(), current_user_id, now, now))
        db.executemany("INSERT INTO conversation_participants (conversation_id, user_id, joined_at) VALUES (?, ?, ?)",
                       [(conv_id, current_user_id, now), (conv_id, recipient_id, now)])
        db.commit()
    except database.INTEGRITY_ERRORS:
        # The other person opened this chat at the same moment; use theirs.
        db.rollback()
        existing = db.execute("SELECT id FROM conversations WHERE direct_key=? LIMIT 1", (key,)).fetchone()
        if not existing:
            raise
        conv_id = existing["id"]
    except Exception:
        db.rollback()
        raise
    return get_conversation_for_user(conv_id, current_user_id, online_set)


def create_group_conversation(current_user_id, data, online_set=None):
    db = get_db()
    title = data.get("name", "").strip() if isinstance(data.get("name"), str) else ""
    if not title or len(title) > 80:
        raise AppError("Group name is required (max 80 characters).")
    members = list(dict.fromkeys(uid for uid in (data.get("memberIds") or []) if uid and uid != current_user_id))
    if not members:
        raise AppError("Select at least one registered user to create a group.")
    if any(not db.execute("SELECT id FROM users WHERE id=?", (member,)).fetchone() for member in members):
        raise AppError("One or more selected group members do not have valid accounts.")
    conv_id, now = uid("grp"), now_iso()
    username = normalize_username((data.get("username") or "").strip() or re.sub(r"\s+", ".", title))
    db.execute("BEGIN")
    try:
        db.execute("""INSERT INTO conversations (id, is_group, title, username, about, direct_key, safety_number,
            created_by, created_at, updated_at) VALUES (?, 1, ?, ?, 'End-to-end encrypted group', NULL, ?, ?, ?, ?)""",
            (conv_id, title, username, _safety_number(), current_user_id, now, now))
        db.executemany("INSERT INTO conversation_participants (conversation_id, user_id, joined_at) VALUES (?, ?, ?)",
                       [(conv_id, member, now) for member in [current_user_id] + members])
        db.commit()
    except Exception:
        db.rollback()
        raise
    return get_conversation_for_user(conv_id, current_user_id, online_set)


def send_message_from_user(sender_id, conversation_id, payload, online_set=None):
    db = get_db()
    if not db.execute("SELECT 1 FROM conversation_participants WHERE conversation_id=? AND user_id=?", (conversation_id, sender_id)).fetchone():
        raise AppError("Conversation not found or access denied.", 404)
    text = payload.get("text", "").strip() if isinstance(payload.get("text"), str) else ""
    attachment = payload.get("attachment") if isinstance(payload.get("attachment"), dict) else None
    if not text and not attachment:
        raise AppError("Message text or attachment is required.")
    recipients = [r["user_id"] for r in db.execute("SELECT user_id FROM conversation_participants WHERE conversation_id=?", (conversation_id,)).fetchall() if r["user_id"] != sender_id]
    message_id, now = uid("msg"), now_iso()
    db.begin_write()
    try:
        # Updating the row first locks it, so simultaneous senders are numbered in turn.
        db.execute("UPDATE conversations SET updated_at=? WHERE id=?", (now, conversation_id))
        seq = db.execute("SELECT COALESCE(MAX(seq), 0)+1 AS n FROM messages WHERE conversation_id=?", (conversation_id,)).fetchone()["n"]
        db.execute("""INSERT INTO messages (id, conversation_id, sender_id, kind, text, created_at, attachment_json, reply_to_json, seq)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""", (message_id, conversation_id, sender_id, payload.get("kind") or "text", text, now,
            json.dumps(attachment, separators=(",", ":")) if attachment else None,
            json.dumps(payload["replyTo"], separators=(",", ":")) if payload.get("replyTo") else None, seq))
        db.executemany("INSERT INTO message_receipts (message_id, recipient_id) VALUES (?, ?)", [(message_id, rid) for rid in recipients])
        db.execute("UPDATE conversation_participants SET marked_unread=0 WHERE conversation_id=? AND user_id=?", (conversation_id, sender_id))
        db.commit()
    except Exception:
        db.rollback()
        raise
    return {"messageId": message_id, "recipientIds": recipients,
            "senderConversation": get_conversation_for_user(conversation_id, sender_id, online_set)}


def mark_pending_messages_delivered_for_user(recipient_id, specific_message_ids=None):
    db, now = get_db(), now_iso()
    sql = """SELECT mr.message_id, m.conversation_id, m.sender_id FROM message_receipts mr
        JOIN messages m ON m.id=mr.message_id WHERE mr.recipient_id=? AND mr.delivered_at IS NULL"""
    args = [recipient_id]
    if specific_message_ids:
        sql += " AND mr.message_id IN (" + ",".join("?" for _ in specific_message_ids) + ")"
        args.extend(specific_message_ids)
    rows = db.execute(sql, args).fetchall()
    if not rows:
        return []
    db.execute("BEGIN")
    try:
        db.executemany("UPDATE message_receipts SET delivered_at=COALESCE(delivered_at, ?) WHERE message_id=? AND recipient_id=?",
                       [(now, r["message_id"], recipient_id) for r in rows])
        db.commit()
    except Exception:
        db.rollback()
        raise
    return [{"conversationId": r["conversation_id"], "senderId": r["sender_id"], "messageId": r["message_id"]} for r in rows]


def mark_conversation_read_by_user(user_id, conversation_id, online_set=None):
    db = get_db()
    if not db.execute("SELECT 1 FROM conversation_participants WHERE conversation_id=? AND user_id=?", (conversation_id, user_id)).fetchone():
        raise AppError("Conversation not found.", 404)
    settings = get_user_settings(user_id)["settings"]
    now = now_iso()
    unread = db.execute("""SELECT mr.message_id, m.sender_id FROM message_receipts mr JOIN messages m ON m.id=mr.message_id
        WHERE m.conversation_id=? AND mr.recipient_id=? AND mr.read_at IS NULL""", (conversation_id, user_id)).fetchall()
    db.execute("BEGIN")
    try:
        db.execute("UPDATE conversation_participants SET marked_unread=0 WHERE conversation_id=? AND user_id=?", (conversation_id, user_id))
        if settings["readReceipts"]:
            db.execute("""UPDATE message_receipts SET delivered_at=COALESCE(delivered_at, ?),
                opened_locally_at=COALESCE(opened_locally_at, ?), read_at=COALESCE(read_at, ?)
                WHERE recipient_id=? AND message_id IN (SELECT id FROM messages WHERE conversation_id=?)""",
                (now, now, now, user_id, conversation_id))
        else:
            db.execute("""UPDATE message_receipts SET delivered_at=COALESCE(delivered_at, ?),
                opened_locally_at=COALESCE(opened_locally_at, ?)
                WHERE recipient_id=? AND message_id IN (SELECT id FROM messages WHERE conversation_id=?)""",
                (now, now, user_id, conversation_id))
        db.commit()
    except Exception:
        db.rollback()
        raise
    changed = [{"senderId": r["sender_id"], "messageId": r["message_id"], "conversationId": conversation_id} for r in unread] if settings["readReceipts"] else []
    return {"conversation": get_conversation_for_user(conversation_id, user_id, online_set), "newlyReadBySenders": changed}


def mark_conversation_unread_by_user(user_id, conversation_id, online_set=None):
    db = get_db()
    if not db.execute("SELECT 1 FROM conversation_participants WHERE conversation_id=? AND user_id=?", (conversation_id, user_id)).fetchone():
        raise AppError("Conversation not found.", 404)
    db.execute("BEGIN")
    try:
        db.execute("UPDATE conversation_participants SET marked_unread=1 WHERE conversation_id=? AND user_id=?", (conversation_id, user_id))
        latest = db.execute("""SELECT id FROM messages WHERE conversation_id=? AND sender_id!=?
            ORDER BY seq DESC, created_at DESC, id DESC LIMIT 1""", (conversation_id, user_id)).fetchone()
        if latest:
            db.execute("UPDATE message_receipts SET opened_locally_at=NULL WHERE message_id=? AND recipient_id=?", (latest["id"], user_id))
        db.commit()
    except Exception:
        db.rollback()
        raise
    return get_conversation_for_user(conversation_id, user_id, online_set)


def mark_all_conversations_read_by_user(user_id, online_set=None):
    ids = get_db().execute("SELECT conversation_id FROM conversation_participants WHERE user_id=?", (user_id,)).fetchall()
    newly = []
    for row in ids:
        result = mark_conversation_read_by_user(user_id, row["conversation_id"], online_set)
        newly.extend(result["newlyReadBySenders"])
    return {"conversations": list_conversations_for_user(user_id, online_set), "newlyReadBySenders": newly}


def update_conversation_flags_for_user(user_id, conversation_id, patch, online_set=None):
    db = get_db()
    row = db.execute("SELECT * FROM conversation_participants WHERE conversation_id=? AND user_id=?", (conversation_id, user_id)).fetchone()
    if not row:
        raise AppError("Conversation not found.", 404)
    db.execute("""UPDATE conversation_participants SET is_pinned=?, is_muted=?, is_favorite=?, is_archived=?
        WHERE conversation_id=? AND user_id=?""",
        (int(patch.get("isPinned", bool(row["is_pinned"]))), int(patch.get("isMuted", bool(row["is_muted"]))),
         int(patch.get("isFavorite", bool(row["is_favorite"]))), int(patch.get("isArchived", bool(row["is_archived"]))),
         conversation_id, user_id))
    db.commit()
    return get_conversation_for_user(conversation_id, user_id, online_set)


def toggle_message_reaction_for_user(user_id, message_id, emoji, online_set=None):
    db = get_db()
    msg = db.execute("""SELECT m.conversation_id FROM messages m JOIN conversation_participants cp ON cp.conversation_id=m.conversation_id
        WHERE m.id=? AND cp.user_id=?""", (message_id, user_id)).fetchone()
    if not msg:
        return None
    exists = db.execute("SELECT 1 FROM message_reactions WHERE message_id=? AND user_id=? AND emoji=?", (message_id, user_id, emoji)).fetchone()
    if exists:
        db.execute("DELETE FROM message_reactions WHERE message_id=? AND user_id=? AND emoji=?", (message_id, user_id, emoji))
    else:
        db.execute("INSERT INTO message_reactions VALUES (?, ?, ?)", (message_id, user_id, emoji))
    db.commit()
    participants = [r["user_id"] for r in db.execute("SELECT user_id FROM conversation_participants WHERE conversation_id=?", (msg["conversation_id"],)).fetchall()]
    return {"conversationId": msg["conversation_id"], "participantIds": participants,
            "conversation": get_conversation_for_user(msg["conversation_id"], user_id, online_set)}


def toggle_message_star_for_user(user_id, message_id, online_set=None):
    db = get_db()
    msg = db.execute("""SELECT m.conversation_id FROM messages m JOIN conversation_participants cp ON cp.conversation_id=m.conversation_id
        WHERE m.id=? AND cp.user_id=?""", (message_id, user_id)).fetchone()
    if not msg:
        return None
    exists = db.execute("SELECT 1 FROM message_stars WHERE message_id=? AND user_id=?", (message_id, user_id)).fetchone()
    if exists:
        db.execute("DELETE FROM message_stars WHERE message_id=? AND user_id=?", (message_id, user_id))
    else:
        db.execute("INSERT INTO message_stars VALUES (?, ?)", (message_id, user_id))
    db.commit()
    return get_conversation_for_user(msg["conversation_id"], user_id, online_set)


def create_call_record(data):
    db = get_db()
    call_id, now = uid("call"), now_iso()
    db.execute("""INSERT INTO calls (id, caller_id, callee_id, conversation_id, call_type, status, started_at)
        VALUES (?, ?, ?, ?, ?, 'ringing', ?)""",
        (call_id, data["callerId"], data["calleeId"], data.get("conversationId"), data["callType"], now))
    db.commit()
    return get_call_by_id(call_id)


def _call_record(row):
    if not row:
        return None
    return {"id": row["id"], "callerId": row["caller_id"], "calleeId": row["callee_id"],
            "conversationId": row["conversation_id"], "callType": row["call_type"], "status": row["status"],
            "startedAt": row["started_at"], "answeredAt": row["answered_at"], "endedAt": row["ended_at"],
            "durationSeconds": row["duration_seconds"]}


def get_call_by_id(call_id):
    return _call_record(get_db().execute("SELECT * FROM calls WHERE id=?", (call_id,)).fetchone())


def get_active_call_for_user(user_id):
    row = get_db().execute("""SELECT * FROM calls WHERE (caller_id=? OR callee_id=?)
        AND status IN ('ringing', 'connected') ORDER BY started_at DESC LIMIT 1""", (user_id, user_id)).fetchone()
    return _call_record(row)


def update_call_status(call_id, status, options=None):
    db = get_db()
    existing = get_call_by_id(call_id)
    if not existing:
        return None
    opts = options or {}
    db.execute("UPDATE calls SET status=?, answered_at=?, ended_at=?, duration_seconds=? WHERE id=?",
               (status, opts.get("answeredAt", existing["answeredAt"]), opts.get("endedAt", existing["endedAt"]),
                opts.get("durationSeconds", existing["durationSeconds"]), call_id))
    db.commit()
    return get_call_by_id(call_id)


def list_calls_for_user(user_id):
    db = get_db()
    aliases = {r["phone_digits"]: r["name"] for r in db.execute("SELECT name, phone_digits FROM contacts WHERE owner_user_id=?", (user_id,)).fetchall()}
    rows = db.execute("""SELECT c.*, caller.display_name AS caller_name, caller.avatar_url AS caller_avatar,
        caller.phone_digits AS caller_digits, callee.display_name AS callee_name, callee.avatar_url AS callee_avatar,
        callee.phone_digits AS callee_digits FROM calls c JOIN users caller ON caller.id=c.caller_id
        JOIN users callee ON callee.id=c.callee_id WHERE (c.caller_id=? AND c.hidden_for_caller=0)
        OR (c.callee_id=? AND c.hidden_for_callee=0) ORDER BY c.started_at DESC LIMIT 50""", (user_id, user_id)).fetchall()
    result = []
    for row in rows:
        caller = row["caller_id"] == user_id
        peer_id = row["callee_id"] if caller else row["caller_id"]
        digits = row["callee_digits"] if caller else row["caller_digits"]
        name = aliases.get(digits) or (row["callee_name"] if caller else row["caller_name"])
        status = row["status"]
        duration = _format_duration(row["duration_seconds"])
        if not duration:
            duration = {"rejected": "Declined", "cancelled": "Cancelled", "busy": "Busy"}.get(status)
        result.append({
            "id": row["id"], "contactId": row["conversation_id"] or peer_id, "peerUserId": peer_id,
            "contactName": name, "avatarUrl": row["callee_avatar"] if caller else row["caller_avatar"],
            "initials": get_initials(name),
            "direction": "outgoing" if caller else "missed" if status in ("missed", "cancelled") else "incoming",
            "callType": row["call_type"], "status": status, "timestamp": _format_call_timestamp(row["started_at"]),
            "duration": duration,
        })
    return result


def clear_calls_for_user(user_id):
    db = get_db()
    db.execute("UPDATE calls SET hidden_for_caller=1 WHERE caller_id=?", (user_id,))
    db.execute("UPDATE calls SET hidden_for_callee=1 WHERE callee_id=?", (user_id,))
    db.commit()


def create_upload_record(owner_user_id, file_id, original_name, stored_name, content_type, size_bytes):
    db = get_db()
    now = now_iso()
    db.execute(
        """INSERT INTO uploads (id, owner_user_id, original_name, stored_name, content_type, size_bytes, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (file_id, owner_user_id, original_name, stored_name, content_type, size_bytes, now),
    )
    db.commit()
    return {
        "id": file_id,
        "ownerUserId": owner_user_id,
        "originalName": original_name,
        "storedName": stored_name,
        "contentType": content_type,
        "sizeBytes": size_bytes,
        "createdAt": now,
    }


def get_upload_record(file_id):
    row = get_db().execute("SELECT * FROM uploads WHERE id=?", (file_id,)).fetchone()
    if not row:
        return None
    return {
        "id": row["id"],
        "ownerUserId": row["owner_user_id"],
        "originalName": row["original_name"],
        "storedName": row["stored_name"],
        "contentType": row["content_type"],
        "sizeBytes": row["size_bytes"],
        "createdAt": row["created_at"],
    }
