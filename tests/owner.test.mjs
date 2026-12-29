import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './fixture.mjs';
test('owner access, suspension, settings, exports and simultaneous demotions', async (t) => {
  const { org, other, ids, users, root, rpc } = await fixture(t);
  const [owner, manager, counter, customer, extra] = users;
  const run = (op, args = {}, user = owner, o = org) => rpc(user, 'own_cinema', op, args, o);
  for (const op of [
    'settings',
    'branding',
    'security',
    'staff',
    'data-export',
    'export',
    'membership',
    'security_change',
  ]) {
    for (const user of [manager, counter, customer])
      await assert.rejects(run(op, {}, user), /Access denied/);
    await assert.rejects(run(op, {}, owner, other), /Access denied/);
  }
  const membership = (action, id, role, user) => run('membership', { action, id, role }, user);
  await assert.rejects(membership('remove', ids[0]), /at least one/);
  await assert.rejects(membership('change', ids[0], 'manager'), /at least one/);
  await assert.rejects(run('security_change', { action: 'suspend', id: ids[0] }), /cannot/);
  await assert.rejects(
    owner.query("update organization_members set role='counter'"),
    /permission denied/,
  );
  await run('security_change', { action: 'suspend', id: ids[1] });
  await assert.rejects(rpc(manager, 'manage_cinema', 'reports'), /Access denied/);
  await run('security_change', { action: 'resume', id: ids[1] });
  await rpc(manager, 'manage_cinema', 'reports');
  await run('save_settings', { name: 'Studio', default_language: 'ta' });
  assert.equal((await run('settings')).name, 'Studio');
  await run('save_branding', {
    primary_color: '#BBFFFF',
    secondary_color: '#112233',
    logo_url: '/logos/brand.png',
  });
  assert.equal((await run('branding')).primary_color, '#BBFFFF');
  await assert.rejects(run('save_branding', { primary_color: 'bad' }), /colours/);
  assert.equal((await run('data-export')).shows, 2);
  for (const dataset of ['shows', 'events', 'bookings']) {
    const result = await run('export', { dataset });
    assert.ok(Array.isArray(result.items));
  }
  await membership('remove', ids[2]);
  await assert.rejects(rpc(counter, 'desk', 'sales'), /Access denied/);
  const invite = (i, role) =>
    run('membership', { action: 'invite', email: 'person' + i + '@example.invalid', role });
  await invite(2, 'manager');
  await membership('change', ids[2], 'counter');
  await invite(4, 'owner');
  assert.equal((await run('staff')).items.length, 4);
  await assert.rejects(invite(4, 'manager'), /Already/);
  const results = await Promise.allSettled([
    membership('change', ids[0], 'counter'),
    membership('remove', ids[4], null, extra),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(
    (
      await root.query(
        "select count(*)::int n from organization_members where role='owner' and revoked_at is null",
      )
    ).rows[0].n,
    1,
  );
});
