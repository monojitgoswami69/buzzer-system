export interface Env {
  ROOMS: DurableObjectNamespace;
  ASSETS?: Fetcher;
  ACCESS_ISSUER: string;
  ACCESS_AUDIENCE: string;
  HOST_EMAIL_ALLOWLIST: string;
  ALLOW_LOCALHOST_HOST: string;
  WINDOW_MS: string;
}

const encoder = new TextEncoder();
const json = (body: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...headers,
    },
  });
const err = (status: number, code: string, message: string) =>
  json({ error: code, message }, status);
const roomPattern = /^\/api\/(host\/)?rooms\/([A-Za-z0-9_-]{1,48})(\/.*)?$/;

function b64url(s: string): Uint8Array<ArrayBuffer> {
  const raw = atob(
    s.replace(/-/g, "+").replace(/_/g, "/") +
      "=".repeat((4 - (s.length % 4)) % 4),
  );
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
export async function verifyHost(
  req: Request,
  env: Env,
): Promise<{ email: string; expires: number } | null> {
  const access = req.headers.get("Cf-Access-Jwt-Assertion");
  const allow = new Set(
    env.HOST_EMAIL_ALLOWLIST.split(",")
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean),
  );
  if (!access || !env.ACCESS_ISSUER || !env.ACCESS_AUDIENCE || !allow.size)
    return null;
  try {
    const parts = access.split(".");
    if (parts.length !== 3) return null;
    const head = JSON.parse(new TextDecoder().decode(b64url(parts[0]!))) as {
      alg?: string;
      kid?: string;
    };
    const claims = JSON.parse(
      new TextDecoder().decode(b64url(parts[1]!)),
    ) as Record<string, unknown>;
    const issuer = env.ACCESS_ISSUER.replace(/\/$/, "");
    if (
      head.alg !== "RS256" ||
      claims.iss !== issuer ||
      (!Array.isArray(claims.aud) && claims.aud !== env.ACCESS_AUDIENCE)
    )
      return null;
    if (Array.isArray(claims.aud) && !claims.aud.includes(env.ACCESS_AUDIENCE))
      return null;
    const now = Date.now() / 1000;
    if (
      typeof claims.exp !== "number" ||
      claims.exp <= now ||
      (typeof claims.nbf === "number" && claims.nbf > now + 30)
    )
      return null;
    const jwks = await fetch(`${issuer}/cdn-cgi/access/certs`, {
      cf: { cacheTtl: 300 },
    } as RequestInit);
    if (!jwks.ok) return null;
    const keys =
      ((await jwks.json()) as { keys?: Array<JsonWebKey & { kid?: string }> })
        .keys ?? [];
    const jwk = keys.find((k) => k.kid === head.kid && k.kty === "RSA");
    if (!jwk) return null;
    const key = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const ok = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      b64url(parts[2]!),
      encoder.encode(`${parts[0]}.${parts[1]}`),
    );
    const email =
      typeof claims.email === "string" ? claims.email.toLowerCase() : "";
    return ok && allow.has(email)
      ? { email, expires: claims.exp as number }
      : null;
  } catch {
    return null;
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "GET" && ["/health", "/healthz"].includes(url.pathname))
      return new Response("ok");
    const match = roomPattern.exec(url.pathname);
    if (!match)
      return env.ASSETS
        ? env.ASSETS.fetch(req)
        : err(404, "NOT_FOUND", "Route not found");
    if (req.headers.get("origin") && req.headers.get("origin") !== url.origin)
      return err(403, "ORIGIN_REJECTED", "Cross-origin request rejected");
    const isHostPath = !!match[1],
      roomId = match[2]!,
      rest = match[3] ?? "/";
    const id = env.ROOMS.idFromName(roomId);
    const stub = env.ROOMS.get(id);
    const headers = new Headers(req.headers);
    headers.delete("x-buzzer-host");
    headers.delete("x-buzzer-host-exp");
    headers.delete("x-buzzer-window-ms");
    if (isHostPath) {
      const email = await verifyHost(req, env);
      const localhost =
        env.ALLOW_LOCALHOST_HOST === "true" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
        /^(127\.0\.0\.1|::1)$/.test(req.headers.get("cf-connecting-ip") ?? "");
      if (!email && !localhost)
        return err(
          401,
          "HOST_AUTH_REQUIRED",
          "Verified Cloudflare Access host identity required",
        );
      headers.set(
        "x-buzzer-host",
        email?.email ?? "localhost-development-host",
      );
      headers.set(
        "x-buzzer-host-exp",
        String(email?.expires ?? Math.floor(Date.now() / 1000) + 3600),
      );
    }
    const path = `${isHostPath ? "/_internal/host" : "/_internal/participant"}/${roomId}${rest}`;
    return stub.fetch(
      new Request(`${url.origin}${path}${url.search}`, {
        method: req.method,
        headers,
        body: ["GET", "HEAD"].includes(req.method) ? undefined : req.body,
        redirect: "manual",
      }),
    );
  },
};

type Receipt = {
  receipt_id: string;
  client_id: string;
  team_name: string;
  received_at: number;
};
type Round = {
  id: string;
  seed: string;
  commitment: string;
  opened: number;
  deadline: number;
  status: "prepared" | "open" | "revealed" | "void";
  reason?: string;
};
type SocketMeta = {
  clientId: string;
  host: boolean;
  roomId: string;
  expiresAt: number;
  actor: string;
};

export class RoomDO implements DurableObject {
  private readonly sql: SqlStorage;
  private sockets = new Map<WebSocket, SocketMeta>();
  private readonly state: DurableObjectState;
  private readonly env: Env;
  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
    this.sql = state.storage.sql;
    this.sql
      .exec(`CREATE TABLE IF NOT EXISTS roster(team TEXT PRIMARY KEY, team_key TEXT UNIQUE NOT NULL, client_id TEXT UNIQUE, session_hash TEXT UNIQUE, challenge TEXT, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS invites(id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, team_key TEXT NOT NULL, expires_at INTEGER NOT NULL, redeemed_at INTEGER, revoked_at INTEGER);
      CREATE TABLE IF NOT EXISTS rounds(id TEXT PRIMARY KEY, seed TEXT NOT NULL, commitment TEXT NOT NULL, opened INTEGER NOT NULL, deadline INTEGER NOT NULL, status TEXT NOT NULL, reason TEXT, reveal TEXT);
      CREATE TABLE IF NOT EXISTS preparations(idempotency_key TEXT PRIMARY KEY, round_id TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS receipts(id TEXT PRIMARY KEY, round_id TEXT NOT NULL, team_key TEXT NOT NULL, client_id TEXT NOT NULL, team TEXT NOT NULL, received_at INTEGER NOT NULL, UNIQUE(round_id,team_key));
      CREATE TABLE IF NOT EXISTS audit(seq INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, action TEXT NOT NULL, actor TEXT NOT NULL, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS limits(key TEXT NOT NULL, at INTEGER NOT NULL);`);
    this.sql.exec(
      "CREATE UNIQUE INDEX IF NOT EXISTS one_open_round ON rounds(status) WHERE status='open'",
    );
    this.sql.exec(
      "CREATE UNIQUE INDEX IF NOT EXISTS one_prepared_round ON rounds(status) WHERE status='prepared'",
    );
    const interrupted = this.rows<{ id: string }>(
      "SELECT id FROM rounds WHERE status='open'",
    );
    for (const round of interrupted) {
      this.run(
        "UPDATE rounds SET status='void',reason='worker_restarted' WHERE id=? AND status='open'",
        round.id,
      );
      this.run(
        "INSERT INTO audit(at,action,actor,data) VALUES(?,?,?,?)",
        Date.now(),
        "draw_voided",
        "system",
        JSON.stringify({ round_id: round.id, reason: "worker_restarted" }),
      );
    }
  }

  private rows<T>(sql: string, ...values: (string | number | null)[]): T[] {
    return [...this.sql.exec(sql, ...values)] as T[];
  }
  private run(sql: string, ...values: (string | number | null)[]): void {
    this.sql.exec(sql, ...values);
  }
  private async digest(value: string): Promise<string> {
    return [
      ...new Uint8Array(
        await crypto.subtle.digest("SHA-256", encoder.encode(value)),
      ),
    ]
      .map((x) => x.toString(16).padStart(2, "0"))
      .join("");
  }
  private async pickWinner(
    seed: string,
    roundId: string,
    receiptIds: string[],
  ): Promise<string | null> {
    if (!receiptIds.length) return null;
    const sorted = [...receiptIds].sort();
    const count = BigInt(sorted.length);
    const range = 1n << 256n;
    const acceptanceLimit = range - (range % count);
    for (let counter = 0; ; counter++) {
      const hash = await this.digest(
        `buzzer-pick-v1:${seed}:${roundId}:${sorted.join(",")}:${counter}`,
      );
      const value = BigInt(`0x${hash}`);
      if (value < acceptanceLimit) return sorted[Number(value % count)]!;
    }
  }
  private random(n = 32): string {
    const bytes = crypto.getRandomValues(new Uint8Array(n));
    return [...bytes].map((x) => x.toString(16).padStart(2, "0")).join("");
  }
  private audit(action: string, actor: string, data: unknown): void {
    this.run(
      "INSERT INTO audit(at,action,actor,data) VALUES(?,?,?,?)",
      Date.now(),
      action,
      actor,
      JSON.stringify(data),
    );
  }
  private parseCookie(req: Request, name: string): string | null {
    const v = req.headers.get("cookie") ?? "";
    for (const item of v.split(";")) {
      const [k, ...parts] = item.trim().split("=");
      if (k === name) {
        try {
          return decodeURIComponent(parts.join("="));
        } catch {
          return null;
        }
      }
    }
    return null;
  }
  private async session(req: Request): Promise<{
    team: string;
    team_key: string;
    client_id: string;
    session_hash: string;
  } | null> {
    const raw = this.parseCookie(req, "buzzer_session");
    if (!raw || raw.length < 40 || raw.length > 128) return null;
    const hash = await this.digest(raw);
    return (
      this.rows<{
        team: string;
        team_key: string;
        client_id: string;
        session_hash: string;
      }>(
        "SELECT team,team_key,client_id,session_hash FROM roster WHERE session_hash=?",
        hash,
      )[0] ?? null
    );
  }
  private async body(req: Request): Promise<Record<string, unknown> | null> {
    const len = Number(req.headers.get("content-length") ?? 0);
    if (len > 8192) return null;
    try {
      const s = await req.text();
      if (encoder.encode(s).byteLength > 8192) return null;
      const x = JSON.parse(s);
      return x && typeof x === "object" && !Array.isArray(x) ? x : null;
    } catch {
      return null;
    }
  }
  private limited(key: string, max: number): boolean {
    const now = Date.now();
    this.run("DELETE FROM limits WHERE at < ?", now - 60000);
    const count =
      this.rows<{ n: number }>(
        "SELECT COUNT(*) AS n FROM limits WHERE key=?",
        key,
      )[0]?.n ?? 0;
    if (count >= max) return false;
    this.run("INSERT INTO limits(key,at) VALUES(?,?)", key, now);
    return true;
  }
  private host(req: Request): string | null {
    const v = req.headers.get("x-buzzer-host");
    return v && v.length < 320 ? v : null;
  }
  private hostExpires(req: Request): number {
    return Number(req.headers.get("x-buzzer-host-exp")) || 0;
  }
  private roster(): Array<{
    team_name: string;
    is_you: boolean;
    is_hidden: boolean;
    client_id?: string;
  }> {
    return this.rows<{ team: string; client_id: string | null }>(
      "SELECT team,client_id FROM roster WHERE client_id IS NOT NULL ORDER BY created_at",
    ).map((x) => ({
      team_name: x.team,
      is_you: false,
      is_hidden: false,
      ...(x.client_id ? { client_id: x.client_id } : {}),
    }));
  }
  private current(): Round | null {
    return (
      this.rows<Round>(
        "SELECT id,seed,commitment,opened,deadline,status,reason FROM rounds WHERE status='open' ORDER BY opened DESC LIMIT 1",
      )[0] ?? null
    );
  }
  private async snapshot(
    session: { client_id: string } | null,
    host: boolean,
  ): Promise<Record<string, unknown>> {
    const r = this.current();
    const active = new Set(
      [...this.sockets.values()].filter((s) => !s.host).map((s) => s.clientId),
    );
    const clients = this.roster()
      .filter((c) => c.client_id && active.has(c.client_id))
      .map((c) => ({
        ...c,
        is_you: !!session && c.client_id === session.client_id,
        ...(host ? {} : { client_id: undefined }),
      }));
    const receipts = r
      ? this.rows<Receipt>(
          "SELECT id as receipt_id,client_id,team as team_name,received_at FROM receipts WHERE round_id=? ORDER BY id",
          r.id,
        )
      : [];
    const finished = this.rows<{
      id: string;
      seed: string;
      commitment: string;
      opened: number;
      deadline: number;
      status: string;
      reason: string | null;
      reveal: string | null;
    }>(
      "SELECT id,seed,commitment,opened,deadline,status,reason,reveal FROM rounds WHERE status IN ('revealed','void') ORDER BY opened DESC,rowid DESC LIMIT 1",
    )[0];
    const mine = session
      ? this.rows<Receipt>(
          "SELECT id as receipt_id,round_id,client_id,team as team_name,received_at FROM receipts WHERE client_id=? ORDER BY received_at DESC",
          session.client_id,
        )
      : [];
    const latestDraw = finished
      ? finished.status === "revealed"
        ? JSON.parse(finished.reveal ?? "{}")
        : { round_id: finished.id, reason: finished.reason }
      : null;
    const prepared = this.rows<{ id: string; commitment: string }>(
      "SELECT id,commitment FROM rounds WHERE status='prepared' ORDER BY rowid DESC LIMIT 1",
    )[0];
    return {
      type: "registration_bootstrap",
      status: r ? "enabled" : "disabled",
      round_id: r?.id ?? finished?.id ?? null,
      enable_timestamp: r?.opened ?? null,
      deadline: r?.deadline ?? null,
      draw_commitment: r?.commitment ?? finished?.commitment ?? null,
      ...(prepared
        ? {
            prepared_draw: {
              round_id: prepared.id,
              draw_commitment: prepared.commitment,
            },
          }
        : {}),
      ...(finished?.status === "void"
        ? { voided_round_id: finished.id, void_reason: finished.reason }
        : {}),
      ...(session
        ? {
            session_team_name: this.rows<{ team: string }>(
              "SELECT team FROM roster WHERE client_id=?",
              session.client_id,
            )[0]?.team,
          }
        : {}),
      connected_clients_count: clients.length,
      clients: clients.map(({ client_id, ...x }) =>
        host ? { ...x, client_id } : x,
      ),
      receipts,
      latest_draw: latestDraw,
      my_receipts: mine,
    };
  }
  private broadcast(message: unknown): void {
    const data = JSON.stringify(message);
    for (const ws of this.sockets.keys())
      try {
        ws.send(data);
      } catch {}
  }
  private broadcastClients(): void {
    const roster = this.roster();
    for (const ws of this.sockets.keys()) {
      const meta = this.sockets.get(ws)!;
      const active = new Set(
        [...this.sockets.values()]
          .filter((s) => !s.host)
          .map((s) => s.clientId),
      );
      const clients = roster
        .filter((c) => c.client_id && active.has(c.client_id))
        .map((c) => ({
          team_name: c.team_name,
          is_you: !meta.host && c.client_id === meta.clientId,
          is_hidden: false,
          ...(meta.host ? { client_id: c.client_id } : {}),
        }));
      try {
        ws.send(
          JSON.stringify({
            type: "connected_clients_update",
            connected_clients_count: clients.length,
            clients,
          }),
        );
      } catch {}
    }
  }
  private async scheduleDeadline(
    roundId: string,
    deadline: number,
  ): Promise<void> {
    await this.state.storage.setAlarm(deadline);
    // An alarm handler for an older round can finish scheduling after a newer
    // round was opened. Re-read and restore the live round's deadline.
    const current = this.current();
    if (current && current.id !== roundId)
      await this.state.storage.setAlarm(current.deadline);
  }
  private async finalize(
    r: Round,
    interrupted = false,
    reason = "deadline",
    actor = "system",
  ): Promise<void> {
    if (r.status !== "open") return;
    if (!interrupted && Date.now() < r.deadline) {
      await this.scheduleDeadline(r.id, r.deadline);
      return;
    }
    const receipts = this.rows<Receipt>(
      "SELECT id as receipt_id,client_id,team as team_name,received_at FROM receipts WHERE round_id=? ORDER BY id",
      r.id,
    );
    if (interrupted) {
      let updated = 0;
      this.state.storage.transactionSync(() => {
        updated = this.sql.exec(
          "UPDATE rounds SET status='void',reason=? WHERE id=? AND status='open'",
          reason,
          r.id,
        ).rowsWritten;
        if (updated)
          this.audit("draw_voided", actor, {
            round_id: r.id,
            reason,
            receipt_count: receipts.length,
          });
      });
      if (!updated) return;
      this.broadcast({ type: "draw_voided", round_id: r.id, reason, receipts });
    } else {
      const ids = receipts.map((x) => x.receipt_id).sort();
      const selected = await this.pickWinner(r.seed, r.id, ids);
      const canonical = JSON.stringify({
        round_id: r.id,
        seed: r.seed,
        receipts,
        selected_receipt_id: selected,
      });
      const auditHash = await this.digest(canonical);
      const reveal = {
        round_id: r.id,
        seed: r.seed,
        receipts,
        selected_receipt_id: selected,
        audit_hash: auditHash,
      };
      let updated = 0;
      this.state.storage.transactionSync(() => {
        updated = this.sql.exec(
          "UPDATE rounds SET status='revealed',reveal=? WHERE id=? AND status='open'",
          JSON.stringify(reveal),
          r.id,
        ).rowsWritten;
        if (updated) this.audit("draw_revealed", actor, { ...reveal });
      });
      if (!updated) return;
      this.broadcast({ type: "draw_reveal", ...reveal });
    }
    this.broadcast({ type: "buzzer_disabled", round_id: r.id });
  }
  async alarm(): Promise<void> {
    const r = this.current();
    if (!r) return;
    if (Date.now() < r.deadline) {
      await this.scheduleDeadline(r.id, r.deadline);
      return;
    }
    await this.finalize(r, false, "deadline");
  }
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url),
      path =
        url.pathname.replace(
          /^\/_internal\/(host|participant)\/[A-Za-z0-9_-]+/,
          "",
        ) || "/",
      hostPath = url.pathname.startsWith("/_internal/host/"),
      actor = this.host(req);
    if (hostPath && !actor)
      return err(401, "HOST_AUTH_REQUIRED", "Host identity required");
    if (req.headers.get("origin") && req.headers.get("origin") !== url.origin)
      return err(403, "ORIGIN_REJECTED", "Cross-origin request rejected");
    if (path === "/join" && req.method === "POST") return this.join(req);
    if (path === "/socket" && req.method === "GET")
      return this.upgrade(req, hostPath);
    if (!hostPath && req.method === "GET" && path === "/")
      return json(await this.snapshot(await this.session(req), false));
    const roundPath = /^\/rounds\/([A-Fa-f0-9]+)$/.exec(path);
    if (!hostPath && req.method === "GET" && roundPath) {
      const r = this.rows<{
        id: string;
        seed: string;
        commitment: string;
        opened: number;
        deadline: number;
        status: string;
        reason: string | null;
        reveal: string | null;
      }>(
        "SELECT id,seed,commitment,opened,deadline,status,reason,reveal FROM rounds WHERE id=?",
        roundPath[1]!,
      )[0];
      if (!r) return err(404, "ROUND_NOT_FOUND", "Round not found");
      return json({
        round_id: r.id,
        status: r.status,
        opened: r.opened || null,
        deadline: r.deadline || null,
        draw_commitment: r.commitment,
        ...(r.status === "revealed"
          ? { draw_reveal: JSON.parse(r.reveal ?? "{}") }
          : {
              receipts: this.rows<Receipt>(
                "SELECT id as receipt_id,client_id,team as team_name,received_at FROM receipts WHERE round_id=? ORDER BY id",
                r.id,
              ),
              ...(r.status === "void" ? { reason: r.reason } : {}),
            }),
      });
    }
    if (hostPath && req.method === "POST" && path === "/roster") {
      if (this.current())
        return err(
          409,
          "ROUND_ACTIVE",
          "Roster is frozen while a round is open",
        );
      if (!this.limited(`roster:${actor}`, 500))
        return err(429, "RATE_LIMITED", "Too many roster operations");
      const b = await this.body(req),
        name = typeof b?.team_name === "string" ? b.team_name.trim() : "";
      if (!name || name.length > 40 || /[<>"'\\/]/.test(name))
        return err(
          400,
          "VALIDATION_ERROR",
          "team_name must be 1–40 safe characters",
        );
      try {
        this.run(
          "INSERT INTO roster(team,team_key,created_at) VALUES(?,?,?)",
          name,
          name.toLowerCase(),
          Date.now(),
        );
      } catch {
        return err(409, "TEAM_EXISTS", "Team is already approved");
      }
      this.audit("roster_added", actor!, { team_name: name });
      return json({ team_name: name }, 201);
    }
    if (hostPath && req.method === "GET" && path === "/roster") {
      const rows = this.rows<{
        team: string;
        team_key: string;
        client_id: string | null;
        invite_id: string | null;
        expires_at: number | null;
        redeemed_at: number | null;
      }>(
        "SELECT r.team,r.team_key,r.client_id,i.id AS invite_id,i.expires_at,i.redeemed_at FROM roster r LEFT JOIN invites i ON i.id=(SELECT id FROM invites WHERE team_key=r.team_key ORDER BY rowid DESC LIMIT 1) ORDER BY r.created_at DESC",
      );
      return json({
        roster: rows.map((r) => ({
          team_name: r.team,
          client_id: r.client_id,
          invite_id: r.invite_id,
          invite_expires_at: r.expires_at,
          invite_redeemed_at: r.redeemed_at,
        })),
      });
    }
    if (hostPath && req.method === "POST" && path === "/prepare") {
      if (!this.limited(`prepare:${actor}`, 500))
        return err(429, "RATE_LIMITED", "Too many prepare operations");
      const requestBody = await this.body(req),
        idem =
          typeof requestBody?.idempotency_key === "string" &&
          requestBody.idempotency_key.length <= 80
            ? requestBody.idempotency_key
            : "";
      const priorId = idem
        ? this.rows<{ round_id: string }>(
            "SELECT round_id FROM preparations WHERE idempotency_key=?",
            idem,
          )[0]?.round_id
        : null;
      const existing = priorId
        ? this.rows<{ id: string; commitment: string }>(
            "SELECT id,commitment FROM rounds WHERE id=?",
            priorId,
          )[0]
        : this.rows<{ id: string; commitment: string }>(
            "SELECT id,commitment FROM rounds WHERE status='prepared' ORDER BY rowid DESC LIMIT 1",
          )[0];
      if (existing)
        return json({
          round_id: existing.id,
          draw_commitment: existing.commitment,
        });
      if (this.current())
        return err(409, "ROUND_ACTIVE", "A round is already open");
      const roomId =
          /\/_internal\/host\/([A-Za-z0-9_-]+)/.exec(
            new URL(req.url).pathname,
          )?.[1] ?? "",
        id = this.random(16),
        seed = this.random(32),
        commitment = await this.digest(
          `buzzer-draw-v1:${roomId}:${id}:${seed}`,
        ),
        now = Date.now();
      try {
        this.state.storage.transactionSync(() => {
          this.run(
            "INSERT INTO rounds(id,seed,commitment,opened,deadline,status) VALUES(?,?,?,?,?,?)",
            id,
            seed,
            commitment,
            0,
            0,
            "prepared",
          );
          if (idem)
            this.run(
              "INSERT INTO preparations(idempotency_key,round_id) VALUES(?,?)",
              idem,
              id,
            );
          this.audit("round_prepared", actor!, {
            round_id: id,
            draw_commitment: commitment,
            prepared_at: now,
          });
        });
      } catch {
        return err(409, "ROUND_ACTIVE", "A round is already open or prepared");
      }
      this.broadcast({
        type: "draw_prepared",
        round_id: id,
        draw_commitment: commitment,
      });
      return json({ round_id: id, draw_commitment: commitment });
    }
    if (hostPath && req.method === "POST" && path === "/invites") {
      if (!this.limited(`invite:${actor}`, 500))
        return err(429, "RATE_LIMITED", "Too many invite operations");
      const b = await this.body(req),
        name = typeof b?.team_name === "string" ? b.team_name.trim() : "";
      if (!name || name.length > 40)
        return err(400, "VALIDATION_ERROR", "Invalid team_name");
      const roster = this.rows<{ team_key: string }>(
        "SELECT team_key FROM roster WHERE team_key=?",
        name.toLowerCase(),
      )[0];
      if (!roster)
        return err(404, "TEAM_NOT_FOUND", "Team is not on the approved roster");
      const invite = this.random(24),
        inviteId = this.random(12),
        expires = Date.now() + 86400000,
        tokenHash = await this.digest(invite);
      this.state.storage.transactionSync(() => {
        this.run(
          "UPDATE invites SET revoked_at=? WHERE team_key=? AND redeemed_at IS NULL AND revoked_at IS NULL",
          Date.now(),
          roster.team_key,
        );
        this.run(
          "INSERT INTO invites(id,token_hash,team_key,expires_at) VALUES(?,?,?,?)",
          inviteId,
          tokenHash,
          roster.team_key,
          expires,
        );
        this.audit("invite_issued", actor!, {
          invite_id: inviteId,
          team_key: roster.team_key,
          expires_at: expires,
        });
      });
      return json({ invite_id: inviteId, invite, expires_at: expires }, 201);
    }
    const revoke = /^\/invites\/([A-Fa-f0-9]+)$/.exec(path);
    if (hostPath && req.method === "DELETE" && revoke) {
      const id = revoke[1]!;
      const existing = this.rows<{
        redeemed_at: number | null;
        revoked_at: number | null;
      }>("SELECT redeemed_at,revoked_at FROM invites WHERE id=?", id)[0];
      if (!existing) return err(404, "INVITE_NOT_FOUND", "Invite not found");
      if (existing.redeemed_at)
        return err(
          409,
          "INVITE_REDEEMED",
          "A redeemed invite cannot be revoked",
        );
      if (existing.revoked_at) return json({ revoked: true });
      this.run(
        "UPDATE invites SET revoked_at=? WHERE id=? AND redeemed_at IS NULL AND revoked_at IS NULL",
        Date.now(),
        id,
      );
      this.audit("invite_revoked", actor!, { invite_id: id });
      return json({ revoked: true });
    }
    return err(404, "NOT_FOUND", "Route not found");
  }
  private async join(req: Request): Promise<Response> {
    const existing = await this.session(req);
    if (existing) return json({ team_name: existing.team });
    const ip = req.headers.get("cf-connecting-ip") ?? "unknown";
    if (!this.limited(`join:${ip}`, 1000))
      return err(
        429,
        "RATE_LIMITED",
        "Too many join attempts from this network",
      );
    const b = await this.body(req),
      token = typeof b?.invite === "string" ? b.invite : "";
    if (token.length < 30 || token.length > 100)
      return err(400, "VALIDATION_ERROR", "Invalid invite");
    const hash = await this.digest(token),
      inv = this.rows<{
        id: string;
        team_key: string;
        expires_at: number;
        redeemed_at: number | null;
        revoked_at: number | null;
      }>(
        "SELECT id,team_key,expires_at,redeemed_at,revoked_at FROM invites WHERE token_hash=?",
        hash,
      )[0];
    if (
      !inv ||
      inv.expires_at < Date.now() ||
      inv.redeemed_at ||
      inv.revoked_at
    ) {
      if (!this.limited(`badjoin:${ip}`, 15))
        return err(429, "RATE_LIMITED", "Too many invalid invite attempts");
      return err(
        401,
        "INVITE_INVALID",
        "Invite is invalid, expired, or already used",
      );
    }
    const roster = this.rows<{
      team: string;
      client_id: string | null;
      session_hash: string | null;
    }>(
      "SELECT team,client_id,session_hash FROM roster WHERE team_key=?",
      inv.team_key,
    )[0];
    if (!roster)
      return err(401, "INVITE_INVALID", "Invite roster entry is unavailable");
    const session = this.random(32),
      sessionHash = await this.digest(session),
      clientId = roster.client_id ?? `team_${this.random(8)}`;
    try {
      this.state.storage.transactionSync(() => {
        const changes = this.sql.exec(
          "UPDATE invites SET redeemed_at=? WHERE id=? AND redeemed_at IS NULL AND revoked_at IS NULL AND expires_at>=?",
          Date.now(),
          inv.id,
          Date.now(),
        ).rowsWritten;
        if (!changes) throw new Error("INVITE_USED");
        this.run(
          "UPDATE roster SET client_id=?,session_hash=? WHERE team_key=?",
          clientId,
          sessionHash,
          inv.team_key,
        );
      });
    } catch (e) {
      return err(
        e instanceof Error && e.message === "INVITE_USED" ? 409 : 500,
        e instanceof Error && e.message === "INVITE_USED"
          ? "INVITE_USED"
          : "JOIN_FAILED",
        e instanceof Error && e.message === "INVITE_USED"
          ? "Invite has already been redeemed"
          : "Could not redeem invite",
      );
    }
    this.audit("invite_redeemed", "team", {
      invite_id: inv.id,
      team_key: inv.team_key,
    });
    const u = new URL(req.url),
      secure = u.protocol === "https:" ? "; Secure" : "",
      roomId =
        /\/_internal\/participant\/([A-Za-z0-9_-]+)/.exec(u.pathname)?.[1] ??
        "";
    return json({ team_name: roster.team }, 200, {
      "set-cookie": `buzzer_session=${encodeURIComponent(session)}; HttpOnly; SameSite=Strict; Path=/api/rooms/${roomId}; Max-Age=31536000${secure}`,
    });
  }
  private async upgrade(req: Request, hostPath: boolean): Promise<Response> {
    const host = hostPath && !!this.host(req),
      session = host ? null : await this.session(req);
    if (!host && !session)
      return err(
        401,
        "SESSION_REQUIRED",
        "Redeem a team invite before connecting",
      );
    const origin = req.headers.get("origin"),
      u = new URL(req.url);
    if (origin !== u.origin)
      return err(
        403,
        "ORIGIN_REJECTED",
        "WebSocket origin must match request origin",
      );
    if (req.headers.get("upgrade")?.toLowerCase() !== "websocket")
      return err(426, "UPGRADE_REQUIRED", "WebSocket upgrade required");
    const pair = new WebSocketPair(),
      client = pair[0]!,
      server = pair[1]!;
    server.accept();
    const clientId = host ? "host" : session!.client_id,
      roomId = u.pathname.split("/")[3] ?? "room";
    if (!host)
      for (const [existing, meta] of this.sockets)
        if (!meta.host && meta.clientId === clientId) {
          try {
            existing.close(4000, "Reconnected");
          } catch {}
          this.sockets.delete(existing);
        }
    this.sockets.set(server, {
      clientId,
      host,
      roomId,
      expiresAt: host ? this.hostExpires(req) * 1000 : Number.MAX_SAFE_INTEGER,
      actor: host ? this.host(req)! : "team",
    });
    server.addEventListener("message", (e) => {
      if (typeof e.data === "string")
        this.onMessage(server, e.data).catch(() => {});
    });
    server.addEventListener("close", () => {
      this.sockets.delete(server);
      this.broadcastClients();
    });
    server.addEventListener("error", () => this.sockets.delete(server));
    server.send(JSON.stringify(await this.snapshot(session, host)));
    this.broadcastClients();
    const r = this.current();
    if (r) {
      const c = host
        ? null
        : this.rows<{ challenge: string }>(
            "SELECT challenge FROM roster WHERE client_id=?",
            clientId,
          )[0];
      server.send(
        JSON.stringify({
          type: "buzzer_enabled",
          round_id: r.id,
          enable_timestamp: r.opened,
          deadline: r.deadline,
          draw_commitment: r.commitment,
          ...(c ? { challenge: c.challenge } : {}),
        }),
      );
    }
    return new Response(null, { status: 101, webSocket: client });
  }
  private async onMessage(ws: WebSocket, raw: string): Promise<void> {
    const meta = this.sockets.get(ws);
    if (!meta) return;
    if (meta.host && Date.now() > meta.expiresAt) {
      ws.close(4003, "Host authorization expired");
      this.sockets.delete(ws);
      return;
    }
    if (!this.limited(`message:${meta.clientId}`, 180)) {
      ws.send(
        JSON.stringify({
          type: "error",
          code: "RATE_LIMITED",
          message: "Too many messages; retry later",
        }),
      );
      return;
    }
    if (encoder.encode(raw).byteLength > 2048) {
      ws.send(
        JSON.stringify({
          type: "error",
          code: "PAYLOAD_TOO_LARGE",
          message: "Message exceeds 2048 bytes",
        }),
      );
      return;
    }
    let m: Record<string, unknown>;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
        throw new Error();
      m = parsed as Record<string, unknown>;
    } catch {
      ws.send(
        JSON.stringify({
          type: "error",
          code: "INVALID_JSON",
          message: "Message must be a JSON object",
        }),
      );
      return;
    }
    if (m.type === "ping") {
      ws.send(JSON.stringify({ type: "pong" }));
      return;
    }
    if (!meta.host && m.type !== "buzz") {
      ws.send(
        JSON.stringify({
          type: "error",
          code: "UNKNOWN_MESSAGE_TYPE",
          message: "Unsupported participant message",
        }),
      );
      return;
    }
    if (meta.host) {
      if (m.type === "enable_buzzer") {
        const requestedId = typeof m.round_id === "string" ? m.round_id : "";
        if (!requestedId) {
          ws.send(
            JSON.stringify({
              type: "error",
              code: "PREPARE_REQUIRED",
              message: "Prepare a committed draw before opening it",
            }),
          );
          return;
        }
        const requested = this.rows<Round>(
          "SELECT id,seed,commitment,opened,deadline,status,reason FROM rounds WHERE id=?",
          requestedId,
        )[0];
        if (!requested) {
          ws.send(
            JSON.stringify({
              type: "error",
              code: "ROUND_NOT_FOUND",
              message: "Prepared draw was not found",
            }),
          );
          return;
        }
        if (requested.status === "open") {
          ws.send(
            JSON.stringify({
              type: "buzzer_enabled",
              round_id: requested.id,
              enable_timestamp: requested.opened,
              deadline: requested.deadline,
              draw_commitment: requested.commitment,
            }),
          );
          return;
        }
        if (requested.status === "revealed") {
          const reveal = this.rows<{ reveal: string }>(
            "SELECT reveal FROM rounds WHERE id=?",
            requested.id,
          )[0]?.reveal;
          if (reveal)
            ws.send(
              JSON.stringify({ type: "draw_reveal", ...JSON.parse(reveal) }),
            );
          return;
        }
        if (requested.status === "void") {
          const voidReceipts = this.rows<Receipt>(
            "SELECT id as receipt_id,client_id,team as team_name,received_at FROM receipts WHERE round_id=? ORDER BY id",
            requested.id,
          );
          ws.send(
            JSON.stringify({
              type: "draw_voided",
              round_id: requested.id,
              reason: requested.reason,
              receipts: voidReceipts,
            }),
          );
          return;
        }
        if (requested.status !== "prepared") {
          ws.send(
            JSON.stringify({
              type: "error",
              code: "ROUND_NOT_READY",
              message: "Draw is not prepared",
            }),
          );
          return;
        }
        const prepared = requested;
        const opened = Date.now(),
          deadline =
            opened +
            Math.max(
              1000,
              Math.min(120000, Number(this.env.WINDOW_MS) || 2000),
            ),
          id = prepared.id;
        const commitment = prepared.commitment;
        try {
          this.state.storage.transactionSync(() => {
            const updated = this.sql.exec(
              "UPDATE rounds SET opened=?,deadline=?,status='open' WHERE id=? AND status='prepared'",
              opened,
              deadline,
              id,
            ).rowsWritten;
            if (!updated) throw new Error("ROUND_ACTIVE");
            this.run("UPDATE roster SET challenge=?", null);
            for (const row of this.rows<{ client_id: string }>(
              "SELECT client_id FROM roster WHERE client_id IS NOT NULL",
            ))
              this.run(
                "UPDATE roster SET challenge=? WHERE client_id=?",
                this.random(24),
                row.client_id,
              );
            this.audit("round_opened", meta.actor, {
              round_id: id,
              opened,
              deadline,
              draw_commitment: commitment,
            });
          });
        } catch {
          ws.send(
            JSON.stringify({
              type: "error",
              code: "ROUND_ACTIVE",
              message: "A round is already open",
            }),
          );
          return;
        }
        await this.scheduleDeadline(id, deadline);
        for (const [sock, s] of this.sockets) {
          try {
            if (s.host)
              sock.send(
                JSON.stringify({
                  type: "buzzer_enabled",
                  round_id: id,
                  enable_timestamp: opened,
                  deadline,
                  draw_commitment: commitment,
                }),
              );
            else {
              const ch = this.rows<{ challenge: string }>(
                "SELECT challenge FROM roster WHERE client_id=?",
                s.clientId,
              )[0]?.challenge;
              sock.send(
                JSON.stringify({
                  type: "buzzer_enabled",
                  round_id: id,
                  enable_timestamp: opened,
                  deadline,
                  draw_commitment: commitment,
                  challenge: ch,
                }),
              );
            }
          } catch {}
        }
        return;
      }
      if (m.type === "disable_buzzer") {
        const roundId = typeof m.round_id === "string" ? m.round_id : "";
        const reason = typeof m.reason === "string" ? m.reason.trim() : "";
        if (!roundId || !reason || reason.length > 160) {
          ws.send(
            JSON.stringify({
              type: "error",
              code: "VALIDATION_ERROR",
              message: "round_id and a 1–160 character reason are required",
            }),
          );
          return;
        }
        const r = this.rows<Round>(
          "SELECT id,seed,commitment,opened,deadline,status,reason FROM rounds WHERE id=?",
          roundId,
        )[0];
        if (!r) {
          ws.send(
            JSON.stringify({
              type: "error",
              code: "ROUND_NOT_FOUND",
              message: "Round was not found",
            }),
          );
          return;
        }
        if (r.status === "void") {
          const voidReceipts = this.rows<Receipt>(
            "SELECT id as receipt_id,client_id,team as team_name,received_at FROM receipts WHERE round_id=? ORDER BY id",
            r.id,
          );
          ws.send(
            JSON.stringify({
              type: "draw_voided",
              round_id: r.id,
              reason: r.reason,
              receipts: voidReceipts,
            }),
          );
          return;
        }
        if (r.status === "revealed") {
          const reveal = this.rows<{ reveal: string }>(
            "SELECT reveal FROM rounds WHERE id=?",
            r.id,
          )[0]?.reveal;
          if (reveal)
            ws.send(
              JSON.stringify({ type: "draw_reveal", ...JSON.parse(reveal) }),
            );
          return;
        }
        if (r.status !== "open" || this.current()?.id !== roundId) {
          ws.send(
            JSON.stringify({
              type: "error",
              code: "ROUND_NOT_ACTIVE",
              message: "Round is not the active draw",
            }),
          );
          return;
        }
        await this.finalize(r, Date.now() < r.deadline, reason, meta.actor);
        return;
      }
      if (m.type === "reset_timeline") {
        this.audit("timeline_reset", meta.actor, {});
        this.broadcast({ type: "buzz_timeline_update", timeline: [] });
        return;
      }
      if (m.type === "disconnect_client" && typeof m.client_id === "string") {
        let found = false;
        for (const [sock, s] of this.sockets)
          if (!s.host && s.clientId === m.client_id) {
            sock.close(4001, "Disconnected by host");
            found = true;
          }
        if (!found)
          ws.send(
            JSON.stringify({
              type: "error",
              code: "CLIENT_NOT_FOUND",
              message: "Client is not connected",
            }),
          );
        else
          this.audit("participant_disconnected", meta.actor, {
            client_id: m.client_id,
          });
        return;
      }
      ws.send(
        JSON.stringify({
          type: "error",
          code: "UNKNOWN_MESSAGE_TYPE",
          message: "Unsupported host message",
        }),
      );
      return;
    }
    if (m.type !== "buzz") {
      ws.send(
        JSON.stringify({
          type: "error",
          code: "UNKNOWN_MESSAGE_TYPE",
          message: "Unsupported message",
        }),
      );
      return;
    }
    const roundId =
        typeof m.round_id === "string" && m.round_id.length <= 80
          ? m.round_id
          : "",
      challenge =
        typeof m.challenge === "string" && m.challenge.length <= 100
          ? m.challenge
          : "";
    if (!roundId || !challenge) {
      ws.send(
        JSON.stringify({
          type: "buzz_rejected",
          code: "VALIDATION_ERROR",
          reason: "round_id and challenge are required",
        }),
      );
      return;
    }
    const prior = this.rows<Receipt>(
      "SELECT id as receipt_id,client_id,team as team_name,received_at FROM receipts WHERE round_id=? AND client_id=?",
      roundId,
      meta.clientId,
    )[0];
    if (prior) {
      ws.send(
        JSON.stringify({
          type: "buzz_accepted",
          round_id: roundId,
          receipt_id: prior.receipt_id,
          received_at: prior.received_at,
          duplicate: true,
        }),
      );
      return;
    }
    const round = this.rows<Round>(
      "SELECT id,seed,commitment,opened,deadline,status,reason FROM rounds WHERE id=?",
      roundId,
    )[0];
    if (!round || round.status !== "open" || Date.now() > round.deadline) {
      if (round?.status === "open") await this.finalize(round);
      ws.send(
        JSON.stringify({
          type: "buzz_rejected",
          code: "NOT_ENABLED",
          reason: "Draw window is closed",
        }),
      );
      return;
    }
    const member = this.rows<{
      team: string;
      team_key: string;
      challenge: string | null;
    }>(
      "SELECT team,team_key,challenge FROM roster WHERE client_id=?",
      meta.clientId,
    )[0];
    if (!member || !member.challenge || member.challenge !== challenge) {
      ws.send(
        JSON.stringify({
          type: "buzz_rejected",
          code: "INVALID_CHALLENGE",
          reason: "Invalid or expired challenge",
        }),
      );
      return;
    }
    if (!this.limited(`buzz:${meta.clientId}:${roundId}`, 15)) {
      ws.send(
        JSON.stringify({
          type: "buzz_rejected",
          code: "RATE_LIMITED",
          reason: "Too many attempts",
        }),
      );
      return;
    }
    const receiptId = this.random(16),
      received = Date.now();
    try {
      this.state.storage.transactionSync(() => {
        this.run(
          "INSERT INTO receipts(id,round_id,team_key,client_id,team,received_at) VALUES(?,?,?,?,?,?)",
          receiptId,
          roundId,
          member.team_key,
          meta.clientId,
          member.team,
          received,
        );
        this.audit("buzz_receipt", member.team_key, {
          round_id: roundId,
          receipt_id: receiptId,
          received_at: received,
        });
      });
    } catch {
      const existing = this.rows<Receipt>(
        "SELECT id as receipt_id,client_id,team as team_name,received_at FROM receipts WHERE round_id=? AND client_id=?",
        roundId,
        meta.clientId,
      )[0];
      if (existing)
        ws.send(
          JSON.stringify({
            type: "buzz_accepted",
            round_id: roundId,
            receipt_id: existing.receipt_id,
            received_at: existing.received_at,
            duplicate: true,
          }),
        );
      else
        ws.send(
          JSON.stringify({
            type: "error",
            code: "RECEIPT_FAILED",
            message: "Could not persist receipt",
          }),
        );
      return;
    }
    ws.send(
      JSON.stringify({
        type: "buzz_accepted",
        round_id: roundId,
        receipt_id: receiptId,
        received_at: received,
      }),
    );
    for (const [hostSocket, hostMeta] of this.sockets)
      if (hostMeta.host)
        try {
          hostSocket.send(
            JSON.stringify({
              type: "receipt_update",
              round_id: roundId,
              receipt: {
                receipt_id: receiptId,
                client_id: meta.clientId,
                team_name: member.team,
                received_at: received,
              },
            }),
          );
        } catch {}
  }
}
