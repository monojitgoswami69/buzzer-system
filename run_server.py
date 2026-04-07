#!/usr/bin/env python3
"""Entry point for running the buzzer WebSocket server"""
import os
import sys

# Add backend-gen2 to path
sys.path.insert(0, os.path.join(os.path.dirname(__file__), 'backend-gen2'))

from server import create_server

# Render provides PORT for HTTP, but we need WebSocket port
# Use BUZZER_PORT if set, otherwise fall back to PORT
BUZZER_PORT = int(os.environ.get('BUZZER_PORT', os.environ.get('PORT', '8765')))
HEALTH_PORT = int(os.environ.get('HEALTH_PORT', '8080'))
HOST = os.environ.get('BUZZER_HOST', '0.0.0.0')

if __name__ == "__main__":
    server = create_server(
        host=HOST,
        port=BUZZER_PORT,
        health_port=HEALTH_PORT
    )
    server.run()
