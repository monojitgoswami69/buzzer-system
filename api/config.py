"""Configuration settings for the buzzer system"""

# Server Configuration
HOST = "0.0.0.0"
PORT = 8765

# WebSocket Configuration
MAX_MESSAGE_SIZE = 1024  # bytes
MAX_QUEUE_SIZE = 32
PING_INTERVAL = 20  # seconds
PING_TIMEOUT = 10  # seconds

# Performance Settings
ENABLE_COMPRESSION = False  # Disable for better performance
ENABLE_UVLOOP = True  # Use uvloop if available

# CORS Settings
ALLOW_ALL_ORIGINS = True  # Allow connections from any domain
