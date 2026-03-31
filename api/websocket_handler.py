"""WebSocket connection handler"""
import orjson
import websockets
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .buzzer_manager import BuzzerManager


class WebSocketHandler:
    """Handles WebSocket connections and message routing"""
    
    def __init__(self, manager: 'BuzzerManager'):
        self.manager = manager
    
    async def handle_connection(self, websocket):
        """Handle a WebSocket connection lifecycle"""
        client_type = None
        try:
            async for message in websocket:
                data = orjson.loads(message)
                msg_type = data.get("type")
                
                if msg_type == "register_client":
                    client_type = "client"
                    client_id = data.get("client_id")
                    team_name = data.get("team_name", "Anonymous")
                    self.manager.register_client(websocket, client_type, client_id, team_name)
                    
                    # Send current state
                    await self.manager.message_handler.send_current_state(websocket)
                    
                    # Notify all connections of new client
                    await self.manager.message_handler.broadcast_current_state()
                
                elif msg_type == "register_admin":
                    client_type = "admin"
                    self.manager.register_admin(websocket)
                    
                    # Send current state
                    await self.manager.message_handler.send_current_state(websocket)
                
                elif msg_type == "buzz":
                    await self.manager.handle_buzz(websocket)
                
                elif msg_type == "enable_buzzer" and websocket in self.manager.admins:
                    await self.manager.enable_buzzer()
                
                elif msg_type == "disable_buzzer" and websocket in self.manager.admins:
                    await self.manager.disable_buzzer()
                
                elif msg_type == "reset_buzzer" and websocket in self.manager.admins:
                    await self.manager.reset_system()
        
        except websockets.exceptions.ConnectionClosed:
            pass
        except Exception as e:
            print(f"Error handling connection: {e}")
        finally:
            self.manager.unregister(websocket)
            # Notify remaining connections of disconnection
            if client_type == "client":
                await self.manager.message_handler.broadcast_current_state()

