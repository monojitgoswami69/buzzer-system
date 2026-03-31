"""Core buzzer system logic"""
import asyncio
import time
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
        self.message_handler = MessageHandler(self)
        
    def register_client(self, websocket, client_type: str, client_id: str = None, team_name: str = None):
        """Register a new client or admin connection"""
        if client_type == "admin":
            self.admins.add(websocket)
        else:
            self.clients.add(websocket)
            client_info = ClientInfo(
                client_id=client_id or f"user_{len(self.clients)}",
                team_name=team_name or "Anonymous",
                connected_at=time.time()
            )
            self.client_info[websocket] = client_info
    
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
    
    async def handle_buzz(self, websocket):
        """Process a buzzer press - record all buzzes with timing"""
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
        
        timestamp = time.time()
        
        # First buzz sets the baseline and disables buzzer
        if self.first_buzz_time is None:
            self.first_buzz_time = timestamp
            delay_ms = 0.0
            # Disable buzzer immediately after first buzz
            self.buzzer_enabled = False
        else:
            delay_ms = (timestamp - self.first_buzz_time) * 1000  # Convert to ms
        
        buzz_entry = BuzzEntry(
            client_id=client_info.client_id,
            team_name=client_info.team_name,
            timestamp=timestamp,
            delay_ms=delay_ms
        )
        
        self.buzz_results.append(buzz_entry.to_dict())
        
        # Broadcast updated results to all
        await self.message_handler.broadcast_buzz_update()
    
    async def enable_buzzer(self):
        """Enable the buzzer"""
        if len(self.buzz_results) == 0:  # Only enable if no buzzes yet
            self.buzzer_enabled = True
            await self.message_handler.broadcast_state()
    
    async def disable_buzzer(self):
        """Disable the buzzer"""
        self.buzzer_enabled = False
        await self.message_handler.broadcast_state()
    
    async def reset_system(self):
        """Reset system to initial state (disabled, no buzzes)"""
        self.buzz_results = []
        self.first_buzz_time = None
        self.buzzer_enabled = False
        await self.message_handler.broadcast_state()
