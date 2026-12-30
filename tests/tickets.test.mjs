import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './fixture.mjs';
import tickets from '../backend/src/services/tickets.js';
test('ticket ownership, seat changes, rollback, reschedule limit, notifications and cancellation', async (t) => {
  const { org, users, root, rpc } = await fixture(t);
  const [, manager, , customer, other] = users;
  await root.query(
    'alter table auth.users add column email_confirmed_at timestamptz default now()',
  );
  const { films, halls, today } = await rpc(manager, 'manage_cinema', 'shows');
  const date = new Date(Date.parse(today) + 86400000 * 4).toISOString().slice(0, 10);
  const film = films[0].id,
    hall = halls[0].id;
  const plan = async (time) =>
    (
      await rpc(manager, 'manage_cinema', 'show', {
        action: 'plan',
        slots: [{ film, hall, time, date, duration: 100, format: '2D' }],
      })
    ).id;
  const from = await plan('09:00'),
    destination = await plan('14:00');
  const buy = async (show, seat) =>
    (await customer.query('select create_booking($1,$2,1,0,$3,null) b', [film, show, [seat]]))
      .rows[0].b;
  const b = await buy(from, 'A1');
  const run = (cmd, args = {}, user = customer) => rpc(user, 'my_ticket', cmd, args, b.code);
  await assert.rejects(run('read', {}, other));
  const mail = (await root.query('select ticket_delivery() m')).rows[0].m;
  assert.equal(mail.ticket.code, b.code);
  assert.equal((await tickets.pdf(mail.ticket)).slice(0, 4).toString(), '%PDF');
  await buy(destination, 'A2');
  const change = async (to, seat, src = from) => {
    const args = { from: src, destination: to, seats: [seat], accepted: true };
    const reservation = await run('hold', args);
    assert.ok(reservation.hold);
    return run('move', { ...args, hold: reservation.hold });
  };
  const args = { from, destination, seats: ['A3'], accepted: true };
  await assert.rejects(run('hold', { ...args, original: ['A4'] }), /changed/);
  const held = await run('hold', args);
  const state = async () =>
    (await root.query('select checkout_status($1,$2) s', [org, destination])).rows[0].s;
  assert.deepEqual((await state()).held, ['A3']);
  assert.ok(Date.parse(held.expires) - Date.parse(held.now) <= 300000);
  await assert.rejects(buy(destination, 'A3'));
  await assert.rejects(run('move', { ...args, hold: held.hold, seats: ['A4'] }));
  assert.deepEqual((await run('read')).seats, ['A1']);
  await run('release', { hold: held.hold });
  assert.deepEqual((await state()).held, []);
  const expired = await run('hold', args);
  await root.query("update cs.checkout_holds set expires=now()-interval '1 second'");
  await assert.rejects(run('move', { ...args, hold: expired.hold }));
  assert.deepEqual((await run('read')).seats, ['A1']);
  await change(from, 'A2');
  await assert.rejects(change(destination, 'A2'));
  assert.equal((await run('read')).show, from);
  await change(destination, 'A3');
  assert.equal((await run('read')).code, b.code);
  await assert.rejects(change(from, 'A1', destination));
  await customer.query('select cancel_test_booking($1)', [b.code]);
  assert.equal((await run('read')).status, 'cancelled');
});
