"""WebSocket server initialization and configuration"""
import asyncio
import websockets
import sys
from aiohttp import web

# Try to use uvloop if available and compatible
try:
    import uvloop
    asyncio.set_event_loop_policy(uvloop.EventLoopPolicy())
    print("✓ Using uvloop for enhanced performance")
except (ImportError, AttributeError) as e:
    print(f"⚠️  uvloop not available ({e}), using default event loop")

from .buzzer_manager import BuzzerManager
from .websocket_handler import WebSocketHandler


class BuzzerServer:
    """High-performance WebSocket server for buzzer system"""
    
    def __init__(self, host: str = "0.0.0.0", port: int = 8765):
        self.host = host
        self.port = port
        self.manager = BuzzerManager()
        self.handler = WebSocketHandler(self.manager)
    
    async def health_check(self, request):
        """HTTP health check endpoint to prevent Render from sleeping"""
        return web.Response(text='OK', status=200)
    
    async def start(self):
        """Start the WebSocket server and HTTP health check"""
        # Start WebSocket server
        ws_server = await websockets.serve(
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
        
        # Start HTTP server for health checks
        app = web.Application()
        app.router.add_get('/health', self.health_check)
        app.router.add_get('/', self.health_check)
        runner = web.AppRunner(app)
        await runner.setup()
        http_server = web.TCPSite(runner, self.host, 8080)
        await http_server.start()
        
        print(f"🚀 Buzzer WebSocket server running on ws://{self.host}:{self.port}")
        print(f"🏥 Health check endpoint running on http://{self.host}:8080/health")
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
