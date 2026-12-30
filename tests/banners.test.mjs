import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './fixture.mjs';

test('banner publishing respects the cinema, staff assurance and Colombo dates', async (t) => {
  const { users, org, other, rpc, root } = await fixture(t);
  const edit = (user, data, cinema = org) =>
    rpc(users[user], 'edit_banners', 'save_banner', data, cinema);
  const active = async () =>
    (await root.query('select active_banners($1) items', [org])).rows[0].items;
  assert.equal((await rpc(users[1], 'banner_mode', 'read')).mode, 'Smart');
  await assert.rejects(rpc(users[3], 'banner_mode', 'set_mode', { mode: 'Manual' }));
  assert.equal((await rpc(users[1], 'banner_mode', 'set_mode', { mode: 'Manual' })).mode, 'Manual');
  assert.equal((await rpc(users[1], 'banner_mode', 'read')).mode, 'Manual');
  const { items, today } = await rpc(users[1], 'edit_banners', 'banners');
  const a = {
    id: items[0].id,
    enabled: true,
    seconds: 7,
    priority: 20,
    starts: today,
    ends: today,
  };
  const b = { ...a, id: items[1].id, priority: 1 };
  for (const i of [2, 3, 5]) await assert.rejects(edit(i, a), { code: '42501' });
  await assert.rejects(edit(1, a, other), { code: '42501' });
  await assert.rejects(edit(1, { ...a, seconds: 1 }), { code: '23514' });
  await assert.rejects(edit(1, { ...a, mobile: 'bad media' }), { code: '23514' });
  await edit(1, a);
  await edit(0, b);
  assert.deepEqual(
    (await active()).map((x) => x.film),
    [b.id, a.id],
  );
  await edit(1, { ...b, enabled: false });
  await edit(1, { ...a, starts: '2000-01-01', ends: '2001-01-01' });
  assert.deepEqual(await active(), []);
  assert.equal(
    (await root.query("select count(*) from audit_log where action='save_banner'")).rows[0].count,
    '4',
  );
});
