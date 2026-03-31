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
    
    async def send_client_state(self, websocket):
        """Send current state to a specific client"""
        try:
            state = self.manager.get_state()
            connected_clients = self.manager.get_connected_clients()
            msg = orjson.dumps({
                "type": "state",
                "enabled": state.enabled,
                "buzz_results": state.buzz_results,
                "connected_clients": state.connected_clients,
                "clients_list": connected_clients
            }).decode('utf-8')
            await websocket.send(msg)
        except:
            pass
    
    async def send_admin_state(self, websocket):
        """Send current state to a specific admin"""
        try:
            state = self.manager.get_state()
            connected_clients = self.manager.get_connected_clients()
            msg = orjson.dumps({
                "type": "admin_state",
                "enabled": state.enabled,
                "buzz_results": state.buzz_results,
                "connected_clients": state.connected_clients,
                "clients_list": connected_clients
            }).decode('utf-8')
            await websocket.send(msg)
        except:
            pass
    
    async def broadcast_state(self):
        """Broadcast current state to all clients and admins"""
        state = self.manager.get_state()
        connected_clients = self.manager.get_connected_clients()
        
        # Broadcast to clients (now includes clients_list)
        if self.manager.clients:
            msg = orjson.dumps({
                "type": "state",
                "enabled": state.enabled,
                "buzz_results": state.buzz_results,
                "connected_clients": state.connected_clients,
                "clients_list": connected_clients
            }).decode('utf-8')
            await asyncio.gather(
                *[ws.send(msg) for ws in self.manager.clients],
                return_exceptions=True
            )
        
        # Broadcast to admins
        if self.manager.admins:
            admin_msg = orjson.dumps({
                "type": "admin_state",
                "enabled": state.enabled,
                "buzz_results": state.buzz_results,
                "connected_clients": state.connected_clients,
                "clients_list": connected_clients
            }).decode('utf-8')
            await asyncio.gather(
                *[ws.send(admin_msg) for ws in self.admins],
                return_exceptions=True
            )
    
    async def broadcast_buzz_update(self):
        """Broadcast buzz results update to all connections"""
        state = self.manager.get_state()
        connected_clients = self.manager.get_connected_clients()
        
        # To clients (now includes clients_list)
        msg = orjson.dumps({
            "type": "buzz_update",
            "buzz_results": state.buzz_results,
            "connected_clients": state.connected_clients,
            "clients_list": connected_clients
        }).decode('utf-8')
        
        tasks = []
        for ws in self.manager.clients:
            tasks.append(ws.send(msg))
        
        # To admins (with client list)
        if self.manager.admins:
            admin_msg = orjson.dumps({
                "type": "buzz_update",
                "buzz_results": state.buzz_results,
                "connected_clients": state.connected_clients,
                "clients_list": connected_clients
            }).decode('utf-8')
            for ws in self.manager.admins:
                tasks.append(ws.send(admin_msg))
        
        await asyncio.gather(*tasks, return_exceptions=True)
