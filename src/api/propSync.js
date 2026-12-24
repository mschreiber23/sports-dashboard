import { loadPropEvents, loadGameProps } from './polymarket';
import { recentPlayerLogs, playerResultOnDate } from './playerLogs';
import { loadTeamRoles, sameName, sameTeam } from './nflInjuries';
import { espnAbbr, teamRecentGames } from './teamForm';
import { loadNflWeather } from './nflWeather';
import { loadNbaInjuries } from './nbaInjuries';
import { loadReads, loadScoreboard, saveReads } from './propStore';
import { loadTrades, saveTrades } from './tradeStore';
import { finalScore, gradeMarketTrade } from './gameResult';
import { gamesToRecord, buildReads, refreshReads, gradeRead } from '../utils/propReads';
import { learnCalibration, priceRead } from '../utils/propCalibration';
import { stampPrediction } from '../utils/modelCall';
import { countsInScore } from '../utils/scoredProps';
import { publicReads } from '../utils/readSync';

async function pool(items, limit, fn, shouldStop) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      if (shouldStop?.()) return;
      const index = next;
      next += 1;
      out[index] = await fn(items[index], index);
    }
  }
  const workers = Math.min(limit, items.length);
  if (workers > 0) await Promise.all(Array.from({ length: workers }, worker));
  return out;
}

async function gradeTrades(userId, shouldStop) {
  const trades = await loadTrades(userId);
  const pending = trades.filter((trade) => !trade.result && trade.gameStart <= Date.now());
  if (!pending.length) return trades;
  const graded = await pool(pending, 2, async (trade) => {
    if (shouldStop?.()) return trade;
    if (trade.kind === 'winner' || trade.kind === 'total') {
      const score = await finalScore(trade.league, trade.gameStart, trade.teams).catch(() => ({ status: 'missing' }));
      return gradeMarketTrade(trade, score);
    }
    const stat = await playerResultOnDate(trade.league, trade.player, trade.propType, trade.gameStart).catch(() => ({ status: 'unknown' }));
    return gradeRead(trade, stat);
  }, shouldStop);
  if (shouldStop?.()) return trades;
  const fresh = await loadTrades(userId);
  const byId = new Map(graded.map((trade) => [trade.id, trade]));
  const next = fresh.map((trade) => {
    const update = byId.get(trade.id);
    if (!update?.result || trade.result) return trade;
    return { ...trade, result: update.result, actual: update.actual, gradedAt: update.gradedAt };
  });
  return saveTrades(userId, next);
}

export async function runPropSync({ userId, force = false, onStatus, onUpdate, shouldStop }) {
  const stop = () => shouldStop?.();
  const [stored, sharedResult] = await Promise.all([
    loadReads(userId),
    loadScoreboard().catch(() => null),
  ]);
  let rows = stored.filter(countsInScore);
  let shared = sharedResult;
  // Recording and grading stay on this account. The screen shows the shared log.
  const board = () => publicReads(shared, rows).filter(countsInScore);
  const publish = (trades) => {
    const nextRows = board();
    const calibration = learnCalibration(nextRows);
    onUpdate?.({ reads: nextRows, calibration, trades });
    return { reads: nextRows, calibration, trades };
  };
  let trades = await gradeTrades(userId, stop);
  let snapshot = publish(trades);
  if (rows.length !== stored.length) await saveReads(userId, rows);
  if (stop()) return snapshot;

  const pending = rows.filter((row) => !row.result && row.gameStart <= Date.now());
  if (pending.length) {
    let done = 0;
    const graded = await pool(pending, 2, async (row) => {
      if (stop()) return row;
      const stat = await playerResultOnDate(row.league, row.player, row.propType, row.gameStart).catch(() => ({ status: 'unknown' }));
      done += 1;
      if (done % 10 === 0 || done === pending.length) onStatus?.(`Grading finished games ${done}/${pending.length}…`);
      return gradeRead(row, stat);
    }, stop);
    if (stop()) return snapshot;
    const byId = new Map(graded.map((row) => [row.id, row]));
    rows = rows.map((row) => byId.get(row.id) || row);
    snapshot = publish(trades);
    await saveReads(userId, rows);
  }
  const events = await loadPropEvents();
  if (stop()) return snapshot;
  const due = gamesToRecord(events, rows, Date.now(), force);
  if (!due.length) {
    onStatus?.(board().length ? '' : 'No upcoming NHL, NFL, or NBA games to record.');
    return snapshot;
  }

  let loaded = 0;
  const withRows = await pool(due, 2, async (game) => {
    if (stop()) return { ...game, rows: [] };
    const props = await loadGameProps(game.key).catch(() => []);
    loaded += 1;
    onStatus?.(`Recording NHL, NFL, and NBA games ${loaded}/${due.length}…`);
    return { ...game, rows: props };
  }, stop);
  if (stop()) return snapshot;

  const players = [];
  const seen = new Set();
  for (const game of withRows) {
    for (const row of game.rows || []) {
      if (row.section !== 'player') continue;
      const id = `${game.league}|${row.player}|${row.gameStart}`;
      if (seen.has(id)) continue;
      seen.add(id);
      players.push({
        id,
        league: game.league,
        name: row.player,
        opponentAbbr: row.opponentAbbr,
        opponentName: row.opponentName,
        teamAbbr: row.teamAbbr,
        before: row.gameStart,
      });
    }
  }

  const logs = {};
  let checked = 0;
  await pool(players, 2, async (player) => {
    if (stop()) return;
    const result = await recentPlayerLogs(player.league, [player]).catch(() => ({}));
    logs[player.id] = result[player.name] ?? null;
    checked += 1;
    if (checked % 15 === 0 || checked === players.length) onStatus?.(`Checking players ${checked}/${players.length}…`);
  }, stop);
  if (stop()) return snapshot;

  let roles = [];
  const opportunityLogs = {};
  if (withRows.some((game) => game.league === 'nfl')) {
    const teamNames = [];
    for (const game of withRows) {
      for (const row of game.rows || []) {
        if (row.teamName && !teamNames.includes(row.teamName)) teamNames.push(row.teamName);
      }
    }
    roles = await loadTeamRoles(teamNames).catch(() => []);
    if (stop()) return snapshot;
    const missing = [];
    const queued = new Set();
    for (const team of roles) {
      let before = Infinity;
      for (const game of withRows) {
        for (const row of game.rows || []) {
          if (sameTeam(row.teamName, team.teamName) && row.gameStart < before) before = row.gameStart;
        }
      }
      for (const role of team.roles) {
        if (!(role.miss > 0) || !role.group) continue;
        if (players.some((player) => sameName(player.name, role.name))) continue;
        const key = role.name;
        if (queued.has(key)) continue;
        queued.add(key);
        missing.push({ key, name: role.name, before: Number.isFinite(before) ? before : Date.now() });
      }
    }
    if (missing.length) onStatus?.('Checking injury reports…');
    await pool(missing, 2, async (player) => {
      if (stop()) return;
      const result = await recentPlayerLogs('nfl', [player]).catch(() => ({}));
      opportunityLogs[player.key] = result[player.name] ?? null;
    }, stop);
    if (stop()) return snapshot;
  }

  const forms = {};
  const abbrs = new Set();
  for (const game of withRows) {
    if (game.league !== 'nhl' && game.league !== 'nfl' && game.league !== 'nba') continue;
    for (const row of game.rows || []) {
      if (row.teamAbbr) abbrs.add(`${game.league}|${row.teamAbbr}`);
      if (row.opponentAbbr) abbrs.add(`${game.league}|${row.opponentAbbr}`);
    }
  }
  await pool([...abbrs], 2, async (key) => {
    if (stop()) return;
    const [league, abbr] = key.split('|');
    forms[`${league}|${espnAbbr(abbr, league)}`] = await teamRecentGames(league, abbr).catch(() => null);
  }, stop);
  const weatherByGame = await loadNflWeather(withRows).catch(() => ({}));
  const injuries = withRows.some((game) => game.league === 'nba')
    ? await loadNbaInjuries().catch(() => [])
    : [];
  if (stop()) return snapshot;
  const fresh = buildReads({ games: withRows, logs, roles, opportunityLogs, forms, weatherByGame, injuries }).map((row) => stampPrediction(priceRead(row, snapshot.calibration)));
  rows = refreshReads(rows, fresh);
  try {
    const latest = await loadScoreboard();
    if (latest) shared = latest;
  } catch {
    // Keep the board loaded at the start of this pass.
  }
  snapshot = publish(trades);
  await saveReads(userId, rows);
  const noun = due.length === 1 ? 'game' : 'games';
  const covered = due.filter((game) => rows.some((row) => row.eventSlug === game.key)).length;
  let message = '';
  if (fresh.length) message = `Saved ${fresh.length} reads from ${due.length} ${noun}.`;
  else if (!board().length && !covered) message = `No modeled props were ready in ${due.length} ${noun}.`;
  onStatus?.(message);
  return snapshot;
}
