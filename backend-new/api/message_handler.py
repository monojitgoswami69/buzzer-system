"""Message sending and targeted broadcast helpers for backend-new."""

import asyncio
import logging
from typing import Iterable

import orjson
from websockets import WebSocketServerProtocol

from .buzzer_manager import BuzzerManager

logger = logging.getLogger(__name__)


class MessageHandler:
    def __init__(self, manager: BuzzerManager) -> None:
        self.manager = manager

    def _serialize(self, payload: dict) -> str:
        return orjson.dumps(payload).decode("utf-8")

    async def send_to_socket(self, websocket: WebSocketServerProtocol, payload: dict) -> bool:
        try:
            await websocket.send(self._serialize(payload))
            return True
        except Exception as exc:
            logger.debug("Failed sending websocket message: %s", exc)
            return False

    async def _broadcast(self, websockets_list: Iterable[WebSocketServerProtocol], payload: dict) -> None:
        serialized = self._serialize(payload)

        async def _send(ws: WebSocketServerProtocol) -> None:
            try:
                await ws.send(serialized)
            except Exception:
                pass

        await asyncio.gather(*[_send(ws) for ws in websockets_list], return_exceptions=True)

    async def send_error(self, websocket: WebSocketServerProtocol, code: str, message: str) -> None:
        await self.send_to_socket(
            websocket,
            {
                "type": "error",
                "code": code,
                "message": message,
            },
        )

    async def send_buzz_rejected(self, websocket: WebSocketServerProtocol, code: str, reason: str) -> None:
        await self.send_to_socket(
            websocket,
            {
                "type": "buzz_rejected",
                "code": code,
                "reason": reason,
            },
        )

    async def send_buzz_accepted(
        self,
        websocket: WebSocketServerProtocol,
    ) -> None:
        await self.send_to_socket(
            websocket,
            {
                "type": "buzz_accepted",
            },
        )

    async def send_admin_login_success(self, websocket: WebSocketServerProtocol, token: str) -> None:
        await self.send_to_socket(websocket, {"type": "admin_login_success", "token": token})

    async def send_admin_login_failed(
        self,
        websocket: WebSocketServerProtocol,
        message: str,
        retry_after: int | None = None,
    ) -> None:
        payload: dict[str, object] = {"type": "admin_login_failed", "message": message}
        if retry_after is not None:
            payload["retry_after"] = retry_after
        await self.send_to_socket(websocket, payload)

    async def send_registration_bootstrap(self, websocket: WebSocketServerProtocol) -> None:
        payload = await self.manager.registration_bootstrap_payload(websocket)
        if payload is not None:
            await self.send_to_socket(websocket, payload)

    async def send_buzzer_unavailable(self, websocket: WebSocketServerProtocol) -> None:
        await self.send_to_socket(
            websocket,
            {
                "type": "buzzer_unavailable",
                "reason": "joined_mid_cycle",
            },
        )

    async def broadcast_connected_clients_update(self) -> None:
        participant_sockets, admin_sockets = await asyncio.gather(
            self.manager.all_participant_sockets(),
            self.manager.all_admin_sockets(),
        )

        async def _send_with_target_payload(ws: WebSocketServerProtocol) -> None:
            payload = await self.manager.connected_clients_update_payload_for(ws)
            await self.send_to_socket(ws, payload)

        await asyncio.gather(
            *[_send_with_target_payload(ws) for ws in [*participant_sockets, *admin_sockets]],
            return_exceptions=True,
        )

    async def broadcast_timeline_update(self) -> None:
        participant_sockets, admin_sockets = await asyncio.gather(
            self.manager.all_participant_sockets(),
            self.manager.all_admin_sockets(),
        )

        async def _send_with_target_payload(ws: WebSocketServerProtocol) -> None:
            payload = await self.manager.buzz_timeline_update_payload_for(ws)
            await self.send_to_socket(ws, payload)

        await asyncio.gather(
            *[_send_with_target_payload(ws) for ws in [*participant_sockets, *admin_sockets]],
            return_exceptions=True,
        )

    async def broadcast_buzzer_disabled(self) -> None:
        payload = {"type": "buzzer_disabled"}
        participant_sockets, admin_sockets = await asyncio.gather(
            self.manager.all_participant_sockets(),
            self.manager.all_admin_sockets(),
        )
        await self._broadcast([*participant_sockets, *admin_sockets], payload)

    async def broadcast_buzzer_enabled(self) -> None:
        participant_messages, admin_sockets = await asyncio.gather(
            self.manager.participant_enable_messages(),
            self.manager.all_admin_sockets(),
        )

        # Admins receive status-only enabled event (no challenge).
        admin_status = await self.manager.admin_status_payload()
        await self._broadcast(admin_sockets, admin_status)

        # Participants receive per-client challenge payload only if eligible.
        async def _send_participant(ws: WebSocketServerProtocol, payload: dict) -> None:
            try:
                await ws.send(self._serialize(payload))
            except Exception:
                pass

        await asyncio.gather(
            *[_send_participant(ws, payload) for ws, payload in participant_messages.items()],
            return_exceptions=True,
        )

    async def send_admin_bootstrap(self, websocket: WebSocketServerProtocol) -> None:
        connected_payload, timeline_payload, status_payload = await asyncio.gather(
            self.manager.connected_clients_update_payload_for(websocket),
            self.manager.buzz_timeline_update_payload_for(websocket),
            self.manager.admin_status_payload(),
        )
        await self.send_to_socket(websocket, connected_payload)
        await self.send_to_socket(websocket, timeline_payload)
        await self.send_to_socket(websocket, status_payload)
