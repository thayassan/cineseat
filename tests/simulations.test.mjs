import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fixture } from './fixture.mjs';

test('simulated payments protect seats, allow retries and refund once', async (t) => {
  const { users, org, rpc, root } = await fixture(t);
  const [, manager, counter, u, v] = users;
  const run = (user, op, args) => rpc(user, 'checkout', op, args, org);
  const { items } = await rpc(manager, 'manage_cinema', 'shows', {}, org);
  const s = items[0],
    show = s.id;
  await root.query(
    "update shows set starts_at=starts_at+interval '2 days',ends_at=ends_at+interval '2 days',show_date=show_date+2 where id<>$1",
    [show],
  );
  await root.query(
    "update shows set starts_at=now()+interval '5 hours',ends_at=now()+interval '6 hours' where id=$1",
    [show],
  );
  const selection = { show, hall: s.hall_id, film: s.film_id, adult: 1, child: 0, seats: ['A1'] };
  let { hold } = await run(u, 'reserve', selection);
  const pay = (outcome, user = u) =>
    rpc(user, 'simulate', 'confirm', { ...selection, hold, outcome });
  const dashboard = (user = manager) => rpc(user, 'simulate', 'dashboard');
  await assert.rejects(dashboard(u));
  await assert.rejects(pay('success', v));
  await pay('cancelled');
  await assert.rejects(pay('success'));
  hold = (await run(u, 'reserve', selection)).hold;
  for (const outcome of ['pending', 'failed']) {
    assert.equal((await pay(outcome)).simulation, outcome);
    await assert.rejects(run(v, 'reserve', selection));
  }
  const b = await pay('success');
  assert.equal((await pay('success')).code, b.code);
  assert.equal((await dashboard()).rows.find((x) => x.state === 'success').attempts, 3);
  const ticket = (cmd, args = {}) => rpc(u, 'my_ticket', cmd, args, b.code);
  const seat = (
    await root.query("select label from seats where hall_id=$1 and seat_type='P' limit 1", [
      s.hall_id,
    ])
  ).rows[0].label;
  const move = { from: show, destination: show, seats: [seat], original: ['A1'], accepted: true };
  const quote = await ticket('hold', move);
  assert.ok(quote.upgrade > 0);
  const upgrade = (outcome, price = quote.upgrade) =>
    ticket('move', { ...move, hold: quote.hold, upgrade: price, outcome });
  await assert.rejects(upgrade('success', 1), /price/);
  await upgrade('failed');
  assert.deepEqual((await ticket('read')).seats, ['A1']);
  await upgrade('success');
  assert.deepEqual((await ticket('read')).seats, [seat]);
  await u.query('select cancel_test_booking($1)', [b.code]);
  assert.equal((await dashboard()).rows.filter((x) => x.state === 'refunded').length, 2);
});
