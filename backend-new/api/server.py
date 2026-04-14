"""WebSocket server runtime for backend-new."""

import asyncio
import logging
import signal
import sys
from typing import Optional

import websockets

from .auth import AdminAuthManager
from .buzzer_manager import BuzzerManager
from .config import config
from .message_handler import MessageHandler
from .websocket_handler import WebSocketHandler


def setup_logging() -> None:
    level_name = config.log.level.upper()
    level = getattr(logging, level_name, logging.INFO)

    logging.basicConfig(
        level=level,
        format=config.log.format,
        datefmt=config.log.date_format,
    )

    if not hasattr(logging, level_name):
        logging.getLogger(__name__).warning(
            "Invalid LOG_LEVEL '%s', defaulting to INFO",
            config.log.level,
        )


def try_enable_uvloop() -> bool:
    try:
        import uvloop

        asyncio.set_event_loop_policy(uvloop.EventLoopPolicy())
        return True
    except ImportError:
        return False
    except Exception as exc:
        logging.warning("Failed to enable uvloop: %s", exc)
        return False


class BuzzerNewServer:
    def __init__(self, host: Optional[str] = None, port: Optional[int] = None) -> None:
        self.host = host or config.server.host
        self.port = port or config.server.port

        self.manager = BuzzerManager()
        self.message_handler = MessageHandler(self.manager)
        self.admin_auth = AdminAuthManager(
            username=config.admin_auth.username,
            password=config.admin_auth.password,
            jwt_secret=config.admin_auth.jwt_secret,
            jwt_algorithm=config.admin_auth.jwt_algorithm,
            token_bytes=config.admin_auth.token_bytes,
            max_login_attempts_per_minute=config.security.max_login_attempts_per_minute,
            session_ttl_sec=config.security.admin_session_ttl_sec,
        )
        self.websocket_handler = WebSocketHandler(
            manager=self.manager,
            messages=self.message_handler,
            admin_auth=self.admin_auth,
        )

        self._server: Optional[websockets.WebSocketServer] = None
        self._shutdown_event = asyncio.Event()
        self.logger = logging.getLogger(__name__)

    def _validate_config(self) -> bool:
        errors = config.validate_for_startup()
        if not errors:
            return True

        self.logger.error("Configuration errors detected:")
        for err in errors:
            self.logger.error("  - %s", err)
        return False

    def _setup_signal_handlers(self) -> None:
        loop = asyncio.get_running_loop()
        for sig in (signal.SIGINT, signal.SIGTERM):
            loop.add_signal_handler(sig, lambda: asyncio.create_task(self.shutdown()))

    async def shutdown(self) -> None:
        self.logger.info("Shutdown signal received, closing server")
        if self._server is not None:
            self._server.close()
            await self._server.wait_closed()
        self._shutdown_event.set()

    async def _process_request(self, path, request_headers):
        upgrade_header = request_headers.get("Upgrade", "").lower()
        if upgrade_header == "websocket":
            return None

        if path in ("/", "/health"):
            return (200, [("Content-Type", "text/plain")], b"OK\n")
        if path == "/ready":
            return (200, [("Content-Type", "text/plain")], b"READY\n")
        if path == "/live":
            return (200, [("Content-Type", "text/plain")], b"LIVE\n")

        return (404, [("Content-Type", "text/plain")], b"Not Found\n")

    async def start(self) -> None:
        setup_logging()

        if not self._validate_config():
            self.logger.error("Server cannot start with invalid configuration")
            sys.exit(1)

        if try_enable_uvloop():
            self.logger.info("uvloop enabled")

        try:
            self._setup_signal_handlers()
        except NotImplementedError:
            self.logger.warning("Signal handlers not supported on this platform")

        self._server = await websockets.serve(
            self.websocket_handler.handle_connection,
            self.host,
            self.port,
            max_size=config.websocket.max_message_size,
            max_queue=config.websocket.max_queue_size,
            compression=config.websocket.compression,
            ping_interval=config.websocket.ping_interval,
            ping_timeout=config.websocket.ping_timeout,
            origins=None,
            process_request=self._process_request,
        )

        self.logger.info("backend-new websocket server running on ws://%s:%s", self.host, self.port)
        self.logger.info("health endpoint available at http://%s:%s/health", self.host, self.port)
        await self._shutdown_event.wait()

    def run(self) -> None:
        try:
            asyncio.run(self.start())
        except KeyboardInterrupt:
            self.logger.info("Server stopped by user")


def create_server(host: Optional[str] = None, port: Optional[int] = None) -> BuzzerNewServer:
    return BuzzerNewServer(host=host, port=port)
