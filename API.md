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

### 1. Admin Login

Authenticate as an admin to receive a JWT token.

**Payload:**
```json
{
  "type": "admin_login",
  "username": "admin",
  "password": "your-password"
}
```

**Fields:**
- `type` (string, required): Must be `"admin_login"`
- `username` (string, required): Admin username (from .env)
- `password` (string, required): Admin password (from .env)

**Response (Success):**
```json
{
  "type": "login_success",
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

**Response (Failure):**
```json
{
  "type": "login_failed",
  "message": "Invalid credentials"
}
```

**Token Expiration:** 24 hours

---

### 2. Register Client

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

### 2. Register Client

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

### 3. Register Admin

Register as an admin to control the buzzer system (requires JWT token).

**Payload:**
```json
{
  "type": "register_admin",
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

**Fields:**
- `type` (string, required): Must be `"register_admin"`
- `token` (string, required): JWT token received from `admin_login`

**Response (Success):**
- Server sends `current_state` message

**Response (Failure):**
```json
{
  "type": "auth_failed",
  "message": "Invalid or expired token"
}
```

---

### 4. Buzz

Press the buzzer (only works when buzzer is enabled).

**Payload:**
```json
{
  "type": "buzz",
  "challenge": "a1b2c3d4e5f6...",
  "enabled_at": 1234567890.123,
  "buzzed_at": 1234567890.456
}
```

**Fields:**
- `type` (string, required): Must be `"buzz"`
- `challenge` (string, required): Unique challenge token received from server when buzzer was enabled
- `enabled_at` (number, required): Server's `enable_timestamp` value (received in `current_state` message)
- `buzzed_at` (number, required): Unix timestamp in seconds (use `Date.now() / 1000`) when buzz button was pressed

**Important:** Use the server's `enable_timestamp` from the `current_state` message as `enabled_at`, NOT the time when you received the message. This ensures fair play for all clients regardless of when they connect.

**Requirements:**
- Buzzer must be enabled
- Client must be registered
- Client can only buzz once per round
- Challenge must match the unique token sent to this specific client
- `enabled_at` cannot be earlier than server enable time (1 second tolerance for clock skew)
- `buzzed_at` cannot be earlier than `enabled_at`
- Reaction time (`buzzed_at - enabled_at`) must be ≥80ms (human minimum)

**Anti-Cheat Validation:**
- Each client receives a unique 64-character challenge token
- Challenge is regenerated every time buzzer is enabled
- Server validates challenge matches the one sent to that specific client
- Server validates timestamps are realistic and sequential
- Invalid buzzes are silently rejected and logged server-side

**Response:**
- All clients and admins receive `current_state` message with updated results

---

### 5. Enable Buzzer (Admin Only)

Enable the buzzer to allow clients to press (requires JWT token).

**Payload:**
```json
{
  "type": "enable_buzzer",
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

**Fields:**
- `type` (string, required): Must be `"enable_buzzer"`
- `token` (string, required): JWT token for authentication

**Requirements:**
- Must be sent from an authenticated admin connection
- Token must be valid and not expired

**Response:**
- All clients and admins receive `current_state` message with `enabled: true`

---

### 6. Disable Buzzer (Admin Only)

Disable the buzzer to prevent clients from pressing (requires JWT token).

**Payload:**
```json
{
  "type": "disable_buzzer",
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

**Fields:**
- `type` (string, required): Must be `"disable_buzzer"`
- `token` (string, required): JWT token for authentication

**Requirements:**
- Must be sent from an authenticated admin connection
- Token must be valid and not expired

**Response:**
- All clients and admins receive `current_state` message with `enabled: false`

---

### 7. Reset Buzzer (Admin Only)

Reset the buzzer system - clears all buzzes and disables buzzer (requires JWT token).

**Payload:**
```json
{
  "type": "reset_buzzer",
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

**Fields:**
- `type` (string, required): Must be `"reset_buzzer"`
- `token` (string, required): JWT token for authentication

**Requirements:**
- Must be sent from an authenticated admin connection
- Token must be valid and not expired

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
      "delay_ms": 150.25
    },
    {
      "client_id": "user_def456",
      "team_name": "Team Beta",
      "timestamp": 1735689600.456,
      "delay_ms": 200.50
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
  ],
  "challenge": "a1b2c3d4e5f6789...",
  "enable_timestamp": 1735689600.000
}
```

**Fields:**
- `type` (string): Always `"current_state"`
- `enabled` (boolean): Whether the buzzer is currently enabled
- `buzz_results` (array of objects): List of all buzzes sorted by reaction time (fastest first)
  - `client_id` (string): Unique identifier of the client who buzzed
  - `team_name` (string): Display name of the team
  - `timestamp` (number): Unix timestamp when the buzz was received by server
  - `delay_ms` (number): Raw reaction time in milliseconds (time from enable to buzz)
- `connected_clients` (number): Total number of connected clients
- `clients_list` (array of objects): List of all connected clients
  - `client_id` (string): Unique identifier
  - `team_name` (string): Display name
  - `connected_at` (number): Unix timestamp when client connected
- `challenge` (string, optional): Unique 64-character challenge token (only sent to clients when buzzer is enabled)
- `enable_timestamp` (number, optional): Server timestamp when buzzer was enabled (only sent to clients when buzzer is enabled)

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
  challenge?: string;  // Only present for clients when enabled
  enable_timestamp?: number;  // Only present for clients when enabled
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
// Store challenge and timestamp when buzzer is enabled
let currentChallenge = null;
let enabledAt = null;

ws.onmessage = async (event) => {
  const data = JSON.parse(event.data);
  
  if (data.type === 'current_state') {
    if (data.enabled && data.challenge) {
      // Store challenge and timestamp (Unix timestamp)
      currentChallenge = data.challenge;
      enabledAt = Date.now() / 1000; // Unix timestamp in seconds
    }
  }
};

// Send buzz with challenge and timestamps
function buzz() {
  const buzzedAt = Date.now() / 1000; // Unix timestamp in seconds
  
  ws.send(JSON.stringify({ 
    type: 'buzz',
    challenge: currentChallenge,
    enabled_at: enabledAt,
    buzzed_at: buzzedAt
  }));
}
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

- **Fair Play**: Ranking is based on client reaction time (network-independent)
- Each buzz shows the raw reaction time in milliseconds
- Results are sorted by reaction time (fastest first)
- Timing is accurate to sub-millisecond precision
- Each client can only buzz once per round
- Slow networks don't affect ranking (only reaction time matters)

**How it works:**
1. Admin enables buzzer → server records `enable_timestamp`
2. Server broadcasts to all clients with `enable_timestamp` and unique `challenge`
3. Client receives message and stores server's `enable_timestamp` (not client receive time!)
4. Client presses buzz and logs `buzzed_at` timestamp
5. Client sends: `challenge`, `enabled_at` (server's timestamp), `buzzed_at` (client's timestamp)
6. Server calculates reaction time: `(buzzed_at - enabled_at) * 1000` ms
7. Server ranks by reaction time (fastest reaction wins)
8. Timeline displays raw reaction time for each team

**Why use server's enable_timestamp:**
- Ensures all clients use the same reference point
- Prevents late-joining clients from having unfair advantage
- Client A1 connects at T=0, buzzes at T=2s → 2000ms reaction
- Client A2 connects at T=2s, buzzes at T=2.1s → 2100ms reaction (not 100ms!)
- Both use server's T=0 as reference, so A1 wins fairly

**Example:**
- Team A: 500ms network delay, 150ms reaction → Shows "150.00ms"
- Team B: 50ms network delay, 200ms reaction → Shows "200.00ms"
- Team C: 100ms network delay, 175ms reaction → Shows "175.00ms"
- Leaderboard: Team A (150ms), Team C (175ms), Team B (200ms)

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
- Admin access requires JWT authentication
- JWT tokens expire after 24 hours
- Admin credentials stored in .env file
- Client IDs should be randomly generated

### Admin Authentication

The admin dashboard requires login with username and password:

1. **Login Flow:**
   - Admin enters credentials on login page
   - Client sends `admin_login` message
   - Server validates credentials against .env
   - Server returns JWT token (24-hour expiration)
   - Client stores token and uses for all admin operations

2. **Token Usage:**
   - Token required for `register_admin`
   - Token required for all admin controls (enable/disable/reset)
   - Token validated on every admin operation
   - Expired tokens are rejected with `auth_failed` message

3. **Environment Variables:**
   ```
   ADMIN_USERNAME=admin
   ADMIN_PASSWORD=your-secure-password
   JWT_SECRET=your-secret-key-change-in-production
   ```

### Anti-Cheat System

The system implements a multi-layer anti-cheat mechanism:

1. **Per-Client Challenge Tokens**
   - Each client receives a unique 64-character challenge token when buzzer is enabled
   - Challenge is regenerated every time buzzer is enabled
   - Client must send back their specific challenge to buzz
   - Server validates challenge matches the one sent to that client

2. **Timestamp Validation**
   - Client sends `enabled_at` (when they received enable message)
   - Client sends `buzzed_at` (when they pressed the button)
   - Server validates `enabled_at` is not earlier than server enable time (100ms tolerance)
   - Server validates `buzzed_at` is not earlier than `enabled_at`

3. **Reaction Time Validation**
   - Server calculates reaction time: `buzzed_at - enabled_at`
   - Minimum reaction time: 80ms (human physiological limit)
   - Buzzes with superhuman reaction times are rejected

4. **Cheat Detection Logging**
   - Invalid challenges are logged server-side with team name
   - Impossible timestamps are logged
   - Superhuman reaction times are logged
   - Cheaters are silently rejected (no error message to avoid revealing detection)

**What This Prevents:**
- Sending buzz without receiving enable message (no valid challenge)
- Replaying old challenges (challenges reset every round)
- Using another client's challenge (per-client validation)
- Faking timestamps (server-side validation)
- Superhuman reaction times (<80ms)
- Network latency affecting fairness (ranking by reaction time, not arrival time)

**What This Doesn't Prevent:**
- Determined hackers with custom clients (but requires 4-8 hours of effort)
- Bots that intercept WebSocket messages in real-time
- Perfect security is impossible in client-side systems

**Trade-off:**
- Ranking by client reaction time is fair to all networks
- But client controls timing (slightly more vulnerable to sophisticated cheats)
- Mitigated by challenge validation + 80ms minimum + timestamp validation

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
- `admin_login` - Authenticate as admin (get JWT token)
- `register_client` - Register as a participant
- `register_admin` - Register as an admin (requires JWT token)
- `buzz` - Press the buzzer
- `enable_buzzer` - Enable buzzer (admin only, requires JWT token)
- `disable_buzzer` - Disable buzzer (admin only, requires JWT token)
- `reset_buzzer` - Reset system (admin only, requires JWT token)

### Server → Client
- `login_success` - Admin login successful (includes JWT token)
- `login_failed` - Admin login failed
- `auth_failed` - JWT token invalid or expired
- `current_state` - The main response message, sent on every state change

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
