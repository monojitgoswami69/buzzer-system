# Buzzer Worker

Cloudflare Worker API and SQLite Durable Object for room state. See [API.md](./API.md) for route, WebSocket, and draw-proof contracts.

## Local development

```sh
npm ci
cp .dev.vars.example .dev.vars
npm run dev
```

The local host bypass is opt-in in `.dev.vars` and requires a loopback request host and IP. It applies only to `/api/host/...`. Participant requests and cookies never receive host privileges. The worker serves the frontend from `../frontend/dist`; build the frontend before using the Worker as a combined local site.

## Configuration

`wrangler.toml` keeps localhost host auth disabled in both the default and production configurations. Production uses the named `production` environment so publish commands cannot inherit a development override. Set these production Worker variables in Cloudflare before deployment:

- `ACCESS_ISSUER`: exact Cloudflare Access team issuer URL.
- `ACCESS_AUDIENCE`: Access application audience tag.
- `HOST_EMAIL_ALLOWLIST`: comma-separated exact host emails.
- `WINDOW_MS`: authoritative draw window duration, from 1,000 to 120,000 milliseconds.
- `ALLOW_LOCALHOST_HOST`: must remain `false` in production.

The Access issuer, audience, and email allowlist are configuration, not secrets. The worker fails closed when Access settings are empty. There are no required secret values.

`npm run typecheck` checks the Worker. `npm run deploy` targets `--env production`; it is not part of local verification.
