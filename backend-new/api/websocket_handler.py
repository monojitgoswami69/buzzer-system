"""WebSocket routing for backend-new."""

import asyncio
import contextlib
import logging
import math
from typing import Optional

import orjson
import websockets
from websockets import WebSocketServerProtocol

from .auth import AdminAuthManager
from .buzzer_manager import BuzzerManager
from .message_handler import MessageHandler

logger = logging.getLogger(__name__)


class WebSocketHandler:
    def __init__(
        self,
        manager: BuzzerManager,
        messages: MessageHandler,
        admin_auth: AdminAuthManager,
    ) -> None:
        self.manager = manager
        self.messages = messages
        self.admin_auth = admin_auth
        self._pending_name_tasks: dict[WebSocketServerProtocol, asyncio.Task] = {}

    @staticmethod
    def _as_float(value: object) -> Optional[float]:
        if isinstance(value, bool):
            return None
        if isinstance(value, (int, float)):
            as_float = float(value)
            if math.isfinite(as_float):
                return as_float
        return None

    async def _cancel_name_task(self, websocket: WebSocketServerProtocol) -> None:
        task = self._pending_name_tasks.pop(websocket, None)
        if task is not None:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task

    def _schedule_name_broadcast(self, websocket: WebSocketServerProtocol) -> None:
        existing = self._pending_name_tasks.pop(websocket, None)
        if existing is not None:
            existing.cancel()

        async def _debounced() -> None:
            try:
                await asyncio.sleep(self.manager.name_debounce_ms / 1000.0)
                await self.messages.broadcast_connected_clients_update()
            except asyncio.CancelledError:
                return

        self._pending_name_tasks[websocket] = asyncio.create_task(_debounced())

    def _get_client_ip(self, websocket: WebSocketServerProtocol) -> str:
        try:
            if hasattr(websocket, "request_headers"):
                forwarded = websocket.request_headers.get("X-Forwarded-For")
                if forwarded:
                    return forwarded.split(",")[0].strip()
            if websocket.remote_address:
                return str(websocket.remote_address[0])
        except Exception:
            return "unknown"
        return "unknown"

    async def handle_connection(self, websocket: WebSocketServerProtocol) -> None:
        client_ip = self._get_client_ip(websocket)
        try:
            async for raw_message in websocket:
                try:
                    data = orjson.loads(raw_message)
                    if not isinstance(data, dict):
                        await self.messages.send_error(
                            websocket,
                            "INVALID_MESSAGE_FORMAT",
                            "Message payload must be a JSON object",
                        )
                        continue

                    msg_type = data.get("type")

                    if msg_type == "register_client":
                        await self._handle_register_client(websocket, data)
                    elif msg_type == "set_name":
                        await self._handle_set_name(websocket, data)
                    elif msg_type == "admin_login":
                        await self._handle_admin_login(websocket, data, client_ip)
                    elif msg_type == "enable_buzzer":
                        await self._handle_enable_buzzer(websocket, data)
                    elif msg_type == "disable_buzzer":
                        await self._handle_disable_buzzer(websocket, data)
                    elif msg_type == "reset_timeline":
                        await self._handle_reset_timeline(websocket, data)
                    elif msg_type == "disconnect_client":
                        await self._handle_disconnect_client(websocket, data)
                    elif msg_type == "buzz":
                        await self._handle_buzz(websocket, data)
                    elif msg_type == "ping":
                        await self.messages.send_to_socket(websocket, {"type": "pong"})
                    else:
                        await self.messages.send_error(
                            websocket,
                            "UNKNOWN_MESSAGE_TYPE",
                            f"Unknown message type: {msg_type}",
                        )

                except orjson.JSONDecodeError:
                    await self.messages.send_error(websocket, "INVALID_JSON", "Message must be valid JSON")

        except websockets.exceptions.ConnectionClosed:
            pass
        except Exception as exc:
            logger.error("Unexpected websocket handler error: %s", exc)
        finally:
            await self._cancel_name_task(websocket)
            participant_removed, _admin_removed = await self.manager.unregister_socket(websocket)
            if participant_removed:
                await self.messages.broadcast_connected_clients_update()

    async def _handle_register_client(self, websocket: WebSocketServerProtocol, data: dict) -> None:
        already_participant, already_admin = await asyncio.gather(
            self.manager.is_registered_participant(websocket),
            self.manager.is_registered_admin(websocket),
        )
        if already_participant or already_admin:
            await self.messages.send_error(
                websocket,
                "VALIDATION_ERROR",
                "Socket is already registered",
            )
            return

        timestamp = self._as_float(data.get("timestamp"))
        if timestamp is None:
            await self.messages.send_error(
                websocket,
                "VALIDATION_ERROR",
                "register_client.timestamp must be a finite number",
            )
            return

        await self.manager.register_participant(websocket, timestamp)
        await self.messages.send_registration_bootstrap(websocket)

        if await self.manager.participant_is_unavailable(websocket):
            await self.messages.send_buzzer_unavailable(websocket)

        await self.messages.broadcast_connected_clients_update()

    async def _handle_set_name(self, websocket: WebSocketServerProtocol, data: dict) -> None:
        name = data.get("name")
        if not isinstance(name, str):
            await self.messages.send_error(
                websocket,
                "VALIDATION_ERROR",
                "set_name.name must be a string",
            )
            return

        success, code, message, changed = await self.manager.set_name(websocket, name)
        if not success:
            await self.messages.send_error(websocket, code or "VALIDATION_ERROR", message or "Name rejected")
            return

        if changed:
            self._schedule_name_broadcast(websocket)

    async def _handle_admin_login(self, websocket: WebSocketServerProtocol, data: dict, client_ip: str) -> None:
        if await self.manager.is_registered_participant(websocket):
            await self.messages.send_admin_login_failed(
                websocket,
                "Participant connection cannot become admin",
            )
            return

        username = data.get("username")
        password = data.get("password")
        if not isinstance(username, str) or not isinstance(password, str):
            await self.messages.send_admin_login_failed(websocket, "Invalid admin_login payload")
            return

        result = self.admin_auth.verify_credentials(username, password, client_ip)
        if not result.success or not result.token or result.expires_at is None:
            await self.messages.send_admin_login_failed(
                websocket,
                result.error or "Invalid credentials",
                result.retry_after,
            )
            return

        if not result.session_id or not result.username:
            await self.messages.send_admin_login_failed(websocket, "Server configuration error")
            return

        await self.manager.admin_login(
            websocket,
            result.session_id,
            result.username,
            result.expires_at,
        )
        await self.messages.send_admin_login_success(websocket, result.token)
        await self.messages.send_admin_bootstrap(websocket)

    async def _verify_admin_command(self, websocket: WebSocketServerProtocol, data: dict) -> bool:
        token = data.get("token")
        if token is None:
            await self.messages.send_error(websocket, "TOKEN_REQUIRED", "Token required")
            return False

        if not isinstance(token, str):
            await self.messages.send_error(websocket, "TOKEN_REQUIRED", "Token required")
            return False

        is_valid, error, payload = self.admin_auth.verify_token(token)
        if not is_valid or payload is None:
            await self.messages.send_error(websocket, "TOKEN_INVALID_OR_EXPIRED", error or "Token invalid or expired")
            return False

        ok, code, message = await self.manager.verify_admin_session(websocket, payload.jti)
        if not ok:
            await self.messages.send_error(websocket, code or "AUTH_FAILED", message or "Auth failed")
            return False
        return True

    async def _handle_enable_buzzer(self, websocket: WebSocketServerProtocol, data: dict) -> None:
        if not await self._verify_admin_command(websocket, data):
            return

        await self.manager.enable_buzzer()
        await self.messages.broadcast_buzzer_enabled()

    async def _handle_disable_buzzer(self, websocket: WebSocketServerProtocol, data: dict) -> None:
        if not await self._verify_admin_command(websocket, data):
            return

        await self.manager.disable_buzzer()
        await self.messages.broadcast_buzzer_disabled()

    async def _handle_reset_timeline(self, websocket: WebSocketServerProtocol, data: dict) -> None:
        if not await self._verify_admin_command(websocket, data):
            return

        await self.manager.reset_timeline()
        await self.messages.broadcast_timeline_update()

    async def _handle_disconnect_client(self, websocket: WebSocketServerProtocol, data: dict) -> None:
        if not await self._verify_admin_command(websocket, data):
            return

        client_id = data.get("client_id")
        if not isinstance(client_id, str) or not client_id.strip():
            await self.messages.send_error(
                websocket,
                "VALIDATION_ERROR",
                "disconnect_client.client_id must be a non-empty string",
            )
            return

        target_socket = await self.manager.participant_socket_for_client_id(client_id.strip())
        if target_socket is None:
            await self.messages.send_error(
                websocket,
                "CLIENT_NOT_FOUND",
                "Client is already disconnected",
            )
            return

        try:
            await target_socket.close(code=4001, reason="Disconnected by admin")
        except Exception:
            await self.messages.send_error(
                websocket,
                "DISCONNECT_FAILED",
                "Unable to disconnect client right now",
            )

    async def _handle_buzz(self, websocket: WebSocketServerProtocol, data: dict) -> None:
        if not await self.manager.is_registered_participant(websocket):
            await self.messages.send_error(websocket, "REGISTER_REQUIRED", "Client must register first")
            return

        challenge = data.get("challenge")
        if not isinstance(challenge, str) or not challenge:
            await self.messages.send_buzz_rejected(
                websocket,
                "INVALID_CHALLENGE",
                "challenge must be a non-empty string",
            )
            return

        client_received_at = self._as_float(data.get("client_received_at"))
        buzzed_at = self._as_float(data.get("buzzed_at"))
        if client_received_at is None or buzzed_at is None:
            await self.messages.send_buzz_rejected(
                websocket,
                "INVALID_TIMESTAMP",
                "client_received_at and buzzed_at must be finite numbers",
            )
            return

        outcome = await self.manager.process_buzz(websocket, challenge, client_received_at, buzzed_at)
        if outcome.accepted and outcome.reaction_time_ms is not None:
            await self.messages.send_buzz_accepted(websocket)
            await self.messages.broadcast_timeline_update()
            return

        await self.messages.send_buzz_rejected(
            websocket,
            outcome.code or "INVALID_TIMESTAMP",
            outcome.reason or "Buzz rejected",
        )
