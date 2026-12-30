import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const fx = vm.createContext({
  C: {
    today: () => '2026-12-31',
    seats: () => [
      { id: 'A1', type: 'S' },
      { id: 'A2', type: 'S' },
      { id: 'A3', type: 'X' },
      { id: 'B1', type: 'P' },
      { id: 'B2', type: 'R' },
      { id: 'B3', type: 'R' },
    ],
  },
  ratesFor: () => ({
    S: { adult: 1400, child: 1100 },
    P: { adult: 1700, child: 1300 },
    R: { adult: 2500, child: 2000 },
  }),
  money: (n) => 'LKR ' + n,
});
vm.runInContext(readFileSync('frontend/src/components/screenings.js', 'utf8'), fx);
const show = { date: '2026-12-31', hall: 'large', id: 'show' };

test('available seats determine adult and child fares across booking surfaces', () => {
  const state = fx.screeningState(show, { taken: ['A1'], held: ['A2', 'A1'], blocked: ['B2'] });
  assert.equal(state.disabled, false);
  assert.equal(state.price, 'Adult from LKR 1700 · Child from LKR 1300');
  assert.match(state.label, /2 left/);
});

test('closed, full and failed screenings do not advertise a bookable price', () => {
  for (const [response, label] of [
    [{ open: false }, 'Sales closed'],
    [{ deadline: '2020-01-01T00:00:00Z' }, 'Sales closed'],
    [{ error: 'offline' }, 'Check failed'],
    [{ taken: ['A1', 'A2', 'B1', 'B2', 'B3'] }, 'Sold out'],
  ]) {
    const state = fx.screeningState(show, response);
    assert.equal(state.label, label);
    assert.equal(state.disabled, true);
    assert.equal(state.price, '');
  }
});
