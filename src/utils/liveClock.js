/** Keep a countdown clock moving between scoreboard refreshes.
    The server clock is the source of truth. While it is counting down,
    the display advances one second at a time. A clock that stays put
    is treated as stopped and snaps back to the server time. */

const STOPPED_AFTER_MS = 12000;

export function clockSeconds(status) {
  const numeric = Number(status?.clock);
  if (Number.isFinite(numeric) && numeric >= 0) return numeric;
  return parseClockText(status?.displayClock);
}

export function parseClockText(value) {
  const match = String(value ?? '').match(/(\d+):(\d{2})/);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function formatClock(seconds) {
  const whole = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(whole / 60);
  const remain = whole % 60;
  return `${minutes}:${String(remain).padStart(2, '0')}`;
}

export function applyClockSample(prev, serverSeconds, now) {
  if (serverSeconds == null || !Number.isFinite(now)) return prev || null;
  if (!prev || serverSeconds !== prev.serverSeconds) {
    return { serverSeconds, serverAt: now, running: true, anchorSeconds: serverSeconds, anchorAt: now };
  }
  if (prev.running && now - prev.serverAt >= STOPPED_AFTER_MS) {
    return { ...prev, running: false, anchorSeconds: serverSeconds, anchorAt: now };
  }
  return prev;
}

export function shownClock(sample, now) {
  if (!sample || !Number.isFinite(now)) return null;
  if (!sample.running) return sample.anchorSeconds;
  const elapsed = Math.floor((now - sample.anchorAt) / 1000);
  return Math.max(0, sample.anchorSeconds - Math.max(0, elapsed));
}

export function withLiveClock(detail, seconds) {
  if (seconds == null || !detail || !/\d+:\d{2}/.test(detail)) return detail || '';
  return detail.replace(/\d+:\d{2}/, formatClock(seconds));
}

export function isPeriodBreak(status) {
  const name = status?.type?.name || '';
  const short = `${status?.type?.shortDetail || ''} ${status?.type?.detail || ''}`;
  return name === 'STATUS_END_PERIOD' || /^end of/i.test(short.trim());
}

export function ordinalPeriod(period, periodType) {
  if (periodType === 'SO') return 'SO';
  if (periodType === 'OT') return 'OT';
  const n = Number(period);
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  if (n > 0) return `${n}th`;
  return '';
}

export function endOfPeriodLabel(period, periodType) {
  const name = ordinalPeriod(period, periodType);
  return name ? `End of ${name}` : 'End of period';
}

const RELEASE_STREAK = 3;

/** Stay on an intermission label when a stale mid-period clock blinks back. */
export function nextBreakHold(prev, { ended, period, detail, sampleKey }) {
  if (ended) {
    return { holding: true, period, streak: 0, detail: detail || prev?.detail || '', sampleKey };
  }
  if (prev?.holding && prev.period === period) {
    if (prev.sampleKey === sampleKey) return prev;
    const streak = (prev.streak || 0) + 1;
    if (streak < RELEASE_STREAK) return { ...prev, streak, sampleKey };
  }
  return { holding: false, period, streak: 0, detail: '', sampleKey };
}

export function nhlClockLine(score, sample, now) {
  if (!score?.period) return null;
  if (score.inIntermission) {
    return { detail: endOfPeriodLabel(score.period, score.periodType), clock: '' };
  }
  const server = parseClockText(score.clock);
  const seconds = score.running ? (shownClock(sample, now) ?? server) : server;
  if (seconds == null) return null;
  const clock = formatClock(seconds);
  const name = ordinalPeriod(score.period, score.periodType);
  return { detail: `${clock} - ${name}`, clock };
}

export function syncLiveClocks(prev, games, nhlScores, now) {
  const next = new Map();
  for (const game of games || []) {
    const status = game.competitions?.[0]?.status;
    if (status?.type?.state !== 'in') continue;
    const nhl = nhlScores?.[game.id];
    const period = nhl?.period ?? status?.period;
    const prior = prev.get(`break:${game.id}`);
    if (nhl?.running) {
      // A running official clock ends the intermission hold immediately.
    } else {
      const ended = Boolean(nhl?.inIntermission) || isPeriodBreak(status);
      if (ended || prior?.holding) {
        const detail = nhl?.inIntermission
          ? endOfPeriodLabel(nhl.period, nhl.periodType)
          : (status?.type?.shortDetail || prior?.detail || '');
        const sampleKey = [
          status?.type?.shortDetail || '',
          status?.clock ?? '',
          nhl?.inIntermission ? 1 : 0,
          nhl?.clock || '',
        ].join('|');
        const hold = nextBreakHold(prior, { ended, period, detail, sampleKey });
        if (hold.holding) next.set(`break:${game.id}`, hold);
      }
    }
    if (nhl?.inIntermission || isPeriodBreak(status) || next.get(`break:${game.id}`)?.holding) continue;
    const seconds = clockSeconds(status);
    if (seconds == null) continue;
    next.set(game.id, applyClockSample(prev.get(game.id), seconds, now));
  }
  for (const [id, score] of Object.entries(nhlScores || {})) {
    if (!score?.running || score?.inIntermission) continue;
    const seconds = parseClockText(score?.clock);
    if (seconds == null) continue;
    const key = `nhl:${id}`;
    next.set(key, applyClockSample(prev.get(key), seconds, now));
  }
  return next;
}
