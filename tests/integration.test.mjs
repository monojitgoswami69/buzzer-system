import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertLocalTestOptIn,
  baseUrl,
  closeAll,
  createTeam,
  hostSocket,
  participantSocket,
  request,
  roomId,
} from './helpers.mjs';

const sha256 = async (value) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
};

test('real Worker round: invites, authenticated sockets, concurrent receipts, replay, proof, reconnect, and void', { timeout: 45000 }, async (t) => {
  assertLocalTestOptIn();
  const health = await fetch(new URL('/health', baseUrl));
  assert.equal(health.status, 200, 'local Worker health endpoint should be ready');

  const room = roomId();
  const sockets = [];
  t.after(async () => closeAll(sockets));
  const teams = await Promise.all(['QA Amber', 'QA Blue', 'QA Gold'].map((name) => createTeam(room, name)));

  // A redeemed one-use invite cannot create another identity.
  const reused = await request(`/api/rooms/${room}/join`, { method: 'POST', body: { invite: teams[0].invite } });
  assert.equal(reused.response.status, 401);
  assert.equal(reused.data.error, 'INVITE_INVALID');

  const participants = teams.map(({ cookie }) => {
    const socket = participantSocket(room, cookie);
    sockets.push(socket);
    return socket;
  });
  const bootstraps = await Promise.all(participants.map(async (socket) => {
    await socket.opened;
    return socket.next((message) => message.type === 'registration_bootstrap');
  }));
  assert.equal(bootstraps.length, 3);
  assert.ok(bootstraps.every((bootstrap) => bootstrap.clients.some((client) => client.is_you)));
  assert.ok(bootstraps.every((bootstrap) => bootstrap.clients.every((client) => !('client_id' in client))), 'participant snapshots must not expose server client IDs');

  const host = hostSocket(room);
  sockets.push(host);
  await host.opened;
  const hostBootstrap = await host.next((message) => message.type === 'registration_bootstrap');
  assert.equal(hostBootstrap.connected_clients_count, 3);
  assert.ok(hostBootstrap.clients.every((client) => typeof client.client_id === 'string'));
  const roster = await request(`/api/host/rooms/${room}/roster`);
  assert.equal(roster.response.status, 200);
  assert.equal(roster.data.roster.length, 3);
  assert.ok(roster.data.roster.every((entry) => entry.invite_redeemed_at !== null));

  // A participant socket cannot promote itself into a host socket.
  participants[0].send({ type: 'enable_buzzer' });
  const denied = await participants[0].next((message) => message.type === 'error');
  assert.equal(denied.code, 'UNKNOWN_MESSAGE_TYPE');

  const prepared = await request(`/api/host/rooms/${room}/prepare`, { method: 'POST', body: {} });
  assert.equal(prepared.response.status, 200);
  assert.ok(prepared.data.round_id && prepared.data.draw_commitment);
  host.send({ type: 'enable_buzzer', round_id: prepared.data.round_id });
  const enables = await Promise.all(participants.map((socket) => socket.next((message) => message.type === 'buzzer_enabled')));
  const roundIdValue = enables[0].round_id;
  assert.equal(roundIdValue, prepared.data.round_id);
  assert.ok(enables.every((message) => message.round_id === roundIdValue && message.challenge));
  assert.ok(enables.every((message) => Number.isFinite(message.deadline) && message.deadline > Date.now()));

  // Model a normal round: three legitimate participants each buzz once together.
  participants.forEach((socket, index) => socket.send({
    type: 'buzz',
    round_id: roundIdValue,
    challenge: enables[index].challenge,
  }));
  const accepted = await Promise.all(participants.map((socket) => socket.next((message) => message.type === 'buzz_accepted')));
  const receiptIds = accepted.map((message) => message.receipt_id);
  assert.equal(new Set(receiptIds).size, 3, 'each participant should have one unique receipt');
  assert.ok(accepted.every((message) => message.round_id === roundIdValue && message.duplicate !== true));

  const reveal = await host.next((message) => message.type === 'draw_reveal', 15000);
  assert.equal(reveal.round_id, roundIdValue);
  assert.equal(reveal.receipts.length, 3);
  assert.ok(reveal.receipts.every((receipt) => receiptIds.includes(receipt.receipt_id)));
  assert.ok(reveal.receipts.some((receipt) => receipt.receipt_id === reveal.selected_receipt_id));
  const expectedCommitment = await sha256(`buzzer-draw-v1:${room}:${reveal.round_id}:${reveal.seed}`);
  assert.equal(expectedCommitment, enables[0].draw_commitment, 'revealed seed must open the published commitment');
  const ids = reveal.receipts.map((receipt) => receipt.receipt_id).sort();
  const universe = 1n << 256n;
  const limit = universe - (universe % BigInt(ids.length));
  let counter = 0;
  let selected;
  while (selected === undefined) {
    const pickHash = await sha256(`buzzer-pick-v1:${reveal.seed}:${reveal.round_id}:${ids.join(',')}:${counter}`);
    const candidate = BigInt(`0x${pickHash}`);
    if (candidate < limit) selected = ids[Number(candidate % BigInt(ids.length))];
    counter++;
  }
  const expectedWinner = selected;
  assert.equal(reveal.selected_receipt_id, expectedWinner, 'winner must follow the documented committed draw');
  const auditHash = await sha256(JSON.stringify({
    round_id: reveal.round_id,
    seed: reveal.seed,
    receipts: reveal.receipts,
    selected_receipt_id: reveal.selected_receipt_id,
  }));
  assert.equal(reveal.audit_hash, auditHash, 'audit hash should cover the revealed proof');

  const proof = await request(`/api/rooms/${room}/rounds/${roundIdValue}`);
  assert.equal(proof.response.status, 200);
  assert.equal(proof.data.status, 'revealed');
  const { type: _eventType, ...revealBody } = reveal;
  assert.deepEqual(proof.data.draw_reveal, revealBody);

  // A retry after the deadline returns the persisted receipt and cannot add a second one.
  participants[0].send({ type: 'buzz', round_id: roundIdValue, challenge: enables[0].challenge });
  const replay = await participants[0].next((message) => message.type === 'buzz_accepted' && message.duplicate === true);
  assert.equal(replay.receipt_id, accepted[0].receipt_id);
  const snapshot = await request(`/api/rooms/${room}`, { cookie: teams[0].cookie });
  assert.equal(snapshot.response.status, 200);

  // A reconnect reuses its durable room cookie and restores the participant identity.
  participants[1].close();
  await participants[1].closed;
  const reconnected = participantSocket(room, teams[1].cookie);
  sockets.push(reconnected);
  await reconnected.opened;
  const reconnectBootstrap = await reconnected.next((message) => message.type === 'registration_bootstrap');
  assert.ok(reconnectBootstrap.clients.some((client) => client.is_you && client.team_name === 'QA Blue'));
  assert.ok(reconnectBootstrap.my_receipts.some((receipt) => receipt.receipt_id === accepted[1].receipt_id));
  assert.equal(reconnectBootstrap.latest_draw.round_id, roundIdValue);

  // An interrupted round is void, with no seed or selected winner disclosed.
  const secondPrepare = await request(`/api/host/rooms/${room}/prepare`, { method: 'POST', body: {} });
  assert.equal(secondPrepare.response.status, 200);
  host.send({ type: 'enable_buzzer', round_id: secondPrepare.data.round_id });
  const secondEnable = await participants[2].next((message) => message.type === 'buzzer_enabled');
  host.send({
    type: 'disable_buzzer',
    round_id: secondEnable.round_id,
    reason: 'qa interruption',
  });
  const voided = await host.next((message) => message.type === 'draw_voided');
  assert.equal(voided.round_id, secondEnable.round_id);
  assert.equal(voided.reason, 'qa interruption');
  assert.equal('seed' in voided, false);
  assert.equal('selected_receipt_id' in voided, false);

  // A quick void must not clear the next round's alarm.
  const thirdPrepare = await request(`/api/host/rooms/${room}/prepare`, { method: 'POST', body: {} });
  assert.equal(thirdPrepare.response.status, 200);
  host.send({ type: 'enable_buzzer', round_id: thirdPrepare.data.round_id });
  const thirdEnable = await participants[2].next((message) => message.type === 'buzzer_enabled');
  assert.equal(thirdEnable.round_id, thirdPrepare.data.round_id);
  let thirdReveal;
  try {
    thirdReveal = await host.next((message) => message.type === 'draw_reveal', 15000);
  } catch (cause) {
    const [roundState, hostSnapshot] = await Promise.all([
      request(`/api/rooms/${room}/rounds/${thirdEnable.round_id}`),
      request(`/api/rooms/${room}`),
    ]);
    throw new Error(`Alarm diagnosis: round=${JSON.stringify(roundState.data)}; host snapshot=${JSON.stringify(hostSnapshot.data)}; host messages=${host.messages.map((message) => message.type).join(', ')}`, { cause });
  }
  assert.equal(thirdReveal.round_id, thirdEnable.round_id);
  assert.equal(thirdReveal.receipts.length, 0);
});
