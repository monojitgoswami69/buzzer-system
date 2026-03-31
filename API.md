# CHRONO-BUZZ WebSocket API Documentation

## Overview

CHRONO-BUZZ is a real-time buzzer system built with WebSockets. It supports multiple concurrent clients and provides millisecond-accurate timing for competitive buzzer scenarios.

**WebSocket URL**: `wss://buzzer-hwwh.onrender.com`

## Connection

Connect to the WebSocket server using any WebSocket client:

```javascript
const ws = new WebSocket('wss://buzzer-hwwh.onrender.com');
```

## Message Format

All messages are JSON-encoded strings with a `type` field indicating the message type.

---

## Client → Server Messages

### 1. Register Client

Register as a client (participant).

**Payload:**
```json
{
  "type": "register_client",
  "client_id": "user_abc123",
  "team_name": "Team Alpha"
}
```

**Fields:**
- `type` (string, required): Must be `"register_client"`
- `client_id` (string, required): Unique identifier for the client (auto-generated on frontend)
- `team_name` (string, required): Display name for the team

**Response:**
- Server sends `current_state` message

---

### 2. Register Admin

Register as an admin to control the buzzer system.

**Payload:**
```json
{
  "type": "register_admin"
}
```

**Fields:**
- `type` (string, required): Must be `"register_admin"`

**Response:**
- Server sends `current_state` message

---

### 3. Buzz

Press the buzzer (only works when buzzer is enabled).

**Payload:**
```json
{
  "type": "buzz"
}
```

**Fields:**
- `type` (string, required): Must be `"buzz"`

**Requirements:**
- Buzzer must be enabled
- Client must be registered
- Client can only buzz once per round

**Response:**
- All clients and admins receive `current_state` message with updated results

---

### 4. Enable Buzzer (Admin Only)

Enable the buzzer to allow clients to press.

**Payload:**
```json
{
  "type": "enable_buzzer"
}
```

**Fields:**
- `type` (string, required): Must be `"enable_buzzer"`

**Requirements:**
- Must be sent from an admin connection

**Response:**
- All clients and admins receive `current_state` message with `enabled: true`

---

### 5. Disable Buzzer (Admin Only)

Disable the buzzer to prevent clients from pressing.

**Payload:**
```json
{
  "type": "disable_buzzer"
}
```

**Fields:**
- `type` (string, required): Must be `"disable_buzzer"`

**Requirements:**
- Must be sent from an admin connection

**Response:**
- All clients and admins receive `current_state` message with `enabled: false`

---

### 6. Reset Buzzer (Admin Only)

Reset the buzzer system (clears all buzzes and disables buzzer).

**Payload:**
```json
{
  "type": "reset_buzzer"
}
```

**Fields:**
- `type` (string, required): Must be `"reset_buzzer"`

**Requirements:**
- Must be sent from an admin connection

**Response:**
- All clients and admins receive `current_state` message with empty `buzz_results` and `enabled: false`

---

## Server → Client Messages

### Current State

The ONLY message type sent from server to clients/admins. Sent whenever:
- A client/admin connects
- Buzzer state changes (enable/disable/reset)
- A client buzzes
- A client disconnects

**Data Type**: JSON Object

**Payload:**
```json
{
  "type": "current_state",
  "enabled": true,
  "buzz_results": [
    {
      "client_id": "user_abc123",
      "team_name": "Team Alpha",
      "timestamp": 1735689600.123,
      "delay_ms": 0.0
    },
    {
      "client_id": "user_def456",
      "team_name": "Team Beta",
      "timestamp": 1735689600.456,
      "delay_ms": 333.0
    }
  ],
  "connected_clients": 5,
  "clients_list": [
    {
      "client_id": "user_abc123",
      "team_name": "Team Alpha",
      "connected_at": 1735689500.0
    },
    {
      "client_id": "user_def456",
      "team_name": "Team Beta",
      "connected_at": 1735689510.0
    }
  ]
}
```

**Fields:**
- `type` (string): Always `"current_state"`
- `enabled` (boolean): Whether the buzzer is currently enabled
- `buzz_results` (array of objects): List of all buzzes in chronological order
  - `client_id` (string): Unique identifier of the client who buzzed
  - `team_name` (string): Display name of the team
  - `timestamp` (number): Unix timestamp when the buzz occurred
  - `delay_ms` (number): Milliseconds after the first buzz (0.0 for first place)
- `connected_clients` (number): Total number of connected clients
- `clients_list` (array of objects): List of all connected clients
  - `client_id` (string): Unique identifier
  - `team_name` (string): Display name
  - `connected_at` (number): Unix timestamp when client connected

**TypeScript Interface:**
```typescript
interface CurrentState {
  type: "current_state";
  enabled: boolean;
  buzz_results: Array<{
    client_id: string;
    team_name: string;
    timestamp: number;
    delay_ms: number;
  }>;
  connected_clients: number;
  clients_list: Array<{
    client_id: string;
    team_name: string;
    connected_at: number;
  }>;
}
```

---

## Connection Lifecycle

### 1. Initial Connection

```javascript
const ws = new WebSocket('wss://buzzer-hwwh.onrender.com');

ws.onopen = () => {
  console.log('Connected to server');
  
  // Register as client
  ws.send(JSON.stringify({
    type: 'register_client',
    client_id: 'user_' + Math.random().toString(36).substr(2, 9),
    team_name: 'My Team'
  }));
};
```

### 2. Receiving Messages

```javascript
ws.onmessage = async (event) => {
  const data = JSON.parse(event.data);
  
  if (data.type === 'current_state') {
    console.log('Buzzer enabled:', data.enabled);
    console.log('Connected clients:', data.connected_clients);
    console.log('Buzz results:', data.buzz_results);
    console.log('Clients list:', data.clients_list);
  }
};
```

### 3. Sending a Buzz

```javascript
// Only works when buzzer is enabled
ws.send(JSON.stringify({ type: 'buzz' }));
```

### 4. Admin Controls

```javascript
// Enable buzzer
ws.send(JSON.stringify({ type: 'enable_buzzer' }));

// Disable buzzer
ws.send(JSON.stringify({ type: 'disable_buzzer' }));

// Reset system
ws.send(JSON.stringify({ type: 'reset_buzzer' }));
```

### 5. Disconnection

```javascript
ws.onclose = () => {
  console.log('Disconnected from server');
  // Implement reconnection logic
};

ws.onerror = (error) => {
  console.error('WebSocket error:', error);
};
```

---

## Buzzer Behavior

### Enable/Disable Flow

1. **Initial State**: Buzzer is disabled, no buzzes recorded
2. **Admin Enables**: Buzzer becomes active, clients can press
3. **Clients Buzz**: Each client can buzz once, timing is recorded
4. **Admin Disables**: Buzzer becomes inactive, buzzes remain visible
5. **Admin Resets**: Buzzer is disabled, all buzzes are cleared

### Timing System

- First buzz sets the baseline (delay_ms = 0.0)
- Subsequent buzzes show delay in milliseconds from first buzz
- Timing is accurate to sub-millisecond precision
- Each client can only buzz once per round

### Client Restrictions

- Clients can only buzz when buzzer is enabled
- Each client can only buzz once (tracked by client_id)
- Buzzer stays enabled after buzzes (admin must disable)
- Reset clears all buzzes and disables buzzer

---

## Error Handling

### Connection Errors

Implement exponential backoff for reconnection:

```javascript
let reconnectAttempts = 0;
const maxDelay = 5000;

function reconnect() {
  reconnectAttempts++;
  const delay = Math.min(1000 * Math.pow(1.5, reconnectAttempts), maxDelay);
  setTimeout(() => connect(), delay);
}
```

### Message Errors

Always validate JSON parsing:

```javascript
ws.onmessage = async (event) => {
  try {
    const data = JSON.parse(event.data);
    // Process message
  } catch (e) {
    console.error('Failed to parse message:', e);
  }
};
```

---

## Rate Limits

- No explicit rate limits
- Buzzer presses are naturally limited (one per client per round)
- WebSocket protocol handles keep-alive automatically with built-in ping/pong frames

---

## Security

- WebSocket uses WSS (TLS encryption)
- No authentication required (open system)
- Admin controls are not password-protected
- Client IDs should be randomly generated

---

## Example Implementations

### Client Example

```javascript
const WS_SERVER = 'wss://buzzer-hwwh.onrender.com';
let ws;
let clientId = 'user_' + Math.random().toString(36).substr(2, 9);

function connect() {
  ws = new WebSocket(WS_SERVER);
  
  ws.onopen = () => {
    ws.send(JSON.stringify({
      type: 'register_client',
      client_id: clientId,
      team_name: 'Team Alpha'
    }));
  };
  
  ws.onmessage = async (event) => {
    const data = JSON.parse(event.data);
    
    if (data.type === 'current_state') {
      console.log('Buzzer enabled:', data.enabled);
      console.log('Results:', data.buzz_results);
    }
  };
  
  ws.onclose = () => {
    setTimeout(connect, 2000);
  };
}

function buzz() {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'buzz' }));
  }
}

connect();
```

### Admin Example

```javascript
const WS_SERVER = 'wss://buzzer-hwwh.onrender.com';
let ws;

function connect() {
  ws = new WebSocket(WS_SERVER);
  
  ws.onopen = () => {
    ws.send(JSON.stringify({
      type: 'register_admin'
    }));
  };
  
  ws.onmessage = async (event) => {
    const data = JSON.parse(event.data);
    
    if (data.type === 'current_state') {
      console.log('Connected clients:', data.connected_clients);
      console.log('Buzzer enabled:', data.enabled);
      console.log('Results:', data.buzz_results);
    }
  };
}

function enableBuzzer() {
  ws.send(JSON.stringify({ type: 'enable_buzzer' }));
}

function disableBuzzer() {
  ws.send(JSON.stringify({ type: 'disable_buzzer' }));
}

function resetSystem() {
  ws.send(JSON.stringify({ type: 'reset_buzzer' }));
}

connect();
```

---

## Performance

- Designed for 1M+ concurrent connections
- Uses uvloop for enhanced performance (Python 3.11)
- Message size optimized with orjson serialization
- No compression (for speed)
- Built-in ping interval: 20 seconds (server-side)
- Built-in ping timeout: 10 seconds (server-side)

---

## Deployment

**Backend**: Deployed on Render
- URL: `wss://buzzer-hwwh.onrender.com`
- Runtime: Python 3.11
- Framework: websockets + asyncio

**Frontend**: Deploy on Vercel or any static host
- Client: `/` or `/index.html`
- Admin: `/admin` or `/admin.html`

---

## Message Summary

### Client → Server
- `register_client` - Register as a participant
- `register_admin` - Register as an admin
- `buzz` - Press the buzzer
- `enable_buzzer` - Enable buzzer (admin only)
- `disable_buzzer` - Disable buzzer (admin only)
- `reset_buzzer` - Reset system (admin only)

### Server → Client
- `current_state` - The ONLY response message, sent on every state change

---

## Changelog

### v2.0.0 (Current)
- Simplified API with single response message type
- Renamed message types for clarity
- Removed separate admin_state and buzz_update messages
- All state changes now broadcast current_state to everyone

### v1.0.0
- Initial release
- Real-time buzzer system
- Admin controls
- Millisecond-accurate timing
