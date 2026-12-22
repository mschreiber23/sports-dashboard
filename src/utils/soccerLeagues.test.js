import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isSoccer,
  soccerLeague,
  soccerLineup,
  soccerMatchEvents,
  soccerSportFromSlug,
  soccerTeamStats,
  sportFromLeagueSlug,
  leagueSlugFromCoreRef,
} from './soccerLeagues.js';

test('the European leagues map to ESPN slugs', () => {
  assert.equal(isSoccer('epl'), true);
  assert.equal(isSoccer('nba'), false);
  assert.equal(soccerLeague('ucl').slug, 'uefa.champions');
  assert.equal(soccerSportFromSlug('eng.1'), 'epl');
  assert.equal(soccerSportFromSlug('eng.w.1'), null);
  assert.equal(sportFromLeagueSlug('eng.1'), 'epl');
  assert.equal(sportFromLeagueSlug('nba'), 'nba');
  assert.equal(sportFromLeagueSlug('jpn.1'), null);
  assert.equal(leagueSlugFromCoreRef('http://sports.core.api.espn.com/v2/sports/soccer/leagues/esp.1?lang=en'), 'esp.1');
  assert.equal(sportFromLeagueSlug(leagueSlugFromCoreRef('https://sports.core.api.espn.com/v2/sports/soccer/leagues/ger.1')), 'bundesliga');
});

test('a match page keeps goals, cards, and substitutions', () => {
  const events = soccerMatchEvents([
    { type: { type: 'kickoff' }, clock: { displayValue: '' }, text: null },
    { type: { type: 'goal' }, scoringPlay: true, clock: { displayValue: "36'" }, text: 'Goal! Brighton 1, Ipswich 0.', team: { abbreviation: 'BHA' } },
    { type: { type: 'start-delay' }, clock: { displayValue: "40'" }, text: 'Delay' },
    { type: { type: 'yellow-card' }, clock: { displayValue: "7'" }, text: 'Yellow card', team: { abbreviation: 'IPS' } },
  ]);
  assert.deepEqual(events.map((event) => event.type), ['goal', 'yellow-card']);
  assert.equal(events[0].clock, "36'");
  assert.equal(events[0].scoring, true);
});

test('a lineup splits starters from the bench', () => {
  const lineup = soccerLineup({
    formation: '4-3-3',
    roster: [
      { starter: true, jersey: '1', position: { abbreviation: 'G' }, athlete: { id: '1', displayName: 'Keeper' } },
      { starter: false, jersey: '12', position: { abbreviation: 'G' }, athlete: { id: '2', displayName: 'Backup' } },
    ],
  });
  assert.equal(lineup.formation, '4-3-3');
  assert.equal(lineup.starters.length, 1);
  assert.equal(lineup.bench[0].name, 'Backup');
});

test('team stats line up away and home', () => {
  const rows = soccerTeamStats({
    boxscore: {
      teams: [
        { statistics: [{ name: 'possessionPct', displayValue: '41.2' }, { name: 'totalShots', displayValue: '8' }] },
        { statistics: [{ name: 'possessionPct', displayValue: '58.8' }, { name: 'totalShots', displayValue: '14' }] },
      ],
    },
  });
  assert.equal(rows[0].label, 'Possession');
  assert.deepEqual(rows[0].values, ['41.2', '58.8']);
  assert.deepEqual(rows[1].values, ['8', '14']);
});
