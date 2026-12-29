const test = require('node:test'),
  assert = require('node:assert/strict');
const { seed, emails } = require('../scripts/seed-test-users');
const { randomUUID } = require('node:crypto');
test('seed refuses production and duplicate aliases and reuses existing users', async () => {
  const env = {
    NODE_ENV: 'test',
    DEFAULT_ORGANIZATION_ID: randomUUID(),
    SUPABASE_URL: 'http://localhost',
    SUPABASE_SERVICE_ROLE_KEY: randomUUID(),
  };
  for (const role of ['OWNER', 'MANAGER', 'COUNTER', 'CUSTOMER'])
    env[role + '_TEST_EMAIL'] = role.toLowerCase() + '@example.invalid';
  assert.throws(() => emails({ ...env, NODE_ENV: 'production' }), /disabled/);
  assert.throws(() => emails({ ...env, OWNER_TEST_EMAIL: env.CUSTOMER_TEST_EMAIL }), /different/);
  const users = [{ id: randomUUID(), email: env.OWNER_TEST_EMAIL }];
  const calls = [];
  const db = {
    from() {
      return this;
    },
    select() {
      return this;
    },
    eq() {
      return this;
    },
    maybeSingle() {
      return { data: { id: env.DEFAULT_ORGANIZATION_ID } };
    },
    auth: {
      admin: {
        listUsers: () => ({ data: { users } }),
        createUser: (args) => {
          assert.equal('password' in args, false);
          const user = { id: randomUUID(), email: args.email };
          users.push(user);
          return { data: { user } };
        },
      },
    },
    rpc: (fn, args) => {
      assert.equal(fn, 'seed_cinema');
      calls.push(args);
      return {};
    },
  };
  await seed(env, () => db);
  await seed(env, () => db);
  assert.equal(users.length, 4);
  assert.deepEqual(calls[0], calls[1]);
});
