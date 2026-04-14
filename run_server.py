#!/usr/bin/env python3
"""Entry point for running the buzzer WebSocket server"""
import os

from backend.server import create_server


def _safe_int_env(*keys: str, default: int) -> int:
    """Return the first valid integer env value from keys, else default."""
    for key in keys:
        raw = os.environ.get(key)
        if raw is None:
            continue
        try:
            return int(raw)
        except ValueError:
            continue
    return default


# Prefer BUZZER_PORT, then platform-provided PORT fallback
PORT = _safe_int_env("BUZZER_PORT", "PORT", default=8765)
HOST = os.environ.get("BUZZER_HOST", "0.0.0.0")

if __name__ == "__main__":
    server = create_server(
        host=HOST,
        port=PORT,
        health_port=PORT,
    )
    server.run()
