# backend-new API

Version: 1.0
Protocol: WebSocket (JSON)
Default endpoint: ws://localhost:8765

## 1. Overview

backend-new is an event-driven buzzer backend with:

1. Socket-bound participant identity.
2. Server-only internal client IDs.
3. No reconnect reclaim flow.
4. Delta-style broadcasts (no large full-state push on every change).
5. Admin commands protected by socket-bound expiring JWT admin sessions.
6. Built-in login and buzz rate limiting.

## 2. Connection And Health

WebSocket endpoint:

```
ws://{host}:{port}
```

HTTP health checks (same port):

```
GET /health -> 200 OK
GET /ready  -> 200 READY
GET /live   -> 200 LIVE
```

## 3. Roles

1. Participant socket: created by register_client.
2. Admin socket: created by successful admin_login on that socket.

A participant socket cannot be promoted to admin in the same connection.

## 4. Status Model

Global status:

1. disabled
2. enabled

Participant-local availability state:

1. unavailable (mid-cycle joiners during active enabled cycle)

`unavailable` is participant-scoped and does not change global status.

## 5. Client -> Server Messages

## 5.1 register_client

```json
{
  "type": "register_client",
  "timestamp": 1710000000.123
}
```

Rules:

1. timestamp must be a finite number.
2. Internal client ID is allocated server-side (client_1..client_n).
3. Client ID is never sent to participant.

## 5.2 set_name

```json
{
  "type": "set_name",
  "name": "Team Alpha"
}
```

Rules:

1. Identity is inferred from socket.
2. Name updates are accepted live (per character), with server-side 100 ms broadcast debounce.
3. Rejected while global status is enabled.
4. Rejected while participant is unavailable.
5. Empty/blank name resolves to Anonymous.

## 5.3 buzz

```json
{
  "type": "buzz",
  "challenge": "<per-client-token>",
  "client_received_at": 1710000000.123,
  "buzzed_at": 1710000000.456
}
```

Rules:

1. One accepted buzz per socket per enable cycle.
2. Challenge must match current per-socket challenge.
3. client_received_at and buzzed_at must be finite numbers.
4. client_received_at must not be before server enable timestamp beyond CLOCK_SKEW_SEC.
5. client_received_at must not be after server enable timestamp beyond MAX_LATENCY_SEC.
6. buzzed_at must be >= client_received_at.
7. Reaction time must be >= MIN_REACTION_MS.
8. Reaction time must be <= MAX_REACTION_MS.
9. Buzz attempts are rate-limited per participant.

Reaction time formula:

```
reaction_time_ms = (buzzed_at - client_received_at) * 1000
```

## 5.4 admin_login

```json
{
  "type": "admin_login",
  "username": "admin",
  "password": "secret"
}
```

Rules:

1. On success, this websocket becomes admin-connected.
2. Server returns admin_login_success with a JWT.
3. Token is bound to this websocket.
4. Token expires immediately when this websocket closes.
5. Token also expires after ADMIN_SESSION_TTL_SEC.
6. Login attempts are rate-limited per IP.

## 5.5 enable_buzzer

```json
{
  "type": "enable_buzzer",
  "token": "<admin-token>"
}
```

## 5.6 disable_buzzer

```json
{
  "type": "disable_buzzer",
  "token": "<admin-token>"
}
```

## 5.7 reset_timeline

```json
{
  "type": "reset_timeline",
  "token": "<admin-token>"
}
```

All admin control commands require valid token on same admin websocket.

## 5.8 ping

```json
{
  "type": "ping"
}
```

Response: pong

## 6. Server -> Participant Messages

## 6.1 registration_bootstrap

```json
{
  "type": "registration_bootstrap",
  "status": "disabled|enabled|unavailable",
  "connected_clients_count": 3,
  "clients": [
    { "team_name": "Team A", "is_you": true },
    { "team_name": "Anonymous", "is_you": false }
  ],
  "timeline": [
    { "team_name": "Team A", "reaction_time_ms": 212.4, "rank": 1, "is_you": true }
  ]
}
```

Notes:

1. Mid-cycle joiners get status unavailable.
2. Mid-cycle joiners also get buzzer_unavailable signal.

## 6.2 connected_clients_update

```json
{
  "type": "connected_clients_update",
  "connected_clients_count": 3,
  "clients": [
    { "team_name": "Team A", "is_you": true },
    { "team_name": "Anonymous", "is_you": false },
    { "team_name": "Team B", "is_you": false }
  ]
}
```

Payload is intentionally minimal.

## 6.3 buzz_timeline_update

```json
{
  "type": "buzz_timeline_update",
  "timeline": [
    { "team_name": "Team A", "reaction_time_ms": 212.4, "rank": 1, "is_you": true },
    { "team_name": "Team B", "reaction_time_ms": 230.1, "rank": 2, "is_you": false }
  ]
}
```

Timeline entries expose team_name, reaction_time_ms, rank, is_you.

## 6.4 buzzer_enabled

```json
{
  "type": "buzzer_enabled",
  "enable_timestamp": 1710000000.123,
  "challenge": "<per-client-token>"
}
```

Notes:

1. Only eligible named participants receive this.
2. Anonymous participants do not receive buzzer_enabled.

## 6.5 buzzer_disabled

```json
{
  "type": "buzzer_disabled"
}
```

## 6.6 buzzer_unavailable

```json
{
  "type": "buzzer_unavailable",
  "reason": "joined_mid_cycle"
}
```

## 6.7 buzz_accepted

```json
{
  "type": "buzz_accepted"
}
```

## 6.8 buzz_rejected

```json
{
  "type": "buzz_rejected",
  "code": "ALREADY_BUZZED",
  "reason": "Already buzzed this enable cycle"
}
```

## 6.9 error

```json
{
  "type": "error",
  "code": "INVALID_MESSAGE_FORMAT",
  "message": "Message payload must be a JSON object"
}
```

## 6.10 pong

```json
{
  "type": "pong"
}
```

## 7. Server -> Admin Messages

## 7.1 admin_login_success

```json
{
  "type": "admin_login_success",
  "token": "<admin-token>"
}
```

## 7.2 admin_login_failed

```json
{
  "type": "admin_login_failed",
  "message": "Invalid credentials",
  "retry_after": 12
}
```

Admin sockets also receive:

1. connected_clients_update
2. buzz_timeline_update
3. buzzer_enabled (without challenge)
4. buzzer_disabled
5. error

## 8. Broadcast Triggers

Connected-clients broadcast only when connected list changes:

1. registration
2. disconnect
3. debounced set_name update

Timeline broadcast only when timeline changes:

1. accepted buzz
2. reset_timeline

Status broadcast only on status changes:

1. enable -> buzzer_enabled
2. disable -> buzzer_disabled
3. mid-cycle join (targeted) -> buzzer_unavailable

## 9. Reject/Error Codes

buzz_rejected.code:

1. NOT_ENABLED
2. UNAVAILABLE
3. ANONYMOUS_NOT_ALLOWED
4. ALREADY_BUZZED
5. INVALID_CHALLENGE
6. INVALID_TIMESTAMP
7. TIMESTAMP_BEFORE_ENABLE
8. TIMESTAMP_TOO_LATE
9. TIMESTAMP_ORDER_INVALID
10. REACTION_TIME_TOO_FAST
11. REACTION_TIME_TOO_LONG
12. RATE_LIMITED

error.code:

1. INVALID_JSON
2. INVALID_MESSAGE_FORMAT
3. VALIDATION_ERROR
4. UNKNOWN_MESSAGE_TYPE
5. AUTH_FAILED
6. TOKEN_REQUIRED
7. TOKEN_INVALID_OR_EXPIRED
8. NAME_CHANGE_NOT_ALLOWED
9. REGISTER_REQUIRED

## 10. Environment Variables

Required:

1. ADMIN_USERNAME
2. ADMIN_PASSWORD
3. JWT_SECRET

Optional:

1. BUZZER_NEW_HOST (default 0.0.0.0)
2. BUZZER_NEW_PORT (default 8765)
3. BUZZER_HOST (host fallback)
4. BUZZER_PORT (port fallback)
5. PORT (platform port fallback)
6. WS_MAX_MESSAGE_SIZE (default 2048)
7. WS_MAX_QUEUE_SIZE (default 64)
8. WS_PING_INTERVAL (default 20)
9. WS_PING_TIMEOUT (default 10)
10. ANONYMOUS_NAME (default Anonymous)
11. TEAM_NAME_MAX_LEN (default 100)
12. NAME_DEBOUNCE_MS (default 100)
13. CLOCK_SKEW_SEC (default 1.0)
14. MAX_LATENCY_SEC (default 10.0)
15. MIN_REACTION_MS (default 80.0)
16. MAX_REACTION_MS (default 30000.0)
17. CHALLENGE_BYTES (default 32)
18. ADMIN_TOKEN_BYTES (default 32, used for JWT session ID entropy)
19. ADMIN_SESSION_TTL_SEC (default 86400)
20. MAX_LOGIN_ATTEMPTS (default 5)
21. MAX_BUZZ_ATTEMPTS (default 30)
22. LOG_LEVEL (default INFO)

## 11. Notes

1. No reconnect-token flow is implemented.
2. Refresh creates a new websocket identity.
3. Internal client IDs are server-only and never exposed to participant clients.
4. Timeline is not cleared by disable; it is cleared only by reset_timeline.
