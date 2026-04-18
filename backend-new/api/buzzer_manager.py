"""Core state management for the backend-new buzzer flow."""

import asyncio
from collections import defaultdict
import hmac
import math
import re
import secrets
import time
from typing import Optional

from websockets import WebSocketServerProtocol

from .config import config
from .models import AdminSession, BuzzOutcome, ParticipantSession, TimelineEntry


class BuzzerManager:
    def __init__(self) -> None:
        self._participants: dict[WebSocketServerProtocol, ParticipantSession] = {}
        self._admins: dict[WebSocketServerProtocol, AdminSession] = {}
        self._team_name_by_client_id: dict[str, str] = {}
        self._next_client_index = 1

        self._status: str = "disabled"  # disabled | enabled
        self._enable_timestamp: Optional[float] = None
        self._timeline: list[TimelineEntry] = []
        self._buzz_attempts: dict[str, list[float]] = defaultdict(list)

        self._lock = asyncio.Lock()

    @property
    def name_debounce_ms(self) -> int:
        return config.participant.name_debounce_ms

    @property
    def anonymous_name(self) -> str:
        return config.participant.anonymous_name

    def _sanitize_team_name(self, raw_name: str) -> str:
        cleaned = re.sub(r'[<>"\'\\/]', "", raw_name)
        cleaned = cleaned.strip()
        if not cleaned:
            return self.anonymous_name
        return cleaned[: config.participant.max_team_name_len]

    def _is_anonymous(self, team_name: str) -> bool:
        return team_name.strip().lower() == self.anonymous_name.strip().lower()

    def _client_sort_key(self, client_id: str) -> tuple[int, str]:
        if client_id.startswith("client_"):
            suffix = client_id[7:]
            if suffix.isdigit():
                return int(suffix), client_id
        return 10**18, client_id

    def _sorted_participant_items_locked(self) -> list[tuple[WebSocketServerProtocol, ParticipantSession]]:
        items = list(self._participants.items())
        items.sort(key=lambda item: self._client_sort_key(item[1].client_id))
        return items

    def _target_client_id_locked(self, target_socket: Optional[WebSocketServerProtocol]) -> Optional[str]:
        if target_socket is None:
            return None
        participant = self._participants.get(target_socket)
        if participant is None:
            return None
        return participant.client_id

    @staticmethod
    def _truncate_to_centiseconds(raw_ms: float) -> int:
        # Truncate (not round) to 2 decimals so lower reaction times stay lower.
        return max(0, math.floor((raw_ms * 100.0) + 1e-9))

    def _public_reaction_times_locked(self) -> list[float]:
        """
        Build frontend-safe reaction times.

        Ranking always uses full precision reaction_time_ms. Public values are
        truncated to 2 decimals and bumped by 0.01ms when needed so displayed
        order never contradicts rank.
        """
        public_centis: list[int] = []
        previous_centis: Optional[int] = None

        for item in self._timeline:
            centis = self._truncate_to_centiseconds(item.reaction_time_ms)
            if previous_centis is not None and centis <= previous_centis:
                centis = previous_centis + 1

            public_centis.append(centis)
            previous_centis = centis

        return [centis / 100.0 for centis in public_centis]

    def _timeline_payload_locked(self, target_socket: Optional[WebSocketServerProtocol]) -> list[dict]:
        target_client_id = self._target_client_id_locked(target_socket)
        public_reaction_times = self._public_reaction_times_locked()
        return [
            {
                "team_name": item.team_name,
                "reaction_time_ms": public_reaction_times[index],
                "rank": item.rank,
                "is_you": bool(target_client_id and item.client_id == target_client_id),
            }
            for index, item in enumerate(self._timeline)
        ]

    def _connected_clients_payload_locked(self, target_socket: Optional[WebSocketServerProtocol]) -> list[dict]:
        target_client_id = self._target_client_id_locked(target_socket)
        target_is_admin = bool(target_socket and target_socket in self._admins)

        clients: list[dict] = []
        for _, session in self._sorted_participant_items_locked():
            payload = {
                "team_name": session.team_name,
                "is_you": bool(target_client_id and session.client_id == target_client_id),
                "is_hidden": self._is_anonymous(session.team_name),
            }
            if target_is_admin:
                payload["client_id"] = session.client_id
            clients.append(payload)
        return clients

    def _named_participants_count_locked(self) -> int:
        return sum(
            1
            for session in self._participants.values()
            if not self._is_anonymous(session.team_name)
        )

    async def is_registered_participant(self, websocket: WebSocketServerProtocol) -> bool:
        async with self._lock:
            return websocket in self._participants

    async def is_registered_admin(self, websocket: WebSocketServerProtocol) -> bool:
        async with self._lock:
            return websocket in self._admins

    async def register_participant(
        self,
        websocket: WebSocketServerProtocol,
        registration_timestamp: float,
    ) -> ParticipantSession:
        async with self._lock:
            if websocket in self._participants:
                raise ValueError("Socket already registered as participant")

            client_id = f"client_{self._next_client_index}"
            self._next_client_index += 1

            session = ParticipantSession(
                client_id=client_id,
                team_name=self.anonymous_name,
                registered_at=registration_timestamp,
                is_unavailable=(self._status == "enabled"),
                has_buzzed_current_cycle=False,
                challenge=None,
            )
            self._participants[websocket] = session
            self._team_name_by_client_id[client_id] = session.team_name
            return session

    async def unregister_socket(self, websocket: WebSocketServerProtocol) -> tuple[bool, bool]:
        async with self._lock:
            participant_removed = websocket in self._participants
            admin_removed = websocket in self._admins

            if participant_removed:
                self._participants.pop(websocket, None)

            if admin_removed:
                self._admins.pop(websocket, None)

            return participant_removed, admin_removed

    def _check_buzz_rate_limit_locked(self, client_id: str) -> bool:
        now = time.time()
        window_start = now - 60
        self._buzz_attempts[client_id] = [
            attempt for attempt in self._buzz_attempts[client_id] if attempt > window_start
        ]

        if len(self._buzz_attempts[client_id]) >= config.security.max_buzz_attempts_per_minute:
            return False

        self._buzz_attempts[client_id].append(now)
        return True

    async def admin_login(
        self,
        websocket: WebSocketServerProtocol,
        session_id: str,
        username: str,
        expires_at: float,
    ) -> None:
        async with self._lock:
            self._admins[websocket] = AdminSession(
                session_id=session_id,
                username=username,
                logged_in_at=time.time(),
                expires_at=expires_at,
            )

    async def verify_admin_session(
        self,
        websocket: WebSocketServerProtocol,
        session_id: str,
    ) -> tuple[bool, Optional[str], Optional[str]]:
        async with self._lock:
            admin = self._admins.get(websocket)
            if not admin:
                return False, "AUTH_FAILED", "Not an authenticated admin connection"

            if time.time() > admin.expires_at:
                self._admins.pop(websocket, None)
                return False, "TOKEN_INVALID_OR_EXPIRED", "Token invalid or expired"

            if not hmac.compare_digest(session_id.encode(), admin.session_id.encode()):
                return False, "TOKEN_INVALID_OR_EXPIRED", "Token invalid or expired"

            return True, None, None

    async def set_name(
        self,
        websocket: WebSocketServerProtocol,
        raw_name: str,
    ) -> tuple[bool, Optional[str], Optional[str], bool]:
        async with self._lock:
            participant = self._participants.get(websocket)
            if not participant:
                return False, "REGISTER_REQUIRED", "Client must register first", False

            if self._status == "enabled" or participant.is_unavailable:
                return False, "NAME_CHANGE_NOT_ALLOWED", "Name change is not allowed right now", False

            new_name = self._sanitize_team_name(raw_name)
            if participant.team_name == new_name:
                return True, None, None, False

            participant.team_name = new_name
            self._team_name_by_client_id[participant.client_id] = new_name
            return True, None, None, True

    async def enable_buzzer(self) -> float:
        async with self._lock:
            self._status = "enabled"
            self._enable_timestamp = time.time()
            self._buzz_attempts.clear()

            for participant in self._participants.values():
                participant.has_buzzed_current_cycle = False
                participant.is_unavailable = False

                if self._is_anonymous(participant.team_name):
                    participant.challenge = None
                else:
                    participant.challenge = secrets.token_hex(config.buzzer.challenge_bytes)

            return self._enable_timestamp

    async def disable_buzzer(self) -> None:
        async with self._lock:
            self._status = "disabled"
            self._enable_timestamp = None
            self._buzz_attempts.clear()

            for participant in self._participants.values():
                participant.challenge = None
                participant.has_buzzed_current_cycle = False
                participant.is_unavailable = False

    async def reset_timeline(self) -> None:
        async with self._lock:
            self._timeline.clear()

    async def process_buzz(
        self,
        websocket: WebSocketServerProtocol,
        challenge: str,
        client_received_at: float,
        buzzed_at: float,
    ) -> BuzzOutcome:
        async with self._lock:
            participant = self._participants.get(websocket)
            if not participant:
                return BuzzOutcome(
                    accepted=False,
                    code="UNAVAILABLE",
                    reason="Client must register first",
                )

            if self._status != "enabled" or self._enable_timestamp is None:
                return BuzzOutcome(accepted=False, code="NOT_ENABLED", reason="Buzzer is not enabled")

            if participant.is_unavailable:
                return BuzzOutcome(
                    accepted=False,
                    code="UNAVAILABLE",
                    reason="Joined mid-cycle and unavailable for this cycle",
                )

            if self._is_anonymous(participant.team_name):
                return BuzzOutcome(
                    accepted=False,
                    code="ANONYMOUS_NOT_ALLOWED",
                    reason="Anonymous clients cannot buzz",
                )

            if participant.has_buzzed_current_cycle:
                return BuzzOutcome(
                    accepted=False,
                    code="ALREADY_BUZZED",
                    reason="Already buzzed this enable cycle",
                )

            if not self._check_buzz_rate_limit_locked(participant.client_id):
                return BuzzOutcome(
                    accepted=False,
                    code="RATE_LIMITED",
                    reason="Too many buzz attempts",
                )

            if (
                not participant.challenge
                or not hmac.compare_digest(challenge.encode(), participant.challenge.encode())
            ):
                return BuzzOutcome(
                    accepted=False,
                    code="INVALID_CHALLENGE",
                    reason="Invalid challenge token",
                )

            if not (math.isfinite(client_received_at) and math.isfinite(buzzed_at)):
                return BuzzOutcome(
                    accepted=False,
                    code="INVALID_TIMESTAMP",
                    reason="Timestamps must be finite numbers",
                )

            min_client_received = self._enable_timestamp - config.buzzer.clock_skew_tolerance_sec
            if client_received_at < min_client_received:
                return BuzzOutcome(
                    accepted=False,
                    code="TIMESTAMP_BEFORE_ENABLE",
                    reason="client_received_at is before server enable timestamp",
                )

            max_client_received = self._enable_timestamp + config.buzzer.max_latency_tolerance_sec
            if client_received_at > max_client_received:
                return BuzzOutcome(
                    accepted=False,
                    code="TIMESTAMP_TOO_LATE",
                    reason="client_received_at is too far after server enable timestamp",
                )

            if buzzed_at < client_received_at:
                return BuzzOutcome(
                    accepted=False,
                    code="TIMESTAMP_ORDER_INVALID",
                    reason="buzzed_at must be >= client_received_at",
                )

            reaction_time_ms = (buzzed_at - client_received_at) * 1000.0
            if reaction_time_ms < config.buzzer.min_reaction_time_ms:
                return BuzzOutcome(
                    accepted=False,
                    code="REACTION_TOO_FAST",
                    reason="buzzed too fast",
                )

            entry = TimelineEntry(
                client_id=participant.client_id,
                team_name=participant.team_name,
                reaction_time_ms=reaction_time_ms,
                server_received_at=time.time(),
                rank=0,
            )
            self._timeline.append(entry)
            self._timeline.sort(
                key=lambda item: (item.reaction_time_ms, item.server_received_at, item.client_id)
            )
            for idx, item in enumerate(self._timeline, start=1):
                item.rank = idx

            participant.has_buzzed_current_cycle = True

            rank = next(item.rank for item in self._timeline if item is entry)
            return BuzzOutcome(
                accepted=True,
                reaction_time_ms=reaction_time_ms,
                rank=rank,
            )

    async def registration_bootstrap_payload(self, websocket: WebSocketServerProtocol) -> Optional[dict]:
        async with self._lock:
            participant = self._participants.get(websocket)
            if not participant:
                return None

            local_status = "unavailable" if participant.is_unavailable else self._status
            return {
                "type": "registration_bootstrap",
                "status": local_status,
                "connected_clients_count": self._named_participants_count_locked(),
                "clients": self._connected_clients_payload_locked(websocket),
                "timeline": self._timeline_payload_locked(websocket),
            }

    async def connected_clients_update_payload_for(self, websocket: WebSocketServerProtocol) -> dict:
        async with self._lock:
            return {
                "type": "connected_clients_update",
                "connected_clients_count": self._named_participants_count_locked(),
                "clients": self._connected_clients_payload_locked(websocket),
            }

    async def buzz_timeline_update_payload_for(self, websocket: WebSocketServerProtocol) -> dict:
        async with self._lock:
            return {
                "type": "buzz_timeline_update",
                "timeline": self._timeline_payload_locked(websocket),
            }

    async def admin_status_payload(self) -> dict:
        async with self._lock:
            if self._status == "enabled" and self._enable_timestamp is not None:
                return {
                    "type": "buzzer_enabled",
                    "enable_timestamp": self._enable_timestamp,
                }
            return {"type": "buzzer_disabled"}

    async def participant_enable_messages(self) -> dict[WebSocketServerProtocol, dict]:
        async with self._lock:
            if self._status != "enabled" or self._enable_timestamp is None:
                return {}

            messages: dict[WebSocketServerProtocol, dict] = {}
            for websocket, participant in self._participants.items():
                if participant.challenge:
                    messages[websocket] = {
                        "type": "buzzer_enabled",
                        "enable_timestamp": self._enable_timestamp,
                        "challenge": participant.challenge,
                    }
            return messages

    async def all_participant_sockets(self) -> list[WebSocketServerProtocol]:
        async with self._lock:
            return list(self._participants.keys())

    async def participant_socket_for_client_id(
        self,
        client_id: str,
    ) -> Optional[WebSocketServerProtocol]:
        async with self._lock:
            for websocket, participant in self._participants.items():
                if participant.client_id == client_id:
                    return websocket
            return None

    async def all_admin_sockets(self) -> list[WebSocketServerProtocol]:
        async with self._lock:
            return list(self._admins.keys())

    async def participant_is_unavailable(self, websocket: WebSocketServerProtocol) -> bool:
        async with self._lock:
            participant = self._participants.get(websocket)
            return bool(participant and participant.is_unavailable)
