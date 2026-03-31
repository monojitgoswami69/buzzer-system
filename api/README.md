# Buzzer System API

Clean, modular backend architecture for the ultra high-performance buzzer system.

## Architecture

```
api/
├── __init__.py           # Package initialization
├── config.py             # Configuration settings
├── models.py             # Data models (Winner, BuzzerState)
├── buzzer_manager.py     # Core business logic
├── message_handler.py    # Message serialization & broadcasting
├── websocket_handler.py  # WebSocket connection handling
└── server.py             # Server initialization
```

## Module Responsibilities

### models.py
- Data structures for Winner and BuzzerState
- Serialization methods

### buzzer_manager.py
- Core buzzer logic (enable/disable, winner selection, reset)
- Client/admin registration
- State management

### message_handler.py
- JSON serialization with orjson
- Broadcasting to clients and admins
- Individual message sending

### websocket_handler.py
- WebSocket connection lifecycle
- Message routing based on type
- Error handling

### server.py
- Server initialization and configuration
- uvloop integration for performance
- Factory pattern for server creation

### config.py
- Centralized configuration
- Performance tuning parameters
- CORS settings

## Usage

```python
from api.server import create_server

# Create and run server
server = create_server(host="0.0.0.0", port=8765)
server.run()
```

Or use the entry point:

```bash
python run_server.py
```

## Message Protocol

### Client → Server

```json
{"type": "register", "client_type": "client", "client_id": "user_123"}
{"type": "buzz"}
{"type": "enable"}   // Admin only
{"type": "disable"}  // Admin only
{"type": "reset"}    // Admin only
```

### Server → Client

```json
{"type": "state", "enabled": true, "winner": null}
{"type": "admin_state", "enabled": true, "winner": null, "connected_clients": 42}
{"type": "winner", "winner": {"client_id": "user_123", "timestamp": 1234567890.123}}
```

## Performance Features

- uvloop for 2-4x faster event loop
- orjson for ultra-fast JSON serialization
- No compression (reduces CPU overhead)
- Atomic winner selection
- Efficient asyncio.gather for broadcasting
- Small message sizes (max 1KB)

## Extending

To add new features:

1. Add data models to `models.py`
2. Add business logic to `buzzer_manager.py`
3. Add message types to `websocket_handler.py`
4. Update broadcasting in `message_handler.py`
