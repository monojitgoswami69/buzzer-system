# Backend-New Specification

## 1. Scope

This document defines the backend-new behavior for participant identity, connection lifecycle, naming, buzzer control, buzz validation, client-visible payloads, and event-driven broadcast optimization.

The goal is to keep the protocol simple, avoid exposing internal client identifiers, and enforce the agreed constraints exactly.

## 2. Core Principles

1. The server distinguishes participants by active WebSocket connection.
2. Internal client IDs exist only on the server.
3. No reconnect reclaim logic exists.
4. Client-visible state is minimal.
5. Anonymous participants are visible in connected names but cannot buzz.
6. Broadcasts are change-driven (delta/event style), not large full-state pushes.
7. No fixed participant capacity cap is imposed by protocol.

## 3. Connection And Identity Behavior

### 3.1 Connection Identity

1. Each WebSocket connection is treated as a distinct participant session.
2. Page refresh creates a new WebSocket connection and therefore a new participant identity.
3. Old client identity is not reclaimable.

### 3.2 Internal Client IDs

1. On registration, server allocates sequential internal IDs:
  - `client_1`, `client_2`, ..., `client_n`
2. No upper bound is defined by protocol for `client_n`.
3. IDs are server-internal and are never sent to participants.
4. IDs are not reused.

### 3.3 Capacity

1. No fixed capacity cap is enforced by protocol.
2. Registration continues without a predefined limit.
3. Practical limits are only system/runtime resource limits.

## 4. Registration, Naming, And Admin Auth

### 4.1 register_client

Participant request payload:

```json
{
  "type": "register_client",
  "timestamp": 1710000000.123
}
```

Rules:

1. `timestamp` is the only registration field sent by participant.
2. Server allocates internal client ID and binds it to socket.
3. Server returns initial participant bootstrap view.
4. Bootstrap response may include current names list and current timeline snapshot.
5. If global state is currently enabled, bootstrap status for the new participant is `unavailable` for that active enable cycle.
6. While in `unavailable`, participant cannot buzz and cannot change name.

### 4.2 set_name

Participant request payload:

```json
{
  "type": "set_name",
  "name": "Team Alpha"
}
```

Rules:

1. Server infers participant identity from socket.
2. Name updates are live per-character updates.
3. Server applies 100 ms debounce for propagated updates.
4. Name change is rejected while buzzer is enabled.
5. Name change is rejected while participant is in `unavailable`.
6. If name is missing or empty, display name is `Anonymous`.

### 4.3 admin_login

Admin request payload:

```json
{
  "type": "admin_login",
  "username": "admin",
  "password": "secret"
}
```

Rules:

1. Successful `admin_login` establishes the current WebSocket as an admin connection.
2. Server returns an auth token to the admin client on successful login.
3. Failed login returns an auth failure response and does not establish admin privileges.
4. All subsequent admin control commands must include this token.
5. Missing or invalid token causes command rejection.
6. Token is bound to the admin WebSocket session.
7. Token expires immediately when that admin WebSocket closes.

## 5. Buzzer State Model

### 5.1 States

Only two global backend states exist:

1. `disabled`
2. `enabled`

No round number logic exists.

Participant-local availability state:

1. `unavailable` may be returned to a participant that joined mid-enabled cycle.
2. `unavailable` is participant-scoped, not a global backend state.

### 5.2 Enable Behavior

1. Admin enable command requires a valid token and switches global state to `enabled`.
2. Fresh per-client challenge token is generated for each eligible connected participant.
3. Eligible participant means participant name is not `Anonymous`.
4. Anonymous participants do not receive enabled signal/challenge.
5. Anonymous participants cannot buzz.
6. Enable broadcast must be minimal (status signal), not a large full-state payload.

### 5.3 Disable Behavior

1. Admin disable command requires a valid token and switches state to `disabled`.
2. Disable prevents new buzzes.
3. Disable does not clear existing timeline.
4. Disable broadcast must be minimal (status signal), not a large full-state payload.

### 5.4 Timeline Reset Behavior

1. Timeline is cleared only by explicit reset-timeline action with a valid admin token.
2. Reset is independent from disable.

## 6. Join While Enabled

If a participant registers while global state is enabled:

1. Participant receives `buzzer_unavailable` (local participant-unavailable state) for that active enable cycle.
2. Participant still appears in connected participant names list.
3. Participant cannot buzz while unavailable.
4. Participant cannot change name while unavailable.

## 7. Buzz Submission Behavior

Participant buzz request payload:

```json
{
  "type": "buzz",
  "challenge": "<token>",
  "client_received_at": 1710000000.123,
  "buzzed_at": 1710000000.456
}
```

Rules:

1. No client ID is sent in buzz payload.
2. Server infers actor from socket.
3. Only one accepted buzz per socket per enable cycle.
4. Buzz accepted only when participant is eligible and enabled for that cycle.
5. Challenge must match server-issued challenge for that socket and active enable cycle.
6. Keep essential timestamp integrity checks, including:
   - `client_received_at` must be a finite numeric value.
   - `buzzed_at` must be a finite numeric value.
   - `client_received_at` must not be before server enable time beyond configured tolerance.
   - `buzzed_at` must be greater than or equal to `client_received_at`.
7. Server computes reaction time as `(buzzed_at - client_received_at) * 1000`.
8. Server assigns rank from the sorted timeline (lowest reaction time first).
9. On accepted buzz, timeline state is updated, which triggers timeline broadcast automatically.
10. Do not apply superhuman minimum reaction-time rejection.
11. Do not apply upper-bound reaction-time rejection.

Response contract:

1. `buzz_accepted` on success.
2. `buzz_rejected` on failure, with standardized code and reason.

## 8. Client-Visible State Payload Constraints

### 8.1 Connected Clients Data

For participant-facing state updates, connected clients section must include only:

1. `connected_clients_count`
2. `clients` (array of `{ team_name, is_you }`)

No client IDs, timestamps, socket metadata, or other participant details are exposed.

### 8.2 Timeline Data

Participant-facing buzz timeline entries include only:

1. `team_name`
2. `reaction_time_ms`
3. `rank`
4. `is_you`

No additional buzz metadata is exposed to participants.

## 9. Broadcast Optimization Model

The backend uses targeted signals and only emits a category when that category changes.

### 9.1 Connected Clients Updates

Connected clients payload contains only:

1. `connected_clients_count`
2. `clients` (`{ team_name, is_you }[]`)

Broadcast this payload only when connected-clients state changes, including:

1. New registration
2. Disconnect
3. Debounced `set_name` update (100 ms debounce)

### 9.2 Buzz Timeline Updates

Buzz timeline payload entries contain only:

1. `team_name`
2. `reaction_time_ms`
3. `rank`
4. `is_you`

Broadcast timeline updates only when timeline changes, including:

1. New accepted buzz
2. Explicit timeline reset

### 9.3 Buzzer Status Updates

For enable and disable actions, use status-only signals:

1. `buzzer_enabled`
2. `buzzer_disabled`
3. `buzzer_unavailable` (targeted to specific mid-cycle joiners)

Do not include large state blobs in these status signals.

## 10. Message Summary

### 10.1 Participant -> Server

1. `register_client` with `timestamp`
2. `set_name` with `name`
3. `buzz` with `challenge`, `client_received_at`, `buzzed_at`

### 10.2 Server -> Participant

1. `registration_bootstrap`
2. `connected_clients_update`
3. `buzz_timeline_update`
4. `buzzer_enabled`
5. `buzzer_disabled`
6. `buzzer_unavailable`
7. `buzz_accepted`
8. `buzz_rejected` (with code + reason)
9. `error` (for protocol-level issues)

### 10.3 Admin -> Server

1. `admin_login` with `username`, `password`
2. `enable_buzzer` with `token`
3. `disable_buzzer` with `token`
4. `reset_timeline` with `token`

### 10.4 Server -> Admin

1. `admin_login_success` with `token`
2. `admin_login_failed`
3. `connected_clients_update`
4. `buzz_timeline_update`
5. `buzzer_enabled`
6. `buzzer_disabled`
7. `error` (including token/auth failures)

### 10.5 Standardized Server Payload Schemas

`registration_bootstrap`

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

`connected_clients_update`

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

`buzz_timeline_update`

```json
{
  "type": "buzz_timeline_update",
  "timeline": [
    { "team_name": "Team A", "reaction_time_ms": 212.4, "rank": 1, "is_you": true },
    { "team_name": "Team B", "reaction_time_ms": 230.1, "rank": 2, "is_you": false }
  ]
}
```

`buzzer_enabled`

```json
{
  "type": "buzzer_enabled",
  "enable_timestamp": 1710000000.123,
  "challenge": "<per-client-token>"
}
```

`buzzer_disabled`

```json
{
  "type": "buzzer_disabled"
}
```

`buzzer_unavailable`

```json
{
  "type": "buzzer_unavailable",
  "reason": "joined_mid_cycle"
}
```

`buzz_accepted`

```json
{
  "type": "buzz_accepted"
}
```

`buzz_rejected`

```json
{
  "type": "buzz_rejected",
  "code": "ALREADY_BUZZED",
  "reason": "Already buzzed this enable cycle"
}
```

`error`

```json
{
  "type": "error",
  "code": "INVALID_MESSAGE_FORMAT",
  "message": "Message payload must be a JSON object"
}
```

### 10.6 Standardized Rejection/Error Codes

`buzz_rejected.code`

1. `NOT_ENABLED`
2. `UNAVAILABLE`
3. `ANONYMOUS_NOT_ALLOWED`
4. `ALREADY_BUZZED`
5. `INVALID_CHALLENGE`
6. `INVALID_TIMESTAMP`
7. `TIMESTAMP_BEFORE_ENABLE`
8. `TIMESTAMP_ORDER_INVALID`

`error.code`

1. `INVALID_JSON`
2. `INVALID_MESSAGE_FORMAT`
3. `VALIDATION_ERROR`
4. `UNKNOWN_MESSAGE_TYPE`
5. `AUTH_FAILED`
6. `TOKEN_REQUIRED`
7. `TOKEN_INVALID_OR_EXPIRED`
8. `NAME_CHANGE_NOT_ALLOWED`
9. `REGISTER_REQUIRED`

## 11. In-Memory Data Requirements

Server keeps in-memory mappings for runtime:

1. Socket -> internal client ID
2. Internal client ID -> team name
3. Socket -> eligibility for current enable cycle
4. Socket -> challenge for current enable cycle
5. Socket -> buzzed flag for current enable cycle
6. Buzz timeline entries (team_name, reaction_time_ms, rank)
7. Admin socket -> auth state/token context
8. Mid-cycle unavailable participant sockets for the active enable cycle

No persistence across process restart is required by this spec.

## 12. Explicit Non-Goals

1. No reconnect token flow.
2. No identity reclaim after refresh.
3. No advanced multi-dimensional rate limiting.
4. No round numbering.
5. No participant exposure of internal client identifiers.

## 13. Open Items

None for backend behavior in current scope.
