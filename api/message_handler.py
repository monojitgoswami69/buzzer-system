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
        """Send current state to a specific connection with their unique challenge"""
        try:
            state = self.manager.get_state()
            connected_clients = self.manager.get_connected_clients()
            
            msg_data = {
                "type": "current_state",
                "enabled": state.enabled,
                "buzz_results": state.buzz_results,
                "connected_clients": state.connected_clients,
                "clients_list": connected_clients
            }
            
            # Add unique challenge if this is a client and buzzer is enabled
            if websocket in self.manager.clients and state.enabled:
                challenge = self.manager.client_challenges.get(websocket)
                if challenge:
                    msg_data["challenge"] = challenge
                    msg_data["enable_timestamp"] = self.manager.enable_timestamp
            
            msg = orjson.dumps(msg_data).decode('utf-8')
            await websocket.send(msg)
        except:
            pass
    
    async def broadcast_current_state(self):
        """Broadcast current state to all clients and admins with per-client challenges"""
        state = self.manager.get_state()
        connected_clients = self.manager.get_connected_clients()
        
        # Base message for admins (no challenge)
        admin_msg_data = {
            "type": "current_state",
            "enabled": state.enabled,
            "buzz_results": state.buzz_results,
            "connected_clients": state.connected_clients,
            "clients_list": connected_clients
        }
        admin_msg = orjson.dumps(admin_msg_data).decode('utf-8')
        
        # Send to admins
        if self.manager.admins:
            await asyncio.gather(
                *[ws.send(admin_msg) for ws in self.manager.admins],
                return_exceptions=True
            )
        
        # Send to each client with their unique challenge
        if self.manager.clients:
            client_sends = []
            for client in self.manager.clients:
                client_msg_data = {
                    "type": "current_state",
                    "enabled": state.enabled,
                    "buzz_results": state.buzz_results,
                    "connected_clients": state.connected_clients,
                    "clients_list": connected_clients
                }
                
                # Add unique challenge if buzzer is enabled
                if state.enabled:
                    challenge = self.manager.client_challenges.get(client)
                    if challenge:
                        client_msg_data["challenge"] = challenge
                        client_msg_data["enable_timestamp"] = self.manager.enable_timestamp
                
                client_msg = orjson.dumps(client_msg_data).decode('utf-8')
                client_sends.append(client.send(client_msg))
            
            await asyncio.gather(*client_sends, return_exceptions=True)
