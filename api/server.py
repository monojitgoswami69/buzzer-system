"""WebSocket server initialization and configuration"""
import asyncio
import websockets
import sys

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
    
    async def start(self):
        """Start the WebSocket server"""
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
        
        print(f"🚀 Buzzer WebSocket server running on ws://{self.host}:{self.port}")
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
