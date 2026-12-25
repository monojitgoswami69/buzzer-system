import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import {
  assertLocalTestOptIn,
  closeAll,
  createTeam,
  hostSocket,
  participantSocket,
  request,
  roomId,
} from './helpers.mjs';

assertLocalTestOptIn();
const statePath = process.env.BUZZER_RESTART_STATE ?? '/private/tmp/buzzer-next-gen-restart.json';
const mode = process.argv[2];

if (mode === 'prepare') {
  const room = roomId('restart');
  const team = await createTeam(room, 'Restart Recovery Team');
  const host = hostSocket(room);
  const participant = participantSocket(room, team.cookie);
  await Promise.all([host.opened, participant.opened]);
  await Promise.all([
    host.next((message) => message.type === 'registration_bootstrap'),
    participant.next((message) => message.type === 'registration_bootstrap'),
  ]);
  const prepared = await request(`/api/host/rooms/${room}/prepare`, { method: 'POST', body: {} });
  assert.equal(prepared.response.status, 200);
  host.send({ type: 'enable_buzzer', round_id: prepared.data.round_id });
  const enabled = await participant.next((message) => message.type === 'buzzer_enabled');
  await writeFile(statePath, JSON.stringify({ room, cookie: team.cookie, round_id: enabled.round_id }), { mode: 0o600 });
  console.log(JSON.stringify({ mode, room, roundId: enabled.round_id, deadline: enabled.deadline, statePath }));
  await closeAll([host, participant]);
} else if (mode === 'check') {
  const state = JSON.parse(await readFile(statePath, 'utf8'));
  const participant = participantSocket(state.room, state.cookie);
  try {
    await participant.opened;
    const bootstrap = await participant.next((message) => message.type === 'registration_bootstrap');
    assert.equal(bootstrap.status, 'disabled');
    assert.equal(bootstrap.voided_round_id, state.round_id);
    assert.equal(bootstrap.void_reason, 'worker_restarted');
    assert.equal(bootstrap.latest_draw.round_id, state.round_id);
    assert.equal(bootstrap.latest_draw.reason, 'worker_restarted');
    const proof = await request(`/api/rooms/${state.room}/rounds/${state.round_id}`);
    assert.equal(proof.response.status, 200);
    assert.equal(proof.data.status, 'void');
    assert.equal(proof.data.reason, 'worker_restarted');
    console.log(JSON.stringify({ mode, room: state.room, roundId: state.round_id, recoveredAs: proof.data.status, reason: proof.data.reason }));
  } finally {
    await closeAll([participant]);
  }
} else {
  throw new Error('Run prepare, restart Wrangler, then run check.');
}
