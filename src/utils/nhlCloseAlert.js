import { formatClock, parseClockText } from './liveClock.js';
import { sportsDayDate, toIsoDate } from './sportsDay.js';

const ESPN_TO_NHL = { TB: 'TBL', SJ: 'SJS', NJ: 'NJD', LA: 'LAK', CLB: 'CBJ', VEG: 'VGK' };

function normAbb(value) {
  const abbr = String(value || '').toUpperCase();
  return ESPN_TO_NHL[abbr] || abbr;
}

export const CLOSE_SECONDS = 5 * 60;
export const CLOSE_MARGIN = 2;
export const CLOSE_WATCH_MS = 1000;

function scoreValue(value) {
  if (value == null) return NaN;
  if (typeof value === 'object') return Number(value.displayValue ?? value.value);
  return Number(value);
}

export function alertDate(now = new Date()) {
  return toIsoDate(sportsDayDate(now));
}

export function isCloseThird(game) {
  if (!game?.live) return false;
  if (Number(game.period) !== 3) return false;
  if (game.periodType === 'OT' || game.periodType === 'SO') return false;
  if (game.inIntermission) return false;
  const seconds = Number(game.seconds);
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > CLOSE_SECONDS) return false;
  const away = Number(game.away);
  const home = Number(game.home);
  if (!Number.isFinite(away) || !Number.isFinite(home)) return false;
  return Math.abs(away - home) <= CLOSE_MARGIN;
}

export function fromEspn(event) {
  const comp = event?.competitions?.[0];
  const status = comp?.status || {};
  const type = status.type || {};
  const short = `${type.shortDetail || ''} ${type.detail || ''}`;
  const competitors = comp?.competitors || [];
  const away = competitors.find((c) => c.homeAway === 'away');
  const home = competitors.find((c) => c.homeAway === 'home');
  const numeric = Number(status.clock);
  const fromText = parseClockText(status.displayClock);
  const seconds = Number.isFinite(numeric) && numeric > 0 ? numeric : fromText;
  const periodType = /\b(OT|SO)\b|shootout|overtime/i.test(short) ? 'OT' : 'REG';
  return {
    period: status.period,
    periodType,
    seconds,
    inIntermission: type.name === 'STATUS_END_PERIOD' || /^end of/i.test(short.trim()),
    away: scoreValue(away?.score),
    home: scoreValue(home?.score),
    awayAbbrev: away?.team?.abbreviation || '',
    homeAbbrev: home?.team?.abbreviation || '',
    live: type.state === 'in',
  };
}

export function fromNhl(game) {
  const clock = game?.clock || {};
  const seconds = Number(clock.secondsRemaining);
  return {
    period: game?.periodDescriptor?.number,
    periodType: game?.periodDescriptor?.periodType || 'REG',
    seconds: Number.isFinite(seconds) ? seconds : parseClockText(clock.timeRemaining),
    inIntermission: clock.inIntermission === true,
    away: scoreValue(game?.awayTeam?.score),
    home: scoreValue(game?.homeTeam?.score),
    awayAbbrev: game?.awayTeam?.abbrev || '',
    homeAbbrev: game?.homeTeam?.abbrev || '',
    live: game?.gameState === 'LIVE' || game?.gameState === 'CRIT',
  };
}

export function closeAlert(game, isoDate) {
  if (!isCloseThird(game)) return null;
  const awayAbbrev = normAbb(game.awayAbbrev);
  const homeAbbrev = normAbb(game.homeAbbrev);
  const id = `${isoDate}:${awayAbbrev}:${homeAbbrev}`;
  const clock = formatClock(game.seconds);
  return {
    id,
    tag: `nhl-close-${id}`,
    title: 'Close NHL game',
    body: `${game.awayAbbrev} ${game.away}, ${game.homeAbbrev} ${game.home} — ${clock} left in the 3rd`,
    url: '/#/scores',
  };
}

export function closeWatchHot(events) {
  return (events || []).some((event) => {
    const game = fromEspn(event);
    return game.live
      && Number(game.period) === 3
      && !game.inIntermission
      && game.periodType !== 'OT'
      && game.periodType !== 'SO';
  });
}

export function alertsFromEspn(events, isoDate) {
  return (events || []).map((event) => closeAlert(fromEspn(event), isoDate)).filter(Boolean);
}

export function alertsFromNhl(games, isoDate) {
  return (games || []).map((game) => closeAlert(fromNhl(game), isoDate)).filter(Boolean);
}

export function noteAlert(record, id, date) {
  const ids = record?.date === date ? record.ids : [];
  if (ids.includes(id)) return { date, ids, fresh: false };
  return { date, ids: ids.concat(id).slice(-40), fresh: true };
}
