import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fixture } from './fixture.mjs';

test('PostgreSQL • repeated seed, concurrent counter and online sales, ticket checks', async (t) => {
  const { org, other, ids, users, root, asUser, rpc } = await fixture(t);
  // Keep the seeded matinees on sale even when tests run after showtime.
  await root.query(
    "update shows set starts_at=now()+interval '9 hours'+(time_label::time-time '15:00'),ends_at=now()+interval '11 hours'+(time_label::time-time '15:00') where show_date=cs.today()",
  );
  const [, manager, counter, customer, second, outsider] = users;
  const desk = (c, op, args, o) => rpc(c, 'desk', op, args, o);
  const shows = (await desk(counter, 'sales')).items;
  assert.equal(shows.length, 2);
  const show = shows[0].id;
  const sale = (seat) => ({
    show,
    adult: 1,
    child: 0,
    method: 'cash',
    request: randomUUID(),
    seats: [seat],
    total: 1,
  });
  await assert.rejects(desk(customer, 'sell', sale('A1')), /Access denied/);
  await assert.rejects(desk(manager, 'sell', sale('A1')), /Access denied/);
  await assert.rejects(
    customer.query('select seed_cinema($1,$2)', [org, ids.slice(0, 4)]),
    /permission denied/,
  );
  await assert.rejects(customer.query('insert into bookings default values'), /permission denied/);
  const concurrent = await asUser(ids[2]);
  const race = async (a, b) => {
    const results = await Promise.allSettled([a, b]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(results.find((r) => r.status === 'rejected').reason.code, '23505');
  };
  const a = sale('A1');
  const receipt = await desk(counter, 'sell', a);
  assert.equal(receipt.total, 1400);
  assert.equal((await desk(counter, 'sell', a)).id, receipt.id);
  const bk = (await root.query('select * from bookings where id=$1', [receipt.id])).rows[0];
  assert.equal(bk.user_id, null);
  assert.equal(bk.sold_by, ids[2]);
  assert.equal(bk.organization_id, org);
  await race(desk(counter, 'sell', sale('A2')), desk(concurrent, 'sell', sale('A2')));
  const online = (seat) =>
    customer.query('select create_booking($1,$2,1,0,$3,null) receipt', [
      'demo-' + org + '-1',
      show,
      [seat],
    ]);
  await race(desk(counter, 'sell', sale('A3')), online('A3'));
  const ticket = (await online('A4')).rows[0].receipt;
  const view = async (c) =>
    (await c.query('select customer_ticket($1) result', [ticket.code])).rows[0].result;
  assert.ok(await view(customer));
  assert.ok(await view(manager));
  assert.equal(await view(second), null);
  assert.equal(await view(outsider), null);
  const args = { code: receipt.code };
  await assert.rejects(desk(outsider, 'checkin', args, other), /not found/);
  await assert.rejects(desk(outsider, 'checkin', args), /Access denied/);
  await root.query('update shows set show_date=cs.today()+1 where id=$1', [show]);
  await assert.rejects(desk(counter, 'checkin', args), /another date/);
  await root.query('update shows set show_date=cs.today() where id=$1', [show]);
  await desk(counter, 'validate', args);
  await desk(counter, 'checkin', args);
  await assert.rejects(desk(counter, 'checkin', args), /already/);
  assert.equal(
    (await root.query('select count(*)::int n from audit_log where entity_id=$1', [receipt.id]))
      .rows[0].n,
    2,
  );
  assert.equal((await desk(counter, 'dashboard')).items[0].taken.length, 4);
});
