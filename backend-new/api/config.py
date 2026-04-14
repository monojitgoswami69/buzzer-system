"""Configuration for backend-new."""

from dataclasses import dataclass, field
import os
from pathlib import Path

from dotenv import load_dotenv


# Load workspace .env first, then backend-new/.env as override.
_workspace_env_path = Path(__file__).resolve().parent.parent.parent / ".env"
_backend_root_env_path = Path(__file__).resolve().parent.parent / ".env"

if _workspace_env_path.exists():
    load_dotenv(_workspace_env_path)

if _backend_root_env_path.exists():
    load_dotenv(_backend_root_env_path, override=True)


def _get_int_env(key: str, default: int) -> int:
    raw = os.getenv(key)
    if raw is None:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def _get_float_env(key: str, default: float) -> float:
    raw = os.getenv(key)
    if raw is None:
        return default
    try:
        return float(raw)
    except ValueError:
        return default


def _get_first_int_env(keys: tuple[str, ...], default: int) -> int:
    for key in keys:
        raw = os.getenv(key)
        if raw is None:
            continue
        try:
            return int(raw)
        except ValueError:
            continue
    return default


@dataclass(frozen=True)
class ServerConfig:
    host: str = field(default_factory=lambda: os.getenv("BUZZER_NEW_HOST", os.getenv("BUZZER_HOST", "0.0.0.0")))
    port: int = field(default_factory=lambda: _get_first_int_env(("BUZZER_NEW_PORT", "BUZZER_PORT", "PORT"), 8765))


@dataclass(frozen=True)
class WebSocketConfig:
    max_message_size: int = field(default_factory=lambda: _get_int_env("WS_MAX_MESSAGE_SIZE", 2048))
    max_queue_size: int = field(default_factory=lambda: _get_int_env("WS_MAX_QUEUE_SIZE", 64))
    ping_interval: int = field(default_factory=lambda: _get_int_env("WS_PING_INTERVAL", 20))
    ping_timeout: int = field(default_factory=lambda: _get_int_env("WS_PING_TIMEOUT", 10))
    compression: str | None = None


@dataclass(frozen=True)
class AdminAuthConfig:
    username: str = field(default_factory=lambda: os.getenv("ADMIN_USERNAME", ""))
    password: str = field(default_factory=lambda: os.getenv("ADMIN_PASSWORD", ""))
    jwt_secret: str = field(default_factory=lambda: os.getenv("JWT_SECRET", ""))
    jwt_algorithm: str = "HS256"
    token_bytes: int = field(default_factory=lambda: _get_int_env("ADMIN_TOKEN_BYTES", 32))

    def validate(self) -> list[str]:
        errors: list[str] = []
        if not self.username:
            errors.append("ADMIN_USERNAME environment variable is required")
        if not self.password:
            errors.append("ADMIN_PASSWORD environment variable is required")
        if not self.jwt_secret:
            errors.append("JWT_SECRET environment variable is required")
        elif len(self.jwt_secret) < 32:
            errors.append("JWT_SECRET must be at least 32 characters")
        if self.token_bytes < 16:
            errors.append("ADMIN_TOKEN_BYTES must be >= 16")
        return errors


@dataclass(frozen=True)
class SecurityConfig:
    max_login_attempts_per_minute: int = field(default_factory=lambda: _get_int_env("MAX_LOGIN_ATTEMPTS", 5))
    max_buzz_attempts_per_minute: int = field(default_factory=lambda: _get_int_env("MAX_BUZZ_ATTEMPTS", 30))
    admin_session_ttl_sec: int = field(default_factory=lambda: _get_int_env("ADMIN_SESSION_TTL_SEC", 86400))

    def validate(self) -> list[str]:
        errors: list[str] = []
        if self.max_login_attempts_per_minute < 1:
            errors.append("MAX_LOGIN_ATTEMPTS must be >= 1")
        if self.max_buzz_attempts_per_minute < 1:
            errors.append("MAX_BUZZ_ATTEMPTS must be >= 1")
        if self.admin_session_ttl_sec < 60:
            errors.append("ADMIN_SESSION_TTL_SEC must be >= 60")
        return errors


@dataclass(frozen=True)
class ParticipantConfig:
    anonymous_name: str = field(default_factory=lambda: os.getenv("ANONYMOUS_NAME", "Anonymous"))
    max_team_name_len: int = field(default_factory=lambda: _get_int_env("TEAM_NAME_MAX_LEN", 100))
    name_debounce_ms: int = field(default_factory=lambda: _get_int_env("NAME_DEBOUNCE_MS", 100))


@dataclass(frozen=True)
class BuzzerConfig:
    clock_skew_tolerance_sec: float = field(default_factory=lambda: _get_float_env("CLOCK_SKEW_SEC", 1.0))
    min_reaction_time_ms: float = field(default_factory=lambda: _get_float_env("MIN_REACTION_MS", 80.0))
    max_latency_tolerance_sec: float = field(default_factory=lambda: _get_float_env("MAX_LATENCY_SEC", 10.0))
    max_reaction_time_ms: float = field(default_factory=lambda: _get_float_env("MAX_REACTION_MS", 30000.0))
    challenge_bytes: int = field(default_factory=lambda: _get_int_env("CHALLENGE_BYTES", 32))

    def validate(self) -> list[str]:
        errors: list[str] = []
        if self.clock_skew_tolerance_sec < 0:
            errors.append("CLOCK_SKEW_SEC must be >= 0")
        if self.min_reaction_time_ms < 0:
            errors.append("MIN_REACTION_MS must be >= 0")
        if self.max_latency_tolerance_sec < 0:
            errors.append("MAX_LATENCY_SEC must be >= 0")
        if self.max_reaction_time_ms <= 0:
            errors.append("MAX_REACTION_MS must be > 0")
        elif self.max_reaction_time_ms < self.min_reaction_time_ms:
            errors.append("MAX_REACTION_MS must be >= MIN_REACTION_MS")
        if self.challenge_bytes < 16:
            errors.append("CHALLENGE_BYTES must be >= 16")
        return errors


@dataclass(frozen=True)
class LogConfig:
    level: str = field(default_factory=lambda: os.getenv("LOG_LEVEL", "INFO"))
    format: str = "%(asctime)s | %(levelname)-8s | %(name)s | %(message)s"
    date_format: str = "%Y-%m-%d %H:%M:%S"


class Config:
    def __init__(self) -> None:
        self.server = ServerConfig()
        self.websocket = WebSocketConfig()
        self.admin_auth = AdminAuthConfig()
        self.security = SecurityConfig()
        self.participant = ParticipantConfig()
        self.buzzer = BuzzerConfig()
        self.log = LogConfig()

    def validate_for_startup(self) -> list[str]:
        return [
            *self.admin_auth.validate(),
            *self.security.validate(),
            *self.buzzer.validate(),
        ]


config = Config()
