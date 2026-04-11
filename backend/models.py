"""
Data models for the CHRONO-BUZZ buzzer system.

Uses Pydantic for validation and serialization.
"""
from datetime import datetime, timezone
from enum import Enum
from typing import Optional
from pydantic import BaseModel, Field, field_validator


class ClientRole(str, Enum):
    """Role of a connected WebSocket client."""
    PARTICIPANT = "participant"
    ADMIN = "admin"


class BuzzerStatus(str, Enum):
    """Current status of the buzzer system."""
    DISABLED = "disabled"
    ENABLED = "enabled"
    LOCKED = "locked"  # After round ends, before reset


class BuzzResult(BaseModel):
    """
    Represents a validated buzz submission.
    
    The reaction_time_ms is calculated as: buzzed_at - enabled_at
    This measures pure human reaction time, independent of network latency.
    """
    client_id: str = Field(..., min_length=1, max_length=64)
    team_name: str = Field(..., min_length=1, max_length=100)
    reaction_time_ms: float = Field(..., ge=0)
    server_received_at: float = Field(..., description="Server timestamp when buzz was processed")
    rank: int = Field(default=0, ge=0, description="Position in results (1 = first place)")
    
    class Config:
        frozen = True


class ClientInfo(BaseModel):
    """Information about a connected client."""
    client_id: str = Field(..., min_length=1, max_length=64)
    team_name: str = Field(..., min_length=1, max_length=100)
    role: ClientRole = ClientRole.PARTICIPANT
    connected_at: float = Field(..., description="Unix timestamp of connection")
    has_buzzed: bool = Field(default=False)
    
    @field_validator("team_name")
    @classmethod
    def sanitize_team_name(cls, v: str) -> str:
        """Remove potentially dangerous characters from team name."""
        # Strip HTML/script tags and limit characters
        import re
        sanitized = re.sub(r'[<>"\'\\/]', '', v)
        return sanitized.strip()[:100]


class BuzzerState(BaseModel):
    """
    Complete state of the buzzer system.
    Sent to clients on state changes.
    """
    status: BuzzerStatus = BuzzerStatus.DISABLED
    enable_timestamp: Optional[float] = Field(
        default=None, 
        description="Server timestamp when buzzer was enabled (used for reaction time calculation)"
    )
    buzz_results: list[BuzzResult] = Field(default_factory=list)
    connected_clients: int = Field(default=0, ge=0)
    round_number: int = Field(default=0, ge=0, description="Current round for tracking")


class CheatDetectionResult(BaseModel):
    """Result of anti-cheat validation."""
    is_valid: bool
    rejection_reason: Optional[str] = None
    calculated_reaction_ms: Optional[float] = None


# ============================================================================
# WebSocket Message Models (Request/Response)
# ============================================================================

class BaseMessage(BaseModel):
    """Base class for all WebSocket messages."""
    type: str


# --- Client -> Server Messages ---

class RegisterClientMessage(BaseMessage):
    """Client registration request."""
    type: str = "register_client"
    client_id: str = Field(..., min_length=1, max_length=64)
    team_name: str = Field(..., min_length=1, max_length=100)


class AdminLoginMessage(BaseMessage):
    """Admin login request."""
    type: str = "admin_login"
    username: str = Field(..., min_length=1, max_length=64)
    password: str = Field(..., min_length=1, max_length=128)


class RegisterAdminMessage(BaseMessage):
    """Admin registration with JWT token."""
    type: str = "register_admin"
    token: str = Field(..., min_length=1)


class BuzzMessage(BaseMessage):
    """
    Buzz submission from client.
    
    Contains the cryptographic challenge (to prevent replay attacks)
    and timestamps for latency-fair reaction time calculation.
    """
    type: str = "buzz"
    challenge: str = Field(..., min_length=64, max_length=64, description="Unique per-client challenge token")
    enabled_at: float = Field(..., description="Server's enable_timestamp echoed back")
    buzzed_at: float = Field(..., description="Client's local timestamp when button was pressed")


class AdminCommandMessage(BaseMessage):
    """Admin command (enable/disable/reset)."""
    type: str
    token: str = Field(..., min_length=1, description="JWT token for authorization")


# --- Server -> Client Messages ---

class StateUpdateMessage(BaseMessage):
    """
    Server state broadcast to clients.
    
    Note: The 'challenge' field is only included for participant clients
    when the buzzer is enabled, and is unique per client.
    """
    type: str = "state_update"
    status: BuzzerStatus
    enable_timestamp: Optional[float] = None
    buzz_results: list[dict] = Field(default_factory=list)
    connected_clients: int
    clients_list: list[dict] = Field(default_factory=list)
    challenge: Optional[str] = Field(default=None, description="Per-client unique challenge (participants only)")
    round_number: int = 0


class LoginSuccessMessage(BaseMessage):
    """Successful admin login response."""
    type: str = "login_success"
    token: str


class LoginFailedMessage(BaseMessage):
    """Failed admin login response."""
    type: str = "login_failed"
    message: str


class AuthFailedMessage(BaseMessage):
    """Authentication failure response."""
    type: str = "auth_failed"
    message: str


class ErrorMessage(BaseMessage):
    """Generic error response."""
    type: str = "error"
    code: str
    message: str


class BuzzAcceptedMessage(BaseMessage):
    """Confirmation that buzz was accepted."""
    type: str = "buzz_accepted"
    reaction_time_ms: float
    current_rank: int


class BuzzRejectedMessage(BaseMessage):
    """Notification that buzz was rejected."""
    type: str = "buzz_rejected"
    reason: str
