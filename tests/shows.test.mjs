import { randomUUID } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './fixture.mjs';
test('planner batches, stale edits, paused sales, transfers and cancellation protect paid seats', async (t) => {
  const { org, users, root, rpc } = await fixture(t);
  const [, manager, counter, customer] = users;
  const run = async (args, user = manager) =>
    rpc(
      user,
      'manage_cinema',
      'show',
      { ...(args.id ? { version: (await read({ id: args.id })).version } : {}), ...args },
      org,
    );
  const read = (args = {}) => rpc(manager, 'manage_cinema', 'shows', args, org);
  const { films, halls, today } = await read();
  const date = new Date(Date.parse(today) + 86400000 * 3).toISOString().slice(0, 10);
  const hall = halls[0].id,
    film = films[0].id;
  const slot = { date, hall, film, time: '09:00', format: '2D', duration: 130 };
  const other = { ...slot, hall: halls[1].id, film: films[1].id };
  const plan = (...slots) => run({ action: 'plan', slots });
  await assert.rejects(plan(slot, other, other), /overlap/);
  assert.equal((await read()).items.filter((s) => s.show_date === date).length, 0);
  const { id } = await plan(slot, other);
  const shows = (await read()).items.filter((s) => s.show_date === date);
  const dst = shows.find((s) => s.id !== id);
  await assert.rejects(run({ action: 'pause', id }, counter), /Access denied/);
  const edit = { ...other, film, time: '16:00', action: 'edit', id: dst.id, version: dst.version };
  await run(edit);
  await assert.rejects(run(edit), /changed/);
  const book = async (show, label) =>
    (await customer.query('select create_booking($1,$2,1,0,$3,null) b', [film, show, [label]]))
      .rows[0].b;
  const ticket = await book(id, 'A1');
  await run({ action: 'waitlist', id, contact: 'Test customer' });
  const task = (await read({ id })).followup[0];
  await run({ action: 'finish', id, task: task.id });
  assert.equal((await read({ id })).followup.length, 0);
  await run({ action: 'pause', id });
  await assert.rejects(book(id, 'A2'), /closed/);
  await assert.rejects(run({ ...slot, id, action: 'edit' }), /history/);
  await assert.rejects(run({ action: 'cancel', id }), /bookings/);
  await book(dst.id, 'A1');
  const transfer = {
    action: 'transfer',
    id,
    booking: ticket.id,
    destination: dst.id,
    destinationVersion: (await read({ id: dst.id })).version,
    seats: ['A1'],
    accepted: true,
  };
  await assert.rejects(run(transfer), /taken/);
  assert.equal((await read({ id })).bookings[0].code, ticket.code);
  await run({ ...transfer, seats: ['A2'] });
  assert.equal((await read({ id })).bookings.length, 0);
  await assert.rejects(run({ ...transfer, seats: ['A3'] }), /eligibility/);
  await run({ action: 'cancel', id, reason: 'Repair' });
  const updated = (await customer.query('select customer_ticket($1) b', [ticket.code])).rows[0].b;
  assert.equal(updated.hall, dst.hall);
  assert.deepEqual(updated.seats, ['A2']);
  assert.equal(updated.total, ticket.total);
  const extra = (await plan({ ...slot, time: '19:30' })).id;
  const sale = await rpc(
    counter,
    'desk',
    'sell',
    { show: extra, adult: 1, child: 0, method: 'cash', request: randomUUID(), seats: ['A1'] },
    org,
  );
  const resolve = { id: extra, action: 'resolve', booking: sale.id, accepted: true };
  await assert.rejects(run(resolve), /Pause/);
  await run({ id: extra, action: 'pause' });
  await run(resolve);
  const refund = (await read({ id: extra })).followup[0];
  assert.equal(refund.amount, sale.total);
  const finish = { id: extra, action: 'finish', task: refund.id };
  await assert.rejects(run(finish), /Access denied/);
  await run(finish, users[0]);
  assert.equal((await read({ id: extra })).followup.length, 0);

  const days = [4, 5].map((offset) =>
    new Date(Date.parse(today) + offset * 86400000).toISOString().slice(0, 10),
  );
  await plan(...days.map((date) => ({ ...slot, date })));
  const series = (await read()).items
    .filter((x) => days.includes(x.show_date))
    .map((x) => ({ ...slot, date: x.show_date, time: '11:00', id: x.id, version: x.version }));
  await assert.rejects(
    run({ action: 'series', slots: [series[0], { ...series[1], version: 'stale' }] }),
    /changed/,
  );
  await run({ action: 'series', slots: series });
  assert.deepEqual(
    (await read()).items.filter((x) => days.includes(x.show_date)).map((x) => x.time_label),
    ['11:00', '11:00'],
  );
});
