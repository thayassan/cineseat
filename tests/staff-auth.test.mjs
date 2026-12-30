import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fixture } from './fixture.mjs';

test('staff RPCs require the right Supabase sign-in method, live session and fresh owner verification', async (t) => {
  const { root, users, org, other, rpc } = await fixture(t);
  const [owner, manager, counter, customer] = users;
  const state = async (c) => (await c.query('select staff_assurance($1) as a', [org])).rows[0].a;
  const sid = async (c) => (await c.query("select auth.jwt()->>'session_id' as sid")).rows[0].sid;
  const now = Math.floor(Date.now() / 1000);
  async function claims(c, method, mfaAge = null, providers = ['email'], age = 0) {
    const amr = [{ method, timestamp: now - age }];
    if (mfaAge !== null) amr.push({ method: 'totp', timestamp: now - mfaAge });
    await c.query("select set_config('request.jwt.claims',$1,false)", [
      {
        session_id: await sid(c),
        amr,
        aal: mfaAge === null ? 'aal1' : 'aal2',
        app_metadata: { providers },
      },
    ]);
  }
  assert.equal(await state(customer), null);
  for (const c of [owner, manager, counter]) {
    for (const method of ['otp', 'recovery', 'magiclink']) {
      await claims(c, method, 0);
      assert.equal((await state(c)).step, 'signin');
      await assert.rejects(rpc(c, 'desk', 'dashboard'), /Access denied/);
    }
  }
  await claims(counter, 'password');
  assert.equal((await state(counter)).step, 'ready');
  await state(counter);
  assert.equal(
    (await root.query("select count(*)::int n from audit_log where action='Staff sign-in'")).rows[0]
      .n,
    1,
  );
  // Keep the seeded screenings open regardless of the test runner's local time.
  await root.query(
    "update shows set starts_at=now()+interval '9 hours'+(time_label::time-time '15:00'),ends_at=now()+interval '11 hours'+(time_label::time-time '15:00') where show_date=cs.today()",
  );
  const show = (await rpc(counter, 'desk', 'sales')).items[0].id;
  const sale = await rpc(counter, 'desk', 'sell', {
    show,
    adult: 1,
    child: 0,
    seats: ['A1'],
    method: 'cash',
    request: randomUUID(),
  });
  const ticket = async () =>
    (await manager.query('select customer_ticket($1) t', [sale.code])).rows[0].t;
  for (const c of [manager, owner]) {
    await claims(c, 'password');
    assert.equal((await state(c)).step, 'mfa');
    await assert.rejects(rpc(c, 'manage_cinema', 'reports'), /Access denied/);
    await assert.rejects(rpc(c, 'desk', 'dashboard'), /Access denied/);
  }
  assert.equal(await ticket(), null);
  await claims(manager, 'password', 0);
  assert.ok(await ticket());
  await rpc(manager, 'manage_cinema', 'reports');
  for (const c of [counter, manager]) {
    await claims(c, 'oauth', 0, ['google']);
    assert.equal((await state(c)).step, 'signin');
  }
  await claims(owner, 'oauth', 0, ['email']);
  assert.equal((await state(owner)).step, 'signin');
  await claims(owner, 'oauth', null, ['google']);
  assert.equal((await state(owner)).step, 'mfa');
  await claims(owner, 'oauth', 350, ['email', 'google']);
  assert.equal((await state(owner)).fresh, false);
  await rpc(owner, 'own_cinema', 'settings');
  await assert.rejects(rpc(owner, 'own_cinema', 'export', { dataset: 'shows' }), /Access denied/);
  await assert.rejects(rpc(owner, 'own_cinema', 'membership', {}), /Access denied/);
  await claims(owner, 'oauth', 0, ['email', 'google']);
  await rpc(owner, 'own_cinema', 'export', { dataset: 'shows' });
  await assert.rejects(rpc(owner, 'own_cinema', 'settings', {}, other), /Access denied/);
  await claims(owner, 'password', 0, ['email'], 1900);
  await root.query("update cs.staff_activity set last_seen=now()-interval '31 minutes'");
  assert.equal((await state(owner)).step, 'expired');
  await assert.rejects(rpc(owner, 'desk', 'dashboard'), /Access denied/);
  await claims(counter, 'password');
  await root.query('delete from auth.sessions where id=$1', [await sid(counter)]);
  assert.equal((await state(counter)).step, 'expired');
  await assert.rejects(rpc(counter, 'desk', 'sales'), /Access denied/);
});
