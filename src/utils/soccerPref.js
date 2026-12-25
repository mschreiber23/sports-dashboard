// Soccer stays on unless the profile switch turns it off.
// Favorites are kept, and come back when soccer is turned on again.

import { isSoccer } from './soccerLeagues.js';

const KEY = 'shribely_soccer_enabled_v1';
export const SOCCER_PREF_EVENT = 'shribely-soccer';

export function soccerEnabled() {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}

export function setSoccerEnabled(on) {
  const next = Boolean(on);
  try { localStorage.setItem(KEY, next ? '1' : '0'); } catch { /* private mode */ }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SOCCER_PREF_EVENT, { detail: next }));
  }
  return next;
}

export function soccerHidden(sport) {
  return isSoccer(sport) && !soccerEnabled();
}

export function visibleSport(sport, fallback = 'mlb') {
  return soccerHidden(sport) ? fallback : sport;
}
