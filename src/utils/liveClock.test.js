import assert from 'node:assert/strict';
import test from 'node:test';
import { applyClockSample, formatClock, shownClock, syncLiveClocks, withLiveClock } from './liveClock.js';

test('a running clock counts down every second and snaps to the server', () => {
  const first = applyClockSample(null, 550, 0);
  assert.equal(formatClock(shownClock(first, 1000)), '9:09');
  assert.equal(formatClock(shownClock(first, 3000)), '9:07');
  const next = applyClockSample(first, 543, 7000);
  assert.equal(formatClock(shownClock(next, 7000)), '9:03');
  assert.equal(formatClock(shownClock(next, 8000)), '9:02');
});

test('a clock that stays put snaps back instead of inventing time', () => {
  const first = applyClockSample(null, 1109, 0);
  const still = applyClockSample(first, 1109, 12000);
  assert.equal(still.running, false);
  assert.equal(formatClock(shownClock(still, 12000)), '18:29');
});

test('the period label keeps its words while the clock moves', () => {
  assert.equal(withLiveClock('9:42 - 4th', 578), '9:38 - 4th');
  assert.equal(withLiveClock('Halftime', 0), 'Halftime');
});

test('live games on the board each get their own clock', () => {
  const games = [{
    id: '1',
    competitions: [{ status: { clock: 120, displayClock: '2:00', type: { state: 'in' } } }],
  }];
  const clocks = syncLiveClocks(new Map(), games, { 1: { clock: '18:29' } }, 0);
  assert.equal(formatClock(shownClock(clocks.get('1'), 2000)), '1:58');
  assert.equal(formatClock(shownClock(clocks.get('nhl:1'), 2000)), '18:27');
});
