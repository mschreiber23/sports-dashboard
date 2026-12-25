import { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { getScoreboard, SPORTS, getTeamLogo, getTeamLogoFallback } from '../api/espn';
import { readLastSport, rememberSport } from '../utils/lastSport';
import { rememberLocal } from '../utils/localStore';
import { useFavorites } from '../context/FavoritesContext';
import { normNhlAbb } from '../hooks/useNhlLiveFeed';
import { getNflWeekGames, getNflWeekInfo, getNflWeekLabel } from '../api/nfl';
import useSportsDaySelection from '../hooks/useSportsDay';
import { easternCalendarDate, easternCalendarStr, formatSportsDateLabel, sameDay, sportsDayStr, toDateStr } from '../utils/sportsDay';
import { isSoccer, SOCCER_LEAGUES } from '../utils/soccerLeagues';
import { useVisibleSport } from '../hooks/useSoccerEnabled';
import { soccerEnabled } from '../utils/soccerPref';
import { finalStatusLabel } from './TeamRow';
import { nflScoreSituation } from '../utils/nflScoreSituation';
import { formatClock, isPeriodBreak, nhlClockLine, shownClock, syncLiveClocks, withLiveClock } from '../utils/liveClock';

function getScore(c) {
  const s = c?.score;
  if (s == null) return null;
  return typeof s === 'object' ? s.displayValue : String(s);
}

function LogoImg({ team, className }) {
  const dark = getTeamLogo(team);
  const orig = getTeamLogoFallback(team);
  if (!dark && !orig) return null;
  return (
    <img
      src={dark || orig}
      onError={(e) => { if (orig && e.target.src !== orig) { e.target.onerror = null; e.target.src = orig; } }}
      alt=""
      className={className}
    />
  );
}


/* ── Mini base diamond ───────────────────────────────── */
function MiniDiamond({ onFirst, onSecond, onThird }) {
  return (
    <svg viewBox="0 0 24 24" className="mini-diamond">
      <rect x="9" y="1" width="6" height="6" rx="1" className={`mini-base ${onSecond ? 'mini-base-on' : ''}`} transform="rotate(45 12 4)" />
      <rect x="1" y="9" width="6" height="6" rx="1" className={`mini-base ${onThird ? 'mini-base-on' : ''}`} transform="rotate(45 4 12)" />
      <rect x="17" y="9" width="6" height="6" rx="1" className={`mini-base ${onFirst ? 'mini-base-on' : ''}`} transform="rotate(45 20 12)" />
      <rect x="9" y="17" width="6" height="6" rx="1" className="mini-base" transform="rotate(45 12 20)" />
    </svg>
  );
}

/* ── Compact ticker card ──────────────────────────────── */
function TickerCard({ game, sport, myTeamIds, mlbScore, nhlScore, liveDetail, liveClock }) {
  const navigate = useNavigate();
  const comp = game.competitions?.[0];
  const competitors = comp?.competitors || [];
  const away = competitors.find((c) => c.homeAway === 'away') || competitors[0];
  const home = competitors.find((c) => c.homeAway === 'home') || competitors[1];
  const status = comp?.status;
  const state = status?.type?.state;
  const isLive = state === 'in';
  const isFinal = state === 'post';
  const isPre = state === 'pre';
  const shortDetail = status?.type?.shortDetail || '';
  // Use sport-specific live score if available
  const awayScore = nhlScore?.awayScore ?? mlbScore?.awayRuns ?? getScore(away);
  const homeScore = nhlScore?.homeScore ?? mlbScore?.homeRuns ?? getScore(home);
  const isMine = myTeamIds.some((id) => competitors.some((c) => c.team?.id === id));
  const broadcast = comp?.broadcasts?.[0]?.names?.[0] || '';
  const sit = comp?.situation || {};
  const nflSit = sport === 'nfl' ? nflScoreSituation(sit, competitors) : null;
  const outs = sit.outs ?? null;
  const onFirst = !!sit.onFirst;
  const onSecond = !!sit.onSecond;
  const onThird = !!sit.onThird;

  /* ── PRE-GAME layout ── */
  if (isPre) return (
    <button className={`ticker-card ${isMine ? 'ticker-card-mine' : ''}`} onClick={() => navigate(`/boxscore/${sport}/${game.id}`)}>
      <div className="ticker-status">
        <span className="ticker-pregame-time">
          {shortDetail.includes(' - ') ? shortDetail.split(' - ').slice(1).join(' - ') : shortDetail}
        </span>
      </div>
      <div className="ticker-teams">
        {[away, home].filter(Boolean).map((c) => (
          <div key={c.team?.id} className={`ticker-team ${myTeamIds.includes(c.team?.id) ? 'ticker-my-team' : ''}`}>
            <div className="ticker-team-left">
              <LogoImg team={c.team} className="ticker-logo" />
              <span className="ticker-abbr">{c.team?.abbreviation}</span>
            </div>
            {c.records?.[0]?.summary && <span className="ticker-record-right">{c.records[0].summary}</span>}
          </div>
        ))}
      </div>
      <div className="ticker-bottom">
        {broadcast && <span className="ticker-broadcast-bottom">{broadcast}</span>}
      </div>
    </button>
  );

  /* ── LIVE layout ── */
  if (isLive) return (
    <button className={`ticker-card ticker-card-live-style ${isMine ? 'ticker-card-mine' : ''}`} onClick={() => navigate(`/boxscore/${sport}/${game.id}`)}>
      <div className="ticker-status">
        <span className="ticker-live"><span className="live-dot" />{
          sport === 'mlb' && mlbScore?.inning && mlbScore?.inningHalf
            ? `${mlbScore.inningHalf === 'Bottom' ? 'BOT' : 'TOP'} ${mlbScore.inning}`
          : liveDetail || shortDetail
        }</span>
        {broadcast && <span className="ticker-broadcast">{broadcast}</span>}
      </div>
      <div className="ticker-teams">
        {[away, home].filter(Boolean).map((c) => {
          const score = c.homeAway === 'away' ? awayScore : homeScore;
          const hasBall = nflSit?.possessionId === String(c.team?.id);
          return (
            <div key={c.team?.id} className={`ticker-team ${myTeamIds.includes(c.team?.id) ? 'ticker-my-team' : ''}`}>
              <div className="ticker-team-left">
                <LogoImg team={c.team} className="ticker-logo" />
                {hasBall && <span className="nfl-ball-dot" title="Has the ball" />}
                <span className="ticker-abbr">{c.team?.abbreviation}</span>
              </div>
              <span className={`ticker-score ${c.winner ? 'ticker-score-win' : ''}`}>{score ?? '0'}</span>
            </div>
          );
        })}
      </div>
      <div className="ticker-bottom ticker-bottom-live">
        <div className="ticker-situation">
          {sport === 'nfl' ? (
            nflSit?.downText
              ? <span className="ticker-down-dist">{nflSit.isRedZone ? '🔴 ' : ''}{nflSit.downText}</span>
              : null
          ) : sport === 'nba' ? (
            sit.possessionText
              ? <span className="ticker-down-dist">🏀 {sit.possessionText}</span>
              : null
          ) : sport === 'nhl' ? (
            nhlScore?.ppTeam
              ? <span className="ticker-down-dist">⚡ PP – {nhlScore.ppTeam}</span>
              : liveClock
              ? <span className="ticker-outs">{liveClock} left</span>
              : null
          ) : (
            <>
              <MiniDiamond onFirst={onFirst} onSecond={onSecond} onThird={onThird} />
              {outs !== null && <span className="ticker-outs">{outs} Out{outs !== 1 ? 's' : ''}</span>}
            </>
          )}
        </div>
      </div>
    </button>
  );

  /* ── FINAL layout ── */
  return (
    <button className={`ticker-card ${isMine ? 'ticker-card-mine' : ''}`} onClick={() => navigate(`/boxscore/${sport}/${game.id}`)}>
      <div className="ticker-status">
        <span className="ticker-final">{finalStatusLabel(status, false)}</span>
      </div>
      <div className="ticker-teams">
        {[away, home].filter(Boolean).map((c) => {
          const score = c.homeAway === 'away' ? awayScore : homeScore;
          return (
            <div key={c.team?.id} className={`ticker-team ${c.winner ? 'ticker-winner' : ''} ${myTeamIds.includes(c.team?.id) ? 'ticker-my-team' : ''}`}>
              <div className="ticker-team-left">
                <LogoImg team={c.team} className="ticker-logo" />
                <div>
                  <span className="ticker-abbr">{c.team?.abbreviation}</span>
                  {c.records?.[0]?.summary && <span className="ticker-record"> {c.records[0].summary}</span>}
                </div>
              </div>
              <span className={`ticker-score ${c.winner ? 'ticker-score-win' : ''}`}>{score ?? '0'}</span>
            </div>
          );
        })}
      </div>
      <div className="ticker-bottom" />
    </button>
  );
}

/* ── Full grid card — same design as ticker, just larger ── */
function GridCard({ game, sport, myTeamIds, mlbScore, nhlScore, liveDetail, liveClock }) {
  const navigate = useNavigate();
  const comp = game.competitions?.[0];
  const competitors = comp?.competitors || [];
  const away = competitors.find((c) => c.homeAway === 'away') || competitors[0];
  const home = competitors.find((c) => c.homeAway === 'home') || competitors[1];
  const status = comp?.status;
  const state = status?.type?.state;
  const isLive = state === 'in';
  const isFinal = state === 'post';
  const isPre = state === 'pre';
  const shortDetail = status?.type?.shortDetail || '';
  const isMine = myTeamIds.some((id) => competitors.some((c) => c.team?.id === id));
  const awayScoreG = mlbScore?.awayRuns ?? getScore(away);
  const homeScoreG = mlbScore?.homeRuns ?? getScore(home);
  const broadcast = comp?.broadcasts?.[0]?.names?.[0] || '';
  const sit = comp?.situation || {};
  const outs = sit.outs ?? null;
  const onFirst = !!sit.onFirst;
  const onSecond = !!sit.onSecond;
  const onThird = !!sit.onThird;

  if (isPre) return (
    <button className={`grid-card ${isMine ? 'grid-card-mine' : ''}`} onClick={() => navigate(`/boxscore/${sport}/${game.id}`)}>
      <div className="grid-card-top">
        <span className="grid-card-time">{shortDetail.includes(' - ') ? shortDetail.split(' - ').slice(1).join(' - ') : shortDetail}</span>
      </div>
      <div className="grid-card-teams">
        {[away, home].filter(Boolean).map((c) => (
          <div key={c.team?.id} className={`grid-card-team ${myTeamIds.includes(c.team?.id) ? 'grid-my-team' : ''}`}>
            <div className="grid-team-left">
              <LogoImg team={c.team} className="grid-logo" />
              <span className="grid-abbr">{c.team?.abbreviation}</span>
            </div>
            {c.records?.[0]?.summary && <span className="grid-record">{c.records[0].summary}</span>}
          </div>
        ))}
      </div>
      {broadcast && <div className="grid-card-bottom"><span className="grid-broadcast">{broadcast}</span></div>}
    </button>
  );

  if (isLive) return (
    <button className={`grid-card grid-card-live ${isMine ? 'grid-card-mine' : ''}`} onClick={() => navigate(`/boxscore/${sport}/${game.id}`)}>
      <div className="grid-card-top">
        <span className="grid-live"><span className="live-dot" />{liveDetail || shortDetail}</span>
        {broadcast && <span className="grid-broadcast">{broadcast}</span>}
      </div>
      <div className="grid-card-teams">
        {[away, home].filter(Boolean).map((c) => (
          <div key={c.team?.id} className={`grid-card-team ${myTeamIds.includes(c.team?.id) ? 'grid-my-team' : ''}`}>
            <div className="grid-team-left">
              <LogoImg team={c.team} className="grid-logo" />
              <span className="grid-abbr">{c.team?.abbreviation}</span>
            </div>
            <span className="grid-score">{(c.homeAway === 'away' ? awayScoreG : homeScoreG) ?? '0'}</span>
          </div>
        ))}
      </div>
      <div className="grid-card-bottom grid-card-bottom-right">
        {sport === 'nhl' ? (
          nhlScore?.ppTeam
            ? <span className="grid-outs">⚡ PP – {nhlScore.ppTeam}</span>
            : liveClock
            ? <span className="grid-outs">{liveClock} left</span>
            : null
        ) : (
          <>
            <MiniDiamond onFirst={onFirst} onSecond={onSecond} onThird={onThird} />
            {outs !== null && <span className="grid-outs">{outs} Out{outs !== 1 ? 's' : ''}</span>}
          </>
        )}
      </div>
    </button>
  );

  return (
    <button className={`grid-card ${isMine ? 'grid-card-mine' : ''}`} onClick={() => navigate(`/boxscore/${sport}/${game.id}`)}>
      <div className="grid-card-top">
        <span className="grid-final">{finalStatusLabel(status, false)}</span>
      </div>
      <div className="grid-card-teams">
        {[away, home].filter(Boolean).map((c) => (
          <div key={c.team?.id} className={`grid-card-team ${c.winner ? 'grid-winner' : ''} ${myTeamIds.includes(c.team?.id) ? 'grid-my-team' : ''}`}>
            <div className="grid-team-left">
              <LogoImg team={c.team} className="grid-logo" />
              <div>
                <span className="grid-abbr">{c.team?.abbreviation}</span>
                {c.records?.[0]?.summary && <span className="grid-record-sm"> {c.records[0].summary}</span>}
              </div>
            </div>
            <span className={`grid-score ${c.winner ? 'grid-score-win' : ''}`}>{getScore(c) ?? '0'}</span>
          </div>
        ))}
      </div>
      <div className="grid-card-bottom" />
    </button>
  );
}

/* ── NHL live score overlay via NHL.com API ─────────────
   Returns a map: ESPN game id → { awayScore, homeScore, period, clock, strength }
──────────────────────────────────────────────────────── */
const NHL_PROXY = 'https://api.allorigins.win/raw?url=';
const nhlFetchUrl = (path) => `${NHL_PROXY}${encodeURIComponent(`https://api-web.nhle.com${path}`)}`;

async function fetchNhlLiveScores(dateStr, espnGames) {
  try {
    const isoDate = `${dateStr.slice(0,4)}-${dateStr.slice(4,6)}-${dateStr.slice(6,8)}`;
    const r = await fetch(nhlFetchUrl(`/v1/score/${isoDate}`));
    const data = await r.json();
    const nhlGames = data.games || [];
    const map = {};
    for (const eg of espnGames) {
      const comps = eg.competitions?.[0]?.competitors || [];
      const ea = normNhlAbb(comps.find(c => c.homeAway === 'away')?.team?.abbreviation || '');
      const eh = normNhlAbb(comps.find(c => c.homeAway === 'home')?.team?.abbreviation || '');
      const ng = nhlGames.find(g => normNhlAbb(g.awayTeam?.abbrev) === ea && normNhlAbb(g.homeTeam?.abbrev) === eh);
      if (!ng) continue;
      const period = ng.periodDescriptor?.number || ng.period;
      const pType  = ng.periodDescriptor?.periodType || 'REG';
      const ppTeam = (() => {
        const sit = ng.situation;
        if (!sit) return null;
        const a = parseInt(sit.awayTeam?.situationCode?.[1] || '5');
        const h = parseInt(sit.awayTeam?.situationCode?.[2] || '5');
        if (a > h) return ng.awayTeam?.abbrev;
        if (h > a) return ng.homeTeam?.abbrev;
        return null;
      })();
      map[eg.id] = {
        awayScore: ng.awayTeam?.score ?? null,
        homeScore: ng.homeTeam?.score ?? null,
        period,
        periodType: pType,
        clock: ng.clock?.timeRemaining || '',
        running: ng.clock?.running === true,
        inIntermission: ng.clock?.inIntermission === true,
        state: ng.gameState,
        ppTeam,
        nhlGameId: ng.id,
      };
    }
    return map;
  } catch { return null; }
}

/* ── MLB live score overlay via MLB Stats API ───────────
   Returns a map: ESPN game id → { awayRuns, homeRuns, awayHits, homeHits, awayErrors, homeErrors }
   Matched by comparing ESPN team displayNames to MLB team names.
──────────────────────────────────────────────────────── */
async function fetchMlbLiveScores(dateStr, espnGames) {
  try {
    const isoDate = `${dateStr.slice(0,4)}-${dateStr.slice(4,6)}-${dateStr.slice(6,8)}`;
    const res = await fetch(
      `https://statsapi.mlb.com/api/v1/schedule?sportId=1&date=${isoDate}&hydrate=linescore`
    );
    const data = await res.json();
    const mlbGames = data.dates?.[0]?.games || [];

    const norm = (s) => (s || '').toLowerCase().replace(/[^a-z]/g, '');
    const map = {};

    for (const eg of espnGames) {
      const comps = eg.competitions?.[0]?.competitors || [];
      const ea = comps.find((c) => c.homeAway === 'away')?.team?.displayName;
      const eh = comps.find((c) => c.homeAway === 'home')?.team?.displayName;
      if (!ea || !eh) continue;

      const mlbGame = mlbGames.find((mg) => {
        const ma = mg.teams?.away?.team?.name;
        const mh = mg.teams?.home?.team?.name;
        return norm(ma) === norm(ea) && norm(mh) === norm(eh);
      });
      if (!mlbGame?.linescore) continue;

      const ls = mlbGame.linescore;
      map[eg.id] = {
        awayRuns:   ls.teams?.away?.runs   ?? null,
        homeRuns:   ls.teams?.home?.runs   ?? null,
        awayHits:   ls.teams?.away?.hits   ?? null,
        homeHits:   ls.teams?.home?.hits   ?? null,
        awayErrors: ls.teams?.away?.errors ?? null,
        homeErrors: ls.teams?.home?.errors ?? null,
        inning:     ls.currentInningOrdinal || '',
        inningHalf: ls.inningHalf || '',
      };
    }
    return map;
  } catch { return {}; }
}

/* ── Main Component ──────────────────────────────────── */
function readSbCache(sport, dateStr) {
  try {
    const ck = `sb_${sport}_${dateStr}`;
    const cached = JSON.parse(localStorage.getItem(ck) || 'null');
    if (cached?.ts && Date.now() - cached.ts < 120000 && cached.data?.length) return cached.data;
  } catch {}
  return null;
}

const SPORT_KEY = 'ticker_last_sport_v1';

export default function TodaysScores({ compact = false, onCollapse }) {
  const { favorites, sportOrder, reorderSport } = useFavorites();
  const defaultSport = sportOrder[0] || 'mlb';
  const todayDateStr = sportsDayStr();
  const soccerTodayStr = easternCalendarStr();

  // Restore last-selected sport from localStorage, fall back to sportOrder default
  const [activeSport, setActiveSport] = useState(() => {
    try { return readLastSport() || localStorage.getItem(SPORT_KEY) || defaultSport; } catch { return defaultSport; }
  });

  const handleSetActiveSport = (sport) => {
    try { localStorage.setItem(SPORT_KEY, sport); } catch {}
    rememberSport(sport);
    setActiveSport(sport);
  };
  const soccerOn = useVisibleSport(activeSport, setActiveSport);

  useEffect(() => {
    const onSport = (event) => {
      if (event.detail && event.detail !== activeSport && !(isSoccer(event.detail) && !soccerEnabled())) setActiveSport(event.detail);
    };
    window.addEventListener('shribely-sport', onSport);
    return () => window.removeEventListener('shribely-sport', onSport);
  }, [activeSport]);

  // Seed rawGames from cache immediately — zero flicker on remount
  const [rawGames, setRawGames] = useState(() => readSbCache(activeSport, isSoccer(activeSport) ? soccerTodayStr : todayDateStr) || []);
  const [mlbScores, setMlbScores] = useState({});
  const [nhlScores, setNhlScores] = useState({});
  const [loading, setLoading] = useState(() => !readSbCache(defaultSport, todayDateStr));
  const [expanded, setExpanded] = useState(false);
  const [editOrder, setEditOrder] = useState(false);
  const [tick, setTick] = useState(() => Date.now());
  const clockRef = useRef(new Map());

  // Date navigation. "Today" is the previous slate until noon Eastern.
  const { selectedDate, setSelectedDate, sportsToday, isToday: sportsTodaySelected } = useSportsDaySelection();
  const soccer = isSoccer(activeSport);
  const calendarToday = easternCalendarDate();
  const dayToday = soccer ? calendarToday : sportsToday;
  const isToday = soccer ? sameDay(selectedDate, calendarToday) : sportsTodaySelected;

  useEffect(() => {
    if (soccer && sameDay(selectedDate, sportsToday) && !sameDay(sportsToday, calendarToday)) {
      setSelectedDate(calendarToday);
    } else if (!soccer && sameDay(selectedDate, calendarToday) && !sameDay(calendarToday, sportsToday)) {
      setSelectedDate(sportsToday);
    }
  }, [soccer, activeSport]);
  const shiftDate = (n) => setSelectedDate((d) => { const next = new Date(d); next.setDate(next.getDate() + n); return next; });

  const myTeamIds = favorites.teams.filter((t) => t.sport === activeSport).map((t) => t.team.id);

  // Derived sort — instantly reacts when favorites change without a new API call
  const stateOrderConst = { in: 0, post: 1, pre: 2 };
  const games = useMemo(() => [...rawGames].sort((a, b) => {
    const aMine = a.competitions?.[0]?.competitors?.some((c) => myTeamIds.includes(c.team?.id)) ? 0 : 1;
    const bMine = b.competitions?.[0]?.competitors?.some((c) => myTeamIds.includes(c.team?.id)) ? 0 : 1;
    if (aMine !== bMine) return aMine - bMine;
    const sa = a.competitions?.[0]?.status?.type?.state || 'pre';
    const sb = b.competitions?.[0]?.status?.type?.state || 'pre';
    return (stateOrderConst[sa] ?? 2) - (stateOrderConst[sb] ?? 2);
  }), [rawGames, favorites.teams, activeSport]);

  const refreshMlbScores = useRef(null);
  refreshMlbScores.current = async (evts) => {
    if (activeSport !== 'mlb' || !isToday || !evts.length) return;
    const scores = await fetchMlbLiveScores(toDateStr(selectedDate), evts);
    setMlbScores(scores);
  };

  const refreshNhlScores = useRef(null);
  const nhlReq = useRef(0);
  refreshNhlScores.current = async (evts) => {
    if (activeSport !== 'nhl' || !isToday || !evts.length) return;
    const req = ++nhlReq.current;
    const scores = await fetchNhlLiveScores(toDateStr(selectedDate), evts);
    if (!scores || req !== nhlReq.current) return;
    setNhlScores(scores);
  };

  useEffect(() => {
    const dateStr = toDateStr(selectedDate);
    const isNfl = activeSport === 'nfl';
    const ck = `sb_${activeSport}_${isNfl ? `week_${getNflWeekInfo(selectedDate)?.week}_${getNflWeekInfo(selectedDate)?.seasontype}` : dateStr}`;
    let stopped = false;
    let haveGames = false;
    let lastCache = 0;
    let timer = null;

    const cached = readSbCache(activeSport, dateStr);
    if (cached) { setRawGames(cached); setLoading(false); haveGames = true; }
    else { setLoading(true); }
    setMlbScores({});

    const load = () => {
      const fetcher = isNfl
        ? getNflWeekGames(selectedDate)
        : getScoreboard(activeSport, dateStr);
      return fetcher
        .then((evts) => {
          if (stopped) return evts;
          haveGames = true;
          setRawGames(evts);
          if (Date.now() - lastCache > 15000) {
            lastCache = Date.now();
            rememberLocal(ck, JSON.stringify({ ts: Date.now(), data: evts }));
          }
          if (!isNfl) {
            refreshMlbScores.current(evts);
            refreshNhlScores.current(evts);
          }
          return evts;
        })
        .catch(() => {
          if (!stopped && !haveGames) setRawGames([]);
          return [];
        });
    };

    const run = () => {
      const started = Date.now();
      load().then((evts) => {
        if (stopped) return;
        setLoading(false);
        const live = isToday && (evts || []).some((game) => game.competitions?.[0]?.status?.type?.state === 'in');
        const wait = live ? Math.max(250, 1000 - (Date.now() - started)) : 30000;
        timer = setTimeout(run, wait);
      });
    };

    run();
    return () => { stopped = true; clearTimeout(timer); };
  }, [activeSport, selectedDate, isToday]);

  const liveCount = games.filter((g) => g.competitions?.[0]?.status?.type?.state === 'in').length;
  const clocks = useMemo(() => {
    const next = syncLiveClocks(clockRef.current, isToday ? rawGames : [], isToday ? nhlScores : {}, Date.now());
    clockRef.current = next;
    return next;
  }, [rawGames, nhlScores, tick, isToday]);

  useEffect(() => {
    if (!isToday || liveCount === 0) return undefined;
    const id = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [isToday, liveCount]);

  function readout(game) {
    const status = game.competitions?.[0]?.status;
    const short = status?.type?.shortDetail || '';
    if (!isToday || status?.type?.state !== 'in') return { detail: short, clock: '' };
    if (isSoccer(activeSport)) return { detail: status?.displayClock || short, clock: '' };
    const nhl = activeSport === 'nhl' ? nhlScores[game.id] : null;
    if (activeSport === 'nhl') {
      const hold = clocks.get(`break:${game.id}`);
      if (nhl?.inIntermission || (hold?.holding && !nhl?.running)) {
        const line = nhlClockLine(nhl, null, Date.now());
        return { detail: line?.detail || hold?.detail || short, clock: '' };
      }
      if (nhl?.period) {
        return nhlClockLine(nhl, clocks.get(`nhl:${game.id}`), Date.now()) || { detail: short, clock: '' };
      }
      if (isPeriodBreak(status) || hold?.holding) return { detail: hold?.detail || short, clock: '' };
    }
    const sample = clocks.get(game.id);
    const seconds = shownClock(sample, Date.now());
    const clock = seconds == null ? '' : formatClock(seconds);
    return { detail: withLiveClock(short, seconds), clock };
  }

  return (
    <section className="section ts-section">
      {/* ── Ticker bar ── */}
      <div className="ts-ticker-bar">
        {/* Row 1: sport selector + expand button */}
        <div className="ts-top-row">
          <select
            className="ts-sport-select"
            value={activeSport}
            onChange={(e) => { handleSetActiveSport(e.target.value); setRawGames([]); }}
          >
            {sportOrder.filter((s) => SPORTS[s] && !isSoccer(s)).map((s) => (
              <option key={s} value={s}>{SPORTS[s]?.label}</option>
            ))}
            {soccerOn && SOCCER_LEAGUES.map((league) => (
              <option key={league.key} value={league.key}>{league.label}</option>
            ))}
          </select>

          {/* Date selector — for NFL show week label */}
          <div className="ts-date-nav">
            <button className="ts-date-btn" onClick={() => shiftDate(activeSport === 'nfl' ? -7 : -1)}>‹</button>
            <span className="ts-date-label">
              {activeSport === 'nfl'
                ? (getNflWeekLabel(getNflWeekInfo(selectedDate)) || formatSportsDateLabel(selectedDate, sportsToday))
                : formatSportsDateLabel(selectedDate, dayToday)}
            </span>
            <button className="ts-date-btn" onClick={() => shiftDate(activeSport === 'nfl' ? 7 : 1)}>›</button>
          </div>

          <button className="ts-all-scores-btn" onClick={() => setExpanded((v) => !v)}>
            {expanded ? '✕ Close' : 'All Scores'}
          </button>
          {onCollapse && (
            <button className="ts-collapse-btn" onClick={onCollapse} title="Hide ticker">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                <polyline points="18 15 12 9 6 15"/>
              </svg>
            </button>
          )}
        </div>

        {/* Row 2: horizontal scrolling ticker */}
        <div className="ts-ticker-scroll">
          {loading && [1,2,3,4].map((i) => <div key={i} className="ticker-skeleton" />)}
          {!loading && games.length === 0 && <span className="ts-no-games">No games</span>}
          {!loading && games.map((game) => {
            const live = readout(game);
            return (
              <TickerCard key={game.id} game={game} sport={activeSport} myTeamIds={myTeamIds} mlbScore={mlbScores[game.id]} nhlScore={nhlScores[game.id]} liveDetail={live.detail} liveClock={live.clock} />
            );
          })}
        </div>
      </div>

      {/* ── Expanded full grid ── */}
      {expanded && (
        <div className="ts-expanded">
          <div className="ts-expanded-header">
            <span className="ts-expanded-title">
              {SPORTS[activeSport]?.label} · {activeSport === 'nfl' ? (getNflWeekLabel(getNflWeekInfo(selectedDate)) || formatSportsDateLabel(selectedDate, dayToday)) : formatSportsDateLabel(selectedDate, dayToday)}
              {liveCount > 0 && <span className="ts-live-badge" style={{marginLeft:8}}><span className="ts-live-dot" />{liveCount} Live</span>}
            </span>
            <button className="btn-ghost btn-sm" onClick={() => setExpanded(false)}>Close</button>
          </div>
          <div className="scores-grid">
            {games.map((game) => {
              const live = readout(game);
              return (
                <GridCard key={game.id} game={game} sport={activeSport} myTeamIds={myTeamIds} mlbScore={mlbScores[game.id]} nhlScore={nhlScores[game.id]} liveDetail={live.detail} liveClock={live.clock} />
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
