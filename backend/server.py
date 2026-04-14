"""
WebSocket server for CHRONO-BUZZ buzzer system.

Production-ready server with graceful shutdown and structured logging.
"""
import asyncio
import logging
import signal
import sys
from typing import Optional

import websockets

from .config import config
from .buzzer_manager import BuzzerManager
from .message_handler import MessageHandler
from .websocket_handler import WebSocketHandler


def setup_logging() -> None:
    """Configure structured logging."""
    level_name = config.log.level.upper()
    level = getattr(logging, level_name, logging.INFO)

    logging.basicConfig(
        level=level,
        format=config.log.format,
        datefmt=config.log.date_format
    )

    if not hasattr(logging, level_name):
        logging.getLogger(__name__).warning(
            f"Invalid LOG_LEVEL '{config.log.level}', defaulting to INFO"
        )


def try_enable_uvloop() -> bool:
    """
    Attempt to enable uvloop for better async performance.
    
    Returns:
        True if uvloop was enabled
    """
    try:
        import uvloop
        asyncio.set_event_loop_policy(uvloop.EventLoopPolicy())
        return True
    except ImportError:
        return False
    except Exception as e:
        logging.warning(f"Failed to enable uvloop: {e}")
        return False


class BuzzerServer:
    """
    Production-ready WebSocket server for the buzzer system.
    """
    
    def __init__(
        self,
        host: Optional[str] = None,
        port: Optional[int] = None,
        health_port: Optional[int] = None  # Ignored, kept for compatibility
    ):
        self.host = host or config.server.host
        self.port = port or config.server.port
        
        self.manager = BuzzerManager()
        self.message_handler = MessageHandler(self.manager)
        self.ws_handler = WebSocketHandler(self.manager, self.message_handler)
        
        self._server: Optional[websockets.WebSocketServer] = None
        self._shutdown_event = asyncio.Event()
        
        self.logger = logging.getLogger(__name__)
    
    def _validate_config(self) -> bool:
        """
        Validate configuration for production.
        
        Returns:
            True if configuration is valid
        """
        errors = config.validate_for_production()
        
        if errors:
            self.logger.error("Configuration errors detected:")
            for error in errors:
                self.logger.error(f"  - {error}")
            return False
        
        return True
    
    def _setup_signal_handlers(self) -> None:
        """Setup graceful shutdown signal handlers."""
        loop = asyncio.get_running_loop()
        
        for sig in (signal.SIGTERM, signal.SIGINT):
            loop.add_signal_handler(
                sig,
                lambda: asyncio.create_task(self._shutdown())
            )
    
    async def _shutdown(self) -> None:
        """Perform graceful shutdown."""
        self.logger.info("Shutdown signal received, closing connections...")
        
        # Stop accepting new connections
        if self._server:
            self._server.close()
            await self._server.wait_closed()
        
        # Signal main loop to exit
        self._shutdown_event.set()
        
        self.logger.info("Shutdown complete")
    
    async def _process_request(self, path, request_headers):
        """Handle HTTP requests for health checks on the same port."""
        # Check if this is a WebSocket upgrade request
        upgrade_header = request_headers.get("Upgrade", "").lower()
        if upgrade_header == "websocket":
            # Let websockets library handle the WebSocket upgrade
            return None
            
        # Handle HTTP health check endpoints
        if path == "/health" or path == "/":
            return (200, [("Content-Type", "text/plain")], b"OK\n")
        elif path == "/ready":
            return (200, [("Content-Type", "text/plain")], b"READY\n")
        elif path == "/live":
            return (200, [("Content-Type", "text/plain")], b"LIVE\n")
        
        # For any other HTTP request, return 404
        return (404, [("Content-Type", "text/plain")], b"Not Found\n")
    
    async def start(self) -> None:
        """Start the WebSocket server."""
        setup_logging()
        
        # Check configuration
        if not self._validate_config():
            self.logger.error(
                "Server cannot start with invalid configuration. "
                "Set required environment variables."
            )
            sys.exit(1)
        
        # Try to enable uvloop
        if try_enable_uvloop():
            self.logger.info("uvloop enabled for enhanced performance")
        else:
            self.logger.info("Using default asyncio event loop")
        
        # Setup signal handlers
        try:
            self._setup_signal_handlers()
        except NotImplementedError:
            # Windows doesn't support add_signal_handler
            self.logger.warning("Signal handlers not supported on this platform")
        
        # Start WebSocket server with HTTP health check handler
        self._server = await websockets.serve(
            self.ws_handler.handle_connection,
            self.host,
            self.port,
            max_size=config.websocket.max_message_size,
            max_queue=config.websocket.max_queue_size,
            compression=config.websocket.compression,
            ping_interval=config.websocket.ping_interval,
            ping_timeout=config.websocket.ping_timeout,
            origins=None,  # Allow all origins
            process_request=self._process_request  # Handle HTTP health checks
        )
        
        self.logger.info(f"WebSocket server running on ws://{self.host}:{self.port}")
        self.logger.info(f"Health checks available at http://{self.host}:{self.port}/health")
        self.logger.info("Server is ready to accept connections")
        
        # Wait for shutdown signal
        await self._shutdown_event.wait()
    
    def run(self) -> None:
        """Run the server (blocking)."""
        try:
            asyncio.run(self.start())
        except KeyboardInterrupt:
            self.logger.info("Server stopped by user")


def create_server(
    host: Optional[str] = None,
    port: Optional[int] = None,
    health_port: Optional[int] = None
) -> BuzzerServer:
    """
    Factory function to create a buzzer server instance.
    
    Args:
        host: Bind address (default from config)
        port: WebSocket port (default from config)
        health_port: Ignored (kept for compatibility)
        
    Returns:
        Configured BuzzerServer instance
    """
    return BuzzerServer(host, port, health_port)
