#!/usr/bin/env python3
"""Entry point for backend-new WebSocket server."""

import os
import sys
from pathlib import Path


def _safe_int_env(*keys: str, default: int) -> int:
    for key in keys:
        raw = os.getenv(key)
        if raw is None:
            continue
        try:
            return int(raw)
        except ValueError:
            continue
    return default


ROOT_DIR = Path(__file__).resolve().parent
BACKEND_NEW_ROOT = ROOT_DIR / "backend-new"

if str(BACKEND_NEW_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_NEW_ROOT))

from backend_new.server import create_server  # noqa: E402


HOST = os.getenv("BUZZER_NEW_HOST", os.getenv("BUZZER_HOST", "0.0.0.0"))
PORT = _safe_int_env("BUZZER_NEW_PORT", "BUZZER_PORT", "PORT", default=8765)


if __name__ == "__main__":
    server = create_server(host=HOST, port=PORT)
    server.run()
