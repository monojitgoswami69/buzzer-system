"""Data models for backend-new API runtime state."""

from dataclasses import dataclass
from typing import Optional


GlobalStatus = str  # "disabled" | "enabled"


@dataclass
class ParticipantSession:
    client_id: str
    team_name: str
    registered_at: float
    is_unavailable: bool = False
    has_buzzed_current_cycle: bool = False
    challenge: Optional[str] = None


@dataclass
class AdminSession:
    session_id: str
    username: str
    logged_in_at: float
    expires_at: float


@dataclass
class TimelineEntry:
    client_id: str
    team_name: str
    reaction_time_ms: float
    server_received_at: float = 0.0
    rank: int = 0


@dataclass
class BuzzOutcome:
    accepted: bool
    code: Optional[str] = None
    reason: Optional[str] = None
    reaction_time_ms: Optional[float] = None
    rank: Optional[int] = None
