"""WebSocket connection handler"""
import orjson
import websockets
from typing import TYPE_CHECKING

from .auth import verify_credentials, generate_token, verify_token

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
                
                elif msg_type == "admin_login":
                    # Admin login request
                    username = data.get("username")
                    password = data.get("password")
                    
                    if verify_credentials(username, password):
                        token = generate_token(username)
                        response = orjson.dumps({
                            "type": "login_success",
                            "token": token
                        }).decode('utf-8')
                        await websocket.send(response)
                    else:
                        response = orjson.dumps({
                            "type": "login_failed",
                            "message": "Invalid credentials"
                        }).decode('utf-8')
                        await websocket.send(response)
                
                elif msg_type == "register_admin":
                    # Verify JWT token
                    token = data.get("token")
                    if not token or not verify_token(token):
                        response = orjson.dumps({
                            "type": "auth_failed",
                            "message": "Invalid or expired token"
                        }).decode('utf-8')
                        await websocket.send(response)
                        return
                    
                    client_type = "admin"
                    self.manager.register_admin(websocket)
                    
                    # Send current state
                    await self.manager.message_handler.send_current_state(websocket)
                
                elif msg_type == "buzz":
                    challenge = data.get("challenge")
                    enabled_at = data.get("enabled_at")
                    buzzed_at = data.get("buzzed_at")
                    await self.manager.handle_buzz(websocket, challenge, enabled_at, buzzed_at)
                
                elif msg_type == "enable_buzzer" and websocket in self.manager.admins:
                    # Verify token again for sensitive operations
                    token = data.get("token")
                    if not token or not verify_token(token):
                        return
                    await self.manager.enable_buzzer()
                
                elif msg_type == "disable_buzzer" and websocket in self.manager.admins:
                    # Verify token again for sensitive operations
                    token = data.get("token")
                    if not token or not verify_token(token):
                        return
                    await self.manager.disable_buzzer()
                
                elif msg_type == "reset_buzzer" and websocket in self.manager.admins:
                    # Verify token again for sensitive operations
                    token = data.get("token")
                    if not token or not verify_token(token):
                        return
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

