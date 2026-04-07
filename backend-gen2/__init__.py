"""
CHRONO-BUZZ Backend Gen2

A production-ready, latency-fair buzzer system for quiz competitions.

Features:
- Latency-fair ranking based on reaction time, not network speed
- Per-client cryptographic challenges to prevent replay attacks
- JWT-based admin authentication with rate limiting
- Comprehensive anti-cheat validation
- Real-time WebSocket communication

Quick Start:
    from backend_gen2 import create_server
    server = create_server()
    server.run()

Environment Variables (required for production):
    JWT_SECRET          - Secret key for JWT signing (min 32 chars)
    ADMIN_USERNAME      - Admin login username
    ADMIN_PASSWORD      - Admin login password (min 8 chars)

Optional Environment Variables:
    BUZZER_HOST         - Bind address (default: 0.0.0.0)
    BUZZER_PORT         - WebSocket port (default: 8765)
    HEALTH_PORT         - Health check HTTP port (default: 8080)
    MIN_REACTION_MS     - Minimum valid reaction time (default: 80)
    MAX_LATENCY_SEC     - Maximum network latency tolerance (default: 10)
    LOG_LEVEL           - Logging level (default: INFO)
"""

from .server import BuzzerServer, create_server
from .buzzer_manager import BuzzerManager
from .config import config
from .models import (
    BuzzResult,
    ClientInfo,
    ClientRole,
    BuzzerState,
    BuzzerStatus,
)

__version__ = "2.0.0"
__all__ = [
    "BuzzerServer",
    "create_server",
    "BuzzerManager",
    "config",
    "BuzzResult",
    "ClientInfo",
    "ClientRole",
    "BuzzerState",
    "BuzzerStatus",
]
