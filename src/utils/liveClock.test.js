import assert from 'node:assert/strict';
import test from 'node:test';
import { applyClockSample, formatClock, nextBreakHold, nhlClockLine, shownClock, syncLiveClocks, withLiveClock } from './liveClock.js';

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
  const clocks = syncLiveClocks(new Map(), games, { 1: { clock: '18:29', running: true } }, 0);
  assert.equal(formatClock(shownClock(clocks.get('1'), 2000)), '1:58');
  assert.equal(formatClock(shownClock(clocks.get('nhl:1'), 2000)), '18:27');
});

test('an intermission clock is not shown as time left in the period', () => {
  const line = nhlClockLine({
    period: 2,
    periodType: 'REG',
    clock: '8:21',
    running: false,
    inIntermission: true,
  }, null, 0);
  assert.equal(line.detail, 'End of 2nd');
  assert.equal(line.clock, '');
});

test('a whistle keeps the period clock frozen', () => {
  const line = nhlClockLine({
    period: 2,
    periodType: 'REG',
    clock: '8:21',
    running: false,
    inIntermission: false,
  }, { running: true, anchorSeconds: 501, anchorAt: 0 }, 4000);
  assert.equal(line.detail, '8:21 - 2nd');
  assert.equal(line.clock, '8:21');
});

test('end of period stays put when a stale clock blinks back', () => {
  const ended = {
    id: '7',
    competitions: [{ status: { clock: 0, displayClock: '0:00', period: 2, type: { state: 'in', name: 'STATUS_END_PERIOD', shortDetail: 'End of 2nd' } } }],
  };
  const mid = {
    id: '7',
    competitions: [{ status: { clock: 501, displayClock: '8:21', period: 2, type: { state: 'in', name: 'STATUS_IN_PROGRESS', shortDetail: '8:21 - 2nd' } } }],
  };
  const first = syncLiveClocks(new Map(), [ended], {}, 0);
  assert.equal(first.get('break:7').detail, 'End of 2nd');
  const blink = syncLiveClocks(first, [mid], {}, 1000);
  assert.equal(blink.get('break:7').holding, true);
  assert.equal(blink.get('break:7').detail, 'End of 2nd');
  const again = syncLiveClocks(blink, [ended], {}, 2000);
  assert.equal(again.get('break:7').detail, 'End of 2nd');
  assert.equal(again.has('7'), false);
});

test('a period that really resumes releases the intermission label', () => {
  let hold = nextBreakHold(null, { ended: true, period: 2, detail: 'End of 2nd', sampleKey: 'end' });
  hold = nextBreakHold(hold, { ended: false, period: 2, detail: '18:00 - 3rd', sampleKey: 'a' });
  hold = nextBreakHold(hold, { ended: false, period: 2, detail: '17:59 - 3rd', sampleKey: 'b' });
  assert.equal(hold.holding, true);
  hold = nextBreakHold(hold, { ended: false, period: 2, detail: '17:58 - 3rd', sampleKey: 'c' });
  assert.equal(hold.holding, false);
});
