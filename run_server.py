#!/usr/bin/env python3
"""Entry point for running the buzzer WebSocket server"""
import os
import sys

# Add backend-gen2 to path
sys.path.insert(0, os.path.join(os.path.dirname(__file__), 'backend-gen2'))

from server import create_server

# Render provides PORT environment variable - we MUST use it
# For WebSocket, we use the same port for both WS and health checks
PORT = int(os.environ.get('PORT', '8765'))
HOST = os.environ.get('BUZZER_HOST', '0.0.0.0')

if __name__ == "__main__":
    server = create_server(
        host=HOST,
        port=PORT,
        health_port=PORT  # Use same port for health checks on Render
    )
    server.run()
