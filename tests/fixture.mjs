import EmbeddedPostgres from 'embedded-postgres';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function fixture(t) {
  const db = new EmbeddedPostgres({
    databaseDir: mkdtempSync(join(tmpdir(), 'cineseat-')),
    user: 'postgres',
    password: randomUUID(),
    port: 22000 + Math.floor(Math.random() * 10000),
    persistent: false,
    onLog: () => {},
    onError: () => {},
  });
  await db.initialise();
  await db.start();
  const clients = [];
  t.after(async () => {
    await Promise.all(clients.map((c) => c.end()));
    await db.stop();
  });
  const connect = async () => {
    const c = db.getPgClient();
    await c.connect();
    clients.push(c);
    return c;
  };
  const root = await connect();
  await root.query(`create role anon; create role authenticated; create role service_role bypassrls;
 create schema auth; create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz default now());
 create table auth.sessions(id uuid primary key,user_id uuid references auth.users);
 create function auth.jwt() returns jsonb language sql stable as
 $$ select current_setting('request.jwt.claims',true)::jsonb $$;
 create function auth.uid() returns uuid language sql stable as
 $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 grant usage on schema auth to authenticated;
 alter default privileges in schema public grant all on tables to authenticated,anon,service_role;`);
  const path = 'backend/supabase/migrations';
  for (const name of readdirSync(path)
    .filter((n) => n.endsWith('.sql'))
    .sort()) {
    try {
      await root.query(readFileSync(join(path, name), 'utf8'));
    } catch (e) {
      // The historical 070000 migration already declares this single policy.
      if (name !== '20261228210000_profiles_insert_policy.sql' || e.code !== '42710') throw e;
    }
  }
  const org = (await root.query("select id from organizations where slug='default-cinema'")).rows[0]
    .id;
  const other = randomUUID();
  await root.query("insert into organizations(id,name,slug) values($1,'Other','other')", [other]);
  const ids = Array.from({ length: 6 }, () => randomUUID());
  for (const [i, user] of ids.entries())
    await root.query('insert into auth.users values($1,$2)', [
      user,
      'person' + i + '@example.invalid',
    ]);
  const seed = () => root.query('select seed_cinema($1,$2)', [org, ids.slice(0, 4)]);
  await seed();
  await seed();
  await root.query(
    "insert into organization_members(organization_id,user_id,role) values($1,$2,'counter')",
    [other, ids[5]],
  );
  const asUser = async (id) => {
    const c = await connect();
    const session = randomUUID();
    await c.query('insert into auth.sessions values($1,$2)', [session, id]);
    const timestamp = Math.floor(Date.now() / 1000);
    const claims = {
      session_id: session,
      aal: 'aal2',
      amr: ['password', 'totp'].map((method) => ({ method, timestamp })),
    };
    await c.query('set role authenticated');
    await c.query("select set_config('request.jwt.claims',$1,false)", [claims]);
    await c.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    return c;
  };
  const users = await Promise.all(ids.map(asUser));
  const rpc = async (c, fn, op, args = {}, cinema = org) => {
    const result = await c.query('select ' + fn + '($1,$2,$3) result', [cinema, op, args]);
    return result.rows[0].result;
  };
  return { org, other, ids, users, root, rpc, asUser };
}

// Move both test slots out of the target window before shifting them together.
// Otherwise the row-level overlap check can see the other slot's original time.
export async function openSeededShows(root) {
  await root.query(`
    update shows set starts_at=starts_at+interval '3 days',ends_at=ends_at+interval '3 days'
      where show_date=cs.today();
    update shows set starts_at=now()+interval '9 hours'+(time_label::time-time '15:00'),
      ends_at=now()+interval '11 hours'+(time_label::time-time '15:00')
      where show_date=cs.today();
  `);
}
