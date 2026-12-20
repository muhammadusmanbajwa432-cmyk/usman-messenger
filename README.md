# Usman Messenger

Usman Messenger is a FastAPI application with a server-rendered Jinja2 interface, static CSS and JavaScript, Postgres storage (SQLite for local development), and WebSocket messaging.

## Requirements

- Python 3.9+

## Run locally

Create and activate a virtual environment, then install the dependencies:

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

Start the application:

```powershell
python app.py
```

Open `http://localhost:3000`. Set the `PORT` environment variable to use another port.

Without any configuration the app uses a local SQLite database under `.data/` and keeps live connections in memory, so nothing else is needed for development.

## Deploy to Vercel

`vercel.json` selects Vercel's FastAPI preset; no Vite or Node.js build is required.

Vercel runs several short-lived copies of the app, so shared data must live outside them. In the project's **Storage** tab, create and connect:

| Service | Variable it adds | Used for |
| --- | --- | --- |
| Neon Postgres | `DATABASE_URL` | Accounts, sessions, contacts, messages, calls |
| Redis | `REDIS_URL` | Live messages, online status, call signalling |

Redeploy after connecting them. Tables are created automatically on first start. The app refuses to start on Vercel without `DATABASE_URL`.

Choose the same region for the Vercel functions and the Neon database; each page load makes several queries.

Known limits:

- Uploaded files still use temporary storage on Vercel. The chat screen does not use uploads yet; add object storage such as Vercel Blob first.
- Calls use a STUN server only. Some networks also need a TURN server to connect.

## Tests

```powershell
python -m pip install -r requirements-dev.txt
python -m pytest tests
```

This uses a temporary SQLite database. To test two instances sharing Postgres and Redis, as on Vercel, set `TEST_DATABASE_URL` and `TEST_REDIS_URL` to disposable services first. Never use the production ones.

## Other hosting

Deploy the Python ASGI application to a host that supports WebSockets and durable database and file storage. Firebase Hosting alone serves static files and does not run the Python API or WebSocket service.
