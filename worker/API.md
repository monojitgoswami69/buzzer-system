# Buzzer Worker API

Participant room traffic is same-origin and scoped to `/api/rooms/{roomId}`. Host operations are isolated under `/api/host/rooms/{roomId}` and always require Cloudflare Access. `roomId` is 1–48 ASCII letters, digits, `_` or `-`. JSON request bodies are capped at 8 KiB. Errors are JSON `{ "error": "CODE", "message": "..." }`.

## Host identity

Host HTTP requests and host WebSocket upgrades require a Cloudflare Access JWT in `Cf-Access-Jwt-Assertion`. The Worker verifies its RS256 signature against the configured Access issuer JWKS, exact issuer, configured audience, expiry and not-before claims, then checks the verified email against `HOST_EMAIL_ALLOWLIST`. Host sockets close when the Access JWT expires. Browser cookies and caller-supplied email/role fields never grant host privileges. Development host auth is disabled unless `ALLOW_LOCALHOST_HOST=true`, and then only applies to loopback requests with `Host: localhost` or `127.0.0.1`.

## Endpoints

### `GET /api/rooms/{roomId}`

Returns public room snapshot state. A valid participant cookie also adds `session_team_name`, allowing reconnect after refresh even while the live roster only lists connected sockets. The WebSocket bootstrap carries the same session field plus current receipts and latest draw proof.

### `GET /api/host/rooms/{roomId}/roster` — host

Returns `{ "roster": [{team_name, client_id, invite_id, invite_expires_at, invite_redeemed_at}] }` so the host view can restore the approved roster after reload.

### `POST /api/host/rooms/{roomId}/roster` — host

Body `{ "team_name": "..." }`. Adds one unique, approved team to the room roster and returns `{ "team_name": "..." }`. Names are trimmed, bounded to 40 characters and unique case-insensitively.

### `POST /api/host/rooms/{roomId}/prepare` — host

Generates and persists a seed and commitment before opening. Returns `{round_id, draw_commitment}` and broadcasts `draw_prepared` to connected room clients. A repeated prepare returns the same prepared commitment idempotently. Send `{ "type": "enable_buzzer", "round_id": "..." }` to open that exact prepared draw. Retrying enable with the same round ID replays its current or final state; it never creates a second round.

### `GET /api/rooms/{roomId}/rounds/{roundId}`

Returns public round status and finalized proof. A revealed round includes `{draw_reveal}`; a void round includes `{reason, receipts}`. Participants can also use their room-scoped cookie to recover their previously accepted receipt IDs from bootstrap `my_receipts`.

### `POST /api/host/rooms/{roomId}/invites` — host

Body `{ "team_name": "..." }`. Creates a one-use, expiring invite for the approved roster and returns `{ "invite_id": "...", "invite": "...", "expires_at": <unix ms> }`. An invite is redeemable once and only for its bound team. Invites expire after 24 hours. Reissuing invalidates any prior unused invite for that team.

### `DELETE /api/host/rooms/{roomId}/invites/{inviteId}` — host

Revokes an unused invite; returns `{ "revoked": true }`. A redeemed invitation cannot be reused or revoked.

### `POST /api/rooms/{roomId}/join`

Body `{ "invite": "..." }`. Redeems the invite once and sets the persistent participant session cookie `buzzer_session` (`HttpOnly; SameSite=Strict; Path=/api/rooms/{roomId}; Secure` in production; `Secure` omitted for explicit localhost development). Returns `{ "team_name": "..." }`. A valid cookie can reconnect without redeeming the invite again. A cookie is room-scoped, opaque, persistent and stored hashed in the Durable Object.

### `GET /api/rooms/{roomId}/socket` and `GET /api/host/rooms/{roomId}/socket` — WebSocket

Same-origin only; browser cookies authenticate participants. Host socket uses the isolated host route and verified Access JWT as above. A participant must first redeem an invite or already hold a valid session cookie. The first server message is a `registration_bootstrap`; then the room sends state updates.

Client messages (JSON):

- `{ "type": "buzz", "round_id": "...", "challenge": "..." }`.
- `{ "type": "ping" }`.
- Host only over the Access-authenticated host socket: `{ "type": "enable_buzzer", "round_id": "..." }`, `{ "type": "disable_buzzer", "round_id": "...", "reason": "..." }`, `{ "type": "reset_timeline" }`, `{ "type": "disconnect_client", "client_id": "..." }`.

Enabling opens one authoritative draw window and returns/broadcasts `buzzer_enabled` with `enable_timestamp`, fixed `deadline`, `round_id`, and SHA-256 `draw_commitment` (SHA-256 of UTF-8 `buzzer-draw-v1:{roomId}:{roundId}:{seed}`). The server fixes the deadline from configured `WINDOW_MS`; at the deadline it closes and reveals. Explicit disable before the deadline requires `{type:"disable_buzzer",round_id,reason}` with a 1–160 character reason; it closes early and stores the reason in the audit log and `draw_voided`. A disable after the deadline finalizes normally. The finalized message is `draw_reveal` with `{round_id, seed, receipts, selected_receipt_id, audit_hash}`; receipts are sorted by receipt ID and contain `{receipt_id, client_id, team_name, received_at}`. Recompute the commitment, then `audit_hash = SHA256(UTF8(JSON.stringify({round_id, seed, receipts, selected_receipt_id})))`. To select without modulo bias, sort receipt IDs ascending. For counter `0,1,2,...`, compute `SHA256(UTF8("buzzer-pick-v1:{seed}:{roundId}:{sortedReceiptIdsCSV}:{counter}"))`, interpret as unsigned big-endian integer `x`, let `N` be receipt count and `L=2^256-(2^256 mod N)`. If `x < L`, select sorted receipt `x mod N`; otherwise try the next counter. Voided rounds use `draw_voided` with reason and reveal no winner. Buzz requires `{type:"buzz", round_id, challenge}`. Accepted buzzes get a unique opaque `receipt_id`, one per participant per round; retries return the original receipt even after close and never count twice. Persist receipt before ack/broadcast. There is no client-supplied timestamp or rank. Approved team names are fixed at roster admission. `reset_timeline` is audited display-only reset and does not erase receipt history.

Server messages include `registration_bootstrap`, `connected_clients_update`, `buzzer_enabled`, `draw_reveal`, `draw_voided`, `buzz_accepted`, `buzz_rejected`, `error`, and `pong`. Host-only clients include `client_id`. The bootstrap contains `{type,status,round_id,deadline,draw_commitment,connected_clients_count,clients,receipts}`. Each active round has a server-generated one-use challenge per approved roster member, delivered only to that member as `buzzer_enabled.challenge`. Duplicate accepted buzzes return `buzz_accepted` with the original receipt.

## Security and durability

Each room ID maps to one SQLite Durable Object, the sole authority for roster, invite redemption, participant sessions, current window, accepted receipts, and audit entries. Invite redemption, window transitions, and accepted buzz receipt writes are transactional. Unexpected activation with an unfinalized open round marks it void with `worker_restarted`; it never silently awards a winner. Socket origins must match the request origin; cross-origin requests are rejected. The Worker throttles invalid invite redemption per IP, host invite/roster endpoints, and buzz attempts per team/round; valid participants behind a shared NAT are not throttled as one identity.
