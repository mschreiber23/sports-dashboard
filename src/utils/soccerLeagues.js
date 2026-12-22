export const SOCCER_LEAGUES = [
  { key: 'epl', slug: 'eng.1', label: 'Premier League', short: 'EPL' },
  { key: 'laliga', slug: 'esp.1', label: 'La Liga', short: 'La Liga' },
  { key: 'bundesliga', slug: 'ger.1', label: 'Bundesliga', short: 'Bundesliga' },
  { key: 'seriea', slug: 'ita.1', label: 'Serie A', short: 'Serie A' },
  { key: 'ligue1', slug: 'fra.1', label: 'Ligue 1', short: 'Ligue 1' },
  { key: 'ucl', slug: 'uefa.champions', label: 'Champions League', short: 'UCL' },
  { key: 'uel', slug: 'uefa.europa', label: 'Europa League', short: 'Europa' },
  { key: 'uecl', slug: 'uefa.europa.conf', label: 'Conference League', short: 'Conference' },
];

export const SOCCER_KEYS = SOCCER_LEAGUES.map((league) => league.key);

const BY_KEY = new Map(SOCCER_LEAGUES.map((league) => [league.key, league]));
const BY_SLUG = new Map(SOCCER_LEAGUES.map((league) => [league.slug, league]));

export function isSoccer(sport) {
  return BY_KEY.has(String(sport || ''));
}

export function soccerLeague(sport) {
  return BY_KEY.get(String(sport || '')) || null;
}

export function soccerSportFromSlug(slug) {
  return BY_SLUG.get(String(slug || '').toLowerCase())?.key || null;
}

const BASE_SLUGS = {
  mlb: 'mlb', nba: 'nba', nfl: 'nfl', nhl: 'nhl',
  baseball: 'mlb', basketball: 'nba', football: 'nfl', hockey: 'nhl',
};

export function sportFromLeagueSlug(slug) {
  const key = String(slug || '').toLowerCase();
  return BASE_SLUGS[key] || soccerSportFromSlug(key);
}

export function leagueSlugFromCoreRef(ref) {
  const match = String(ref || '').match(/\/leagues\/([^/?#]+)/);
  return match ? match[1] : '';
}

// Search often tags a club player with a cup or national-team competition.
// The core athlete record points at the club league, which is the page we can open.
export async function sportForSearchAthlete(item) {
  const slug = item?.defaultLeagueSlug || item?.sport || '';
  const mapped = sportFromLeagueSlug(slug);
  if (mapped) return mapped;
  if (String(item?.sport || '').toLowerCase() !== 'soccer') return null;
  const athleteId = String(item?.uid || '').match(/a:(\d+)/)?.[1];
  if (!athleteId) return null;
  try {
    const res = await fetch(`https://sports.core.api.espn.com/v2/sports/soccer/athletes/${athleteId}`);
    if (!res.ok) return null;
    const data = await res.json();
    return soccerSportFromSlug(leagueSlugFromCoreRef(data?.defaultLeague?.$ref));
  } catch {
    return null;
  }
}

export function soccerSports() {
  return Object.fromEntries(SOCCER_LEAGUES.map((league) => [league.key, {
    league: `soccer/${league.slug}`,
    label: league.label,
    short: league.short,
    soccer: true,
    core: `soccer/leagues/${league.slug}`,
  }]));
}

const LAST_LEAGUE_KEY = 'shribely_last_soccer_v1';

export function readLastSoccerLeague() {
  try {
    const saved = localStorage.getItem(LAST_LEAGUE_KEY);
    if (isSoccer(saved)) return saved;
  } catch { /* private mode */ }
  return 'epl';
}

export function rememberSoccerLeague(sport) {
  if (!isSoccer(sport)) return;
  try { localStorage.setItem(LAST_LEAGUE_KEY, sport); } catch { /* private mode */ }
}

const SHOWN_EVENTS = /^(goal|own-goal|penalty|yellow-card|red-card|substitution|halftime|start-2nd-half|end-regular-time|end-extra-time|penalty-shootout)/;

export function soccerMatchEvents(events) {
  return (events || []).filter((event) => {
    const type = String(event?.type?.type || '');
    return SHOWN_EVENTS.test(type) || event?.scoringPlay;
  }).map((event) => ({
    id: event.id || `${event?.type?.type}-${event?.clock?.displayValue}-${event?.text}`,
    clock: event?.clock?.displayValue || '',
    type: event?.type?.type || '',
    text: event?.text || event?.shortText || event?.type?.text || '',
    team: event?.team?.abbreviation || event?.team?.shortDisplayName || '',
    scoring: Boolean(event?.scoringPlay) || String(event?.type?.type || '').includes('goal'),
  }));
}

export function soccerLineup(roster) {
  const players = Array.isArray(roster?.roster) ? roster.roster : [];
  const row = (player) => ({
    id: player?.athlete?.id || '',
    name: player?.athlete?.shortName || player?.athlete?.displayName || '',
    jersey: player?.jersey || '',
    position: player?.position?.abbreviation || '',
    starter: Boolean(player?.starter),
  });
  return {
    formation: roster?.formation || '',
    starters: players.filter((player) => player?.starter).map(row),
    bench: players.filter((player) => !player?.starter).map(row),
  };
}

const TEAM_STATS = [
  ['possessionPct', 'Possession'],
  ['totalShots', 'Shots'],
  ['shotsOnTarget', 'On target'],
  ['wonCorners', 'Corners'],
  ['foulsCommitted', 'Fouls'],
  ['offsides', 'Offsides'],
  ['yellowCards', 'Yellow'],
  ['redCards', 'Red'],
  ['saves', 'Saves'],
];

export function soccerTeamStats(summary) {
  const teams = summary?.boxscore?.teams || [];
  return TEAM_STATS.map(([name, label]) => {
    const values = teams.map((team) => {
      const stat = (team.statistics || []).find((item) => item.name === name);
      return stat?.displayValue ?? '—';
    });
    return { name, label, values };
  }).filter((row) => row.values.some((value) => value !== '—'));
}
