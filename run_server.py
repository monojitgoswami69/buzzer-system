#!/usr/bin/env python3
"""Entry point for running the buzzer WebSocket server"""
import os

from backend.server import create_server

# Render provides PORT environment variable - we MUST use it
PORT = int(os.environ.get("PORT", "8765"))
HOST = os.environ.get("BUZZER_HOST", "0.0.0.0")

if __name__ == "__main__":
    server = create_server(
        host=HOST,
        port=PORT,
        health_port=PORT,
    )
    server.run()
