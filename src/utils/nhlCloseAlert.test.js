import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CLOSE_WATCH_MS,
  alertStatusCopy,
  alertsFromEspn,
  alertsFromNhl,
  closeWatchHot,
  forgetSubscription,
  noteAlert,
  rememberSubscription,
  unsentSubscriptions,
} from './nhlCloseAlert.js';

const DATE = '2026-12-11';

function nhl(overrides = {}) {
  return {
    id: 1,
    gameState: 'LIVE',
    awayTeam: { abbrev: 'NSH', score: 4 },
    homeTeam: { abbrev: 'CGY', score: 5 },
    periodDescriptor: { number: 3, periodType: 'REG' },
    clock: { timeRemaining: '04:12', secondsRemaining: 252, running: true, inIntermission: false },
    ...overrides,
  };
}

test('a third period within two goals and five minutes is an alert', () => {
  const [alert] = alertsFromNhl([nhl()], DATE);
  assert.equal(alert.body, 'NSH 4, CGY 5 — 4:12 left in the 3rd');
  assert.equal(alert.id, '2026-12-11:NSH:CGY');
  assert.equal(alert.tag, 'nhl-close-2026-12-11:NSH:CGY');
});

test('five minutes exactly still alerts and one second more does not', () => {
  assert.equal(alertsFromNhl([nhl({ clock: { secondsRemaining: 300, inIntermission: false } })], DATE).length, 1);
  assert.equal(alertsFromNhl([nhl({ clock: { secondsRemaining: 301, inIntermission: false } })], DATE).length, 0);
});

test('a whistle keeps the alert and an intermission does not', () => {
  const stopped = nhl({ clock: { secondsRemaining: 252, running: false, inIntermission: false } });
  assert.equal(alertsFromNhl([stopped], DATE).length, 1);
  const breakClock = nhl({ clock: { secondsRemaining: 252, running: false, inIntermission: true } });
  assert.equal(alertsFromNhl([breakClock], DATE).length, 0);
});

test('overtime, a three-goal lead, and a finished clock stay quiet', () => {
  assert.equal(alertsFromNhl([nhl({ periodDescriptor: { number: 3, periodType: 'OT' } })], DATE).length, 0);
  assert.equal(alertsFromNhl([nhl({ awayTeam: { abbrev: 'NSH', score: 1 }, homeTeam: { abbrev: 'CGY', score: 4 } })], DATE).length, 0);
  assert.equal(alertsFromNhl([nhl({ clock: { secondsRemaining: 0, inIntermission: false } })], DATE).length, 0);
  assert.equal(alertsFromNhl([nhl({ gameState: 'FINAL' })], DATE).length, 0);
  assert.equal(alertsFromNhl([nhl({ periodDescriptor: { number: 2, periodType: 'REG' } })], DATE).length, 0);
});

test('espn end of period does not alert and a live third does', () => {
  const live = {
    competitions: [{
      status: {
        period: 3,
        clock: 252,
        displayClock: '4:12',
        type: { state: 'in', name: 'STATUS_IN_PROGRESS', shortDetail: '4:12 - 3rd' },
      },
      competitors: [
        { homeAway: 'away', score: '4', team: { abbreviation: 'TB' } },
        { homeAway: 'home', score: '4', team: { abbreviation: 'FLA' } },
      ],
    }],
  };
  const ended = {
    competitions: [{
      status: {
        period: 3,
        clock: 0,
        displayClock: '0:00',
        type: { state: 'in', name: 'STATUS_END_PERIOD', shortDetail: 'End of 3rd' },
      },
      competitors: [
        { homeAway: 'away', score: '2', team: { abbreviation: 'NSH' } },
        { homeAway: 'home', score: '2', team: { abbreviation: 'CGY' } },
      ],
    }],
  };
  const [alert] = alertsFromEspn([live], DATE);
  assert.equal(alert.id, '2026-12-11:TBL:FLA');
  assert.equal(alert.body, 'TB 4, FLA 4 — 4:12 left in the 3rd');
  assert.equal(alertsFromEspn([ended], DATE).length, 0);
});

test('the watch checks every second once the third period is running', () => {
  assert.equal(CLOSE_WATCH_MS, 1000);
  const third = {
    competitions: [{
      status: { period: 3, clock: 600, displayClock: '10:00', type: { state: 'in', name: 'STATUS_IN_PROGRESS', shortDetail: '10:00 - 3rd' } },
      competitors: [
        { homeAway: 'away', score: '1', team: { abbreviation: 'NSH' } },
        { homeAway: 'home', score: '1', team: { abbreviation: 'CGY' } },
      ],
    }],
  };
  const second = {
    competitions: [{
      status: { period: 2, clock: 30, displayClock: '0:30', type: { state: 'in', name: 'STATUS_IN_PROGRESS', shortDetail: '0:30 - 2nd' } },
      competitors: [
        { homeAway: 'away', score: '1', team: { abbreviation: 'NSH' } },
        { homeAway: 'home', score: '1', team: { abbreviation: 'CGY' } },
      ],
    }],
  };
  assert.equal(closeWatchHot([third]), true);
  assert.equal(closeWatchHot([second]), false);
  const atFive = nhl({ clock: { secondsRemaining: 300, inIntermission: false } });
  const justOver = nhl({ clock: { secondsRemaining: 301, inIntermission: false } });
  assert.equal(alertsFromNhl([justOver], DATE).length, 0);
  const [alert] = alertsFromNhl([atFive], DATE);
  assert.equal(alert.body, 'NSH 4, CGY 5 — 5:00 left in the 3rd');
});

test('the same game is only fresh once', () => {
  const first = noteAlert(null, '2026-12-11:NSH:CGY', DATE);
  assert.equal(first.fresh, true);
  const again = noteAlert(first, '2026-12-11:NSH:CGY', DATE);
  assert.equal(again.fresh, false);
});

test('only a real phone push endpoint is kept', () => {
  const apple = { endpoint: 'https://web.push.apple.com/Qtest', p256dh: 'p', auth: 'a' };
  const kept = rememberSubscription([], apple);
  assert.equal(kept.length, 1);
  assert.equal(rememberSubscription(kept, { endpoint: 'https://example.com/push', p256dh: 'p', auth: 'a' }).length, 1);
  assert.equal(forgetSubscription(kept, apple.endpoint).length, 0);
  assert.equal(unsentSubscriptions(kept, []).length, 1);
  assert.equal(unsentSubscriptions(kept, [apple.endpoint]).length, 0);
});

test('a registered phone is told the alert works while the phone is locked', () => {
  const locked = alertStatusCopy({ on: true, subscribed: true, lockScreen: true, homeScreen: false, checking: false });
  assert.match(locked, /locked/);
  assert.equal(/while Shribely is open/i.test(locked), false);
  const waiting = alertStatusCopy({ on: true, subscribed: false, lockScreen: false, homeScreen: false, checking: false });
  assert.match(waiting, /Send a test/);
  const apple = rememberSubscription([], { endpoint: 'https://web.push.apple.com/Q', p256dh: 'p', auth: 'a' });
  assert.equal(rememberSubscription(apple, { endpoint: 'https://api.push.apple.com/Q2', p256dh: 'p', auth: 'a' }).length, 2);
  assert.equal(/while Shribely is open/i.test(waiting), false);
  const safari = alertStatusCopy({ on: true, subscribed: false, homeScreen: true, checking: false });
  assert.match(safari, /Home Screen app/);
});
