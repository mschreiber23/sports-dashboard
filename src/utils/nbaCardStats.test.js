import assert from 'node:assert/strict';
import test from 'node:test';
import { nbaCardSeasonMap } from './nbaCardStats.js';

test('NBA cards show per-game averages, not totals or per-48 rates', () => {
  const map = nbaCardSeasonMap([
    {
      name: 'general',
      stats: [
        { name: 'avgMinutes', displayValue: '35.0' },
        { name: 'avgRebounds', displayValue: '7.2' },
        { name: 'avg48Rebounds', abbreviation: 'REB', displayValue: '9.9' },
        { name: 'gamesPlayed', displayValue: '26' },
      ],
    },
    {
      name: 'offensive',
      stats: [
        { name: 'points', abbreviation: 'PTS', displayValue: '721' },
        { name: 'avgPoints', abbreviation: 'PTS', displayValue: '27.7' },
        { name: 'avg48Points', abbreviation: 'PTS', displayValue: '38.0' },
        { name: 'avgAssists', displayValue: '6.9' },
        { name: 'avgTurnovers', displayValue: '3.5' },
        { name: 'avgFieldGoalsMade', displayValue: '8.9' },
        { name: 'avgFieldGoalsAttempted', displayValue: '20.5' },
        { name: 'avgThreePointFieldGoalsMade', displayValue: '3.2' },
        { name: 'avgThreePointFieldGoalsAttempted', displayValue: '8.8' },
        { name: 'avgFreeThrowsMade', displayValue: '6.8' },
        { name: 'avgFreeThrowsAttempted', displayValue: '8.1' },
      ],
    },
    {
      name: 'defensive',
      stats: [
        { name: 'avgSteals', displayValue: '1.0' },
        { name: 'avgBlocks', displayValue: '0.6' },
        { name: 'avg48Steals', abbreviation: 'STL', displayValue: '1.4' },
      ],
    },
  ]);

  assert.equal(map.PTS, '27.7');
  assert.equal(map.REB, '7.2');
  assert.equal(map.AST, '6.9');
  assert.equal(map.MIN, '35.0');
  assert.equal(map.STL, '1.0');
  assert.equal(map.BLK, '0.6');
  assert.equal(map.TO, '3.5');
  assert.equal(map.FG, '8.9-20.5');
  assert.equal(map['3PT'], '3.2-8.8');
  assert.equal(map.FT, '6.8-8.1');
});
