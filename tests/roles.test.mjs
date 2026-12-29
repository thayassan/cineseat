import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import admin from '../backend/src/controllers/admin.js';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const common = ['dashboard', 'bookings', 'check-in'];
const manager = [...common, 'films', 'halls', 'shows', 'pricing', 'customers', 'reports', 'audit-logs'];
const upcoming = ['billing', 'subscription', 'integrations', 'delete-organization'];
const roles = {
  customer: [],
  counter: [...common, 'sales'],
  manager,
  owner: [...manager, 'staff', 'settings', 'branding', 'security', 'data-export', ...upcoming],
};
const context = { app: { addEventListener() {} }, addEventListener() {} };
const permissions = vm.runInNewContext(
  readFileSync('frontend/src/pages/admin.js', 'utf8') + ';ADMIN_PERMISSIONS',
  context,
);
for (const [role, pages] of Object.entries(roles)) {
  test(role + ' allowed and blocked pages and API operations', async () => {
    const paths = pages.map((p) => (p === 'dashboard' ? '/admin' : '/admin/' + p));
    assert.deepEqual([...(permissions[role] || [])].sort(), paths.sort());
    for (const key of Object.keys(admin.routes)) {
      const [method, name] = key.split(' ');
      const target =
        { validate: 'check-in', checkin: 'check-in', cancel: 'films', access: 'dashboard' }[name] ||
        name;
      const allowed = pages.includes(target) && !upcoming.includes(target);
      const org = randomUUID(),
        id = randomUUID();
      let called = false;
      const client = {
        auth: { getUser: async () => ({ data: { user: { id } } }) },
        from(table) {
          assert.equal(table, 'organization_members');
          return this;
        },
        select() {
          return this;
        },
        eq(k, v) {
          if (k === 'organization_id') assert.equal(v, org);
          if (k === 'user_id') assert.equal(v, id);
          return this;
        },
        is() {
          return this;
        },
        maybeSingle: async () => ({ data: role === 'customer' ? null : { role } }),
        rpc(fn, args) {
          assert.equal(args.p_org, org);
          called = true;
          return { data: {} };
        },
      };
      const req = Readable.from([
        JSON.stringify(
          name === 'sales'
            ? { show: 'x', adult: 1, child: 0, seats: ['B1'], method: 'cash', request: randomUUID() }
            : {},
        ),
      ]);
      req.method = method;
      req.headers = { cookie: 'sid=' + randomUUID(), 'content-type': 'application/json' };
      const ctx = {
        req,
        res: { writeHead() {}, end() {} },
        url: new URL('http://localhost/api/admin/' + name),
        cfg: { organizationId: org },
        supabase: { client: () => client },
      };
      if (allowed) {
        await admin(ctx);
        assert.equal(called, name !== 'access', key);
      } else {
        await assert.rejects(admin(ctx), { status: 403 }, key);
        assert.equal(called, false);
      }
    }
  });
}
