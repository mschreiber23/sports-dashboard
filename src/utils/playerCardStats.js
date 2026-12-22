/* Season lines for the home player cards. Four stats stay in the grid.
   Games played is separate so the grid does not grow. */

import { nflHomeLines } from './nflCardStats.js';
import { isSoccer } from './soccerLeagues.js';

function categoryStats(cat) {
  const result = {};
  (cat?.stats || []).forEach((stat) => { result[stat.abbreviation] = stat.displayValue; });
  return result;
}

function namedStat(cat, names) {
  const stats = cat?.stats || [];
  for (const name of names) {
    const found = stats.find((stat) => stat.name === name);
    if (found?.displayValue != null && found.displayValue !== '') return found.displayValue;
  }
  return null;
}

export function gamesPlayedValue(statsData, sport) {
  if (!statsData) return null;
  if (statsData._merged && Object.prototype.hasOwnProperty.call(statsData._merged, 'GP')) {
    return statsData._merged.GP ?? null;
  }
  const categories = statsData.splits?.categories || [];
  if (sport === 'mlb') {
    const pitching = categories.find((cat) => cat.name === 'pitching');
    if (pitching) return namedStat(pitching, ['gamesPlayed']);
    return namedStat(categories.find((cat) => cat.name === 'batting'), ['gamesPlayed']);
  }
  const general = categories.find((cat) => cat.name === 'general');
  if (isSoccer(sport)) return namedStat(general, ['appearances', 'gamesPlayed']);
  return namedStat(general, ['gamesPlayed', 'games']);
}

export function gamesPlayedLine(stats, value) {
  if (value == null || value === '') return null;
  if ((stats || []).some((stat) => stat.label === 'GP')) return null;
  return String(value);
}

export function extractSeasonStats(statsData, sport) {
  if (!statsData) return [];
  const categories = statsData.splits?.categories || [];
  const position = (statsData._position || '').toUpperCase();

  const mergeAll = () => {
    const merged = {};
    categories.forEach((cat) => Object.assign(merged, categoryStats(cat)));
    return merged;
  };

  if (sport === 'mlb') {
    const pitching = categories.find((cat) => cat.name === 'pitching');
    const batting = categories.find((cat) => cat.name === 'batting');
    if (pitching) {
      const pitchingStats = categoryStats(pitching);
      const general = categoryStats(categories.find((cat) => cat.name === 'general'));
      const wins = general.WINS || pitchingStats.W || '—';
      const losses = pitchingStats.L || '—';
      return [
        { label: 'W-L', value: wins && losses && wins !== '—' ? `${wins}-${losses}` : '—' },
        { label: 'ERA', value: pitchingStats.ERA },
        { label: 'WHIP', value: pitchingStats.WHIP },
        { label: 'K', value: pitchingStats.K || pitchingStats.SO },
      ];
    }
    const battingStats = categoryStats(batting || categories[0]);
    return [
      { label: 'AVG', value: battingStats.AVG },
      { label: 'OBP', value: battingStats.OBP },
      { label: 'HR', value: battingStats.HR },
      { label: 'RBI', value: battingStats.RBI },
    ];
  }

  if (sport === 'nba') {
    const merged = statsData._merged || mergeAll();
    const steals = parseFloat(merged.STL || 0);
    const blocks = parseFloat(merged.BLK || 0);
    const stocks = (steals + blocks).toFixed(1);
    return [
      { label: 'PTS', value: merged.PTS },
      { label: 'REB', value: merged.REB },
      { label: 'AST', value: merged.AST },
      { label: 'STOCKS', value: stocks === '0.0' ? '—' : stocks },
    ];
  }

  if (sport === 'nfl') return nflHomeLines(statsData);

  if (isSoccer(sport)) {
    const offensive = categoryStats(categories.find((cat) => cat.name === 'offensive'));
    const keeping = categoryStats(categories.find((cat) => cat.name === 'goalKeeping'));
    if (position === 'G' || position === 'GK') {
      return [
        { label: 'SV', value: keeping.SV },
        { label: 'GA', value: keeping.GA },
        { label: 'CS', value: keeping.CS },
        { label: 'SV%', value: keeping['SV%'] },
      ];
    }
    return [
      { label: 'G', value: offensive.G },
      { label: 'A', value: offensive.A },
      { label: 'SHOT', value: offensive.SHOT },
      { label: 'SOG', value: offensive.SOG },
    ];
  }

  if (sport === 'nhl') {
    const merged = mergeAll();
    Object.assign(merged, categoryStats(categories.find((cat) => cat.name === 'offensive')));

    if (['G', 'GK'].includes(position)) {
      const defensive = categoryStats(categories.find((cat) => cat.name === 'defensive'));
      const general = categoryStats(categories.find((cat) => cat.name === 'general'));
      return [
        { label: 'W', value: general.WINS || merged.W },
        { label: 'GAA', value: defensive.GAA || merged.GAA },
        { label: 'SV%', value: defensive['SV%'] || merged['SV%'] },
        { label: 'SO', value: defensive.SO || merged.SO },
      ];
    }
    return [
      { label: 'G', value: merged.G },
      { label: 'A', value: merged.A },
      { label: 'PTS', value: merged.PTS },
      { label: '+/-', value: merged['+/-'] },
    ];
  }

  const first = categoryStats(categories[0]);
  return Object.entries(first).slice(0, 4).map(([label, value]) => ({ label, value }));
}
