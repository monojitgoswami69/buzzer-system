"""WebSocket server initialization and configuration"""
import asyncio
import websockets
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread

# Try to use uvloop if available and compatible
try:
    import uvloop
    asyncio.set_event_loop_policy(uvloop.EventLoopPolicy())
    print("✓ Using uvloop for enhanced performance")
except (ImportError, AttributeError) as e:
    print(f"⚠️  uvloop not available ({e}), using default event loop")

from .buzzer_manager import BuzzerManager
from .websocket_handler import WebSocketHandler


class HealthCheckHandler(BaseHTTPRequestHandler):
    """Simple HTTP handler for health checks"""
    
    def do_GET(self):
        """Handle GET requests"""
        if self.path in ['/', '/health']:
            self.send_response(200)
            self.send_header('Content-type', 'text/plain')
            self.end_headers()
            self.wfile.write(b'OK')
        else:
            self.send_response(404)
            self.end_headers()
    
    def log_message(self, format, *args):
        """Suppress default logging"""
        pass


class BuzzerServer:
    """High-performance WebSocket server for buzzer system"""
    
    def __init__(self, host: str = "0.0.0.0", port: int = 8765):
        self.host = host
        self.port = port
        self.manager = BuzzerManager()
        self.handler = WebSocketHandler(self.manager)
    
    def start_health_server(self):
        """Start HTTP health check server in background thread"""
        http_server = HTTPServer((self.host, 8080), HealthCheckHandler)
        thread = Thread(target=http_server.serve_forever, daemon=True)
        thread.start()
        print(f"🏥 Health check endpoint running on http://{self.host}:8080/health")
    
    async def start(self):
        """Start the WebSocket server"""
        # Start HTTP health check server
        self.start_health_server()
        
        # Start WebSocket server
        server = await websockets.serve(
            self.handler.handle_connection,
            self.host,
            self.port,
            max_size=1024,  # Small message size for performance
            max_queue=32,   # Limit queue size
            compression=None,  # Disable compression for speed
            ping_interval=20,
            ping_timeout=10,
            origins=None  # Allow all origins (CORS)
        )
        
        print(f"� Buzzer WebSocket server running on ws://{self.host}:{self.port}")
        print(f"📊 Ready for connections!")
        print(f"⚡ Performance optimizations enabled")
        
        await asyncio.Future()  # Run forever
    
    def run(self):
        """Run the server (blocking)"""
        try:
            asyncio.run(self.start())
        except KeyboardInterrupt:
            print("\n👋 Server stopped")


def create_server(host: str = "0.0.0.0", port: int = 8765) -> BuzzerServer:
    """Factory function to create a buzzer server instance"""
    return BuzzerServer(host, port)
