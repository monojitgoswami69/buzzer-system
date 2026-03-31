"""WebSocket message handling and broadcasting"""
import asyncio
import orjson
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .buzzer_manager import BuzzerManager


class MessageHandler:
    """Handles message serialization and broadcasting"""
    
    def __init__(self, manager: 'BuzzerManager'):
        self.manager = manager
    
    async def send_current_state(self, websocket):
        """Send current state to a specific connection"""
        try:
            state = self.manager.get_state()
            connected_clients = self.manager.get_connected_clients()
            msg = orjson.dumps({
                "type": "current_state",
                "enabled": state.enabled,
                "buzz_results": state.buzz_results,
                "connected_clients": state.connected_clients,
                "clients_list": connected_clients
            }).decode('utf-8')
            await websocket.send(msg)
        except:
            pass
    
    async def broadcast_current_state(self):
        """Broadcast current state to all clients and admins"""
        state = self.manager.get_state()
        connected_clients = self.manager.get_connected_clients()
        
        msg = orjson.dumps({
            "type": "current_state",
            "enabled": state.enabled,
            "buzz_results": state.buzz_results,
            "connected_clients": state.connected_clients,
            "clients_list": connected_clients
        }).decode('utf-8')
        
        # Send to all connections (clients and admins)
        all_connections = list(self.manager.clients) + list(self.manager.admins)
        if all_connections:
            await asyncio.gather(
                *[ws.send(msg) for ws in all_connections],
                return_exceptions=True
            )
