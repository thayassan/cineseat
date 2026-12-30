import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './fixture.mjs';
test('manager scheduling, prices, customers, reports, cancellation and scoped history', async (t) => {
  const { org, other, users, root, rpc } = await fixture(t);
  const [owner, manager, counter, customer] = users;
  const run = (op, args = {}, c = manager, o = org) => rpc(c, 'manage_cinema', op, args, o);
  for (const op of [
    'films',
    'halls',
    'pricing',
    'customers',
    'shows',
    'reports',
    'audit-logs',
    'cancel',
  ]) {
    await assert.rejects(run(op, {}, counter), /Access denied/);
    await assert.rejects(run(op, {}, owner, other), /Access denied/);
    await run(op === 'cancel' ? 'films' : op);
  }
  const film = (
    await run('film', {
      action: 'save',
      title: 'Local sample',
      genre: 'Drama',
      language: 'Tamil',
      runtime: 95,
    })
  ).id;
  const hall = (await run('hall', { action: 'save', name: 'Test Hall', rows: ['WW.S', 'PP.P'] }))
    .id;
  const { today } = await run('shows');
  const form = { action: 'save', film, hall, date: today, time: '15:00', duration: 100 };
  const show = (await run('show', form)).id;
  await assert.rejects(run('show', { ...form, time: '15:30' }), /overlapping/);
  await assert.rejects(run('film', { action: 'archive', id: film }), /scheduled/);
  await run('price', { id: hall, Sadult: 500, Schild: 300, Padult: 600, Pchild: 450 });
  const buy = () =>
    customer.query('select create_booking($1,$2,1,1,$3,null) b', [film, show, ['A1', 'B1']]);
  const b = (await buy()).rows[0].b;
  assert.equal(b.total, 950);
  assert.equal((await run('customers')).items.length, 1);
  assert.equal((await run('reports')).items[0].total, 950);
  await assert.rejects(run('show', { action: 'cancel', id: show }), /bookings/);
  await assert.rejects(run('cancel', { id: b.id }, counter), /Access denied/);
  await run('cancel', { id: b.id });
  assert.equal((await run('reports')).items.length, 0);
  assert.equal(
    (await root.query('select count(*)::int n from booking_seats where released')).rows[0].n,
    2,
  );
  const next = (await buy()).rows[0].b;
  await root.query(
    "update shows set show_date=cs.today()+1,starts_at=now()+interval '1 day',ends_at=now()+interval '1 day 2 hours' where id=$1",
    [show],
  );
  await assert.rejects(
    users[4].query('select cancel_test_booking($1)', [next.code]),
    /cannot be cancelled/,
  );
  await customer.query('select cancel_test_booking($1)', [next.code]);
  await run('show', { action: 'cancel', id: show });
  await run('film', { action: 'archive', id: film });
  await run('hall', { action: 'archive', id: hall });
  assert.equal((await run('audit-logs')).items.length, 9);
});

test('TMDB films stay private until published and retain staff edits', async (t) => {
  const { org, users, rpc } = await fixture(t);
  const run = (op, args = {}) => rpc(users[1], 'manage_cinema', op, args, org);
  const film = {
    action: 'save',
    title: 'Island',
    genre: 'Drama, Adventure',
    language: 'Tamil',
    runtime: 97,
    tmdb_id: '123',
    director: 'Local director',
    released: '2021-05-20',
    publication: 'draft',
    poster: 'https://image.tmdb.org/t/p/w500/test.jpg',
  };
  const draft = await run('film', { title: 'Outline', action: 'save', publication: 'draft' });
  await assert.rejects(run('film', { id: draft.id, action: 'restore' }), /Complete/);
  const { id } = await run('film', film);
  assert.equal((await run('films')).items.find((x) => x.id === id).draft, true);
  assert.equal((await users[3].query('select id from public.films where id=$1', [id])).rowCount, 0);
  await assert.rejects(run('film', film), /unique/);
  await assert.rejects(run('film', { ...film, id, image: 'https://bad.example/x' }), /Check/);
  await run('film', { ...film, id, publication: 'published', runtime: 104 });
  const row = (await users[3].query('select * from public.films where id=$1', [id])).rows[0];
  assert.equal(row.meta, '2021 • Tamil • Drama, Adventure • 104 min');
  assert.equal(row.director, film.director);
});
