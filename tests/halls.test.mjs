import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './fixture.mjs';

test('versioned layouts protect booked seats, fares, dates and atomic schedules', async (t) => {
  const { org, users, root, rpc } = await fixture(t);
  const [owner, manager, counter, customer] = users;
  const run = (op, args = {}, user = manager) => rpc(user, 'manage_cinema', op, args, org);
  const { films } = await run('halls');
  const day = (await root.query('select (cs.today()+2)::text d')).rows[0].d;
  const film = films[0].id;
  const prices = Object.fromEntries(
    ['S', 'P', 'C', 'V', 'R'].map((k, i) => [k, { adult: 100 + i, child: 90 + i }]),
  );
  const layout = {
    name: 'Gallery',
    action: 'save',
    rows: ['SS..VV', 'CC.WRX'],
    prices,
    specs: { letters: 'AB', reverse: true, formats: ['2D'] },
  };
  const hall = (await run('hall', layout)).id;
  const slot = { date: day, film, time: '10:00', duration: 100, format: '2D' };
  const schedule = (slots) => run('show', { action: 'bulk', hall, slots });
  await assert.rejects(schedule([{ ...slot, format: 'IMAX' }]), /format/);
  await assert.rejects(schedule([slot, { ...slot, time: '11:00' }]), /overlap/);
  assert.equal((await run('shows')).items.filter((x) => x.hall_id === hall).length, 0);
  const show = (await schedule([slot])).id;
  const book = async (id, seats) =>
    (
      await customer.query('select create_booking($1,$2,$3,0,$4,null) b', [
        film,
        id,
        seats.length,
        seats,
      ])
    ).rows[0].b;
  const ticket = await book(show, ['A1']);
  assert.equal(ticket.total, 103);
  await assert.rejects(book(show, ['B1']), /unavailable/);
  await assert.rejects(book(show, ['B5']), /couple/);
  assert.equal((await book(show, ['B5', 'B4'])).total, 204);
  const block = { action: 'block', id: hall, from: day, until: day, seat: 'A1', reason: 'Repair' };
  await assert.rejects(run('hall', block), /booked/);
  await assert.rejects(run('hall', block, counter), /Access denied/);
  await run('hall', { ...block, action: 'request' }, counter);
  await run('hall', { ...block, seat: 'A3' });
  await assert.rejects(book(show, ['A3']), /unavailable/);
  const updated = await run('hall', {
    ...layout,
    id: hall,
    rows: ['SSSSSS', 'PPPPPP'],
    effective: day,
  });
  await assert.rejects(schedule([slot]), /overlap/);
  const later = (
    await schedule([
      { ...slot, time: '14:00', fares: { ...prices, S: { adult: 599, child: 200 } } },
    ])
  ).id;
  assert.equal((await run('shows')).items.find((x) => x.id === later).hall_id, updated.id);
  assert.equal((await book(later, ['A1'])).total, 599);
  const original = (await customer.query('select customer_ticket($1) b', [ticket.code])).rows[0].b;
  assert.equal(original.total, 103);
  assert.deepEqual(original.seats, ['A1']);
  await assert.rejects(run('hall', { action: 'archive', id: updated.id }), /scheduled/);
  await assert.rejects(run('hall', { action: 'delete', id: updated.id }, owner), /scheduled/);
  await run('hall', {
    id: hall,
    action: 'relocate',
    show,
    seat: 'A1',
    replacement: 'A2',
    code: ticket.code,
  });
  const changed = (await customer.query('select customer_ticket($1) b', [ticket.code])).rows[0].b;
  assert.equal(changed.total, 103);
  assert.deepEqual(changed.seats, ['A2']);
  const unused = (await run('hall', layout)).id;
  await assert.rejects(run('hall', { action: 'delete', id: unused }), /privilege/);
  await run('hall', { action: 'delete', id: unused }, owner);
});
