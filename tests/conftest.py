"""Run the app as real server processes.

By default one server uses a temporary SQLite database. Set TEST_DATABASE_URL
and TEST_REDIS_URL (a disposable database, never production) to run two servers
that share Postgres and Redis, as separate instances do on Vercel.
"""

import os
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
STARTUP_SECONDS = 30
# Copies the app's data directory setting to a temporary one before starting.
LAUNCHER = """
import sys, pathlib, uvicorn
from server import db
db.DATA_DIR = pathlib.Path(sys.argv[1]); db.DB_PATH = db.DATA_DIR / "test.db"; db.UPLOADS_DIR = db.DATA_DIR / "uploads"
uvicorn.run("app:app", host="127.0.0.1", port=int(sys.argv[2]), log_level="warning")
"""


def _free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def _wait_until_ready(url: str, process: subprocess.Popen) -> None:
    deadline = time.time() + STARTUP_SECONDS
    while time.time() < deadline:
        if process.poll() is not None:
            raise RuntimeError(f"Server exited with code {process.returncode}")
        try:
            urllib.request.urlopen(url, timeout=2).close()
            return
        except OSError:
            time.sleep(0.1)
    raise RuntimeError("Server did not start in time")


@pytest.fixture(scope="session")
def servers(tmp_path_factory):
    """Base URLs of two instances (the same one twice when running on SQLite)."""
    database, redis = os.environ.get("TEST_DATABASE_URL"), os.environ.get("TEST_REDIS_URL")
    hidden = ("DATABASE_URL", "POSTGRES_URL", "REDIS_URL", "KV_URL", "VERCEL")
    env = {key: value for key, value in os.environ.items() if key not in hidden}
    shared = bool(database and redis)
    if shared:
        env.update(DATABASE_URL=database, REDIS_URL=redis)
    processes, urls = [], []
    try:
        for _ in range(2 if shared else 1):
            port = _free_port()
            data_dir = tmp_path_factory.mktemp("data")
            processes.append(subprocess.Popen(
                [sys.executable, "-c", LAUNCHER, str(data_dir), str(port)], cwd=ROOT, env=env))
            urls.append(f"http://127.0.0.1:{port}")
        for url, process in zip(urls, processes):
            _wait_until_ready(url, process)
        yield urls[0], urls[-1]
    finally:
        for process in processes:
            process.terminate()
        for process in processes:
            process.wait(timeout=10)
