"""
WebSocket message broadcasting for CHRONO-BUZZ.

Handles efficient serialization and delivery of state updates to clients.
Each participant receives their unique challenge token when buzzer is enabled.
"""
import asyncio
import logging
from typing import TYPE_CHECKING

import orjson
from websockets import WebSocketServerProtocol

from .models import BuzzerStatus

if TYPE_CHECKING:
    from .buzzer_manager import BuzzerManager

logger = logging.getLogger(__name__)


class MessageHandler:
    """
    Handles message serialization and broadcasting to WebSocket clients.
    
    Key responsibility: Ensure each participant gets their unique challenge
    token in state updates, while admins get a challenge-free view.
    """
    
    def __init__(self, manager: 'BuzzerManager'):
        self.manager = manager
        # Register as state change callback
        manager.set_state_change_callback(self.broadcast_state)
    
    def _serialize(self, data: dict) -> str:
        """Serialize message to JSON string using orjson for performance."""
        return orjson.dumps(data).decode('utf-8')
    
    def _build_base_state_message(self) -> dict:
        """Build the base state message without per-client fields."""
        state = self.manager.get_state()
        
        return {
            "type": "state_update",
            "status": state.status.value,
            "enable_timestamp": state.enable_timestamp,
            "buzz_results": [
                {
                    "client_id": r.client_id,
                    "team_name": r.team_name,
                    "reaction_time_ms": round(r.reaction_time_ms, 2),
                    "rank": r.rank
                }
                for r in state.buzz_results
            ],
            "connected_clients": state.connected_clients,
            "clients_list": self.manager.get_connected_clients(),
            "round_number": state.round_number
        }
    
    async def send_state_to_client(
        self,
        websocket: WebSocketServerProtocol,
        include_challenge: bool = True
    ) -> bool:
        """
        Send current state to a specific client.
        
        Args:
            websocket: Target WebSocket connection
            include_challenge: Whether to include challenge token (participants only)
            
        Returns:
            True if sent successfully
        """
        try:
            msg_data = self._build_base_state_message()
            state = self.manager.get_state()
            
            # Add challenge for participants when buzzer is enabled
            if include_challenge and state.status == BuzzerStatus.ENABLED:
                challenge = self.manager.get_client_challenge(websocket)
                if challenge:
                    msg_data["challenge"] = challenge
            
            await websocket.send(self._serialize(msg_data))
            return True
            
        except Exception as e:
            logger.debug(f"Failed to send state to client: {e}")
            return False
    
    async def send_to_admins(self, message: dict) -> None:
        """
        Send a message to all connected admins.
        
        Args:
            message: Message dict to serialize and send
        """
        admins = self.manager.admins
        if not admins:
            return
        
        serialized = self._serialize(message)
        
        await asyncio.gather(
            *[ws.send(serialized) for ws in admins],
            return_exceptions=True
        )
    
    async def send_to_client(
        self,
        websocket: WebSocketServerProtocol,
        message: dict
    ) -> bool:
        """
        Send a message to a specific client.
        
        Args:
            websocket: Target WebSocket
            message: Message dict to serialize and send
            
        Returns:
            True if sent successfully
        """
        try:
            await websocket.send(self._serialize(message))
            return True
        except Exception as e:
            logger.debug(f"Failed to send to client: {e}")
            return False
    
    async def broadcast_state(self) -> None:
        """
        Broadcast current state to all connected clients and admins.
        
        Participants receive their unique challenge token.
        Admins receive the state without challenges.
        """
        state = self.manager.get_state()
        base_msg = self._build_base_state_message()
        
        # Message for admins (no challenge)
        admin_msg = self._serialize(base_msg)
        
        # Send to all admins
        admin_sends = [
            ws.send(admin_msg)
            for ws in self.manager.admins
        ]
        
        # Send to all participants (each with their unique challenge)
        participant_sends = []
        for websocket in self.manager.participants:
            msg_data = base_msg.copy()
            
            # Add challenge when buzzer is enabled
            if state.status == BuzzerStatus.ENABLED:
                challenge = self.manager.get_client_challenge(websocket)
                if challenge:
                    msg_data["challenge"] = challenge
            
            participant_sends.append(
                websocket.send(self._serialize(msg_data))
            )
        
        # Execute all sends concurrently
        await asyncio.gather(
            *admin_sends,
            *participant_sends,
            return_exceptions=True
        )
    
    async def send_error(
        self,
        websocket: WebSocketServerProtocol,
        code: str,
        message: str
    ) -> None:
        """Send an error message to a client."""
        await self.send_to_client(websocket, {
            "type": "error",
            "code": code,
            "message": message
        })
    
    async def send_buzz_accepted(
        self,
        websocket: WebSocketServerProtocol,
        reaction_time_ms: float,
        rank: int
    ) -> None:
        """Send buzz acceptance confirmation to a client."""
        await self.send_to_client(websocket, {
            "type": "buzz_accepted",
            "reaction_time_ms": round(reaction_time_ms, 2),
            "current_rank": rank
        })
    
    async def send_buzz_rejected(
        self,
        websocket: WebSocketServerProtocol,
        reason: str
    ) -> None:
        """Send buzz rejection notification to a client."""
        await self.send_to_client(websocket, {
            "type": "buzz_rejected",
            "reason": reason
        })
    
    async def send_login_success(
        self,
        websocket: WebSocketServerProtocol,
        token: str
    ) -> None:
        """Send login success with JWT token."""
        await self.send_to_client(websocket, {
            "type": "login_success",
            "token": token
        })
    
    async def send_login_failed(
        self,
        websocket: WebSocketServerProtocol,
        message: str,
        retry_after: int | None = None
    ) -> None:
        """Send login failure notification."""
        msg = {
            "type": "login_failed",
            "message": message
        }
        if retry_after is not None:
            msg["retry_after"] = retry_after
        await self.send_to_client(websocket, msg)
    
    async def send_auth_failed(
        self,
        websocket: WebSocketServerProtocol,
        message: str
    ) -> None:
        """Send authentication failure notification."""
        await self.send_to_client(websocket, {
            "type": "auth_failed",
            "message": message
        })
