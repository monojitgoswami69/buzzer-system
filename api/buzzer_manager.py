"""Core buzzer system logic"""
import asyncio
import time
import secrets
from typing import Set, Dict, Optional, List
import websockets

from .models import BuzzEntry, ClientInfo, BuzzerState
from .message_handler import MessageHandler


class BuzzerManager:
    """Manages buzzer state and client connections"""
    
    def __init__(self):
        self.clients: Set[websockets.WebSocketServerProtocol] = set()
        self.admins: Set[websockets.WebSocketServerProtocol] = set()
        self.buzzer_enabled = False
        self.buzz_results: List[Dict] = []  # All buzzes in order
        self.first_buzz_time: Optional[float] = None
        self.client_info: Dict[websockets.WebSocketServerProtocol, ClientInfo] = {}
        self.client_challenges: Dict[websockets.WebSocketServerProtocol, str] = {}  # Per-client challenges
        self.enable_timestamp: Optional[float] = None  # When buzzer was enabled
        self.message_handler = MessageHandler(self)
        
    def register_client(self, websocket, client_type: str, client_id: str = None, team_name: str = None):
        """Register a new client connection"""
        self.clients.add(websocket)
        client_info = ClientInfo(
            client_id=client_id or f"user_{len(self.clients)}",
            team_name=team_name or "Anonymous",
            connected_at=time.time()
        )
        self.client_info[websocket] = client_info
    
    def register_admin(self, websocket):
        """Register a new admin connection"""
        self.admins.add(websocket)
    
    def unregister(self, websocket):
        """Remove a client or admin connection"""
        self.clients.discard(websocket)
        self.admins.discard(websocket)
        self.client_info.pop(websocket, None)
    
    def get_state(self) -> BuzzerState:
        """Get current buzzer state"""
        return BuzzerState(
            enabled=self.buzzer_enabled,
            buzz_results=self.buzz_results,
            connected_clients=len(self.clients)
        )
    
    def get_connected_clients(self) -> List[Dict]:
        """Get list of all connected clients"""
        return [info.to_dict() for info in self.client_info.values()]
    
    async def handle_buzz(self, websocket, challenge: str = None, enabled_at: float = None, buzzed_at: float = None):
        """Process a buzzer press - record all buzzes with timing and validation"""
        if not self.buzzer_enabled:
            return
        
        # Check if this client already buzzed
        client_info = self.client_info.get(websocket)
        if not client_info:
            return
        
        # Check if already buzzed
        for buzz in self.buzz_results:
            if buzz['client_id'] == client_info.client_id:
                return  # Already buzzed
        
        # Verify challenge matches this client's unique challenge
        expected_challenge = self.client_challenges.get(websocket)
        if not expected_challenge or challenge != expected_challenge:
            print(f"❌ CHEAT DETECTED: Invalid challenge from {client_info.team_name}")
            return  # Reject buzz - invalid challenge
        
        # Validate timestamps are provided
        if enabled_at is None or buzzed_at is None:
            print(f"❌ CHEAT DETECTED: Missing timestamps from {client_info.team_name}")
            return
        
        # enabled_at cannot be earlier than when server enabled buzzer (with 1 second tolerance for clock skew)
        if self.enable_timestamp and enabled_at < self.enable_timestamp - 1.0:
            print(f"❌ CHEAT DETECTED: Impossible enabled_at from {client_info.team_name} (enabled_at: {enabled_at}, server: {self.enable_timestamp})")
            return
        
        # buzzed_at cannot be earlier than enabled_at
        if buzzed_at < enabled_at:
            print(f"❌ CHEAT DETECTED: buzzed_at before enabled_at from {client_info.team_name}")
            return
        
        # Reaction time must be realistic (minimum 80ms for humans)
        reaction_time_ms = (buzzed_at - enabled_at) * 1000
        if reaction_time_ms < 80:
            print(f"❌ CHEAT DETECTED: Superhuman reaction ({reaction_time_ms:.2f}ms) from {client_info.team_name}")
            return
        
        print(f"✅ Valid buzz from {client_info.team_name}: {reaction_time_ms:.2f}ms reaction time")
        
        # First buzz sets the baseline reaction time
        if self.first_buzz_time is None:
            self.first_buzz_time = reaction_time_ms
            delay_ms = 0.0
        else:
            # Delay is difference from first reaction time
            delay_ms = reaction_time_ms - self.first_buzz_time
        
        buzz_entry = BuzzEntry(
            client_id=client_info.client_id,
            team_name=client_info.team_name,
            timestamp=time.time(),
            delay_ms=delay_ms
        )
        
        self.buzz_results.append(buzz_entry.to_dict())
        
        # Sort results by delay_ms to maintain leaderboard order
        self.buzz_results.sort(key=lambda x: x['delay_ms'])
        
        # Broadcast current state to all (buzzer stays enabled)
        await self.message_handler.broadcast_current_state()
    
    async def enable_buzzer(self):
        """Enable the buzzer and generate unique challenges for each client"""
        self.buzzer_enabled = True
        self.enable_timestamp = time.time()
        
        # Generate unique challenge for EACH client
        self.client_challenges.clear()
        for client in self.clients:
            # 32-byte random challenge = 64 hex characters
            unique_challenge = secrets.token_hex(32)
            self.client_challenges[client] = unique_challenge
        
        # Broadcast with per-client challenges
        await self.message_handler.broadcast_current_state()
    
    async def disable_buzzer(self):
        """Disable the buzzer"""
        self.buzzer_enabled = False
        await self.message_handler.broadcast_current_state()
    
    async def reset_system(self):
        """Reset system to initial state (disabled, no buzzes)"""
        self.buzz_results = []
        self.first_buzz_time = None  # Now stores first reaction time in ms
        self.buzzer_enabled = False
        self.enable_timestamp = None
        self.client_challenges.clear()
        await self.message_handler.broadcast_current_state()
