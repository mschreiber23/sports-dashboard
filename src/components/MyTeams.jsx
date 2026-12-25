import { useState, useEffect, useRef, useCallback } from 'react';
import { useFavorites } from '../context/FavoritesContext';
import HomeTeamScores from './HomeTeamScores';
import { SPORTS } from '../api/espn';
import useSportsDaySelection from '../hooks/useSportsDay';
import { formatSportsDateLabel, sportsDayDate, toDateStr, toIsoDate } from '../utils/sportsDay';
import { keptHideFlags, omittedFavorites } from '../utils/homeTeamBoard';
import { isSoccer } from '../utils/soccerLeagues';
import useSoccerEnabled from '../hooks/useSoccerEnabled';
import { soccerEnabled } from '../utils/soccerPref';

const SLUG_TO_SPORT = {
  mlb:'mlb', nba:'nba', nfl:'nfl', nhl:'nhl',
  baseball:'mlb', basketball:'nba', football:'nfl', hockey:'nhl',
  'eng.1':'epl', 'esp.1':'laliga', 'ger.1':'bundesliga', 'ita.1':'seriea', 'fra.1':'ligue1',
  'uefa.champions':'ucl', 'uefa.europa':'uel', 'uefa.europa.conf':'uecl',
};
const SPORT_COLORS  = { mlb:'#e74c3c', nba:'#f39c12', nfl:'#27ae60', nhl:'#3498db' };
const SPORT_LABEL   = { ...Object.fromEntries(Object.entries(SPORTS).map(([k,v])=>[k,v.label])), milb:'MiLB' };

function extractTeamId(uid = '') {
  const m = uid.match(/t:(\d+)/);
  return m ? m[1] : null;
}

export default function MyTeams({ editMode = false, setEditMode }) {
  const { favorites, addTeam, removeTeam, reorderTeam } = useFavorites();
  const soccerOn = useSoccerEnabled();
  const [showPicker, setShowPicker] = useState(false);

  // Date navigation. "Today" keeps the previous slate until noon Eastern.
  const { selectedDate, setSelectedDate, sportsToday, isToday } = useSportsDaySelection();
  const dateStr = isToday ? null : toDateStr(selectedDate);

  const shiftDate = (days) => setSelectedDate((d) => {
    const next = new Date(d);
    next.setDate(next.getDate() + days);
    return next;
  });

  // Auto-hide: teams with no upcoming game (session-only, set by TeamRow)
  const [hiddenTeams, setHiddenTeams] = useState({});
  const [showHidden, setShowHidden] = useState(false);

  // Manual visibility toggle: persisted to localStorage, does NOT remove from favorites
  const HIDE_KEY = 'home_hidden_teams_v1';
  const [manuallyHidden, setManuallyHidden] = useState(() => {
    try { return JSON.parse(localStorage.getItem(HIDE_KEY)) || {}; } catch { return {}; }
  });

  const toggleVisibility = useCallback((teamId, sport) => {
    setManuallyHidden(prev => {
      const key = `${sport}-${teamId}`;
      const next = { ...prev, [key]: !prev[key] };
      try { localStorage.setItem(HIDE_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  }, []);

  const isManuallyHidden = (teamId, sport) => manuallyHidden[`${sport}-${teamId}`] === true;
  const savedTeams = favorites.teams.filter((ft) => ft.sport !== 'milb');
  const boardTeams = savedTeams.filter((ft) => soccerOn || !isSoccer(ft.sport));
  const savedTeamsRef = useRef(savedTeams);
  savedTeamsRef.current = savedTeams;
  const favoriteKey = savedTeams.map((ft) => `${ft.sport}-${ft.team.id}`).join('|');

  // Team search state
  const [teamQuery, setTeamQuery]         = useState('');
  const [teamResults, setTeamResults]     = useState([]);
  const [teamSearching, setTeamSearching] = useState(false);
  const debounceRef = useRef(null);
  const searchInputRef = useRef(null);

  const handleHiddenChange = useCallback((teamId, sport, isHidden) => {
    setHiddenTeams((prev) => ({ ...prev, [`${teamId}-${sport}`]: isHidden }));
  }, []);

  const hiddenCount = omittedFavorites(boardTeams, manuallyHidden, hiddenTeams).length;

  useEffect(() => {
    setManuallyHidden((prev) => {
      // Favorites can still be the empty local cache while the account list
      // loads. Don't throw away a real hide flag in that gap.
      const loaded = savedTeamsRef.current;
      if (!loaded.length && Object.values(prev).some((value) => value === true)) return prev;
      const next = keptHideFlags(loaded, prev);
      const prevKeys = Object.keys(prev);
      const nextKeys = Object.keys(next);
      if (prevKeys.length === nextKeys.length && nextKeys.every((key) => prev[key] === true)) return prev;
      try { localStorage.setItem(HIDE_KEY, JSON.stringify(next)); } catch { /* keep the in-memory list */ }
      return next;
    });
  }, [favoriteKey]);

  // Auto-focus when picker opens
  useEffect(() => {
    if (showPicker) setTimeout(() => searchInputRef.current?.focus(), 80);
    else { setTeamQuery(''); setTeamResults([]); }
  }, [showPicker]);

  const doTeamSearch = useCallback((q) => {
    if (!q.trim()) { setTeamResults([]); setTeamSearching(false); return; }
    setTeamSearching(true);
    fetch(`https://site.api.espn.com/apis/search/v2?query=${encodeURIComponent(q)}&limit=15`)
      .then(r => r.json())
      .then(data => {
        const teamResult = (data.results || []).find(r => r.type === 'team');
        const items = (teamResult?.contents || []).map(t => {
          const id = extractTeamId(t.uid || '');
          const sport = SLUG_TO_SPORT[(t.defaultLeagueSlug || t.sport || '').toLowerCase()];
          if (!id || !sport || (!soccerEnabled() && isSoccer(sport))) return null;
          const logo = t.image?.defaultDark || t.image?.default || '';
          return { id, sport, displayName: t.displayName, logo };
        }).filter(Boolean);
        setTeamResults(items);
      })
      .catch(() => setTeamResults([]))
      .finally(() => setTeamSearching(false));
  }, []);

  const handleQueryChange = (e) => {
    const q = e.target.value;
    setTeamQuery(q);
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => doTeamSearch(q), 300);
  };

  const handleAddTeam = (t) => {
    const sport = t.sport;
    if (!SPORTS[sport]) return;
    const file = String(t.logo || '').match(/\/([a-z0-9]+)\.png/i)?.[1] || '';
    const abbr = /^\d+$/.test(file) ? '' : file.toUpperCase();
    addTeam(sport, {
      id: t.id,
      displayName: t.displayName,
      abbreviation: abbr,
      color: '',
      alternateColor: '',
      logo: t.logo || '',
    });
  };

  return (
    <section className="section home-section">
      <div className="section-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <h2 className="section-title">My Teams</h2>
          {hiddenCount > 0 && (
            <button className="show-all-btn" onClick={() => setShowHidden((v) => !v)}>
              {showHidden ? 'Collapse' : `Show All (${hiddenCount} hidden)`}
            </button>
          )}
          {/* Date nav — inline, compact */}
          {!editMode && !showPicker && (
            <div className="mt-date-inline">
              <button className="mt-date-btn" onClick={() => shiftDate(-1)}>‹</button>
              <label className="mt-date-display">
                {formatSportsDateLabel(selectedDate, sportsToday, { weekday: true })}
                <input
                  type="date"
                  className="mt-date-input"
                  value={toIsoDate(selectedDate)}
                  onChange={(e) => setSelectedDate(new Date(e.target.value + 'T12:00:00'))}
                />
              </label>
              <button className="mt-date-btn" onClick={() => shiftDate(1)}>›</button>
              {!isToday && (
                <button className="mt-date-today" onClick={() => setSelectedDate(sportsDayDate())}>
                  ↩
                </button>
              )}
            </div>
          )}
        </div>
        <div className="header-actions">
          {editMode ? (
            <>
              <button className="btn-primary" onClick={() => setShowPicker((v) => !v)}>
                {showPicker ? '✕ Close' : '+ Add Team'}
              </button>
              <button className="mt-customize-btn mt-customize-btn-done" onClick={() => { setEditMode?.(false); setShowPicker(false); }}>
                ✓ Done
              </button>
            </>
          ) : (
            <button className="mt-customize-btn" onClick={() => setEditMode?.(true)}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
              </svg>
              Customize
            </button>
          )}
        </div>
      </div>

      {/* Add team search — above the team list */}
      {showPicker && (
        <div className="mt-team-search">
          <input
            ref={searchInputRef}
            className="search-input"
            placeholder={soccerOn ? 'Search any team across MLB, NBA, NFL, NHL, and soccer…' : 'Search any team across MLB, NBA, NFL, and NHL…'}
            value={teamQuery}
            onChange={handleQueryChange}
          />
          {teamSearching && <div className="loading-text" style={{ padding: '8px 0' }}>Searching…</div>}
          {teamResults.length > 0 && (
            <div className="picker-list">
              {teamResults.map((t) => {
                const already = favorites.teams.some(ft => ft.team.id === t.id && ft.sport === t.sport);
                return (
                  <div key={`${t.sport}-${t.id}`} className="picker-item">
                    <div className="picker-team-info">
                      {t.logo && <img src={t.logo} alt="" className="picker-team-logo" onError={e => e.target.style.display='none'} />}
                      <div className="picker-name">{t.displayName}</div>
                    </div>
                    <button className={already?'btn-ghost btn-sm':'btn-primary btn-sm'} disabled={already} onClick={() => handleAddTeam(t)}>
                      {already ? 'Added' : 'Add'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Edit mode panel */}
      {editMode && (
        <div className="edit-panel">
          <div className="edit-panel-label">Tap — to remove a team</div>
          {boardTeams.map(({ sport, team }, idx, visible) => {
            const hidden = isManuallyHidden(team.id, sport);
            return (
              <div key={`${sport}-${team.id}`} className={`edit-team-row${hidden ? ' edit-team-row-hidden' : ''}`}>
                <button
                  className="edit-remove-btn"
                  onClick={() => removeTeam(team.id, sport)}
                  title="Remove from favorites"
                >−</button>
                <div className="edit-team-info">
                  {team.logo && <img src={team.logo} alt="" className="edit-team-logo" />}
                  <div className="edit-team-text">
                    <div className="edit-team-name">{team.displayName}</div>
                    <div className="edit-team-sport">{SPORT_LABEL[sport] || sport.toUpperCase()}</div>
                  </div>
                </div>
                <div className="edit-row-actions">
                  <button
                    className={`edit-visibility-btn${hidden ? ' edit-visibility-btn-hidden' : ''}`}
                    onClick={() => toggleVisibility(team.id, sport)}
                    title={hidden ? 'Show on home page' : 'Hide from home page'}
                  >
                    {hidden ? (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/>
                        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/>
                        <line x1="1" y1="1" x2="23" y2="23"/>
                      </svg>
                    ) : (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                        <circle cx="12" cy="12" r="3"/>
                      </svg>
                    )}
                  </button>
                  <div className="edit-reorder-btns">
                    <button type="button" className="edit-reorder-btn" onClick={() => reorderTeam(team.id, sport, -1)} disabled={idx === 0} title="Move up">▲</button>
                    <button type="button" className="edit-reorder-btn" onClick={() => reorderTeam(team.id, sport, 1)} disabled={idx === visible.length - 1} title="Move down">▼</button>
                  </div>
                </div>
              </div>
            );
          })}
          {boardTeams.length === 0 && (
            <div className="loading-text" style={{ padding: '12px 0' }}>No teams added yet.</div>
          )}
        </div>
      )}


      {/* Date navigation moved inline into section-header */}

      {boardTeams.length === 0 && !showPicker && !editMode && (
        <div className="onboarding-prompt">
          <div className="onboarding-icon">🏆</div>
          <div className="onboarding-title">Add your favorite teams</div>
          <div className="onboarding-sub">{soccerOn ? 'Add teams from MLB, NBA, NFL, NHL, and European soccer to follow their scores and standings.' : 'Add teams from MLB, NBA, NFL, and NHL to follow their scores and standings.'}</div>
          <button className="btn-primary" onClick={() => setShowPicker(true)}>+ Add Your First Team</button>
        </div>
      )}

      {!editMode && (
        <HomeTeamScores
          teams={boardTeams}
          concealed={showHidden ? '' : omittedFavorites(boardTeams, manuallyHidden, hiddenTeams).map((ft) => `${ft.sport}-${ft.team.id}`).join('|')}
          dateStr={dateStr}
          onHiddenChange={handleHiddenChange}
        />
      )}
    </section>
  );
}
