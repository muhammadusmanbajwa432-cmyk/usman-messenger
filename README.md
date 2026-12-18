<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Usman Messenger

The application backend (HTTP APIs, WebSocket signaling, authentication, business logic, and SQLite operations) is implemented in Python with FastAPI. The browser UI remains React/TypeScript because it runs in the user's browser and preserves the existing interface.

The Python API uses the existing `.data/rabt.db` database file without replacing its data.

## Requirements

- Python 3.9+
- Node.js 22.12+ and npm (frontend development/build only)

## Development

Install dependencies once:

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
npm.cmd install
```

Run the backend and frontend in separate terminals from the project directory:

```powershell
python app.py
```

```powershell
npm.cmd run dev
```

Open `http://localhost:5173`. Vite proxies `/api` and `/ws` to the Python backend on port 3000.

## Production-style local run

```powershell
npm.cmd install
npm.cmd run build
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python app.py
```

Open `http://localhost:3000`. Set `PORT` to change the backend port.

## Deployment

Deploy the Python ASGI application with WebSocket support and durable database storage. Build the React frontend with `npm.cmd run build`; the Python service serves files from `dist` and falls back to `index.html`. Firebase Hosting alone does not run the Python API or WebSocket service, so production hosting must route `/api/**` and `/ws` to the Python service. Do not use an ephemeral local SQLite file for production data.
