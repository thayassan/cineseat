import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fixture, openSeededShows } from './fixture.mjs';

const run = async (c, op = 'read', args = {}) =>
  (await c.query('select platform_console($1,$2) a', [op, args])).rows[0].a;
async function setup(t) {
  const f = await fixture(t);
  const { root, users, ids, other } = f;
  await root.query('insert into cs.platform_admins(principal) values ($1)', [ids[0]]);
  await root.query(
    "insert into organization_members(organization_id,user_id,role) values($1,$2,'owner')",
    [other, ids[4]],
  );
  await root.query('insert into cs.cinema_plans(org,founder) values($1,$2)', [other, ids[4]]);
  const read = () => run(users[0]);
  const item = async () => (await read()).cinemas.find((x) => x.id === other);
  const act = async (op, args = {}) =>
    run(users[0], op, {
      id: other,
      reason: 'Operator request',
      revision: (await item()).revision,
      ...args,
    });
  return { ...f, read, item, act };
}

test('platform allowlist, owner, session, fresh authenticator, private fields and permanent exemption', async (t) => {
  const { root, users, org, read, act, ids } = await setup(t);
  const [owner, ...rest] = users;
  const access = async () =>
    (await owner.query('select staff_assurance($1) a', [org])).rows[0].a;
  assert.equal((await access()).platform, true);
  assert.equal((await access()).planNotice, null);
  for (const u of rest) {
    await assert.rejects(run(u), { code: '42501' });
    await assert.rejects(run(u, 'extend', { days: 7 }), { code: '42501' });
  }
  await assert.rejects(owner.query('select * from cs.platform_admins'), { code: '42501' });
  await assert.rejects(root.query('insert into cs.cinema_plans(org) values($1)', [org]), /exempt/);
  await assert.rejects(act('pause', { id: org }), /exempt/);
  assert.equal((await read()).cinemas.find((c) => c.id === org).exempt, true);
  const old = (await owner.query('select auth.jwt() j')).rows[0].j;
  const claims = async (c) => owner.query("select set_config('request.jwt.claims',$1,false)", [c]);
  await claims({ ...old, aal: 'aal1' });
  assert.deepEqual(await read(), { step: 'mfa' });
  await claims({
    ...old,
    amr: old.amr.map((a) => (a.method === 'totp' ? { ...a, timestamp: a.timestamp - 360 } : a)),
  });
  assert.deepEqual(await act('pause'), { step: 'reauth' });
  assert.equal((await read()).events.length, 0);
  await claims({ ...old, session_id: randomUUID() });
  assert.deepEqual(await read(), { step: 'expired' });
  await claims(old);
  await root.query('delete from cs.platform_admins where principal=$1', [ids[0]]);
  assert.equal((await access()).platform, false);
  await assert.rejects(read(), { code: '42501' });
});

test('trial, review and no-charge renewals are atomic and audited, with stale requests rejected', async (t) => {
  const { root, act, item, read, other, users, rpc } = await setup(t);
  const trial = await item();
  assert.equal(trial.review, 'pending');
  const assurance = (await users[4].query('select staff_assurance($1) a', [other])).rows[0].a;
  assert.equal(assurance.platform, false);
  assert.equal(assurance.planNotice.days, 14);
  await assert.rejects(act('approve', { reason: ' ' }), /reason/);
  await act('approve');
  await rpc(users[4], 'cinema_business', 'listing', { listed: true }, other);
  const revision = (await item()).revision;
  const race = await Promise.allSettled([
    act('extend', { days: 7, revision }),
    act('extend', { days: 7, revision }),
  ]);
  assert.equal(race.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal(Date.parse((await item()).trial) - Date.parse(trial.trial), 7 * 86400000);
  await assert.rejects(act('extend', { days: -3 }), /extension/);
  const until = new Date(Date.now() + 45 * 86400000).toISOString().slice(0, 10);
  await act('extend', { until });
  assert.equal((await item()).deadline.slice(0, 10), until);
  await act('manual', { months: 1 });
  const end = (await item()).deadline;
  assert.equal((await item()).status, 'Manual');
  await act('complimentary', { months: 3 });
  assert.ok(Date.parse((await item()).deadline) > Date.parse(end));
  assert.equal((await item()).paidUntil, null);
  assert.equal((await root.query('select count(*) from cs.orders')).rows[0].count, '0');
  await act('reject');
  assert.equal((await item()).listed, false);
  assert.equal((await item()).mode, 'off');
  await act('approve');
  await act('archive');
  await assert.rejects(act('extend', { days: 7 }), /Restore/);
  await act('restore');
  assert.equal((await item()).mode, 'demo');
  assert.equal((await read()).events.length, 9);
  assert.equal((await read()).events[0].reason, 'Operator request');
});

test('package changes keep existing staff and constrain new additions', async (t) => {
  const { read, act, users, rpc, root, other, ids } = await setup(t);
  const k = (await read()).packages.find((k) => k.name === 'Starter');
  await act('package', { ...k, package: k.name, staff: 1, price: 500 });
  await act('assign', { package: k.name });
  await assert.rejects(
    root.query(
      "insert into organization_members(organization_id,user_id,role) values($1,$2,'counter')",
      [other, ids[1]],
    ),
    /staff limit/,
  );
  await assert.rejects(rpc(users[4], 'manage_cinema', 'reports', {}, other), /Reports/);
  await assert.rejects(rpc(users[4], 'own_cinema', 'save_branding', {}, other), /Brand/);
  const summary = await rpc(users[4], 'cinema_business', 'subscription', {}, other);
  assert.equal(summary.limits.staff, 1);
  assert.equal(summary.limits.price, undefined);
  assert.equal((await read()).cinemas.find((x) => x.id === other).staff, 2);
});

test('plan hall limits count distinct halls and allow revisions of the same layout', async (t) => {
  const { root, other, act, item } = await setup(t);
  await act('assign', { package: 'Starter' });
  const layout = (family, revision) =>
    root.query(
      `insert into public.halls(id,organization_id,name,rows,prices,family,revision)
       values ($1,$2,'Studio',array['SS'],'{}',$3,$4)`,
      [randomUUID(), other, family, revision],
    );
  await layout('screen', 1);
  await layout('screen', 2);
  assert.equal((await item()).halls, 1);
  await assert.rejects(layout('another-screen', 1), /hall limit/);
  await act('assign', { package: 'Professional' });
  await layout('another-screen', 1);
  assert.equal((await item()).halls, 2);
});

test('reminders are owner-only, leased, idempotent and replaced when access changes', async (t) => {
  const { root, users, act, read, other } = await setup(t);
  const claim = async (id = null) =>
    (await root.query('select plan_delivery($1) as mail', [id])).rows[0].mail;
  await assert.rejects(users[0].query('select plan_delivery(null)'), { code: '42501' });
  assert.equal((await read()).mail.length, 5);
  const welcome = await claim();
  assert.equal(welcome.kind, 'welcome');
  assert.equal(welcome.to, 'person4@example.invalid');
  assert.equal(await claim(), null);
  await claim(welcome.id);
  await act('extend', { days: 14 });
  assert.equal((await read()).mail.length, 5);
  for (const [days, kind] of [
    [6, 'week'],
    [2, 'three'],
    [0.5, 'tomorrow'],
    [-0.1, 'expired'],
  ]) {
    await root.query(
      "update cs.cinema_plans set trial_end=now()+$1*interval '1 day' where org=$2",
      [days, other],
    );
    const mail = await claim();
    assert.equal(mail.kind, kind);
    await claim(mail.id);
    assert.equal(await claim(), null);
  }
  await act('extend', { days: 7 });
  assert.equal((await read()).cinemas.find((c) => c.id === other).status, 'Trial');
});

test('pausing blocks new online and desk sales but tickets, seat allocation and admission survive', async (t) => {
  const { root, org, other, ids, users, rpc } = await fixture(t);
  await openSeededShows(root);
  await root.query('update cs.platform_home set org=$1', [other]);
  await root.query(
    "insert into organization_members(organization_id,user_id,role) values($1,$2,'owner')",
    [other, ids[0]],
  );
  await root.query('insert into cs.platform_admins(principal) values($1)', [ids[0]]);
  await root.query('insert into cs.cinema_plans(org) values($1)', [org]);
  const [owner, , counter, customer] = users;
  const desk = (op, args) => rpc(counter, 'desk', op, args);
  const show = (await desk('sales')).items[0].id;
  const sale = (seat) =>
    desk('sell', {
      show,
      adult: 1,
      child: 0,
      method: 'cash',
      request: randomUUID(),
      seats: [seat],
    });
  const ticket = await sale('A1');
  await run(owner, 'pause', { id: org, revision: 0, reason: 'Testing suspension' });
  await assert.rejects(sale('A2'), /paused/);
  await assert.rejects(
    customer.query('select create_booking($1,$2,1,0,$3,null)', [
      'demo-' + org + '-1',
      show,
      ['A3'],
    ]),
    /paused/,
  );
  assert.equal(
    (
      await root.query('select count(*) from booking_seats where booking_id=$1 and not released', [
        ticket.id,
      ])
    ).rows[0].count,
    '1',
  );
  await root.query('update shows set show_date=cs.today() where id=$1', [show]);
  await desk('checkin', { code: ticket.code });
  await run(owner, 'resume', { id: org, revision: 1, reason: 'Restored sales' });
  assert.ok((await sale('A2')).code);
});
