"""
CHRONO-BUZZ Backend

A production-ready, latency-fair buzzer system for quiz competitions.

Features:
- Latency-fair ranking based on reaction time, not network speed
- Per-client cryptographic challenges to prevent replay attacks
- JWT-based admin authentication with rate limiting
- Comprehensive anti-cheat validation
- Real-time WebSocket communication

Quick Start:
    from backend import create_server
    server = create_server()
    server.run()

Environment Variables (required for production):
    JWT_SECRET          - Secret key for JWT signing (min 32 chars)
    ADMIN_USERNAME      - Admin login username
    ADMIN_PASSWORD      - Admin login password (min 8 chars)

Optional Environment Variables:
    BUZZER_HOST         - Bind address (default: 0.0.0.0)
    BUZZER_PORT         - WebSocket port (default: 8765)
    PORT                - Platform port fallback (default: 8765)
    HEALTH_PORT         - Reserved compatibility setting (default: 8080)
    WS_MAX_MESSAGE_SIZE - WebSocket max message size in bytes (default: 2048)
    WS_MAX_QUEUE_SIZE   - WebSocket max queued messages per connection (default: 64)
    WS_PING_INTERVAL    - WebSocket ping interval in seconds (default: 20)
    WS_PING_TIMEOUT     - WebSocket ping timeout in seconds (default: 10)
    MIN_REACTION_MS     - Minimum valid reaction time (default: 80)
    MAX_LATENCY_SEC     - Maximum network latency tolerance (default: 10)
    MAX_REACTION_MS     - Maximum valid reaction time (default: 30000)
    CLOCK_SKEW_SEC      - Allowed client/server clock skew in seconds (default: 1)
    JWT_EXPIRATION_HOURS- Admin JWT lifetime in hours (default: 24)
    MAX_BUZZ_ATTEMPTS   - Buzz attempts per minute per client (default: 30)
    MAX_LOGIN_ATTEMPTS  - Login attempts per minute per IP (default: 5)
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
