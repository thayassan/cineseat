import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fixture } from './fixture.mjs';

test('cinema onboarding, directory, member access, trial and prepaid renewal', async (t) => {
  const { users, root, org, ids, rpc } = await fixture(t);
  const [, manager, , customer, owner] = users;
  const create = 'select open_cinema($1,$2,$3)';
  await assert.rejects(customer.query(create, [ids[4], 'Ocean', 'ocean']), /permission denied/);
  await root.query(create, [ids[4], 'Ocean', 'ocean']);
  await assert.rejects(root.query(create, [ids[4], 'Ocean 2', 'ocean-two']), /unique/);
  const cinema = (await root.query("select resolve_cinema('ocean',$1) r", [org])).rows[0].r.id;
  assert.notEqual(cinema, org);
  const directory = async (c) => (await c.query('select cinema_directory($1) d', [org])).rows[0].d;
  assert.equal((await directory(customer)).length, 1);
  assert.equal((await directory(owner)).find((x) => x.slug === 'ocean').member, true);
  const business = (user, op = 'subscription', args = {}) =>
    rpc(user, 'cinema_business', op, args, cinema);
  await assert.rejects(business(manager, 'billing'));
  await assert.rejects(business(users[0], 'listing', { listed: true }));
  await assert.rejects(business(owner, 'listing', { listed: true }), /approved/);
  await root.query("update cs.cinema_plans set review='approved' where org=$1", [cinema]);
  const plan = await business(owner, 'listing', { listed: true });
  assert.equal(plan.mode, 'demo');
  assert.equal((await directory(customer)).length, 2);
  assert.equal(plan.hasShow, false);
  await root.query("update cs.cinema_plans set trial_end=now()-interval '1 day' where org=$1", [
    cinema,
  ]);
  assert.equal((await business(owner)).mode, 'expired');
  const renew = "select start_order($1,$2,'subscription',null,$3,'123',4500) b";
  await assert.rejects(owner.query(renew, [cinema, ids[4], 'live']), /permission denied/);
  await assert.rejects(root.query(renew, [cinema, ids[3], 'live']));
  for (const mode of ['sandbox', 'live']) {
    const { order } = (await root.query(renew, [cinema, ids[4], mode])).rows[0].b;
    const settle = "select settle_order($1,$2,'123',4500,2,$3)";
    const params = [order, mode, randomUUID()];
    await root.query(settle, params);
    const first = await business(owner);
    assert.equal(first.mode, mode === 'live' ? 'demo' : 'expired');
    await root.query(settle, params);
    assert.equal((await business(owner)).paidUntil, first.paidUntil);
  }
  assert.equal((await business(owner, 'billing')).orders.length, 2);
});

test('only verified ticket settlement can allocate paid seats, once, during the correct hold', async (t) => {
  const { users, ids, root, org, other, rpc } = await fixture(t);
  const [, manager, counter, customer, otherUser] = users;
  const s = (await rpc(manager, 'manage_cinema', 'shows')).items[0];
  await root.query(
    "update shows set show_date=cs.today()+45,starts_at=now()+interval '45 days',ends_at=now()+interval '45 days 2 hours' where id=$1",
    [s.id],
  );
  // In this isolated fixture the seeded shows belong to the billable venue.
  await root.query('update cs.platform_home set org=$1', [other]);
  await root.query("insert into cs.cinema_plans(org,sales) values($1,'live')", [org]);
  const selection = {
    show: s.id,
    hall: s.hall_id,
    film: s.film_id,
    adult: 1,
    child: 0,
    seats: ['A1'],
  };
  const { hold } = await rpc(customer, 'checkout', 'reserve', selection);
  const args = { ...selection, hold, outcome: 'success' };
  await assert.rejects(rpc(customer, 'simulate', 'confirm', args), /verified online/);
  await assert.rejects(rpc(customer, 'checkout', 'confirm', args), /verified online/);
  const start = "select start_order($1,$2,'tickets',$3,$4,'123',1) b";
  const open = (id = ids[3], h = hold, mode = 'live') =>
    root.query(start, [org, id, h, mode]).then((r) => r.rows[0].b);
  await assert.rejects(open(ids[4]));
  await assert.rejects(open(ids[3], hold, 'sandbox'));
  const { order, amount } = await open();
  assert.equal((await open()).order, order);
  assert.equal(amount, 1400);
  const sql = "select settle_order($1,'live','123',$2,$3,$4) r";
  const settle = async (id = order, price = amount, code = 2, ref = 'reference1') =>
    (await root.query(sql, [id, price, code, ref])).rows[0].r;
  await assert.rejects(customer.query(sql, [order, amount, 2, 'ref']), /permission denied/);
  await assert.rejects(settle(order, 1), /match/);
  assert.equal(await settle(order, amount, 0), 'pending');
  assert.equal(await settle(), 'paid');
  assert.equal(await settle(), 'paid');
  assert.equal(await settle(order, amount, -1), 'paid');
  const status = async (user, cinema = org) =>
    (await user.query('select order_status($1,$2) r', [cinema, order])).rows[0].r;
  await assert.rejects(status(otherUser));
  await assert.rejects(status(customer, other));
  const ticket = await status(customer);
  assert.ok(ticket.code);
  const saved = (await root.query("select * from bookings where payment_id='reference1'")).rows;
  assert.equal(saved.length, 1);
  assert.equal(saved[0].code, ticket.code);
  assert.equal(saved[0].payment_status, 'paid');
  assert.equal(saved[0].user_id, ids[3]);
  const next = await rpc(customer, 'checkout', 'reserve', { ...selection, seats: ['A2'] });
  const second = await open(ids[3], next.hold);
  await root.query("update cs.checkout_holds set expires=now()-interval '1 minute' where id=$1", [
    next.hold,
  ]);
  assert.equal(await settle(second.order, amount, 2, 'ref2'), 'review');
  assert.equal(await settle(order, amount, 2, 'duplicate'), 'review');
  assert.equal((await status(customer)).code, ticket.code);
  assert.equal(
    (await rpc(users[0], 'cinema_business', 'billing')).orders.find((o) => o.id === order)
      .extra_ref,
    'duplicate',
  );
  assert.equal(await settle(order, amount, -3), 'disputed');
  assert.equal(await settle(), 'disputed');
  assert.equal(
    (await root.query("select count(*)::int n from bookings where payment_id='ref2'")).rows[0].n,
    0,
  );
  await root.query("update cs.cinema_plans set sales='sandbox' where org=$1", [org]);
  const available = await rpc(customer, 'checkout', 'reserve', { ...selection, seats: ['A2'] });
  const testOrder = await open(ids[3], available.hold, 'sandbox');
  const notifyTest = async (id, state) =>
    (await root.query("select settle_order($1,'sandbox','123',1400,$2,'test-1') r", [id, state]))
      .rows[0].r;
  assert.equal(await notifyTest(testOrder.order, -2), 'failed');
  const retry = await open(ids[3], available.hold, 'sandbox');
  assert.notEqual(retry.order, testOrder.order);
  assert.equal(await notifyTest(retry.order, 2), 'tested');
  const testBooking = (
    await root.query(
      'select b.payment_status from bookings b join cs.orders o on o.ticket=b.id where o.id=$1',
      [retry.order],
    )
  ).rows[0];
  assert.equal(testBooking.payment_status, 'not_required');
  await root.query("update cs.cinema_plans set trial_end=now()-interval '1 day' where org=$1", [
    org,
  ]);
  await assert.rejects(
    rpc(counter, 'desk', 'sell', {
      ...selection,
      seats: ['A3'],
      method: 'cash',
      request: randomUUID(),
    }),
    /Renew/,
  );
  await assert.rejects(
    rpc(customer, 'checkout', 'reserve', { ...selection, seats: ['A3'] }),
    /paused/,
  );
  const read = (await customer.query("select my_ticket($1,'read','{}') r", [ticket.code])).rows[0]
    .r;
  assert.equal(read.payment, 'paid');
  const scoped = (user, cinema, cmd) =>
    user.query("select cinema_ticket($1,$2,$3,'{}') r", [cinema, ticket.code, cmd]);
  assert.equal((await scoped(manager, org, 'read')).rows[0].r.code, ticket.code);
  assert.equal((await scoped(customer, org, 'read')).rows[0].r.payment, 'paid');
  await assert.rejects(scoped(customer, other, 'read'), /unavailable/);
  await assert.rejects(scoped(customer, other, 'remind'), /unavailable/);
  await assert.rejects(scoped(manager, org, 'remind'), /unavailable/);
  await assert.rejects(scoped(otherUser, org, 'read'), /unavailable/);
});
