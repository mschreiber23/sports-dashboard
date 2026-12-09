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

export function syncLiveClocks(prev, games, nhlScores, now) {
  const next = new Map();
  for (const game of games || []) {
    const status = game.competitions?.[0]?.status;
    if (status?.type?.state !== 'in') continue;
    const seconds = clockSeconds(status);
    if (seconds == null) continue;
    next.set(game.id, applyClockSample(prev.get(game.id), seconds, now));
  }
  for (const [id, score] of Object.entries(nhlScores || {})) {
    const seconds = parseClockText(score?.clock);
    if (seconds == null) continue;
    const key = `nhl:${id}`;
    next.set(key, applyClockSample(prev.get(key), seconds, now));
  }
  return next;
}
