import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './fixture.mjs';
test('account settings are private and closure requests preserve tickets', async (t) => {
  const { rpc, root, users, ids } = await fixture(t);
  const run = (i, op, args = {}) => rpc(users[i], 'account_options', op, args);
  const r = await run(3, 'read');
  assert.equal(r.sessions.length, 1);
  assert.equal(r.sessions[0].current, true);
  await assert.rejects(run(3, 'request'));
  await run(3, 'request', { confirm: 'DELETE' });
  assert.equal((await run(4, 'read')).requested, null);
  await assert.rejects(run(1, 'requests'));
  assert.equal((await run(0, 'requests')).items.length, 1);
  await run(3, 'withdraw');
  assert.equal((await run(0, 'requests')).items.length, 0);
  await root.query(
    'insert into profiles(id,preferences) values($1,$2) on conflict(id) do update set preferences=excluded.preferences',
    [ids[3], { reminders: true }],
  );
  const { films, halls, today } = await rpc(users[1], 'manage_cinema', 'shows');
  const date = new Date(Date.parse(today) + 6 * 86400000).toISOString().slice(0, 10);
  const film = films[0].id;
  const { id } = await rpc(users[1], 'manage_cinema', 'show', {
    action: 'plan',
    slots: [{ date, time: '14:00', duration: 90, film, hall: halls[0].id, format: '2D' }],
  });
  const b = (await users[3].query('select create_booking($1,$2,1,0,$3,null) b', [film, id, ['A1']]))
    .rows[0].b;
  await assert.rejects(run(3, 'request', { confirm: 'DELETE' }), /active tickets/);
  const ticket = await rpc(users[3], 'my_ticket', 'read', {}, b.code);
  assert.equal(ticket.reminders, true);
  assert.equal(ticket.status, 'confirmed');
});
