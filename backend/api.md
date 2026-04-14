# CHRONO-BUZZ API Documentation

**Version:** 2.0.0  
**Protocol:** WebSocket (RFC 6455)  
**Default Port:** 8765

---

## Table of Contents

1. [Overview](#overview)
2. [Connection](#connection)
3. [Message Format](#message-format)
4. [Client Messages (Client → Server)](#client-messages-client--server)
5. [Server Messages (Server → Client)](#server-messages-server--client)
6. [Participant Flow](#participant-flow)
7. [Admin Flow](#admin-flow)
8. [Latency-Fair Ranking System](#latency-fair-ranking-system)
9. [Anti-Cheat Validation](#anti-cheat-validation)
10. [Error Handling](#error-handling)
11. [State Machine](#state-machine)
12. [Environment Variables](#environment-variables)

---

## Overview

CHRONO-BUZZ is a latency-fair buzzer system designed for quiz competitions. Unlike traditional buzzer systems that rank participants by server arrival time (unfairly advantaging fast connections), CHRONO-BUZZ measures **pure human reaction time**.

### Key Concepts

| Concept | Description |
|---------|-------------|
| `enable_timestamp` | Server's Unix timestamp when buzzer was enabled |
| `challenge` | Unique 64-character hex token per client per round (anti-replay) |
| `reaction_time_ms` | Calculated as `(buzzed_at - enabled_at) * 1000` |
| `rank` | Position in results, sorted by `reaction_time_ms` (1 = fastest) |

---

## Connection

### WebSocket Endpoint

```
ws://{host}:{port}
```

Default: `ws://localhost:8765`

### Health Check (HTTP)

```
GET http://{host}:{port}/health  → 200 OK
GET http://{host}:{port}/ready   → 200 READY
GET http://{host}:{port}/live    → 200 LIVE
```

Health checks are served on the same port as WebSocket.

---

## Message Format

All messages are JSON objects with a `type` field.

```typescript
interface BaseMessage {
  type: string;
}
```

---

## Client Messages (Client → Server)

### 1. `register_client`

Register as a participant. **Must be sent before any other message.**

```json
{
  "type": "register_client",
  "client_id": "unique-client-id-123",
  "team_name": "Team Alpha"
}
```

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `client_id` | string | Yes | 1-64 characters, unique per participant |
| `team_name` | string | Yes | 1-100 characters (HTML stripped) |

**Response:** Server sends `state_update`

---

### 2. `admin_login`

Authenticate as admin.

```json
{
  "type": "admin_login",
  "username": "admin",
  "password": "secure-password"
}
```

| Field | Type | Required |
|-------|------|----------|
| `username` | string | Yes |
| `password` | string | Yes |

**Response:** `login_success` or `login_failed`

**Rate Limiting:** 5 attempts per minute per IP. Exceeding returns `retry_after` in seconds.

---

### 3. `register_admin`

Register WebSocket as admin after authentication.

```json
{
  "type": "register_admin",
  "token": "eyJhbGciOiJIUzI1NiIs..."
}
```

| Field | Type | Required |
|-------|------|----------|
| `token` | string | Yes (JWT from `login_success`) |

**Response:** `state_update` or `auth_failed`

---

### 4. `buzz`

Submit a buzz. **Only valid when buzzer status is `enabled`.**

```json
{
  "type": "buzz",
  "challenge": "a1b2c3d4...64-char-hex-string",
  "enabled_at": 1704067200.123,
  "buzzed_at": 1704067200.456
}
```

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `challenge` | string | Yes | 64-character hex token from `state_update` |
| `enabled_at` | float | Yes | Echo back `enable_timestamp` from server |
| `buzzed_at` | float | Yes | Client's timestamp when button was pressed |

**Response:** `buzz_accepted` or `buzz_rejected`, then `state_update` to all

**Important:** The client MUST use the server's `enable_timestamp` for `enabled_at`, NOT the client's local time when the message was received.

---

### 5. Admin Commands

All admin commands require a valid JWT token.

#### `enable_buzzer`
```json
{
  "type": "enable_buzzer",
  "token": "jwt-token"
}
```

#### `disable_buzzer`
```json
{
  "type": "disable_buzzer",
  "token": "jwt-token"
}
```

#### `lock_buzzer`
```json
{
  "type": "lock_buzzer",
  "token": "jwt-token"
}
```

#### `reset_buzzer`
```json
{
  "type": "reset_buzzer",
  "token": "jwt-token"
}
```
Resets for next round (clears results, increments round number).

#### `full_reset`
```json
{
  "type": "full_reset",
  "token": "jwt-token"
}
```
Complete reset (clears everything, resets round to 0).

---

### 6. `ping`

Client keepalive (optional, server has built-in ping).

```json
{
  "type": "ping"
}
```

**Response:** `{"type": "pong"}`

---

## Server Messages (Server → Client)

### 1. `state_update`

Broadcast to all clients when state changes.

```json
{
  "type": "state_update",
  "status": "enabled",
  "enable_timestamp": 1704067200.123,
  "buzz_results": [
    {
      "client_id": "user-1",
      "team_name": "Team Alpha",
      "reaction_time_ms": 234.56,
      "rank": 1
    },
    {
      "client_id": "user-2",
      "team_name": "Team Beta",
      "reaction_time_ms": 287.12,
      "rank": 2
    }
  ],
  "connected_clients": 5,
  "clients_list": [
    {
      "client_id": "user-1",
      "team_name": "Team Alpha",
      "connected_at": 1704067100.0,
      "has_buzzed": true
    }
  ],
  "round_number": 1,
  "challenge": "a1b2c3d4...64-char-hex-string"
}
```

| Field | Type | Description |
|-------|------|-------------|
| `status` | string | `"disabled"`, `"enabled"`, or `"locked"` |
| `enable_timestamp` | float \| null | Server timestamp when enabled (null if disabled) |
| `buzz_results` | array | Sorted by reaction time (fastest first) |
| `connected_clients` | int | Number of connected participants |
| `clients_list` | array | List of all connected participants |
| `round_number` | int | Current round (starts at 0) |
| `challenge` | string \| undefined | **Only for participants when status=enabled** |

**Note:** Admins do NOT receive the `challenge` field. Each participant receives their own unique challenge.

---

### 2. `login_success`

```json
{
  "type": "login_success",
  "token": "eyJhbGciOiJIUzI1NiIs..."
}
```

JWT token expires in 24 hours by default.

---

### 3. `login_failed`

```json
{
  "type": "login_failed",
  "message": "Invalid credentials",
  "retry_after": 30
}
```

`retry_after` is only present when rate limited.

---

### 4. `auth_failed`

```json
{
  "type": "auth_failed",
  "message": "Token has expired"
}
```

---

### 5. `buzz_accepted`

Sent to the client whose buzz was accepted.

```json
{
  "type": "buzz_accepted",
  "reaction_time_ms": 234.56,
  "current_rank": 1
}
```

---

### 6. `buzz_rejected`

Sent when a buzz is rejected.

```json
{
  "type": "buzz_rejected",
  "reason": "Already buzzed this round"
}
```

Possible reasons:
- `"Buzzer is not enabled"`
- `"Client not registered"`
- `"Already buzzed this round"`
- `"Too many buzz attempts"`
- `"Invalid challenge token (possible replay attack)"`
- `"Impossible enabled_at timestamp (before server enabled)"`
- `"Implausible network delay (X.Xs)"`
- `"buzzed_at before enabled_at (time manipulation)"`
- `"Superhuman reaction time (Xms < 80ms minimum)"`
- `"Reaction time too long (Xms > 30000ms maximum)"`

---

### 7. `error`

Generic error response.

```json
{
  "type": "error",
  "code": "UNKNOWN_MESSAGE_TYPE",
  "message": "Unknown message type: foo"
}
```

Error codes:
- `UNKNOWN_MESSAGE_TYPE`
- `INVALID_JSON`
- `VALIDATION_ERROR`
- `INVALID_REGISTRATION`

---

## Participant Flow

```
┌─────────────────────────────────────────────────────────────────┐
│                      PARTICIPANT CLIENT                          │
└─────────────────────────────────────────────────────────────────┘

1. Connect WebSocket
   ws://host:8765
   
2. Register
   → { "type": "register_client", "client_id": "...", "team_name": "..." }
   ← state_update (status: "disabled")

3. Wait for buzzer to be enabled
   ← state_update (status: "enabled", challenge: "abc123...", enable_timestamp: 123.456)
   
4. Store enable_timestamp (IMPORTANT: use server's timestamp, not local time)
   let enabledAt = data.enable_timestamp;
   let challenge = data.challenge;

5. User presses buzz button
   let buzzedAt = Date.now() / 1000;  // Current time in seconds
   
6. Send buzz
   → { "type": "buzz", "challenge": challenge, "enabled_at": enabledAt, "buzzed_at": buzzedAt }
   ← buzz_accepted OR buzz_rejected
   ← state_update (updated results)

7. Display rank from buzz_results array
```

### JavaScript Implementation Example

```javascript
let ws = new WebSocket('ws://localhost:8765');
let enabledAt = null;
let challenge = null;
let hasBuzzed = false;

ws.onopen = () => {
  ws.send(JSON.stringify({
    type: 'register_client',
    client_id: crypto.randomUUID(),
    team_name: 'My Team'
  }));
};

ws.onmessage = (event) => {
  const data = JSON.parse(event.data);
  
  if (data.type === 'state_update') {
    if (data.status === 'enabled' && data.challenge) {
      // Store for buzzing
      enabledAt = data.enable_timestamp;
      challenge = data.challenge;
      hasBuzzed = false;
      enableBuzzButton();
    } else if (data.status === 'disabled') {
      enabledAt = null;
      challenge = null;
      disableBuzzButton();
    }
    
    // Update UI with results
    updateResults(data.buzz_results);
  }
  
  if (data.type === 'buzz_accepted') {
    showSuccess(`Rank #${data.current_rank} - ${data.reaction_time_ms.toFixed(2)}ms`);
  }
  
  if (data.type === 'buzz_rejected') {
    showError(data.reason);
  }
};

function buzz() {
  if (!enabledAt || !challenge || hasBuzzed) return;
  
  hasBuzzed = true;
  const buzzedAt = Date.now() / 1000;
  
  ws.send(JSON.stringify({
    type: 'buzz',
    challenge: challenge,
    enabled_at: enabledAt,
    buzzed_at: buzzedAt
  }));
}
```

---

## Admin Flow

```
┌─────────────────────────────────────────────────────────────────┐
│                        ADMIN CLIENT                              │
└─────────────────────────────────────────────────────────────────┘

1. Connect WebSocket
   ws://host:8765

2. Login
   → { "type": "admin_login", "username": "admin", "password": "..." }
   ← login_success { token: "jwt..." }

3. Register as admin
   → { "type": "register_admin", "token": "jwt..." }
   ← state_update

4. Control buzzer
   → { "type": "enable_buzzer", "token": "jwt..." }
   ← state_update (to all clients)
   
   → { "type": "disable_buzzer", "token": "jwt..." }
   ← state_update (to all clients)
   
   → { "type": "reset_buzzer", "token": "jwt..." }
   ← state_update (to all clients)
```

---

## Latency-Fair Ranking System

### The Problem

Traditional buzzer systems rank by **server arrival time**:

```
Participant A (10ms latency):  Server enable → +10ms receive → +150ms react → +10ms arrive = 170ms total
Participant B (200ms latency): Server enable → +200ms receive → +150ms react → +200ms arrive = 550ms total
```

Participant A wins despite identical 150ms reaction times.

### The Solution

CHRONO-BUZZ ranks by **reaction time only**:

```
Participant A: enabled_at (server) → buzzed_at (client) = 150ms reaction
Participant B: enabled_at (server) → buzzed_at (client) = 150ms reaction
```

Both have equal 150ms reaction times. Network latency is eliminated.

### How It Works

1. Server records `enable_timestamp` when admin enables buzzer
2. Server sends `enable_timestamp` to all clients in `state_update`
3. Client stores this timestamp as `enabled_at`
4. When user presses button, client records current time as `buzzed_at`
5. Client sends both timestamps back with the buzz
6. Server calculates: `reaction_time_ms = (buzzed_at - enabled_at) * 1000`
7. Results are sorted by `reaction_time_ms`, not arrival order

---

## Anti-Cheat Validation

The server validates every buzz submission:

| Check | Validation | Rejection Reason |
|-------|------------|------------------|
| Challenge | Must match client's unique token | Invalid challenge token |
| enabled_at minimum | >= server_enable - 1s (clock skew) | Impossible enabled_at timestamp |
| enabled_at maximum | <= server_enable + 10s (max latency) | Implausible network delay |
| Time order | buzzed_at >= enabled_at | buzzed_at before enabled_at |
| Min reaction | >= 80ms | Superhuman reaction time |
| Max reaction | <= 30000ms (30 seconds) | Reaction time too long |
| Single buzz | One buzz per client per round | Already buzzed this round |
| Rate limit | Max 30 attempts/minute | Too many buzz attempts |

### Configurable Thresholds

| Variable | Default | Description |
|----------|---------|-------------|
| `MIN_REACTION_MS` | 80 | Minimum valid reaction (ms) |
| `MAX_LATENCY_SEC` | 10 | Maximum enabled_at delay (s) |
| `MAX_REACTION_MS` | 30000 | Maximum valid reaction (ms) |
| `CLOCK_SKEW_SEC` | 1 | Clock skew tolerance (s) |

---

## Error Handling

### Connection Errors

Handle WebSocket close events:

```javascript
ws.onclose = (event) => {
  if (event.code === 1006) {
    // Abnormal closure - attempt reconnect
    setTimeout(reconnect, 1000);
  }
};

ws.onerror = (error) => {
  console.error('WebSocket error:', error);
};
```

### Message Errors

Always wrap message handling in try-catch:

```javascript
ws.onmessage = (event) => {
  try {
    const data = JSON.parse(event.data);
    handleMessage(data);
  } catch (e) {
    console.error('Failed to parse message:', e);
  }
};
```

---

## State Machine

```
                    ┌──────────────────┐
                    │                  │
        ┌───────────►    DISABLED      ◄───────────┐
        │           │                  │           │
        │           └────────┬─────────┘           │
        │                    │                     │
        │           enable_buzzer                  │
        │                    │                     │
        │                    ▼                     │
        │           ┌──────────────────┐           │
        │           │                  │           │
   reset_buzzer     │     ENABLED      │      disable_buzzer
   full_reset       │                  │           │
        │           └────────┬─────────┘           │
        │                    │                     │
        │              lock_buzzer                 │
        │                    │                     │
        │                    ▼                     │
        │           ┌──────────────────┐           │
        │           │                  │           │
        └───────────┤     LOCKED       ├───────────┘
                    │                  │
                    └──────────────────┘
```

---

## Environment Variables

### Required (Production)

| Variable | Description |
|----------|-------------|
| `JWT_SECRET` | Secret for JWT signing (min 32 characters) |
| `ADMIN_USERNAME` | Admin login username |
| `ADMIN_PASSWORD` | Admin login password (min 8 characters) |

### Optional

| Variable | Default | Description |
|----------|---------|-------------|
| `BUZZER_HOST` | `0.0.0.0` | Bind address |
| `BUZZER_PORT` | `8765` | WebSocket port |
| `PORT` | `8765` | Platform-provided fallback port |
| `HEALTH_PORT` | `8080` | Reserved compatibility setting |
| `WS_MAX_MESSAGE_SIZE` | `2048` | Max WebSocket message size (bytes) |
| `WS_MAX_QUEUE_SIZE` | `64` | Max queued messages per connection |
| `WS_PING_INTERVAL` | `20` | Ping interval (seconds) |
| `WS_PING_TIMEOUT` | `10` | Ping timeout (seconds) |
| `MIN_REACTION_MS` | `80` | Minimum reaction time (ms) |
| `MAX_LATENCY_SEC` | `10` | Maximum network latency tolerance (s) |
| `MAX_REACTION_MS` | `30000` | Maximum reaction time (ms) |
| `CLOCK_SKEW_SEC` | `1` | Clock skew tolerance (s) |
| `JWT_EXPIRATION_HOURS` | `24` | JWT token validity period |
| `MAX_BUZZ_ATTEMPTS` | `30` | Buzz rate limit per minute |
| `MAX_LOGIN_ATTEMPTS` | `5` | Login rate limit per minute |
| `LOG_LEVEL` | `INFO` | Logging level |

---

## Quick Reference

### Message Types Summary

| Direction | Type | Purpose |
|-----------|------|---------|
| C→S | `register_client` | Register as participant |
| C→S | `admin_login` | Authenticate admin |
| C→S | `register_admin` | Register admin session |
| C→S | `buzz` | Submit buzz |
| C→S | `enable_buzzer` | Admin: enable buzzer |
| C→S | `disable_buzzer` | Admin: disable buzzer |
| C→S | `lock_buzzer` | Admin: lock buzzer |
| C→S | `reset_buzzer` | Admin: reset round |
| C→S | `full_reset` | Admin: full reset |
| C→S | `ping` | Keepalive |
| S→C | `state_update` | State broadcast |
| S→C | `login_success` | Auth success |
| S→C | `login_failed` | Auth failure |
| S→C | `auth_failed` | Token invalid |
| S→C | `buzz_accepted` | Buzz confirmed |
| S→C | `buzz_rejected` | Buzz denied |
| S→C | `error` | Error response |
| S→C | `pong` | Keepalive response |
