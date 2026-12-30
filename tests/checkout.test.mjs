import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fixture } from './fixture.mjs';

test('exclusive countdown, refresh, release, confirmation and separate counter cutoff', async (t) => {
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
    "update shows set show_date=((now()+interval '1 hour') at time zone 'Asia/Colombo')::date,starts_at=now()+interval '1 hour',ends_at=now()+interval '2 hours' where id=$1",
    [show],
  );
  const current = (await rpc(manager, 'manage_cinema', 'shows', {}, org)).items.find(
    (x) => x.id === show,
  );
  await rpc(
    manager,
    'manage_cinema',
    'show',
    { action: 'window', id: show, version: current.version, onlineMinutes: -5, counterMinutes: 20 },
    org,
  );
  const status = (await root.query('select checkout_status($1,$2) as data', [org, show])).rows[0]
    .data;
  assert.equal(Date.parse(status.deadline), Date.parse(current.starts_at) - 300000);
  const selection = { show, hall: s.hall_id, film: s.film_id, adult: 1, child: 0, seats: ['A1'] };
  const hold = (user) => run(user, 'reserve', selection);
  const sell = (label) =>
    rpc(
      counter,
      'desk',
      'sell',
      { show, adult: 1, child: 0, seats: [label], method: 'cash', request: randomUUID() },
      org,
    );
  const race = await Promise.allSettled([hold(u), hold(v)]);
  assert.equal(race.filter((x) => x.status === 'fulfilled').length, 1);
  const [owner, other] = race[0].status === 'fulfilled' ? [u, v] : [v, u];
  const reservation = race.find((x) => x.status === 'fulfilled').value;
  assert.equal((await hold(owner)).expires, reservation.expires);
  assert.equal(Date.parse(reservation.expires) - Date.parse(reservation.now) > 295000, true);
  await assert.rejects(sell('A1'), /another checkout/);
  const args = { ...selection, hold: reservation.hold };
  await assert.rejects(run(other, 'confirm', args), /expired/);
  await root.query("update cs.checkout_holds set expires=now()-interval '1 second'");
  await assert.rejects(run(owner, 'confirm', args), /expired/);
  const retry = await hold(other);
  await run(other, 'release', { show, hold: retry.hold });
  const fresh = await hold(owner);
  const ticket = await run(owner, 'confirm', { ...selection, hold: fresh.hold });
  assert.deepEqual(ticket.seats, ['A1']);
  await assert.rejects(run(owner, 'confirm', { ...selection, hold: fresh.hold }), /expired/);
  await assert.rejects(hold(other), /available/);
  await root.query(
    "update shows set show_date=((now()-interval '9 minutes') at time zone 'Asia/Colombo')::date,starts_at=now()-interval '9 minutes',online_minutes=10,counter_minutes=15,sale_close=null where id=$1",
    [show],
  );
  const last = await run(u, 'reserve', { ...selection, seats: ['A2'] });
  assert.ok(Date.parse(last.expires) - Date.parse(last.now) <= 60000);
  await root.query("update shows set show_date=((now()-interval '11 minutes') at time zone 'Asia/Colombo')::date,starts_at=now()-interval '11 minutes' where id=$1", [show]);
  await assert.rejects(
    run(u, 'confirm', { ...selection, seats: ['A2'], hold: last.hold }),
    /closed/,
  );
  await sell('A3');
  await root.query("update shows set show_date=((now()-interval '16 minutes') at time zone 'Asia/Colombo')::date,starts_at=now()-interval '16 minutes' where id=$1", [show]);
  await assert.rejects(sell('A4'), /closed/);
});
