"""Configuration for backend-new."""

from dataclasses import dataclass, field
import os
from pathlib import Path

from dotenv import load_dotenv


# Load workspace .env first, then backend-new/.env as override.
_workspace_env_path = Path(__file__).resolve().parent.parent.parent / ".env"
_backend_new_env_path = Path(__file__).resolve().parent.parent / ".env"

if _workspace_env_path.exists():
    load_dotenv(_workspace_env_path)

if _backend_new_env_path.exists():
    load_dotenv(_backend_new_env_path, override=True)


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
    token_bytes: int = field(default_factory=lambda: _get_int_env("ADMIN_TOKEN_BYTES", 32))

    def validate(self) -> list[str]:
        errors: list[str] = []
        if not self.username:
            errors.append("ADMIN_USERNAME environment variable is required")
        if not self.password:
            errors.append("ADMIN_PASSWORD environment variable is required")
        if self.token_bytes < 16:
            errors.append("ADMIN_TOKEN_BYTES must be >= 16")
        return errors


@dataclass(frozen=True)
class ParticipantConfig:
    anonymous_name: str = field(default_factory=lambda: os.getenv("ANONYMOUS_NAME", "Anonymous"))
    max_team_name_len: int = field(default_factory=lambda: _get_int_env("TEAM_NAME_MAX_LEN", 100))
    name_debounce_ms: int = field(default_factory=lambda: _get_int_env("NAME_DEBOUNCE_MS", 100))


@dataclass(frozen=True)
class BuzzerConfig:
    clock_skew_tolerance_sec: float = field(default_factory=lambda: _get_float_env("CLOCK_SKEW_SEC", 1.0))
    challenge_bytes: int = field(default_factory=lambda: _get_int_env("CHALLENGE_BYTES", 32))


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
        self.participant = ParticipantConfig()
        self.buzzer = BuzzerConfig()
        self.log = LogConfig()

    def validate_for_startup(self) -> list[str]:
        return self.admin_auth.validate()


config = Config()
