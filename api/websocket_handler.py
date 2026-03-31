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
                
                if msg_type == "register":
                    client_type = data.get("client_type", "client")
                    client_id = data.get("client_id")
                    team_name = data.get("team_name")
                    self.manager.register_client(websocket, client_type, client_id, team_name)
                    
                    # Send initial state
                    if client_type == "admin":
                        await self.manager.message_handler.send_admin_state(websocket)
                    else:
                        await self.manager.message_handler.send_client_state(websocket)
                    
                    # Notify admins of new connection
                    if client_type == "client":
                        await self.manager.message_handler.broadcast_state()
                
                elif msg_type == "buzz":
                    await self.manager.handle_buzz(websocket)
                
                elif msg_type == "enable" and websocket in self.manager.admins:
                    await self.manager.enable_buzzer()
                
                elif msg_type == "disable" and websocket in self.manager.admins:
                    await self.manager.disable_buzzer()
                
                elif msg_type == "reset" and websocket in self.manager.admins:
                    await self.manager.reset_system()
                
                elif msg_type == "ping":
                    # Respond to ping with pong
                    try:
                        await websocket.send(orjson.dumps({"type": "pong"}).decode('utf-8'))
                    except:
                        pass
        
        except websockets.exceptions.ConnectionClosed:
            pass
        except Exception as e:
            print(f"Error handling connection: {e}")
        finally:
            self.manager.unregister(websocket)
            # Notify remaining clients of disconnection
            if client_type == "client":
                await self.manager.message_handler.broadcast_state()
