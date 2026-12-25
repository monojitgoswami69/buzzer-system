# Buzzer System

Room-based live buzzer application powered by a Cloudflare Worker with one SQLite Durable Object per room and a React/Vite frontend. The Worker owns roster admission, participant sessions, authoritative round deadlines, accepted receipts, and verifiable commit-reveal draw proofs.

## Project structure

```text
.
├── worker/       # Cloudflare Worker API & RoomDO SQLite Durable Object
├── frontend/     # React 19 + TypeScript + Vite SPA (served by Worker ASSETS)
└── tests/        # End-to-end integration, load, and restart-recovery harnesses
```

## Local setup

Requirements: Node.js 22.12 or newer and npm.

Install the locked dependencies from all packages:

```sh
npm ci --prefix worker
npm ci --prefix frontend
npm ci
```

Create the local Worker settings file:

```sh
cp worker/.dev.vars.example worker/.dev.vars
```

The example enables the development host shortcut for loopback requests. Keep it in the ignored local `.dev.vars` file. Do not copy that setting into a deployed Worker.

Start the Worker and frontend in separate terminals:

```sh
npm run dev
npm run dev:frontend
```

The Worker listens on `http://localhost:8787`; the frontend listens on `http://localhost:3000`. Wrangler creates local Durable Object state under `worker/.wrangler/`.

## Normal host and participant flow

For local operation, open `/host?room={roomId}` with a room ID. Add approved team names, then issue one invite per team. Give each participant their own invite link. The participant redeems it once and receives a room scoped `HttpOnly` session cookie; refresh and reconnect reuse that cookie.

The development host shortcut only marks requests on `/api/host/rooms/{roomId}/...` as host requests and only when the request is loopback. Participant routes and sockets remain participant scoped, including when they carry a participant cookie. The browser UI does not elevate a participant into a host.

Production host operations require Cloudflare Access. Create a Cloudflare Access application for the custom hostname's `/host` and `/api/host/*` paths, then set `ACCESS_ISSUER`, `ACCESS_AUDIENCE`, and `HOST_EMAIL_ALLOWLIST` in `worker/wrangler.toml` under `[env.production.vars]`. The Worker verifies the Access JWT signature, issuer, audience, time claims, and allowlisted email. Keep `ALLOW_LOCALHOST_HOST` false in both deployed config and release settings; true is only for the ignored local `.dev.vars` file.

## Checks

Run unit tests for Cloudflare Access JWT verification:

```sh
npm run test:host-auth
```

Type-check and lint:

```sh
npm run typecheck
npm run lint
```

The integration suite requires a local Wrangler process with local host access enabled. It writes to a unique disposable room each run.

```sh
BUZZER_TEST_LOCAL=true npm run test:integration
```

It exercises invite issuance and one-use redemption, participant reconnect, host and participant socket roles, concurrent legitimate buzzes, receipt uniqueness and replay after close, committed draw verification, and interrupted-round void behavior. It does not target a deployed service.

For controlled same-room concurrency measurements, run a local Worker and opt in explicitly. The harness admits teams in batches of 25 and caps a run at 250 distinct teams. Each admitted participant connects once and sends one buzz in the same round:

```sh
BUZZER_TEST_LOCAL=true BUZZER_RUN_LOCAL_LOAD=true BUZZER_LOAD_TEAMS=100 npm run test:load
BUZZER_TEST_LOCAL=true BUZZER_RUN_LOCAL_LOAD=true BUZZER_LOAD_TEAMS=250 npm run test:load
```

The load script creates one ordinary approved participant per team, opens one round, and sends one buzz per participant. It prints accepted and revealed receipt counts, percent accepted, and acknowledgement latency percentiles. Treat a missing receipt as a correctness failure or saturation; this harness is not an abuse or exploit test.

### Measured local concurrency

On 2026-12-06, the isolated Wrangler Worker passed these same-room runs with the production 2-second round window. The harness admitted teams in batches of 25, opened participant sockets in batches of 25, then sent one buzz from every connected team together. It checked that each accepted receipt ID appeared exactly once in the finalized draw proof. Latency is measured from each client send to that client's WebSocket acknowledgement arrival.

| Teams in one room | Runs | Accepted / revealed per run | Unique receipts | Ack latency min / p50 / p95 / max |
| --- | ---: | ---: | ---: | ---: |
| 100 | 1 | 100 / 100 (100%) | 100 | 3.29 / 11.47 / 25.77 / 26.46 ms |
| 250 | 2 | 250 / 250 (100%) | 250 | Run 1: 14.88 / 39.96 / 89.51 / 92.16 ms; run 2: 13.19 / 49.90 / 79.84 / 83.00 ms |

Environment: Node.js 26.13.1, Wrangler 4.171.0, loopback-only local Worker on 127.0.0.1, local SQLite Durable Objects, and bundled frontend assets. These figures describe this local machine only; they are not a production capacity guarantee. The first 250-client attempt exposed an unpaced handshake burst in the test harness and was refused by local TCP; the harness now opens sockets in batches of 25, and both full 250-team runs completed with matching proof sets.

### Browser smoke journey

On 2026-12-06, a fresh Chromium session opened the host view, added a team, created and copied its invite, redeemed that link in a separate participant tab, prepared and opened a round, submitted a buzz, and displayed a verified winner proof. Reloading the participant view restored the team receipt from its session cookie and room bootstrap.

### Restart recovery

The recovery check uses a disposable room and a temporary session state file under `/private/tmp`:

```sh
BUZZER_TEST_LOCAL=true npm run test:restart:prepare
# Stop Wrangler with Ctrl-C, then start it again with npm run dev.
BUZZER_TEST_LOCAL=true npm run test:restart:check
```

It opens a round, restarts the Worker, then verifies the same participant cookie reconnects and the persisted round is recorded as void with reason `worker_restarted`. A restart never silently awards a winner. Verified on a separate loopback Wrangler process with an isolated persistent state directory: public proof and reconnect bootstrap retained the same round ID and void reason after restart.

## Release checks

Build the frontend assets, type-check the Worker, and run Wrangler's deploy dry run:

```sh
npm run typecheck
npm run deploy:dry-run
```

The dry run does not publish a Worker. Before deployment:

1. Replace `quiz.example.org` below with the actual production hostname in the checked-in Wrangler config. Add this route under `[env.production]`:

   ```toml
   [[env.production.routes]]
   pattern = "quiz.example.org"
   custom_domain = true
   ```

2. Set `ACCESS_ISSUER`, `ACCESS_AUDIENCE`, and `HOST_EMAIL_ALLOWLIST` under `[env.production.vars]`. Leave `ALLOW_LOCALHOST_HOST = "false"`.
3. In Cloudflare Zero Trust, create an Access application for `https://quiz.example.org/host` and `https://quiz.example.org/api/host/*`; allow only the intended host identities. Keep participant paths such as `/` and `/api/rooms/*` public. Cloudflare supports Access applications on a custom hostname or individual path ([Access for Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)).
4. Confirm the `ROOMS` SQLite Durable Object binding and `v1` migration, asset binding, custom domain, and Access app before running the deploy command. Wrangler config is the source of truth for Worker routes and vars; dashboard-only changes can be replaced by a later publish.

After those release settings are reviewed and `wrangler login` is complete, the deployment command is:

```sh
npm run deploy
```

It rebuilds the frontend and deploys the Worker that serves those assets. This guide documents the command; it does not run deployment.

After deploy, smoke-test the public participant route by opening an invite link and verifying invite redemption, reconnect, a buzz, and a published draw proof. Then open `/host?room={roomId}` in an authenticated browser and verify roster and round controls are available; confirm an unauthenticated browser cannot load host pages or call host APIs.

## Operations

- Monitor [Workers Analytics](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/) for request volume, error rate, CPU time, and duration. Check [Worker logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/) for room or Durable Object exceptions. For a live venue, watch host online-team and receipt counts during the round and use `GET /health` for a basic Worker check.
- If a release regresses, use the Cloudflare dashboard's deployment history or run `npx wrangler rollback` from `worker/` to restore the preceding deployment ([rollback guide](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)). Verify participant and host smoke flows afterward. Durable Object data is separate from the Worker version and must be checked before rolling back schema changes.
- Durable Object roster, session, receipt, and audit history currently has no automated retention cleanup. Plan room-level retention before production use: preserve exported proofs for the agreed audit period, then add and verify an explicit deletion/retention process before keeping venue records beyond that period. Invite tokens expire in 24 hours; session and draw history do not automatically expire.
