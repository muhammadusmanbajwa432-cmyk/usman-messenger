# Python Programming Fundamentals Guide

Usman Messenger is a Python application built with FastAPI. Its Python code uses
the fundamentals below in real account, search, messaging, profile, and presence
features. The browser interface is written in JavaScript; JavaScript examples
are not presented as Python.

## 1. Variables and data types

**File:** `app.py`  
**Section:** Profile-picture upload

```python
MAX_PROFILE_IMAGE_BYTES = 5 * 1024 * 1024
file_id = store.uid("avatar")
image_data = bytearray()
total = 0
```

`MAX_PROFILE_IMAGE_BYTES` and `total` are integers. `file_id` is a string and
`image_data` is a byte collection. They keep the upload size and image data
while the server receives a profile picture.

## 2. Strings

**File:** `server/db.py`  
**Function:** `normalize_username`

```python
trimmed = re.sub(r"\s+", ".", (username or "").strip().lower())
```

`username` is text. The function removes extra spaces, changes the text to
lowercase, and replaces spaces with dots so usernames have a consistent form.
For example, `Aisha Noor` becomes `aisha.noor` before it is saved.

## 3. Lists

**File:** `server/db.py`  
**Function:** `get_conversation_for_user`

```python
messages = []
```

`messages` is a list that collects message dictionaries in conversation order.
The app returns this list to the chat screen so it can display the conversation.
After each message record is prepared, the function adds it to the list:

```python
messages.append(message)
```

## 4. Tuples

**File:** `app.py`  
**Section:** Upload content-type settings

```python
INLINE_SAFE_PREFIXES = ("image/", "audio/", "video/")
```

A tuple is an ordered collection that should not be changed while the program
runs. This tuple lists media types that may be shown inline when a user opens a
shared file.

## 5. Dictionaries

**File:** `server/db.py`  
**Function:** `search_registered_users`

```python
{
    "id": row["id"],
    "displayName": row["display_name"],
    "username": row["username"],
    "avatarUrl": row["avatar_url"],
    "initials": row["initials"],
}
```

A dictionary stores related values under names. Each search result is one
dictionary containing only the public fields needed to identify an account.
Phone numbers and safety numbers are not included. A list of these dictionaries
is returned to the search window.

## 6. Conditional statements

**File:** `app.py`  
**Endpoint:** `users_search`

```python
if not query:
    return _json({"users": []})
if len(query) < 2 or len(query) > 64 or any(ord(char) < 32 for char in query):
    raise store.AppError("Search query must contain 2 to 64 printable characters.")
```

The `if` statements choose what to do based on the input. An empty search never
returns the directory, and invalid or oversized searches are rejected. In the
app, conditions also check upload size, permissions, and presence privacy.

## 7. Loops

**File:** `app.py`  
**Function:** `profile_avatar_upload`

```python
while True:
    chunk = await file.read(256 * 1024)
    if not chunk:
        break
    total += len(chunk)
    if total > MAX_PROFILE_IMAGE_BYTES:
        raise store.AppError("Profile pictures must be 5 MB or smaller.", 413)
    image_data.extend(chunk)
```

The `while` loop reads an uploaded picture in small pieces and stops when the
file ends. It checks the size as it reads, rather than trusting a value sent by
the browser.

**File:** `app.py`  
**Function:** `broadcast_presence`

```python
for peer_id in store.list_conversation_peer_ids_for_user(user_id):
    if store.can_view_presence(user_id, peer_id):
        await send_to_user(peer_id, {
            "type": "user:presence", "userId": user_id, "isOnline": is_online,
            "lastSeenAt": summary.get("lastSeenAt") if summary else None,
        })
```

The `for` loop checks each conversation partner. The condition makes sure a
presence update is sent only to people allowed by the user's privacy setting.

## 8. Functions

**File:** `server/db.py`

Useful functions are grouped by their job:

- `register_user(data)` validates and saves a new account.
- `login_user(data)` checks the username or phone and password.
- `search_registered_users(current_user_id, query)` searches names and
  usernames in the database with a result limit.
- `send_message_from_user(sender_id, conversation_id, payload)` saves a
  message for an authorized conversation.
- `get_conversation_for_user(conversation_id, user_id)` retrieves messages and
  conversation details for a participant.
- `update_user_settings(user_id, patch)` saves profile and privacy preferences.
- `save_profile_avatar(user_id, file_id, stored_name, content_type, size_bytes, image_data)`
  and `remove_profile_avatar(user_id)` manage a
  user's picture.
- `touch_user_last_seen(user_id)` records an offline timestamp in UTC.
- `_reconcile_presence()` in `app.py` checks presence leases so an expired
  connection is eventually marked offline even if its process closed abruptly.

The API in `app.py` calls these functions to keep HTTP handling separate from
database operations. For example, `/api/users/search` validates a query and
then calls `search_registered_users`.

## 9. Object-oriented programming

**File:** `server/db.py`  
**Class:** `AppError`

```python
class AppError(Exception):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code
```

`AppError` is a class for application errors. Its constructor receives values,
and `status_code` is an attribute that stores the HTTP error code. Other code
can raise this object when an input or requested record is invalid.

The project also uses `SqliteDatabase` and `PostgresDatabase` in
`server/database.py`. Each class has a constructor and database methods such as
`execute`, `commit`, and `rollback`. `RealtimeHub` in `server/realtime.py` is
another class: it keeps socket state in an attribute and provides methods for
connecting, sending, and disconnecting users.

User and message records are dictionaries because the existing API and
database functions exchange named fields. The database and realtime classes
provide the project's object-oriented structure without converting the whole
application to a different architecture.

## 10. Important classes

| Class | File | Purpose |
| --- | --- | --- |
| `AppError` | `server/db.py` | Carries a clear error message and HTTP status code. |
| `SqliteDatabase` | `server/database.py` | Provides the local SQLite implementation of database operations. |
| `PostgresDatabase` | `server/database.py` | Provides the PostgreSQL implementation used with `DATABASE_URL`. |
| `RealtimeHub` | `server/realtime.py` | Tracks WebSocket connections and sends realtime events. |

These classes have constructors, attributes, and methods. For example,
`RealtimeHub` stores connected sockets in `_sockets`, and its `connect`,
`send`, and `disconnect` methods operate on that state.

## 11. How the concepts work together

When a user searches, `users_search` uses string input and conditional
statements to reject an empty or invalid query. It calls
`search_registered_users`, which runs a limited database query and builds a
list of dictionaries. Database adapter objects execute that query.

When a user changes a profile picture, `profile_avatar_upload` uses variables
to count bytes, a `while` loop to receive the image, and conditions to enforce
the file-size and image-type rules. The database function saves the image and
updates the user's profile. `AppError` reports invalid uploads to the browser.
