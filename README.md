# Usman Messenger

Usman Messenger is a FastAPI application with a server-rendered Jinja2 interface, static CSS and JavaScript, SQLite storage, and WebSocket messaging.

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

The SQLite database and uploaded files are stored under `.data/`.

## Deploy to Vercel

`vercel.json` selects Vercel's FastAPI preset; no Vite or Node.js build is required.

On Vercel, SQLite data and uploads are written to the function's temporary directory so the app can start without trying to write into its read-only deployment bundle. This is only for a demo: data can disappear between instances or deployments. The app also keeps WebSocket connection state in the running process. Before using Vercel for production, replace local storage with durable services and move realtime state to a shared WebSocket-capable service.

## Other hosting

Deploy the Python ASGI application to a host that supports WebSockets and durable database and file storage. Firebase Hosting alone serves static files and does not run the Python API or WebSocket service.
