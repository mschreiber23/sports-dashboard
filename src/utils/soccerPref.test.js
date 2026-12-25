import assert from 'node:assert/strict';
import test from 'node:test';
import { setSoccerEnabled, soccerEnabled, soccerHidden, visibleSport } from './soccerPref.js';

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => { store.set(key, String(value)); },
};

test('soccer stays on until the profile switch turns it off', () => {
  store.clear();
  assert.equal(soccerEnabled(), true);
  assert.equal(soccerHidden('epl'), false);
  assert.equal(visibleSport('laliga'), 'laliga');

  setSoccerEnabled(false);
  assert.equal(soccerEnabled(), false);
  assert.equal(soccerHidden('epl'), true);
  assert.equal(soccerHidden('nba'), false);
  assert.equal(visibleSport('ucl'), 'mlb');
  assert.equal(visibleSport('nhl'), 'nhl');

  setSoccerEnabled(true);
  assert.equal(soccerEnabled(), true);
  assert.equal(visibleSport('epl'), 'epl');
});
