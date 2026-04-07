"""
Configuration settings for the CHRONO-BUZZ buzzer system.

All settings can be overridden via environment variables.
Production deployments MUST set security-critical variables.

Supports .env file in the backend-gen2 directory or project root.
"""
import os
from pathlib import Path

from dotenv import load_dotenv

# Load .env file from backend-gen2 directory or project root
_env_paths = [
    Path(__file__).parent / ".env",  # backend-gen2/.env
    Path(__file__).parent.parent / ".env",  # project root .env
]
for _env_path in _env_paths:
    if _env_path.exists():
        load_dotenv(_env_path)
        break
from typing import Optional
from dataclasses import dataclass, field


def _get_bool_env(key: str, default: bool) -> bool:
    """Parse boolean from environment variable."""
    val = os.getenv(key)
    if val is None:
        return default
    return val.lower() in ("true", "1", "yes", "on")


def _get_int_env(key: str, default: int) -> int:
    """Parse integer from environment variable."""
    val = os.getenv(key)
    if val is None:
        return default
    try:
        return int(val)
    except ValueError:
        return default


def _get_float_env(key: str, default: float) -> float:
    """Parse float from environment variable."""
    val = os.getenv(key)
    if val is None:
        return default
    try:
        return float(val)
    except ValueError:
        return default


@dataclass(frozen=True)
class ServerConfig:
    """WebSocket server configuration."""
    host: str = field(default_factory=lambda: os.getenv("BUZZER_HOST", "0.0.0.0"))
    port: int = field(default_factory=lambda: _get_int_env("BUZZER_PORT", 8765))
    health_port: int = field(default_factory=lambda: _get_int_env("HEALTH_PORT", 8080))


@dataclass(frozen=True)
class WebSocketConfig:
    """WebSocket protocol configuration."""
    max_message_size: int = field(default_factory=lambda: _get_int_env("WS_MAX_MESSAGE_SIZE", 2048))
    max_queue_size: int = field(default_factory=lambda: _get_int_env("WS_MAX_QUEUE_SIZE", 64))
    ping_interval: int = field(default_factory=lambda: _get_int_env("WS_PING_INTERVAL", 20))
    ping_timeout: int = field(default_factory=lambda: _get_int_env("WS_PING_TIMEOUT", 10))
    compression: Optional[str] = None  # Disabled for latency-sensitive application


@dataclass(frozen=True)
class SecurityConfig:
    """Security and authentication configuration."""
    # JWT Settings
    jwt_secret: str = field(default_factory=lambda: os.getenv("JWT_SECRET", ""))
    jwt_algorithm: str = "HS256"
    jwt_expiration_hours: int = field(default_factory=lambda: _get_int_env("JWT_EXPIRATION_HOURS", 24))
    
    # Admin credentials (MUST be set via environment in production)
    admin_username: str = field(default_factory=lambda: os.getenv("ADMIN_USERNAME", ""))
    admin_password: str = field(default_factory=lambda: os.getenv("ADMIN_PASSWORD", ""))
    
    # Rate limiting
    max_buzz_attempts_per_minute: int = field(default_factory=lambda: _get_int_env("MAX_BUZZ_ATTEMPTS", 30))
    max_login_attempts_per_minute: int = field(default_factory=lambda: _get_int_env("MAX_LOGIN_ATTEMPTS", 5))
    
    def validate(self) -> list[str]:
        """Validate security configuration. Returns list of errors."""
        errors = []
        if not self.jwt_secret:
            errors.append("JWT_SECRET environment variable is required")
        elif len(self.jwt_secret) < 32:
            errors.append("JWT_SECRET must be at least 32 characters")
        if not self.admin_username:
            errors.append("ADMIN_USERNAME environment variable is required")
        if not self.admin_password:
            errors.append("ADMIN_PASSWORD environment variable is required")
        elif len(self.admin_password) < 8:
            errors.append("ADMIN_PASSWORD must be at least 8 characters")
        return errors


@dataclass(frozen=True)
class BuzzerConfig:
    """Buzzer timing and anti-cheat configuration."""
    # Minimum human reaction time (milliseconds)
    min_reaction_time_ms: float = field(default_factory=lambda: _get_float_env("MIN_REACTION_MS", 80.0))
    
    # Maximum allowed network latency tolerance (seconds)
    # Clients claiming to receive enable signal more than this after server sent it are rejected
    max_latency_tolerance_sec: float = field(default_factory=lambda: _get_float_env("MAX_LATENCY_SEC", 10.0))
    
    # Clock skew tolerance (seconds) - accounts for minor clock differences
    clock_skew_tolerance_sec: float = field(default_factory=lambda: _get_float_env("CLOCK_SKEW_SEC", 1.0))
    
    # Maximum reaction time to be considered valid (milliseconds)
    # Prevents clients from "storing" their buzz for later
    max_reaction_time_ms: float = field(default_factory=lambda: _get_float_env("MAX_REACTION_MS", 30000.0))
    
    # Challenge token length (bytes, will be hex-encoded to 2x characters)
    challenge_bytes: int = 32


@dataclass(frozen=True)
class LogConfig:
    """Logging configuration."""
    level: str = field(default_factory=lambda: os.getenv("LOG_LEVEL", "INFO"))
    format: str = "%(asctime)s | %(levelname)-8s | %(name)s | %(message)s"
    date_format: str = "%Y-%m-%d %H:%M:%S"


class Config:
    """
    Main configuration container.
    
    Usage:
        from config import config
        print(config.server.port)
    """
    def __init__(self):
        self.server = ServerConfig()
        self.websocket = WebSocketConfig()
        self.security = SecurityConfig()
        self.buzzer = BuzzerConfig()
        self.log = LogConfig()
    
    def validate_for_production(self) -> list[str]:
        """
        Validate configuration for production deployment.
        Returns list of configuration errors.
        """
        return self.security.validate()
    
    def is_production_ready(self) -> bool:
        """Check if configuration is valid for production."""
        return len(self.validate_for_production()) == 0


# Global configuration instance
config = Config()
