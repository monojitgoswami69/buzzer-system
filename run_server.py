#!/usr/bin/env python3
"""Entry point for running the buzzer WebSocket server"""
import os
from api.server import create_server

# Get port from environment (for Cloud Run, Heroku, etc.)
PORT = int(os.environ.get('PORT', 8765))
HOST = os.environ.get('HOST', '0.0.0.0')

if __name__ == "__main__":
    server = create_server(HOST, PORT)
    server.run()
