"""
WebSocket connection handler for CHRONO-BUZZ.

Routes incoming messages to appropriate handlers and manages connection lifecycle.
"""
import logging

import orjson
import websockets
from websockets import WebSocketServerProtocol
from pydantic import ValidationError

from .buzzer_manager import BuzzerManager
from .message_handler import MessageHandler
from .auth import auth_manager
from .models import (
    RegisterClientMessage,
    AdminLoginMessage,
    RegisterAdminMessage,
    BuzzMessage,
)

logger = logging.getLogger(__name__)


class WebSocketHandler:
    """
    Handles WebSocket connections and message routing.
    
    Manages the lifecycle of client and admin connections,
    routing messages to appropriate handlers.
    """
    
    def __init__(self, manager: BuzzerManager, message_handler: MessageHandler):
        self.manager = manager
        self.messages = message_handler
    
    async def handle_connection(self, websocket: WebSocketServerProtocol) -> None:
        """
        Handle a WebSocket connection lifecycle.
        
        Args:
            websocket: The WebSocket connection to handle
        """
        client_ip = self._get_client_ip(websocket)
        
        try:
            async for raw_message in websocket:
                try:
                    data = orjson.loads(raw_message)

                    if not isinstance(data, dict):
                        await self.messages.send_error(
                            websocket,
                            "INVALID_MESSAGE_FORMAT",
                            "Message payload must be a JSON object"
                        )
                        continue

                    msg_type = data.get("type")
                    
                    if msg_type == "register_client":
                        await self._handle_register_client(websocket, data)
                    
                    elif msg_type == "admin_login":
                        await self._handle_admin_login(websocket, data, client_ip)
                    
                    elif msg_type == "register_admin":
                        await self._handle_register_admin(websocket, data)
                    
                    elif msg_type == "buzz":
                        await self._handle_buzz(websocket, data)
                    
                    elif msg_type == "enable_buzzer":
                        await self._handle_enable_buzzer(websocket, data)
                    
                    elif msg_type == "disable_buzzer":
                        await self._handle_disable_buzzer(websocket, data)
                    
                    elif msg_type == "lock_buzzer":
                        await self._handle_lock_buzzer(websocket, data)
                    
                    elif msg_type == "reset_buzzer":
                        await self._handle_reset_buzzer(websocket, data)
                    
                    elif msg_type == "full_reset":
                        await self._handle_full_reset(websocket, data)
                    
                    elif msg_type == "ping":
                        # Client keepalive ping
                        await self.messages.send_to_client(websocket, {"type": "pong"})
                    
                    else:
                        logger.warning(f"Unknown message type: {msg_type}")
                        await self.messages.send_error(
                            websocket,
                            "UNKNOWN_MESSAGE_TYPE",
                            f"Unknown message type: {msg_type}"
                        )
                
                except orjson.JSONDecodeError:
                    logger.warning(f"Invalid JSON received from {client_ip}")
                    await self.messages.send_error(
                        websocket,
                        "INVALID_JSON",
                        "Message must be valid JSON"
                    )
                
                except ValidationError as e:
                    logger.warning(f"Validation error from {client_ip}: {e}")
                    await self.messages.send_error(
                        websocket,
                        "VALIDATION_ERROR",
                        str(e)
                    )
        
        except websockets.exceptions.ConnectionClosed:
            pass
        except Exception as e:
            logger.error(f"Error handling connection from {client_ip}: {e}")
        finally:
            # Cleanup on disconnect
            await self.manager.unregister(websocket)
    
    def _get_client_ip(self, websocket: WebSocketServerProtocol) -> str:
        """Extract client IP from WebSocket connection."""
        try:
            # Check for X-Forwarded-For header (behind proxy)
            if hasattr(websocket, 'request_headers'):
                forwarded = websocket.request_headers.get('X-Forwarded-For')
                if forwarded:
                    return forwarded.split(',')[0].strip()
            
            # Fall back to direct connection
            if websocket.remote_address:
                return str(websocket.remote_address[0])
        except Exception:
            pass
        return "unknown"
    
    async def _handle_register_client(
        self,
        websocket: WebSocketServerProtocol,
        data: dict
    ) -> bool:
        """
        Handle client registration.
        
        Returns:
            True if registered as participant
        """
        try:
            msg = RegisterClientMessage(**data)
            await self.manager.register_client(
                websocket,
                msg.client_id,
                msg.team_name
            )
            # Send current state to the new client
            await self.messages.send_state_to_client(websocket)
            return True
            
        except ValidationError as e:
            await self.messages.send_error(
                websocket,
                "INVALID_REGISTRATION",
                f"Invalid registration data: {e}"
            )
            return False
    
    async def _handle_admin_login(
        self,
        websocket: WebSocketServerProtocol,
        data: dict,
        client_ip: str
    ) -> None:
        """Handle admin login attempt."""
        try:
            msg = AdminLoginMessage(**data)
            result = auth_manager.verify_credentials(
                msg.username,
                msg.password,
                client_ip
            )
            
            if result.success and result.token:
                await self.messages.send_login_success(websocket, result.token)
            else:
                await self.messages.send_login_failed(
                    websocket,
                    result.error or "Login failed",
                    result.retry_after
                )
        
        except ValidationError as e:
            await self.messages.send_login_failed(
                websocket,
                f"Invalid login data: {e}"
            )
    
    async def _handle_register_admin(
        self,
        websocket: WebSocketServerProtocol,
        data: dict
    ) -> None:
        """Handle admin registration with JWT token."""
        try:
            msg = RegisterAdminMessage(**data)
            is_valid, error, _ = auth_manager.verify_token(msg.token)
            
            if not is_valid:
                await self.messages.send_auth_failed(
                    websocket,
                    error or "Invalid token"
                )
                return
            
            await self.manager.register_admin(websocket)
            await self.messages.send_state_to_client(websocket, include_challenge=False)
        
        except ValidationError as e:
            await self.messages.send_auth_failed(
                websocket,
                f"Invalid admin registration: {e}"
            )
    
    async def _handle_buzz(
        self,
        websocket: WebSocketServerProtocol,
        data: dict
    ) -> None:
        """Handle buzz submission."""
        try:
            msg = BuzzMessage(**data)
            success, error, result = await self.manager.handle_buzz(
                websocket,
                msg.challenge,
                msg.enabled_at,
                msg.buzzed_at
            )
            
            if success and result:
                await self.messages.send_buzz_accepted(
                    websocket,
                    result.reaction_time_ms,
                    result.rank
                )
            else:
                await self.messages.send_buzz_rejected(
                    websocket,
                    error or "Buzz rejected"
                )
        
        except ValidationError as e:
            await self.messages.send_buzz_rejected(
                websocket,
                f"Invalid buzz data: {e}"
            )
    
    async def _verify_admin_token(
        self,
        websocket: WebSocketServerProtocol,
        data: dict
    ) -> bool:
        """Verify admin token and admin status."""
        # Check if registered as admin
        if not self.manager.is_admin(websocket):
            await self.messages.send_auth_failed(
                websocket,
                "Not registered as admin"
            )
            return False
        
        # Verify token
        token = data.get("token")
        if not token:
            await self.messages.send_auth_failed(
                websocket,
                "Token required"
            )
            return False
        
        is_valid, error, _ = auth_manager.verify_token(token)
        if not is_valid:
            await self.messages.send_auth_failed(
                websocket,
                error or "Invalid token"
            )
            return False
        
        return True
    
    async def _handle_enable_buzzer(
        self,
        websocket: WebSocketServerProtocol,
        data: dict
    ) -> None:
        """Handle enable buzzer command."""
        if not await self._verify_admin_token(websocket, data):
            return
        await self.manager.enable_buzzer()
    
    async def _handle_disable_buzzer(
        self,
        websocket: WebSocketServerProtocol,
        data: dict
    ) -> None:
        """Handle disable buzzer command."""
        if not await self._verify_admin_token(websocket, data):
            return
        await self.manager.disable_buzzer()
    
    async def _handle_lock_buzzer(
        self,
        websocket: WebSocketServerProtocol,
        data: dict
    ) -> None:
        """Handle lock buzzer command."""
        if not await self._verify_admin_token(websocket, data):
            return
        await self.manager.lock_buzzer()
    
    async def _handle_reset_buzzer(
        self,
        websocket: WebSocketServerProtocol,
        data: dict
    ) -> None:
        """Handle reset round command."""
        if not await self._verify_admin_token(websocket, data):
            return
        await self.manager.reset_round()
    
    async def _handle_full_reset(
        self,
        websocket: WebSocketServerProtocol,
        data: dict
    ) -> None:
        """Handle full system reset command."""
        if not await self._verify_admin_token(websocket, data):
            return
        await self.manager.full_reset()
