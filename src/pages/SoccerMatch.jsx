import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import useBoxScore from '../hooks/useBoxScore';
import { getTeamLogo, getTeamLogoFallback } from '../api/espn';
import { soccerLeague } from '../utils/soccerLeagues';
import { soccerLineup, soccerMatchEvents, soccerTeamStats } from '../utils/soccerLeagues';

function Logo({ team }) {
  const dark = getTeamLogo(team);
  const orig = getTeamLogoFallback(team);
  if (!dark && !orig) return null;
  return (
    <img
      src={dark || orig}
      alt=""
      className="soccer-match-logo"
      onError={(event) => {
        if (orig && event.target.src !== orig) {
          event.target.onerror = null;
          event.target.src = orig;
        }
      }}
    />
  );
}

function scoreOf(side) {
  const score = side?.score;
  if (score == null || score === '') return '—';
  return typeof score === 'object' ? (score.displayValue ?? '—') : String(score);
}

function Lineup({ roster }) {
  const lineup = soccerLineup(roster);
  const rows = [...lineup.starters, ...lineup.bench];
  if (!rows.length) return <div className="tp-loading">Lineup not posted yet.</div>;
  return (
    <div className="soccer-lineup">
      <div className="soccer-lineup-head">
        <span>{roster?.team?.displayName}</span>
        {lineup.formation && <span>{lineup.formation}</span>}
      </div>
      {lineup.starters.length > 0 && <div className="soccer-lineup-label">Starters</div>}
      {lineup.starters.map((player) => (
        <div key={player.id || player.name} className="soccer-lineup-row">
          <span className="soccer-lineup-num">{player.jersey}</span>
          <span className="soccer-lineup-pos">{player.position}</span>
          <span>{player.name}</span>
        </div>
      ))}
      {lineup.bench.length > 0 && <div className="soccer-lineup-label">Bench</div>}
      {lineup.bench.map((player) => (
        <div key={player.id || player.name} className="soccer-lineup-row soccer-lineup-bench">
          <span className="soccer-lineup-num">{player.jersey}</span>
          <span className="soccer-lineup-pos">{player.position}</span>
          <span>{player.name}</span>
        </div>
      ))}
    </div>
  );
}

export default function SoccerMatch() {
  const { sport, gameId } = useParams();
  const { data, loading, error } = useBoxScore(sport, gameId);
  const [tab, setTab] = useState('Match');
  const league = soccerLeague(sport);
  const comp = data?.header?.competitions?.[0];
  const sides = comp?.competitors || [];
  const away = sides.find((side) => side.homeAway === 'away') || sides[0];
  const home = sides.find((side) => side.homeAway === 'home') || sides[1];
  const status = comp?.status;
  const state = status?.type?.state;
  const detail = status?.type?.shortDetail || status?.type?.detail || '';
  const events = soccerMatchEvents(data?.keyEvents);
  const stats = soccerTeamStats(data);
  const rosters = data?.rosters || [];
  const awayRoster = rosters.find((roster) => roster.homeAway === 'away') || rosters[0];
  const homeRoster = rosters.find((roster) => roster.homeAway === 'home') || rosters[1];

  return (
    <div className="bsp-page soccer-match">
      {loading && <div className="tp-loading">Loading…</div>}
      {error && <div className="error-banner">{error}</div>}
      {!loading && !error && comp && (
        <>
          <div className="soccer-match-league">{league?.label || 'Soccer'}</div>
          <div className="soccer-match-head">
            <Link to={`/team/${sport}/${away?.team?.id}`} className="soccer-match-side">
              <Logo team={away?.team} />
              <span>{away?.team?.shortDisplayName || away?.team?.displayName}</span>
            </Link>
            <div className="soccer-match-score">
              {state === 'pre' ? (
                <span className="soccer-match-status">{detail}</span>
              ) : (
                <>
                  <span>{scoreOf(away)} – {scoreOf(home)}</span>
                  <span className={`soccer-match-status ${state === 'in' ? 'soccer-match-live' : ''}`}>{detail}</span>
                </>
              )}
            </div>
            <Link to={`/team/${sport}/${home?.team?.id}`} className="soccer-match-side">
              <Logo team={home?.team} />
              <span>{home?.team?.shortDisplayName || home?.team?.displayName}</span>
            </Link>
          </div>

          <div className="bsp-tabs-row">
            {['Match', 'Lineups'].map((name) => (
              <button
                key={name}
                type="button"
                className={`bsp-tab-btn ${tab === name ? 'bsp-tab-btn-active' : ''}`}
                onClick={() => setTab(name)}
              >
                {name}
              </button>
            ))}
          </div>

          {tab === 'Match' && (
            <div className="soccer-match-body">
              {stats.length > 0 && (
                <div className="soccer-stats">
                  {stats.map((row) => (
                    <div key={row.name} className="soccer-stat-row">
                      <span>{row.values[0]}</span>
                      <span>{row.label}</span>
                      <span>{row.values[1]}</span>
                    </div>
                  ))}
                </div>
              )}
              {events.length > 0 ? (
                <div className="soccer-events">
                  {events.map((event) => (
                    <div key={event.id} className={`soccer-event ${event.scoring ? 'soccer-event-goal' : ''}`}>
                      <span className="soccer-event-clock">{event.clock}</span>
                      <span>{event.text}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="tp-loading">{state === 'pre' ? 'The match has not started.' : 'No match events yet.'}</div>
              )}
            </div>
          )}

          {tab === 'Lineups' && (
            <div className="soccer-lineups">
              <Lineup roster={awayRoster} />
              <Lineup roster={homeRoster} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
