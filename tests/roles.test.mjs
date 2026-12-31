import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import admin from '../backend/src/controllers/admin.js';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const common = ['dashboard', 'bookings', 'check-in'];
const manager = [
  ...common,
  'films',
  'halls',
  'shows',
  'pricing',
  'banners',
  'customers',
  'reports',
  'audit-logs',
];
const upcoming = ['integrations', 'delete-organization'];
const roles = {
  customer: [],
  counter: [...common, 'sales'],
  manager,
  owner: [
    ...manager,
    'billing',
    'subscription',
    'staff',
    'settings',
    'branding',
    'security',
    'data-export',
    ...upcoming,
  ],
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
        {
          'banner-mode': 'banners',
          closures: 'security',
          tmdb: 'films',
          maintenance: 'sales',
          validate: 'check-in',
          checkin: 'check-in',
          cancel: 'films',
          access: 'dashboard',
        }[name] || name;
      const allowed = pages.includes(target) && !upcoming.includes(target);
      const org = randomUUID(),
        id = randomUUID();
      let called = false;
      const client = {
        auth: { getUser: async () => ({ data: { user: { id } } }) },
        rpc(fn, args) {
          assert.equal(args.p_org, org);
          if (fn === 'staff_assurance')
            return { data: role === 'customer' ? null : { role, step: 'ready', fresh: true } };
          called = true;
          return { data: {} };
        },
      };
      const req = Readable.from([
        JSON.stringify(
          name === 'sales'
            ? {
                show: 'x',
                adult: 1,
                child: 0,
                seats: ['B1'],
                method: 'cash',
                request: randomUUID(),
              }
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
      if (allowed && name === 'tmdb') {
        ctx.url.searchParams.set('q', 'Dune');
        ctx.limit = () => {
          called = true;
        };
        await assert.rejects(admin(ctx), { status: 503 }, key);
        assert.ok(called);
      } else if (allowed) {
        await admin(ctx);
        assert.equal(called, name !== 'access', key);
      } else {
        await assert.rejects(admin(ctx), { status: 403 }, key);
        assert.equal(called, false);
      }
    }
  });
}
