import WebSocket from 'ws';

export const baseUrl = process.env.BUZZER_TEST_BASE_URL ?? 'http://localhost:8787';

export function assertLocalTestOptIn() {
  if (process.env.BUZZER_TEST_LOCAL !== 'true') {
    throw new Error('Refusing to run integration traffic without BUZZER_TEST_LOCAL=true.');
  }
  const url = new URL(baseUrl);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error(`Refusing non-local target: ${url.origin}`);
  }
}

export const roomId = (prefix = 'qa') => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export async function request(path, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  const response = await fetch(new URL(path, baseUrl), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data;
  try { data = await response.json(); } catch { data = await response.text(); }
  return { response, data };
}

export function participantCookie(response) {
  const header = response.headers.get('set-cookie');
  if (!header) throw new Error('Join response did not set a participant session cookie.');
  const match = /(?:^|[,;\s])buzzer_session=([^;,]+)/.exec(header);
  if (!match) throw new Error('Join response did not include buzzer_session.');
  return `buzzer_session=${match[1]}`;
}

export class Socket {
  constructor(path, { cookie, host = false } = {}) {
    this.messages = [];
    this.waiters = [];
    const url = new URL(path, baseUrl);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const headers = {};
    if (cookie) headers.cookie = cookie;
    this.ws = new WebSocket(url, {
      origin: new URL(baseUrl).origin,
      headers,
      handshakeTimeout: 5000,
    });
    this.opened = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WebSocket open timed out')), 6000);
      this.ws.once('open', () => { clearTimeout(timer); resolve(); });
      this.ws.once('error', (error) => { clearTimeout(timer); reject(error); });
    });
    this.closed = new Promise((resolve) => this.ws.once('close', (code, reason) => resolve({ code, reason: reason.toString() })));
    this.ws.on('message', (raw) => {
      let message;
      try { message = JSON.parse(raw.toString()); } catch { message = { type: 'invalid_json', raw: raw.toString() }; }
      Object.defineProperty(message, '_receivedAtMs', { value: performance.now() });
      this.messages.push(message);
      for (const wake of this.waiters.splice(0)) wake();
    });
    void host;
  }

  send(message) {
    if (this.ws.readyState !== WebSocket.OPEN) throw new Error('Cannot send on a closed WebSocket.');
    this.ws.send(JSON.stringify(message));
  }

  async next(predicate, timeoutMs = 5000) {
    const existing = this.messages.findIndex(predicate);
    if (existing >= 0) return this.messages.splice(existing, 1)[0];
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      await new Promise((resolve) => {
        const remaining = Math.max(1, timeoutMs - (Date.now() - start));
        const timer = setTimeout(resolve, remaining);
        this.waiters.push(() => { clearTimeout(timer); resolve(); });
      });
      const index = this.messages.findIndex(predicate);
      if (index >= 0) return this.messages.splice(index, 1)[0];
    }
    throw new Error(`Timed out waiting for WebSocket message (received: ${this.messages.map((m) => m.type).join(', ') || 'none'})`);
  }

  close() { if (this.ws.readyState < WebSocket.CLOSING) this.ws.close(); }
}

export function participantSocket(room, cookie) {
  return new Socket(`/api/rooms/${room}/socket`, { cookie });
}

export function hostSocket(room) {
  return new Socket(`/api/host/rooms/${room}/socket`, { host: true });
}

export async function createTeam(room, team) {
  const added = await request(`/api/host/rooms/${room}/roster`, { method: 'POST', body: { team_name: team } });
  if (added.response.status !== 201) throw new Error(`Roster add failed for ${team}: ${JSON.stringify(added.data)}`);
  const issued = await request(`/api/host/rooms/${room}/invites`, { method: 'POST', body: { team_name: team } });
  if (issued.response.status !== 201) throw new Error(`Invite creation failed for ${team}: ${JSON.stringify(issued.data)}`);
  const joined = await request(`/api/rooms/${room}/join`, { method: 'POST', body: { invite: issued.data.invite } });
  if (!joined.response.ok || joined.data.team_name !== team) throw new Error(`Join failed for ${team}: ${JSON.stringify(joined.data)}`);
  return { cookie: participantCookie(joined.response), invite: issued.data.invite };
}

export async function hostSend(host, message) {
  host.send(message);
}

export async function closeAll(sockets) {
  for (const socket of sockets) socket.close();
  await Promise.all(sockets.map((socket) => socket.closed));
}
