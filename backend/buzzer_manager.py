"""
Core buzzer system logic for CHRONO-BUZZ.

This module implements the latency-fair buzzer ranking system that measures
pure human reaction time regardless of network connection quality.

Key Concept:
-----------
Traditional buzzer systems rank by server arrival time, which unfairly
advantages participants with faster network connections. This system instead:

1. Records server's enable_timestamp when buzzer is enabled
2. Sends unique cryptographic challenge to each client
3. Client records when they pressed (buzzed_at) relative to enable_timestamp
4. Server calculates reaction_time = buzzed_at - enable_timestamp
5. Rankings are based on reaction_time, not arrival order

This ensures a participant on a slow 500ms connection has the same chance
as someone on a fast 10ms connection - both are measured from when THEY
perceived the buzzer as enabled.
"""
import asyncio
import secrets
import time
import logging
from typing import Optional, Callable, Awaitable
from collections import defaultdict

import websockets
from websockets import WebSocketServerProtocol

from .config import config
from .models import (
    BuzzResult,
    ClientInfo,
    ClientRole,
    BuzzerState,
    BuzzerStatus,
    CheatDetectionResult,
)

logger = logging.getLogger(__name__)


class BuzzerManager:
    """
    Manages buzzer state, client connections, and buzz processing.
    
    Thread-safe for use with asyncio.
    """
    
    def __init__(self):
        # Connection tracking
        self._clients: dict[WebSocketServerProtocol, ClientInfo] = {}
        self._admins: set[WebSocketServerProtocol] = set()
        
        # Buzzer state
        self._status: BuzzerStatus = BuzzerStatus.DISABLED
        self._enable_timestamp: Optional[float] = None
        self._buzz_results: list[BuzzResult] = []
        self._round_number: int = 0
        
        # Per-client cryptographic challenges (anti-replay)
        self._client_challenges: dict[WebSocketServerProtocol, str] = {}
        
        # Clients who have buzzed this round (by client_id)
        self._buzzed_clients: set[str] = set()
        
        # Rate limiting for buzz attempts
        self._buzz_attempts: dict[str, list[float]] = defaultdict(list)
        
        # Callback for state broadcasts (set by message handler)
        self._on_state_change: Optional[Callable[[], Awaitable[None]]] = None
        
        # Lock for thread-safe state modifications
        self._lock = asyncio.Lock()
    
    def set_state_change_callback(self, callback: Callable[[], Awaitable[None]]) -> None:
        """Set callback to be invoked on state changes."""
        self._on_state_change = callback
    
    async def _notify_state_change(self) -> None:
        """Notify listeners of state change."""
        if self._on_state_change:
            await self._on_state_change()
    
    # =========================================================================
    # Connection Management
    # =========================================================================
    
    async def register_client(
        self,
        websocket: WebSocketServerProtocol,
        client_id: str,
        team_name: str
    ) -> ClientInfo:
        """
        Register a new participant client.
        
        Args:
            websocket: WebSocket connection
            client_id: Unique client identifier
            team_name: Display name for the team/participant
            
        Returns:
            ClientInfo for the registered client
        """
        async with self._lock:
            client_info = ClientInfo(
                client_id=client_id,
                team_name=team_name,
                role=ClientRole.PARTICIPANT,
                connected_at=time.time(),
                has_buzzed=client_id in self._buzzed_clients
            )
            self._clients[websocket] = client_info
            
            # Generate challenge if buzzer is currently enabled
            if self._status == BuzzerStatus.ENABLED:
                self._client_challenges[websocket] = secrets.token_hex(
                    config.buzzer.challenge_bytes
                )
            
            logger.info(f"Client registered: {team_name} ({client_id})")
            
        await self._notify_state_change()
        return client_info
    
    async def register_admin(self, websocket: WebSocketServerProtocol) -> None:
        """Register an authenticated admin connection."""
        async with self._lock:
            self._admins.add(websocket)
            logger.info("Admin connected")
    
    async def unregister(self, websocket: WebSocketServerProtocol) -> Optional[ClientInfo]:
        """
        Remove a client or admin connection.
        
        Returns:
            ClientInfo if it was a participant, None otherwise
        """
        async with self._lock:
            # Check if it was a participant
            client_info = self._clients.pop(websocket, None)
            
            # Remove from admins if present
            self._admins.discard(websocket)
            
            # Clean up challenge
            self._client_challenges.pop(websocket, None)
            
            if client_info:
                logger.info(f"Client disconnected: {client_info.team_name}")
        
        if client_info:
            await self._notify_state_change()
        
        return client_info
    
    # =========================================================================
    # State Accessors
    # =========================================================================
    
    def get_state(self) -> BuzzerState:
        """Get current buzzer state (thread-safe read)."""
        return BuzzerState(
            status=self._status,
            enable_timestamp=self._enable_timestamp,
            buzz_results=list(self._buzz_results),
            connected_clients=len(self._clients),
            round_number=self._round_number
        )
    
    def get_client_info(self, websocket: WebSocketServerProtocol) -> Optional[ClientInfo]:
        """Get info for a specific client."""
        return self._clients.get(websocket)
    
    def get_client_challenge(self, websocket: WebSocketServerProtocol) -> Optional[str]:
        """Get the unique challenge for a client."""
        return self._client_challenges.get(websocket)
    
    def get_connected_clients(self) -> list[dict]:
        """Get list of all connected participant clients."""
        return [
            {
                "client_id": info.client_id,
                "team_name": info.team_name,
                "connected_at": info.connected_at,
                "has_buzzed": info.has_buzzed
            }
            for info in self._clients.values()
        ]
    
    def is_admin(self, websocket: WebSocketServerProtocol) -> bool:
        """Check if a websocket is an authenticated admin."""
        return websocket in self._admins
    
    @property
    def participants(self) -> set[WebSocketServerProtocol]:
        """Get set of participant websockets."""
        return set(self._clients.keys())
    
    @property
    def admins(self) -> set[WebSocketServerProtocol]:
        """Get set of admin websockets."""
        return set(self._admins)
    
    # =========================================================================
    # Buzz Processing
    # =========================================================================
    
    def _validate_buzz(
        self,
        client_info: ClientInfo,
        challenge: str,
        expected_challenge: Optional[str],
        enabled_at: float,
        buzzed_at: float
    ) -> CheatDetectionResult:
        """
        Validate a buzz submission for cheating.
        
        Checks:
        1. Challenge token matches (anti-replay)
        2. enabled_at is within acceptable range of server's enable_timestamp
        3. buzzed_at is after enabled_at
        4. Reaction time is humanly possible (>= min threshold)
        5. Reaction time isn't suspiciously delayed (max threshold)
        
        Returns:
            CheatDetectionResult with validation outcome
        """
        # Check 1: Challenge validation
        if not expected_challenge or challenge != expected_challenge:
            return CheatDetectionResult(
                is_valid=False,
                rejection_reason="Invalid challenge token (possible replay attack)"
            )
        
        # Check 2: enabled_at cannot be before server enabled (minus clock skew tolerance)
        if self._enable_timestamp is None:
            return CheatDetectionResult(
                is_valid=False,
                rejection_reason="Buzzer not enabled"
            )
        
        min_allowed_enabled_at = self._enable_timestamp - config.buzzer.clock_skew_tolerance_sec
        if enabled_at < min_allowed_enabled_at:
            return CheatDetectionResult(
                is_valid=False,
                rejection_reason=f"Impossible enabled_at timestamp (before server enabled)"
            )
        
        # Check 3: enabled_at cannot be unreasonably after server enabled
        # This prevents a client from claiming extreme latency to game the system
        max_allowed_enabled_at = self._enable_timestamp + config.buzzer.max_latency_tolerance_sec
        if enabled_at > max_allowed_enabled_at:
            return CheatDetectionResult(
                is_valid=False,
                rejection_reason=f"Implausible network delay ({enabled_at - self._enable_timestamp:.1f}s)"
            )
        
        # Check 4: buzzed_at must be after enabled_at
        if buzzed_at < enabled_at:
            return CheatDetectionResult(
                is_valid=False,
                rejection_reason="buzzed_at before enabled_at (time manipulation)"
            )
        
        # Calculate reaction time
        reaction_time_ms = (buzzed_at - enabled_at) * 1000
        
        # Check 5: Minimum reaction time (human physiological limit)
        if reaction_time_ms < config.buzzer.min_reaction_time_ms:
            return CheatDetectionResult(
                is_valid=False,
                rejection_reason=f"Superhuman reaction time ({reaction_time_ms:.1f}ms < {config.buzzer.min_reaction_time_ms}ms minimum)"
            )
        
        # Check 6: Maximum reaction time (prevents "storing" buzzes)
        if reaction_time_ms > config.buzzer.max_reaction_time_ms:
            return CheatDetectionResult(
                is_valid=False,
                rejection_reason=f"Reaction time too long ({reaction_time_ms:.1f}ms > {config.buzzer.max_reaction_time_ms}ms maximum)"
            )
        
        return CheatDetectionResult(
            is_valid=True,
            calculated_reaction_ms=reaction_time_ms
        )
    
    def _check_buzz_rate_limit(self, client_id: str) -> bool:
        """Check if client is within buzz rate limits."""
        now = time.time()
        window_start = now - 60  # 1 minute window
        
        # Clean old attempts
        self._buzz_attempts[client_id] = [
            t for t in self._buzz_attempts[client_id] if t > window_start
        ]
        
        # Check limit
        if len(self._buzz_attempts[client_id]) >= config.security.max_buzz_attempts_per_minute:
            return False
        
        # Record attempt
        self._buzz_attempts[client_id].append(now)
        return True
    
    async def handle_buzz(
        self,
        websocket: WebSocketServerProtocol,
        challenge: str,
        enabled_at: float,
        buzzed_at: float
    ) -> tuple[bool, Optional[str], Optional[BuzzResult]]:
        """
        Process a buzz submission.
        
        Args:
            websocket: Client's WebSocket connection
            challenge: Cryptographic challenge token
            enabled_at: Server's enable_timestamp echoed back
            buzzed_at: Client's timestamp when button was pressed
            
        Returns:
            (success, error_message, buzz_result)
        """
        async with self._lock:
            # Check buzzer is enabled
            if self._status != BuzzerStatus.ENABLED:
                return False, "Buzzer is not enabled", None
            
            # Get client info
            client_info = self._clients.get(websocket)
            if not client_info:
                return False, "Client not registered", None
            
            # Check if already buzzed
            if client_info.client_id in self._buzzed_clients:
                return False, "Already buzzed this round", None
            
            # Rate limit check
            if not self._check_buzz_rate_limit(client_info.client_id):
                logger.warning(f"Rate limit exceeded for {client_info.team_name}")
                return False, "Too many buzz attempts", None
            
            # Get expected challenge
            expected_challenge = self._client_challenges.get(websocket)
            
            # Validate buzz
            validation = self._validate_buzz(
                client_info,
                challenge,
                expected_challenge,
                enabled_at,
                buzzed_at
            )
            
            if not validation.is_valid:
                logger.warning(
                    f"CHEAT DETECTED from {client_info.team_name}: {validation.rejection_reason}"
                )
                return False, validation.rejection_reason, None
            
            # Create buzz result
            result = BuzzResult(
                client_id=client_info.client_id,
                team_name=client_info.team_name,
                reaction_time_ms=validation.calculated_reaction_ms,
                server_received_at=time.time(),
                rank=0  # Will be set after sorting
            )
            
            # Add to results and mark as buzzed
            self._buzz_results.append(result)
            self._buzzed_clients.add(client_info.client_id)
            
            # Update client info
            client_info.has_buzzed = True
            self._clients[websocket] = client_info
            
            # Sort by reaction time and assign ranks
            self._buzz_results.sort(key=lambda r: r.reaction_time_ms)
            for i, r in enumerate(self._buzz_results):
                # Create new result with updated rank (BuzzResult is frozen)
                self._buzz_results[i] = BuzzResult(
                    client_id=r.client_id,
                    team_name=r.team_name,
                    reaction_time_ms=r.reaction_time_ms,
                    server_received_at=r.server_received_at,
                    rank=i + 1
                )
            
            # Get the rank of this submission
            current_rank = next(
                r.rank for r in self._buzz_results 
                if r.client_id == client_info.client_id
            )
            
            logger.info(
                f"Valid buzz from {client_info.team_name}: "
                f"{validation.calculated_reaction_ms:.1f}ms (rank #{current_rank})"
            )
            
            # Return the result with correct rank
            final_result = next(
                r for r in self._buzz_results 
                if r.client_id == client_info.client_id
            )
        
        await self._notify_state_change()
        return True, None, final_result
    
    # =========================================================================
    # Admin Controls
    # =========================================================================
    
    async def enable_buzzer(self) -> None:
        """
        Enable the buzzer for a new round.
        
        Generates unique cryptographic challenges for each connected client.
        """
        async with self._lock:
            self._status = BuzzerStatus.ENABLED
            self._enable_timestamp = time.time()
            
            # Generate unique challenge for each client
            self._client_challenges.clear()
            for websocket in self._clients:
                self._client_challenges[websocket] = secrets.token_hex(
                    config.buzzer.challenge_bytes
                )
            
            logger.info(
                f"Buzzer ENABLED at {self._enable_timestamp} "
                f"(round {self._round_number}, {len(self._clients)} clients)"
            )
        
        await self._notify_state_change()
    
    async def disable_buzzer(self) -> None:
        """Disable the buzzer (no new buzzes accepted)."""
        async with self._lock:
            self._status = BuzzerStatus.DISABLED
            logger.info("Buzzer DISABLED")
        
        await self._notify_state_change()
    
    async def lock_buzzer(self) -> None:
        """Lock the buzzer (freeze results, preparing for reset)."""
        async with self._lock:
            self._status = BuzzerStatus.LOCKED
            logger.info("Buzzer LOCKED")
        
        await self._notify_state_change()
    
    async def reset_round(self) -> None:
        """
        Reset the system for a new round.
        
        Clears all buzz results and challenges, increments round number.
        """
        async with self._lock:
            self._status = BuzzerStatus.DISABLED
            self._enable_timestamp = None
            self._buzz_results.clear()
            self._buzzed_clients.clear()
            self._client_challenges.clear()
            self._buzz_attempts.clear()
            self._round_number += 1
            
            # Reset has_buzzed flag on all clients
            for ws, info in self._clients.items():
                self._clients[ws] = ClientInfo(
                    client_id=info.client_id,
                    team_name=info.team_name,
                    role=info.role,
                    connected_at=info.connected_at,
                    has_buzzed=False
                )
            
            logger.info(f"System RESET - starting round {self._round_number}")
        
        await self._notify_state_change()
    
    async def full_reset(self) -> None:
        """
        Perform a full system reset including round number.
        
        Used for starting a completely new game/session.
        """
        async with self._lock:
            self._status = BuzzerStatus.DISABLED
            self._enable_timestamp = None
            self._buzz_results.clear()
            self._buzzed_clients.clear()
            self._client_challenges.clear()
            self._buzz_attempts.clear()
            self._round_number = 0
            
            # Reset has_buzzed flag on all clients
            for ws, info in self._clients.items():
                self._clients[ws] = ClientInfo(
                    client_id=info.client_id,
                    team_name=info.team_name,
                    role=info.role,
                    connected_at=info.connected_at,
                    has_buzzed=False
                )
            
            logger.info("System FULL RESET - new session")
        
        await self._notify_state_change()
