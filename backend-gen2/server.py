"""
WebSocket server for CHRONO-BUZZ buzzer system.

Production-ready server with:
- Health check endpoint
- Graceful shutdown
- Configuration validation
- Structured logging
"""
import asyncio
import logging
import signal
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread
from typing import Optional

import websockets

from .config import config
from .buzzer_manager import BuzzerManager
from .message_handler import MessageHandler
from .websocket_handler import WebSocketHandler


def setup_logging() -> None:
    """Configure structured logging."""
    logging.basicConfig(
        level=getattr(logging, config.log.level.upper()),
        format=config.log.format,
        datefmt=config.log.date_format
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


class HealthCheckHandler(BaseHTTPRequestHandler):
    """HTTP handler for health and readiness checks."""
    
    server_ready: bool = False
    
    def do_GET(self) -> None:
        """Handle GET requests for health endpoints."""
        if self.path == "/health" or self.path == "/":
            self._send_response(200, "OK")
        elif self.path == "/ready":
            if self.server_ready:
                self._send_response(200, "READY")
            else:
                self._send_response(503, "NOT READY")
        elif self.path == "/live":
            self._send_response(200, "LIVE")
        else:
            self._send_response(404, "NOT FOUND")
    
    def _send_response(self, code: int, message: str) -> None:
        """Send HTTP response."""
        self.send_response(code)
        self.send_header("Content-Type", "text/plain")
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(message.encode())
    
    def log_message(self, format: str, *args) -> None:
        """Suppress default HTTP logging."""
        pass


class BuzzerServer:
    """
    Production-ready WebSocket server for the buzzer system.
    
    Features:
    - Health check HTTP endpoint
    - Graceful shutdown handling
    - Configuration validation
    - Structured logging
    """
    
    def __init__(
        self,
        host: Optional[str] = None,
        port: Optional[int] = None,
        health_port: Optional[int] = None
    ):
        self.host = host or config.server.host
        self.port = port or config.server.port
        self.health_port = health_port or config.server.health_port
        
        self.manager = BuzzerManager()
        self.message_handler = MessageHandler(self.manager)
        self.ws_handler = WebSocketHandler(self.manager, self.message_handler)
        
        self._server: Optional[websockets.WebSocketServer] = None
        self._health_server: Optional[HTTPServer] = None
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
    
    def _start_health_server(self) -> None:
        """Start HTTP health check server in background thread."""
        try:
            self._health_server = HTTPServer(
                (self.host, self.health_port),
                HealthCheckHandler
            )
            thread = Thread(target=self._health_server.serve_forever, daemon=True)
            thread.start()
            self.logger.info(
                f"Health check endpoint: http://{self.host}:{self.health_port}/health"
            )
        except Exception as e:
            self.logger.warning(f"Failed to start health check server: {e}")
    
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
        
        # Mark as not ready
        HealthCheckHandler.server_ready = False
        
        # Stop accepting new connections
        if self._server:
            self._server.close()
            await self._server.wait_closed()
        
        # Stop health server
        if self._health_server:
            self._health_server.shutdown()
        
        # Signal main loop to exit
        self._shutdown_event.set()
        
        self.logger.info("Shutdown complete")
    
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
        
        # Start health check server only if different port
        if self.health_port != self.port:
            self._start_health_server()
        else:
            self.logger.info("Health checks will be handled on WebSocket port")
        
        # Setup signal handlers
        try:
            self._setup_signal_handlers()
        except NotImplementedError:
            # Windows doesn't support add_signal_handler
            self.logger.warning("Signal handlers not supported on this platform")
        
        # Create HTTP handler for health checks on same port
        async def process_request(path, request_headers):
            """Handle HTTP requests for health checks."""
            if path == "/health" or path == "/":
                return (200, [("Content-Type", "text/plain")], b"OK\n")
            elif path == "/ready":
                if HealthCheckHandler.server_ready:
                    return (200, [("Content-Type", "text/plain")], b"READY\n")
                else:
                    return (503, [("Content-Type", "text/plain")], b"NOT READY\n")
            elif path == "/live":
                return (200, [("Content-Type", "text/plain")], b"LIVE\n")
            # Return None to let websockets handle the WebSocket upgrade
            return None
        
        # Start WebSocket server with HTTP handler
        self._server = await websockets.serve(
            self.ws_handler.handle_connection,
            self.host,
            self.port,
            max_size=config.websocket.max_message_size,
            max_queue=config.websocket.max_queue_size,
            compression=config.websocket.compression,
            ping_interval=config.websocket.ping_interval,
            ping_timeout=config.websocket.ping_timeout,
            origins=None,  # Allow all origins (CORS handled elsewhere if needed)
            process_request=process_request if self.health_port == self.port else None
        )
        
        # Mark as ready
        HealthCheckHandler.server_ready = True
        
        self.logger.info(f"CHRONO-BUZZ WebSocket server running on ws://{self.host}:{self.port}")
        if self.health_port == self.port:
            self.logger.info(f"Health check endpoint: http://{self.host}:{self.port}/health")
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
        health_port: Health check HTTP port (default from config)
        
    Returns:
        Configured BuzzerServer instance
    """
    return BuzzerServer(host, port, health_port)
