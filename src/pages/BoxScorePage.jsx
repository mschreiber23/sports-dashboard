import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import useBoxScore from '../hooks/useBoxScore';
import { getTeamLogo, getTeamLogoFallback } from '../api/espn';
import useMlbLiveFeed, { mlbHeadshot } from '../hooks/useMlbLiveFeed';
import NhlGamecast, { NhlPbpTab } from './NhlGamecast';
import { buildMiLBComp, levelShort } from '../api/milb';
import { finalStatusLabel } from '../components/TeamRow';
import NbaBoxScore from '../components/NbaBoxScore';
import NbaGamecast, { NbaPlayByPlay } from '../components/NbaGamecast';
import SoccerMatch from './SoccerMatch';
import { isSoccer } from '../utils/soccerLeagues';

/* ─── Pitch metadata ─────────────────────────────────── */
const PITCH_NAMES = {
  FF:'Four-Seam', FA:'Fastball', FT:'Two-Seam', SI:'Sinker',
  FC:'Cutter', CH:'Changeup', CU:'Curveball', KC:'Knuckle Curve',
  SL:'Slider', SV:'Slurve', FS:'Splitter', FO:'Forkball',
  KN:'Knuckleball', EP:'Eephus', ST:'Sweeper', SV:'Slurve',
};
function pitchLabel(code, desc) { return PITCH_NAMES[code] || desc || code || '?'; }

// Color by RESULT (matches MLB.com Gameday)
function resultColor(details) {
  if (!details) return '#6b7280';
  const d = details.description?.toLowerCase() || '';
  if (details.isInPlay)                        return '#9333ea'; // purple
  if (d.includes('foul'))                      return '#f59e0b'; // amber
  if (d.includes('hit by'))                    return '#f97316'; // orange
  if (details.isStrike)                        return '#ef4444'; // red
  if (details.isBall)                          return '#22c55e'; // green
  return '#6b7280';
}

/* ─── Display last name, handling suffixes (Jr., Sr., III) ──
   "Ronald Acuña Jr." → "Acuña Jr."   "Miles Mikolas" → "Mikolas"
──────────────────────────────────────────────────────────── */
const SUFFIXES = new Set(['jr.','sr.','ii','iii','iv','v','jr','sr']);
function displayLastName(full) {
  if (!full) return '';
  const parts = full.trim().split(/\s+/);
  if (parts.length <= 1) return full;
  const last = parts[parts.length - 1];
  if (SUFFIXES.has(last.toLowerCase()) && parts.length >= 2) {
    return `${parts[parts.length - 2]} ${last}`;
  }
  return last;
}

/* ─── SVG pitch zone coordinate system ──────────────────
   Must be defined before AtBatModal which references them.
   pX=0 plate center, pZ=0 ground level.
   svgX(pX) = 180 + pX * 60   svgY(pZ) = 440 - pZ * 60
──────────────────────────────────────────────────────── */
const SX = 100;  // horizontal pixels/foot
const SY = 110;  // vertical pixels/foot — cells ~1.1:1 matching MLB app
const CX = 180;
const BY = 580;
function svgX(pX) { return CX + pX * SX; }
function svgY(pZ) { return BY - pZ * SY; }
const platePts = (() => {
  const cy = svgY(0.18), hw = 0.7083 * SX;
  return [[CX-hw,cy-10],[CX+hw,cy-10],[CX+hw,cy+2],[CX,cy+12],[CX-hw,cy+2]]
    .map(([x,y])=>`${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
})();
function teamGlowColor(hex, opacity) {
  if (!hex) return `rgba(26,74,34,${opacity})`;
  const c = hex.startsWith('#') ? hex : `#${hex}`;
  const [r, g, b] = c.slice(1).match(/.{2}/g).map((h) => parseInt(h, 16));
  const maxC = Math.max(r, g, b);
  const scale = maxC < 60 ? 2.5 : maxC < 120 ? 1.6 : 1;
  const rr = Math.min(255, Math.round(r * scale));
  const gg = Math.min(255, Math.round(g * scale));
  const bb = Math.min(255, Math.round(b * scale));
  return `rgba(${rr},${gg},${bb},${opacity})`;
}

/* ─── At-Bat Pitch Log ───────────────────────────────────
   Shows pitch-by-pitch log for recent at-bats, like MLB.com
──────────────────────────────────────────────────────── */
/* ─── At Bat Details Modal ───────────────────────────── */
function AtBatModal({ atBat, venueId, teamColor, teamAltColor, onClose }) {
  const pitches  = (atBat.playEvents || []).filter((e) => e.type === 'pitch');
  const matchup  = atBat.matchup  || {};
  const result   = atBat.result   || {};
  const finalCnt = atBat.count    || {};

  // Use per-batter strike zone from first available pitch
  const szTop = pitches.find((p) => p.pitchData?.strikeZoneTop)?.pitchData?.strikeZoneTop  ?? 3.38;
  const szBot = pitches.find((p) => p.pitchData?.strikeZoneBottom)?.pitchData?.strikeZoneBottom ?? 1.53;

  const pitcherPhoto = mlbHeadshot(matchup.pitcher?.id);
  const batterPhoto  = mlbHeadshot(matchup.batter?.id);
  const pName = displayLastName(matchup.pitcher?.fullName);
  const bName = displayLastName(matchup.batter?.fullName);

  // Zone bounds — called strike zone width (±0.83 ft includes ball radius)
  const zL = svgX(-0.83), zR = svgX(0.83);
  const zT = svgY(szTop),   zB = svgY(szBot);
  const zW = zR - zL,       zH = zB - zT;
  const c1 = zL + zW/3,   c2 = zL + zW*2/3;
  const r1 = zT + zH/3,   r2 = zT + zH*2/3;

  const glowC = teamGlowColor(teamColor, 0.5);
  const glowA = teamGlowColor(teamAltColor || teamColor, 0.3);

  return (
    <div className="ab-modal-overlay" onClick={onClose}>
      <div className="ab-modal" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="ab-modal-header">
          <span className="ab-modal-title">At Bat Details</span>
          <button className="ab-modal-close" onClick={onClose}>✕</button>
        </div>

        {/* Pitcher | count+diamond | Batter */}
        <div className="ab-modal-matchup">
          <div className="ab-modal-player">
            {pitcherPhoto && (
              <img src={pitcherPhoto} alt="" className="ab-modal-photo"
                onError={(e) => { e.target.style.display='none'; }} />
            )}
            <div className="ab-modal-player-name">{pName}</div>
            <div className="ab-modal-player-sub">
              {matchup.pitchHand?.code && `${matchup.pitchHand.code}HP`}
            </div>
          </div>

          <div className="ab-modal-center">
            <BaseDiamond size={38} />
            <div className="ab-modal-count">{finalCnt.balls ?? 0} - {finalCnt.strikes ?? 0}</div>
            <CountDots filled={finalCnt.outs ?? 0} total={3} color="red" />
          </div>

          <div className="ab-modal-player">
            {batterPhoto && (
              <img src={batterPhoto} alt="" className="ab-modal-photo"
                onError={(e) => { e.target.style.display='none'; }} />
            )}
            <div className="ab-modal-player-name">{bName}</div>
            <div className="ab-modal-player-sub">
              {matchup.batSide?.code === 'L' ? 'L' : 'R'}
            </div>
          </div>
        </div>

        {/* Pitch zone SVG — full at-bat pitches */}
        <svg viewBox="0 100 360 490" className="ab-modal-svg">
          <defs>
            <linearGradient id="abBg" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#050c0a"/>
              <stop offset="65%" stopColor="#0a1f0e"/>
              <stop offset="100%" stopColor="#1c1506"/>
            </linearGradient>
            <radialGradient id="abGrass" cx="50%" cy="35%" r="55%">
              <stop offset="0%"   stopColor={glowC}/>
              <stop offset="100%" stopColor="#050c0a" stopOpacity="0"/>
            </radialGradient>
            <radialGradient id="abDirt" cx="50%" cy="100%" r="60%">
              <stop offset="0%"   stopColor={glowA}/>
              <stop offset="100%" stopColor="#1c1506" stopOpacity="0"/>
            </radialGradient>
            <radialGradient id="abVignette" cx="50%" cy="50%" r="60%">
              <stop offset="0%" stopColor="transparent"/>
              <stop offset="100%" stopColor="rgba(4,9,12,0.7)"/>
            </radialGradient>
            <linearGradient id="abTunnel" x1="0" y1="0" x2="0" y2="1" gradientUnits="userSpaceOnUse">
              <stop offset="0%"   stopColor="#2563eb" stopOpacity="0"/>
              <stop offset="70%"  stopColor="#3b82f6" stopOpacity="0.14"/>
              <stop offset="100%" stopColor="#60a5fa" stopOpacity="0.05"/>
            </linearGradient>
          </defs>

          <rect x="0" y="0" width="360" height="590" fill="url(#abBg)"/>
          {venueId && (
            <image href={`https://a.espncdn.com/i/venues/mlb/day/${venueId}.jpg`}
              x="0" y="0" width="360" height="590"
              preserveAspectRatio="xMidYMid slice" opacity="0.2"
              onError={(e) => { e.target.style.display='none'; }} />
          )}
          <ellipse cx="180" cy="280" rx="220" ry="160" fill="url(#abGrass)"/>
          <ellipse cx="180" cy="580" rx="210" ry="90"  fill="url(#abDirt)"/>
          <rect x="0" y="0" width="360" height="590" fill="url(#abVignette)"/>
          <path d={`M${svgX(-0.3)},0 L${svgX(0.3)},0 L${svgX(1.6)},590 L${svgX(-1.6)},590 Z`}
            fill="url(#abTunnel)"/>

          {/* Strike zone */}
          <rect x={zL} y={zT} width={zW} height={zH}
            fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.75)" strokeWidth="1.8"/>
          {[c1,c2].map((x,i) => (
            <line key={`c${i}`} x1={x} y1={zT} x2={x} y2={zB}
              stroke="rgba(255,255,255,0.35)" strokeWidth="0.9"/>
          ))}
          {[r1,r2].map((y,i) => (
            <line key={`r${i}`} x1={zL} y1={y} x2={zR} y2={y}
              stroke="rgba(255,255,255,0.35)" strokeWidth="0.9"/>
          ))}

          {/* Home plate */}
          <polygon points={platePts} fill="rgba(255,255,255,0.88)"/>

          {/* All pitches in this at-bat */}
          {pitches.map((p, i) => {
            const c = p.pitchData?.coordinates;
            if (c?.pX == null || c?.pZ == null) return null;
            const cx = svgX(c.pX), cy = svgY(c.pZ);
            const col = resultColor(p.details);
            return (
              <g key={i}>
                <circle cx={cx} cy={cy} r={13} fill={col}
                  stroke="rgba(0,0,0,0.5)" strokeWidth="1.2"/>
                <text x={cx} y={cy+4} textAnchor="middle"
                  fontSize="10" fontWeight="900" fill="#fff"
                  style={{fontFamily:'system-ui,sans-serif'}}>
                  {i + 1}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Pitch-by-pitch list */}
        <div className="ab-modal-pitches">
          {pitches.map((p, i) => {
            const det = p.details || {};
            const pd  = p.pitchData || {};
            const cnt = p.count || {};
            const col = resultColor(det);
            return (
              <div key={i} className="ab-modal-pitch-row">
                <div className="ab-modal-pitch-dot" style={{background: col}}>{i+1}</div>
                <div className="ab-modal-pitch-info">
                  <span className="ab-modal-pitch-result">{det.description || ''}</span>
                  <span className="ab-modal-pitch-detail">
                    {pd.startSpeed && <strong>{pd.startSpeed.toFixed(1)} mph</strong>}
                    {det.type?.description && <span> {det.type.description}</span>}
                  </span>
                </div>
                <span className="ab-modal-count-badge">{cnt.balls ?? 0} - {cnt.strikes ?? 0}</span>
              </div>
            );
          })}
        </div>

        {/* Batted ball data — exit velocity, launch angle, distance */}
        {(() => {
          const hd = pitches.find((p) => p.hitData?.launchSpeed != null)?.hitData;
          if (!hd) return null;
          const traj = (hd.trajectory || '')
            .replace(/_/g, ' ')
            .replace(/\b\w/g, (c) => c.toUpperCase());
          return (
            <div className="ab-hit-data">
              {hd.launchSpeed != null && (
                <div className="ab-hit-stat">
                  <div className="ab-hit-val">{Number(hd.launchSpeed).toFixed(1)}</div>
                  <div className="ab-hit-lbl">EV mph</div>
                </div>
              )}
              {hd.launchAngle != null && (
                <div className="ab-hit-stat">
                  <div className="ab-hit-val">{hd.launchAngle > 0 ? '+' : ''}{Number(hd.launchAngle).toFixed(0)}°</div>
                  <div className="ab-hit-lbl">Angle</div>
                </div>
              )}
              {hd.totalDistance != null && hd.totalDistance > 0 && (
                <div className="ab-hit-stat">
                  <div className="ab-hit-val">{Math.round(hd.totalDistance)}</div>
                  <div className="ab-hit-lbl">Dist ft</div>
                </div>
              )}
              {traj && (
                <div className="ab-hit-stat ab-hit-stat-wide">
                  <div className="ab-hit-val">{traj}</div>
                  <div className="ab-hit-lbl">Type</div>
                </div>
              )}
            </div>
          );
        })()}
      </div>
    </div>
  );
}

/* ─── MLB full game summary (Play-by-Play tab) ───────── */
/* ─── Scoring Summary (for completed games) ──────────── */
function MlbScoringSummary({ mlbGamePk, venueId, teamColor, teamAltColor }) {
  const feed = useMlbLiveFeed(mlbGamePk, true);
  const { scoringAtBats } = feed;
  const [selectedAtBat, setSelectedAtBat] = useState(null);

  if (!mlbGamePk) return <div className="tp-loading">Loading…</div>;
  if (!scoringAtBats.length) return <div className="tp-loading">No scoring plays recorded.</div>;

  // Group by half-inning, newest first
  const groups = [];
  let cur = null;
  const chronological = [...scoringAtBats].reverse();
  for (const ab of chronological) {
    const half   = ab.about?.halfInning || 'top';
    const inning = ab.about?.inning || 1;
    const key    = `${half}-${inning}`;
    if (!cur || cur.key !== key) {
      cur = { key, half, inning, atBats: [] };
      groups.push(cur);
    }
    cur.atBats.push(ab);
  }
  groups.reverse();
  groups.forEach((g) => g.atBats.reverse());

  return (
    <div className="mlb-pbp-wrap">
      {selectedAtBat && (
        <AtBatModal atBat={selectedAtBat} venueId={venueId}
          teamColor={teamColor} teamAltColor={teamAltColor}
          onClose={() => setSelectedAtBat(null)} />
      )}

      {groups.map((group) => {
        const isTop = group.half === 'top';
        return (
          <div key={group.key} className="mlb-pbp-inning">
            <div className="mlb-pbp-inning-header">
              <span className={`mlb-pbp-half ${isTop ? 'mlb-pbp-top' : 'mlb-pbp-bot'}`}>
                {isTop ? '▲' : '▼'} {isTop ? 'TOP' : 'BOT'} {group.inning}
              </span>
            </div>
            {group.atBats.map((ab, i) => {
              const result   = ab.result || {};
              const pitches  = (ab.playEvents || []).filter((e) => e.type === 'pitch');
              const headshot = mlbHeadshot(ab.matchup?.batter?.id);
              const away = result.awayScore ?? null;
              const home = result.homeScore ?? null;
              const scoreStr = away !== null && home !== null ? `${away} - ${home}` : null;
              return (
                <div key={i}
                  className={`mlb-pbp-ab${pitches.length ? ' mlb-pbp-ab-clickable' : ''}`}
                  onClick={pitches.length ? () => setSelectedAtBat(ab) : undefined}>
                  {headshot && (
                    <img src={headshot} alt="" className="mlb-pbp-photo"
                      onError={(e) => { e.target.style.display='none'; }} />
                  )}
                  <div className="mlb-pbp-info">
                    <span className={`ab-event-badge ab-event-${(result.event||'').toLowerCase().replace(/\s+/g,'')}`}>
                      {result.event}
                    </span>
                    <span className="mlb-pbp-desc">
                      {result.description}
                    </span>
                  </div>
                  {scoreStr && <span className="scoring-play-score">{scoreStr}</span>}
                  {pitches.length > 0 && <span className="mlb-pbp-chevron">›</span>}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

/* ─── MLB full game summary (Play-by-Play tab) ───────── */
function MlbGameSummary({ mlbGamePk, venueId, teamColor, teamAltColor }) {
  const feed = useMlbLiveFeed(mlbGamePk, true);
  const { allAtBats } = feed;
  const [selectedAtBat, setSelectedAtBat] = useState(null);

  if (!mlbGamePk) return <div className="tp-loading">Connecting to MLB…</div>;
  if (!allAtBats.length) return <div className="tp-loading">No plays yet.</div>;

  // Group by inning + half, newest half-inning first
  const groups = [];
  let cur = null;
  // allAtBats is newest-first, so we need to reverse for grouping then re-reverse
  const chronological = [...allAtBats].reverse();
  for (const ab of chronological) {
    const half   = ab.about?.halfInning || 'top';
    const inning = ab.about?.inning || 1;
    const key    = `${half}-${inning}`;
    if (!cur || cur.key !== key) {
      cur = { key, half, inning, atBats: [] };
      groups.push(cur);
    }
    cur.atBats.push(ab);
  }
  // Reverse so newest half-inning is on top; within each group newest at-bat on top
  groups.reverse();
  groups.forEach((g) => g.atBats.reverse());

  return (
    <div className="mlb-pbp-wrap">
      {selectedAtBat && (
        <AtBatModal
          atBat={selectedAtBat}
          venueId={venueId}
          teamColor={teamColor}
          teamAltColor={teamAltColor}
          onClose={() => setSelectedAtBat(null)}
        />
      )}

      {groups.map((group) => {
        const isTop = group.half === 'top';
        return (
          <div key={group.key} className="mlb-pbp-inning">
            {/* Half-inning header */}
            <div className="mlb-pbp-inning-header">
              <span className={`mlb-pbp-half ${isTop ? 'mlb-pbp-top' : 'mlb-pbp-bot'}`}>
                {isTop ? '▲' : '▼'} {isTop ? 'TOP' : 'BOT'} {group.inning}
              </span>
            </div>

            {/* At-bats in this half-inning */}
            {group.atBats.map((ab, i) => {
              const result = ab.result || {};
              const pitches = (ab.playEvents || []).filter((e) => e.type === 'pitch');
              const batterId = ab.matchup?.batter?.id;
              const headshot = mlbHeadshot(batterId);
              const hasPitches = pitches.length > 0;
              // Runners on base after this at-bat
              const runnersAfter = (ab.runners || [])
                .filter((r) => r.movement?.end && r.movement.end !== 'Score' && r.movement.end !== null)
                .map((r) => `${r.details?.runner?.fullName?.split(' ').slice(-1)[0]} on ${r.movement.end}`)
                .filter(Boolean);

              return (
                <div key={i}>
                  <div
                    className={`mlb-pbp-ab${hasPitches ? ' mlb-pbp-ab-clickable' : ''}`}
                    onClick={hasPitches ? () => setSelectedAtBat(ab) : undefined}
                  >
                    {headshot && (
                      <img src={headshot} alt="" className="mlb-pbp-photo"
                        onError={(e) => { e.target.style.display='none'; }} />
                    )}
                    <div className="mlb-pbp-info">
                      <span className={`ab-event-badge ab-event-${(result.event||'').toLowerCase().replace(/\s+/g,'')}`}>
                        {result.event}
                      </span>
                      <span className="mlb-pbp-desc">
                        {result.description}
                        {ab.count?.outs != null && (
                          <strong> {ab.count.outs} out{ab.count.outs!==1?'s':''}.</strong>
                        )}
                      </span>
                    </div>
                    {hasPitches && <span className="mlb-pbp-chevron">›</span>}
                  </div>

                  {/* Base runner situation after this play */}
                  {runnersAfter.length > 0 && (
                    <div className="mlb-pbp-runners">
                      <span className="mlb-pbp-runners-text">{runnersAfter.join(', ')}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

/* ─── Clickable At-Bat Entry ─────────────────────────── */
function AtBatEntry({ atBat, isCurrent, onSelect }) {
  const pitches = (atBat.playEvents || []).filter((e) => e.type === 'pitch');
  if (!pitches.length) return null;

  const result = atBat.result || {};
  const batter = atBat.matchup?.batter || {};
  const batterId = batter.id;
  const headshot = mlbHeadshot(batterId);

  const canSelect = !isCurrent && pitches.length > 0 && !!onSelect;

  return (
    <div className="ab-entry">
      {/* At-bat result header — clickable to open At Bat Details modal */}
      {result.description && (
        <div
          className={`ab-result-header${canSelect ? ' ab-result-header-clickable' : ''}`}
          onClick={canSelect ? () => onSelect(atBat) : undefined}
        >
          {headshot && (
            <img src={headshot} alt="" className="ab-headshot"
              onError={(e) => { e.target.style.display = 'none'; }} />
          )}
          <div className="ab-result-body">
            <span className={`ab-event-badge ab-event-${(result.event||'').toLowerCase().replace(/\s+/g,'')}`}>
              {result.event}
            </span>
            <span className="ab-result-desc">
              {result.description}
              {atBat.count?.outs != null && <strong> {atBat.count.outs} out{atBat.count.outs!==1?'s':''}.</strong>}
            </span>
          </div>
          {canSelect && <span className="ab-result-chevron">›</span>}
        </div>
      )}

      {/* Pitch list — newest first */}
      <div className="ab-pitches">
        {[...pitches].reverse().map((p, i) => {
          const det  = p.details || {};
          const pd   = p.pitchData || {};
          const cnt  = p.count || {};
          const col  = resultColor(det);
          const num  = pitches.length - i;
          const desc = det.description || '';
          const type = det.type?.description || '';
          const spd  = pd.startSpeed;
          return (
            <div key={i} className="ab-pitch-row">
              <div className="ab-pitch-dot" style={{ background: col }}>{num}</div>
              <div className="ab-pitch-info">
                <span className="ab-pitch-result">{desc}</span>
                <span className="ab-pitch-detail">
                  {spd && <span className="ab-pitch-speed">{spd.toFixed(1)} mph</span>}
                  {type && <span className="ab-pitch-type">{type}</span>}
                </span>
              </div>
              <div className="ab-pitch-count">{cnt.balls ?? 0} - {cnt.strikes ?? 0}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ─── Full-width immersive pitch view ────────────────────
   SVG coordinate helpers (SX, CX, BY, svgX, svgY, platePts,
   teamGlowColor) are declared above AtBatModal so Rollup's
   module evaluation order is guaranteed safe.
──────────────────────────────────────────────────────── */

function MlbPitchView({ pitches, lastPitch, szTop, szBot, matchup, count, situation, venueId, teamColor, teamAltColor }) {

  // Zone bounds — called strike zone width (±0.83 ft)
  const zL = svgX(-0.83), zR = svgX(0.83);
  const zT = svgY(szTop),   zB = svgY(szBot);
  const zW = zR - zL, zH = zB - zT;

  // 3x3 grid dividers
  const c1 = zL + zW/3, c2 = zL + zW*2/3;
  const r1 = zT + zH/3, r2 = zT + zH*2/3;

  const lastCoords = lastPitch?.pitchData?.coordinates;
  const lastColor  = resultColor(lastPitch?.details);

  return (
    <div className="mlb-pitch-view">

      <div className="mlb-pv-batter">
          <svg viewBox="0 100 360 490" className="mlb-pv-svg" preserveAspectRatio="xMidYMid meet">
            <defs>
              {/* Field background gradient */}
              <linearGradient id="pvBg" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%"  stopColor="#050c0a"/>
                <stop offset="30%" stopColor="#071610"/>
                <stop offset="65%" stopColor="#0a1f0e"/>
                <stop offset="85%" stopColor="#12220a"/>
                <stop offset="100%" stopColor="#1c1506"/>
              </linearGradient>
              {/* Field glow — tinted with home team's primary color */}
              <radialGradient id="pvGrass" cx="50%" cy="35%" r="55%">
                <stop offset="0%"   stopColor={teamGlowColor(teamColor, 0.55)}/>
                <stop offset="60%"  stopColor={teamGlowColor(teamColor, 0.2)}/>
                <stop offset="100%" stopColor="#050c0a" stopOpacity="0"/>
              </radialGradient>
              {/* Secondary color accent near plate (alt color or slightly different tint) */}
              <radialGradient id="pvDirt" cx="50%" cy="100%" r="60%">
                <stop offset="0%"   stopColor={teamGlowColor(teamAltColor || teamColor, 0.35)}/>
                <stop offset="100%" stopColor="#1c1506" stopOpacity="0"/>
              </radialGradient>
              {/* Pitch tunnel glow */}
              <linearGradient id="pvTunnel" x1="0" y1="0" x2="0" y2="1" gradientUnits="userSpaceOnUse">
                <stop offset="0%"   stopColor="#2563eb" stopOpacity="0"/>
                <stop offset="60%"  stopColor="#3b82f6" stopOpacity="0.18"/>
                <stop offset="100%" stopColor="#60a5fa" stopOpacity="0.06"/>
              </linearGradient>
              {/* Last-pitch trail */}
              <linearGradient id="trailGrad" x1="0" y1="0" x2="0" y2="1" gradientUnits="userSpaceOnUse">
                <stop offset="0%"  stopColor={lastColor} stopOpacity="0"/>
                <stop offset="70%" stopColor={lastColor} stopOpacity="0.55"/>
                <stop offset="100%" stopColor={lastColor} stopOpacity="0.2"/>
              </linearGradient>
              {/* Dot glow filter */}
              <filter id="pvGlow" x="-60%" y="-60%" width="220%" height="220%">
                <feGaussianBlur stdDeviation="4" result="b"/>
                <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
              </filter>
            </defs>

            {/* ── Backgrounds ── */}
            {/* Dark base */}
            <rect x="0" y="0" width="360" height="590" fill="url(#pvBg)"/>

            {/* Venue photo — ESPN CDN, stadium day image */}
            {venueId && (
              <image
                href={`https://a.espncdn.com/i/venues/mlb/day/${venueId}.jpg`}
                x="0" y="0" width="360" height="590"
                preserveAspectRatio="xMidYMid slice"
                opacity="0.22"
                onError={(e) => { e.target.style.display = 'none'; }}
              />
            )}

            {/* Atmospheric overlays on top of venue photo */}
            <ellipse cx="180" cy="170" rx="220" ry="140" fill="url(#pvGrass)"/>
            <ellipse cx="180" cy="440" rx="210" ry="90"  fill="url(#pvDirt)"/>
            {/* Dark vignette edges so venue photo blends */}
            <defs>
              <radialGradient id="pvVignette" cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="transparent"/>
                <stop offset="100%" stopColor="rgba(4,9,12,0.7)"/>
              </radialGradient>
            </defs>
            <rect x="0" y="0" width="360" height="590" fill="url(#pvVignette)"/>

            {/* Faint infield arc lines for depth cue */}
            {[55, 90, 130].map((r, i) => (
              <ellipse key={i} cx="180" cy="500" rx={r} ry={r * 0.28}
                fill="none" stroke="rgba(255,255,255,0.025)" strokeWidth="0.8"/>
            ))}

            {/* Pitch tunnel cone */}
            <path d={`M${svgX(-0.3)},0 L${svgX(0.3)},0 L${svgX(1.6)},440 L${svgX(-1.6)},440 Z`}
              fill="url(#pvTunnel)"/>

            {/* ── Last pitch trail ── */}
            {lastCoords?.pX != null && (
              <line
                x1={svgX(lastCoords.pX * 0.25)} y1="0"
                x2={svgX(lastCoords.pX)}         y2={svgY(lastCoords.pZ)}
                stroke="url(#trailGrad)" strokeWidth="14" strokeLinecap="round"/>
            )}

            {/* ── Strike zone (accurate 17in wide) ── */}
            {/* Zone fill */}
            <rect x={zL} y={zT} width={zW} height={zH}
              fill="rgba(255,255,255,0.05)" stroke="rgba(255,255,255,0.75)" strokeWidth="1.8"/>
            {/* 3×3 grid */}
            {[c1,c2].map((x,i)=>(
              <line key={`c${i}`} x1={x} y1={zT} x2={x} y2={zB}
                stroke="rgba(255,255,255,0.35)" strokeWidth="0.9"/>
            ))}
            {[r1,r2].map((y,i)=>(
              <line key={`r${i}`} x1={zL} y1={y} x2={zR} y2={y}
                stroke="rgba(255,255,255,0.35)" strokeWidth="0.9"/>
            ))}

            {/* Zone label */}
            <text x={zL - 4} y={zT - 5} fontSize="9" fill="rgba(255,255,255,0.4)"
              textAnchor="end" fontFamily="monospace">SZ</text>

            {/* ── Home plate ── */}
            <polygon points={platePts} fill="rgba(255,255,255,0.88)"/>

            {/* ── Pitches (oldest first → newest on top) ── */}
            {pitches.map((p, i) => {
              const c = p.pitchData?.coordinates;
              if (c?.pX == null || c?.pZ == null) return null;
              const cx = svgX(c.pX), cy = svgY(c.pZ);
              const col = resultColor(p.details);
              const isLast = i === pitches.length - 1;
              return (
                <g key={i} filter={isLast ? 'url(#pvGlow)' : undefined}>
                  {isLast && (
                    <circle cx={cx} cy={cy} r={18}
                      fill="none" stroke={col} strokeWidth="1.5" opacity="0.35"/>
                  )}
                  <circle cx={cx} cy={cy} r={13} fill={col}
                    stroke="rgba(0,0,0,0.5)" strokeWidth="1.2"/>
                  <text x={cx} y={cy+4} textAnchor="middle"
                    fontSize="9" fontWeight="900" fill="#fff"
                    style={{fontFamily:'system-ui,sans-serif'}}>
                    {i + 1}
                  </text>
                </g>
              );
            })}
          </svg>

          {/* ── Last pitch info bar ── */}
          {lastPitch && (() => {
            const code  = lastPitch.details?.type?.code || '';
            const desc  = lastPitch.details?.type?.description || '';
            const speed = lastPitch.pitchData?.startSpeed;
            const result = lastPitch.details?.description || '';
            const col   = resultColor(lastPitch.details);
            return (
              <div className="mlb-pv-infobar">
                <div className="mlb-pv-dot-num" style={{background:col}}>
                  {pitches.length}
                </div>
                <div className="mlb-pv-infobar-text">
                  <div className="mlb-pv-result">{result}</div>
                  <div className="mlb-pv-pitch-line">
                    {speed && <span className="mlb-pv-speed">{speed.toFixed(1)} mph</span>}
                    <span className="mlb-pv-type">{pitchLabel(code, desc)}</span>
                  </div>
                </div>
                <div className="mlb-pv-count">
                  <span style={{color:'#4ade80'}}>{count.balls??0}</span>
                  <span className="mlb-pv-count-sep">-</span>
                  <span style={{color:'#f87171'}}>{count.strikes??0}</span>
                  <span className="mlb-pv-count-sep"> · </span>
                  <span style={{color:'#fb923c'}}>{count.outs??0}</span>
                  <span className="mlb-pv-count-label"> out{(count.outs??0)!==1?'s':''}</span>
                </div>
              </div>
            );
          })()}

          {/* Pitch result legend */}
          <div className="mlb-pv-legend">
            {[['#22c55e','Ball'],['#ef4444','Strike'],['#9333ea','In Play'],['#f59e0b','Foul']].map(([c,l])=>(
              <div key={l} className="mlb-pv-legend-item">
                <span className="mlb-pv-legend-dot" style={{background:c}}/>
                <span>{l}</span>
              </div>
            ))}
          </div>
        </div>

    </div>
  );
}

/* ─── MLB Stats API helpers (lineups) ───────────────────────────── */
const STATSAPI = 'https://statsapi.mlb.com/api/v1';

async function mlbFetch(url, signal) {
  const res = await fetch(url, signal ? { signal } : undefined);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function getMlbGameForDate(dateStr, awayName, homeName) {
  const norm = (s) => (s || '').toLowerCase();

  const isMatch = (g) => {
    const a = norm(g.teams?.away?.team?.name);
    const h = norm(g.teams?.home?.team?.name);
    return (a === norm(awayName) && h === norm(homeName)) ||
      (norm(awayName).includes(a.split(' ').pop()) && norm(homeName).includes(h.split(' ').pop()));
  };

  const tryDate = async (d) => {
    const data = await mlbFetch(`${STATSAPI}/schedule?sportId=1&date=${d}&hydrate=lineups,teams,probablePitcher`);
    return data.dates?.[0]?.games || [];
  };

  // Fetch both the ESPN UTC date AND the day before — late West Coast games cross midnight UTC
  const prevDay = new Date(dateStr + 'T12:00:00Z');
  prevDay.setDate(prevDay.getDate() - 1);
  const prevStr = prevDay.toISOString().slice(0, 10);

  const [gamesOnDate, gamesOnPrev] = await Promise.all([tryDate(dateStr), tryDate(prevStr)]);
  const allMatching = [...gamesOnDate, ...gamesOnPrev].filter(isMatch);

  if (!allMatching.length) return null;

  // Primary: Live game wins outright (it's the one currently in progress).
  // For all other states (Preview/Scheduled or Final), pick the game whose
  // gameDate is closest to the ESPN game date — this correctly handles:
  //   • Yesterday's Final vs today's Preview  → today wins (closer to ESPN date)
  //   • Tonight's game vs tomorrow's Scheduled → tonight wins (closer to ESPN date)
  //   • Post-game Final vs next-day Scheduled  → Final wins (closer to ESPN date)
  const isLive = (g) => g.status?.abstractGameState === 'Live';
  const refTime = new Date(dateStr + 'T18:00:00Z').getTime(); // 6 PM UTC reference
  allMatching.sort((a, b) => {
    if (isLive(b) !== isLive(a)) return isLive(b) ? 1 : -1;
    const distA = Math.abs(new Date(a.gameDate || 0).getTime() - refTime);
    const distB = Math.abs(new Date(b.gameDate || 0).getTime() - refTime);
    return distA - distB;
  });
  return allMatching[0];
}

async function getProjectedLineup(teamId, signal) {
  const teamNum = Number(teamId);
  const end   = new Date(); end.setDate(end.getDate() - 1);
  const start = new Date(); start.setDate(start.getDate() - 21);
  const fmt   = (d) => d.toISOString().slice(0, 10);

  const schedule = await mlbFetch(
    `${STATSAPI}/schedule?sportId=1&teamId=${teamId}&startDate=${fmt(start)}&endDate=${fmt(end)}&gameType=R`,
    signal
  );

  for (const dateObj of [...(schedule.dates || [])].reverse()) {
    for (const game of [...(dateObj.games || [])].reverse()) {
      if (game.status?.abstractGameState !== 'Final') continue;
      const homeId = Number(game.teams?.home?.team?.id);
      const awayId = Number(game.teams?.away?.team?.id);
      if (homeId !== teamNum && awayId !== teamNum) continue;
      try {
        const bs = await mlbFetch(`${STATSAPI}/game/${game.gamePk}/boxscore`, signal);
        const homeTeam = bs.teams?.home;
        const awayTeam = bs.teams?.away;
        const teamBs   = Number(homeTeam?.team?.id) === teamNum ? homeTeam : awayTeam;
        if (!teamBs || Number(teamBs.team?.id) !== teamNum) continue;
        const battingOrder = teamBs.battingOrder || [];
        const playerMap    = teamBs.players || {};
        if (battingOrder.length === 0) continue;
        const players = battingOrder.map((id) => {
          const entry = playerMap[`ID${id}`];
          return entry ? {
            id:              entry.person?.id,
            fullName:        entry.person?.fullName || '',
            useName:         entry.person?.useName  || '',
            primaryPosition: entry.position || {},
            batSide:         entry.person?.batSide  || {},
          } : null;
        }).filter(Boolean);
        if (players.length > 0) return { players, confirmed: false, fromDate: dateObj.date };
      } catch (e) {
        if (e.name === 'AbortError') throw e;
      }
    }
  }
  return { players: [], confirmed: false, fromDate: null };
}

/* ─── helpers ──────────────────────────────────────── */
function teamLogo(team) { return team?.logo || team?.logos?.[0]?.href || null; }

function darkUrl(url) {
  if (!url) return url;
  return url.replace(/(\/i\/teamlogos\/[^/]+\/)(\d+)(\/)/, '$1$2-dark$3');
}
function LogoImg({ team, url, className, style }) {
  const dark = team ? getTeamLogo(team) : darkUrl(url);
  const orig = team ? getTeamLogoFallback(team) : url;
  if (!dark && !orig) return null;
  return (
    <img src={dark || orig} onError={(e) => { if (orig && e.target.src !== orig) { e.target.onerror = null; e.target.src = orig; } }}
      alt="" className={className} style={style} />
  );
}

function TeamLink({ sport, team, className, children }) {
  if (!sport || !team?.id) return <span className={className}>{children}</span>;
  return (
    <Link to={`/team/${sport}/${team.id}`} className={`game-team-link${className ? ` ${className}` : ''}`}>
      {children}
    </Link>
  );
}
function getScore(c) {
  const s = c?.score;
  if (s == null) return null;
  return typeof s === 'object' ? s.displayValue : String(s);
}
function buildRosterMap(rosters = []) {
  const map = {};
  rosters.forEach((r) => (r.roster || []).forEach((e) => { const a = e.athlete||{}; if (a.id) map[String(a.id)] = {...a,jersey:e.jersey}; }));
  return map;
}

/* ─── Base Diamond ──────────────────────────────────── */
function BaseDiamond({ onFirst, onSecond, onThird, size = 44 }) {
  return (
    <svg viewBox="0 0 44 44" style={{ width: size, height: size, flexShrink: 0 }}>
      <rect x="16" y="2"  width="12" height="12" rx="1.5" className={`tr-base ${onSecond ? 'tr-base-on' : ''}`} transform="rotate(45 22 8)" />
      <rect x="2"  y="16" width="12" height="12" rx="1.5" className={`tr-base ${onThird  ? 'tr-base-on' : ''}`} transform="rotate(45 8 22)" />
      <rect x="30" y="16" width="12" height="12" rx="1.5" className={`tr-base ${onFirst  ? 'tr-base-on' : ''}`} transform="rotate(45 36 22)" />
      <rect x="16" y="30" width="12" height="12" rx="1.5" className="tr-base" transform="rotate(45 22 36)" />
    </svg>
  );
}

/* ─── GAME LEADERS ─────────────────────────────────── */
/** Search ESPN by name and navigate to player profile (handles MLB ID → ESPN ID mismatch) */
async function goToPlayerByName(fullName, sport, navigate) {
  try {
    const r = await fetch(`https://site.api.espn.com/apis/search/v2?query=${encodeURIComponent(fullName)}&limit=5`);
    const d = await r.json();
    const pr = (d.results || []).find(res => res.type === 'player');
    const hit = pr?.contents?.[0];
    if (!hit) return;
    const m = hit.uid?.match(/a:(\d+)/);
    const espnId = m ? m[1] : null;
    if (espnId) navigate(`/player/${sport}/${espnId}`);
  } catch {}
}

const BATTING_CATS  = ['Batting Average', 'Home Runs', 'Runs Batted In'];
const PITCHING_CATS = ['Earned Run Average', 'Wins', 'Strikeouts'];

// Additional stats to show per leader category
const LEADER_EXTRA = {
  'Batting Average':   ['OBP', 'SLG'],
  'Home Runs':         ['AVG', 'RBI'],
  'Runs Batted In':    ['HR', 'AVG'],
  'Earned Run Average':['WHIP'],
  'Wins':              ['ERA'],
  'Strikeouts':        ['ERA'],
};
const CAT_LABEL = {
  'Batting Average': 'AVG', 'Home Runs': 'HR', 'Runs Batted In': 'RBI',
  'Earned Run Average': 'ERA', 'Wins': 'W', 'Strikeouts': 'K',
};

function GameLeaders({ leaders, away, home }) {
  const [tab, setTab] = useState('batting');
  if (!leaders?.length) return null;

  // Build map: teamId → categories
  const byTeam = {};
  leaders.forEach((tl) => { byTeam[tl.team?.id] = tl.leaders || []; });

  const awayLeaders = byTeam[away?.team?.id] || [];
  const homeLeaders = byTeam[home?.team?.id] || [];

  const cats = tab === 'batting' ? BATTING_CATS : PITCHING_CATS;

  const getLeader = (teamLeaders, catName) => {
    const cat = teamLeaders.find((c) => c.displayName === catName);
    return cat?.leaders?.[0] || null;
  };

  const navigate = useNavigate();

  return (
    <div className="preview-card">
      <div className="preview-leaders-tabs">
        <button
          className={`preview-leaders-tab ${tab === 'batting' ? 'preview-leaders-tab-active' : ''}`}
          onClick={() => setTab('batting')}
        >
          Batting Leaders
        </button>
        <button
          className={`preview-leaders-tab ${tab === 'pitching' ? 'preview-leaders-tab-active' : ''}`}
          onClick={() => setTab('pitching')}
        >
          Pitching Leaders
        </button>
      </div>


      {cats.map((catName) => {
        const awayL = getLeader(awayLeaders, catName);
        const homeL = getLeader(homeLeaders, catName);
        const extras = LEADER_EXTRA[catName] || [];
        const catLabel = CAT_LABEL[catName] || catName;

        const getStats = (leader) => {
          if (!leader) return {};
          const map = {};
          (leader.statistics || []).forEach((s) => { map[s.abbreviation] = s.displayValue; });
          return map;
        };

        return (
          <div key={catName} className="preview-leaders-cat">
            <div className="preview-leaders-cat-label">{catName}</div>
            <div className="preview-leaders-matchup">
              {/* Away leader — left side: text right-aligned, avatar on right (center) */}
              <div
                className={`preview-leaders-player${awayL?.athlete?.id ? ' preview-leaders-player-link' : ''}`}
                onClick={() => awayL?.athlete?.id && navigate(`/player/mlb/${awayL.athlete.id}`)}
              >
                <div className="preview-leaders-stat-col preview-leaders-stat-col-left">
                  <span className="preview-leaders-name">{awayL?.athlete?.shortName || awayL?.athlete?.displayName || '—'}</span>
                  <div className="preview-leaders-stats">
                    <span className="preview-leaders-val">{awayL?.displayValue ?? '—'}</span>
                    <span className="preview-leaders-val-label">{catLabel}</span>
                    {extras.map((k) => {
                      const v = getStats(awayL)[k];
                      return v ? <span key={k} className="preview-leaders-extra">{v} {k}</span> : null;
                    })}
                  </div>
                </div>
                {awayL?.athlete?.headshot?.href
                  ? <img src={awayL.athlete.headshot.href} alt="" className="preview-leaders-avatar" />
                  : <div className="preview-leaders-avatar preview-leaders-avatar-empty" />
                }
              </div>

              {/* Home leader — right side */}
              <div
                className={`preview-leaders-player preview-leaders-player-right${homeL?.athlete?.id ? ' preview-leaders-player-link' : ''}`}
                onClick={() => homeL?.athlete?.id && navigate(`/player/mlb/${homeL.athlete.id}`)}
              >
                {homeL?.athlete?.headshot?.href
                  ? <img src={homeL.athlete.headshot.href} alt="" className="preview-leaders-avatar" />
                  : <div className="preview-leaders-avatar preview-leaders-avatar-empty" />
                }
                <div className="preview-leaders-stat-col preview-leaders-stat-col-right">
                  <span className="preview-leaders-name">{homeL?.athlete?.shortName || homeL?.athlete?.displayName || '—'}</span>
                  <div className="preview-leaders-stats preview-leaders-stats-right">
                    <span className="preview-leaders-val">{homeL?.displayValue ?? '—'}</span>
                    <span className="preview-leaders-val-label">{catLabel}</span>
                    {extras.map((k) => {
                      const v = getStats(homeL)[k];
                      return v ? <span key={k} className="preview-leaders-extra">{v} {k}</span> : null;
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ─── H2H hook: career batter vs pitcher totals (matches ShribeIQ BvP tab) ─── */
function useH2HStats(batterIds, pitcherMlbId) {
  const [h2h, setH2h] = useState({});

  useEffect(() => {
    if (!pitcherMlbId || !batterIds?.length) { setH2h({}); return; }
    let cancelled = false;

    Promise.allSettled(
      batterIds.map(id =>
        fetch(`https://statsapi.mlb.com/api/v1/people/${id}/stats?stats=vsPlayerTotal&opposingPlayerId=${pitcherMlbId}&group=hitting&sportId=1`)
          .then(r => r.json())
          .then(d => {
            const splits = d.stats?.find(s => s.type?.displayName === 'vsPlayerTotal')?.splits || [];
            return { id, stat: splits[0]?.stat ?? null };
          })
          .catch(() => ({ id, stat: null }))
      )
    ).then(results => {
      if (cancelled) return;
      const map = {};
      results.forEach(r => { if (r.status === 'fulfilled') map[r.value.id] = r.value.stat; });
      setH2h(map);
    });

    return () => { cancelled = true; };
  }, [pitcherMlbId, batterIds?.join(',')]);

  return h2h;
}

/* ─── BATTING LINEUPS ────────────────────────────────── */
function BattingLineups({ lineups, lineupLoading, away, home, pitcherMlbIds }) {
  const navigate = useNavigate();

  // Batter MLB IDs for each side
  const awayBatterIds = lineups.away?.players?.map(p => p.id).filter(Boolean) || [];
  const homeBatterIds = lineups.home?.players?.map(p => p.id).filter(Boolean) || [];

  // H2H: away batters vs home pitcher, home batters vs away pitcher
  const awayH2H = useH2HStats(awayBatterIds, pitcherMlbIds?.home);
  const homeH2H = useH2HStats(homeBatterIds, pitcherMlbIds?.away);

  // Pitcher names for the header label
  const awayOppName = displayLastName(pitcherMlbIds?.homeName);  // pitcher away batters face
  const homeOppName = displayLastName(pitcherMlbIds?.awayName);  // pitcher home batters face

  const formatH2H = (stat) => {
    if (!stat || !stat.atBats) return 'No past matchups';
    const parts = [`${stat.hits}-${stat.atBats}`];
    if (stat.homeRuns > 0) parts.push(`${stat.homeRuns} HR`);
    if (stat.rbi > 0) parts.push(`${stat.rbi} RBI`);
    return parts.join(' · ');
  };

  const awayLu = lineups.away;
  const homeLu = lineups.home;
  const maxLen = Math.max(awayLu?.players?.length || 0, homeLu?.players?.length || 0);

  // Icon-only badges: ✓ for confirmed, P for probable
  const badge = (lu, loading) => (loading || lu === null) ? null
    : lu?.confirmed
      ? <span className="preview-lineup-badge preview-lineup-badge-confirmed">✓</span>
      : lu?.fromDate
        ? <span className="preview-lineup-badge preview-lineup-badge-projected">P</span>
        : null;

  return (
    <div className="preview-card">
      {/* BvP header */}
      <div className="preview-leaders-cat-label" style={{marginBottom:4}}>BvP Matchups</div>
      <div className="preview-leaders-matchup" style={{marginBottom:4}}>
        {/* Away side */}
        <div className="preview-leaders-player">
          <div className="preview-leaders-stat-col preview-leaders-stat-col-left" style={{gap:3}}>
            <div style={{display:'flex',alignItems:'center',gap:4,justifyContent:'flex-end'}}>
              {badge(awayLu, lineupLoading.away)}
              <span className="preview-leaders-name" style={{whiteSpace:'normal',textAlign:'right'}}>
                {away?.team?.abbreviation}{awayOppName ? ` vs ${awayOppName}` : ''}
              </span>
            </div>
          </div>
          <LogoImg team={away?.team} className="preview-leaders-avatar" style={{borderRadius:0,background:'transparent'}} />
        </div>
        {/* Home side */}
        <div className="preview-leaders-player preview-leaders-player-right">
          <LogoImg team={home?.team} className="preview-leaders-avatar" style={{borderRadius:0,background:'transparent'}} />
          <div className="preview-leaders-stat-col preview-leaders-stat-col-right" style={{gap:3}}>
            <div style={{display:'flex',alignItems:'center',gap:4,justifyContent:'flex-start'}}>
              <span className="preview-leaders-name" style={{whiteSpace:'normal',textAlign:'left'}}>
                {home?.team?.abbreviation}{homeOppName ? ` vs ${homeOppName}` : ''}
              </span>
              {badge(homeLu, lineupLoading.home)}
            </div>
          </div>
        </div>
      </div>

      {/* Per-row: away batter ↔ home batter, headshots centered */}
      {Array.from({length: maxLen}).map((_, i) => {
        const ap = awayLu?.players?.[i];
        const hp = homeLu?.players?.[i];
        const aName = ap ? (ap.useName && ap.lastName ? `${ap.useName} ${ap.lastName}` : ap.fullName || '') : '';
        const hName = hp ? (hp.useName && hp.lastName ? `${hp.useName} ${hp.lastName}` : hp.fullName || '') : '';
        const aPos = ap?.primaryPosition?.abbreviation || ap?.primaryPosition?.name?.charAt(0) || '';
        const hPos = hp?.primaryPosition?.abbreviation || hp?.primaryPosition?.name?.charAt(0) || '';
        const aH2H = ap ? awayH2H[ap.id] : null;
        const hH2H = hp ? homeH2H[hp.id] : null;
        const aPhoto = ap?.id ? mlbHeadshot(ap.id) : null;
        const hPhoto = hp?.id ? mlbHeadshot(hp.id) : null;

        return (
          <div key={i} className="preview-leaders-cat" style={{paddingTop:6,gap:4}}>
            <div className="preview-leaders-matchup">
              {/* Away batter */}
              <div className={`preview-leaders-player${aName ? ' preview-leaders-player-link' : ''}`}
                onClick={() => aName && goToPlayerByName(aName, 'mlb', navigate)}>
                <div className="preview-leaders-stat-col preview-leaders-stat-col-left">
                  <span className="preview-leaders-name">{i+1}. {aName || '—'} <span className="preview-lineup-pos">{aPos}</span></span>
                  {ap?.id && <span className={`preview-lineup-h2h${aH2H?.atBats ? '' : ' preview-lineup-h2h-none'}`}>{formatH2H(aH2H)}</span>}
                </div>
                {aPhoto
                  ? <img src={aPhoto} alt="" className="preview-leaders-avatar" onError={e=>e.target.style.display='none'} />
                  : <div className="preview-leaders-avatar preview-leaders-avatar-empty" />}
              </div>
              {/* Home batter */}
              <div className={`preview-leaders-player preview-leaders-player-right${hName ? ' preview-leaders-player-link' : ''}`}
                onClick={() => hName && goToPlayerByName(hName, 'mlb', navigate)}>
                {hPhoto
                  ? <img src={hPhoto} alt="" className="preview-leaders-avatar" onError={e=>e.target.style.display='none'} />
                  : <div className="preview-leaders-avatar preview-leaders-avatar-empty" />}
                <div className="preview-leaders-stat-col preview-leaders-stat-col-right">
                  <span className="preview-leaders-name">{i+1}. {hName || '—'} <span className="preview-lineup-pos">{hPos}</span></span>
                  {hp?.id && <span className={`preview-lineup-h2h${hH2H?.atBats ? '' : ' preview-lineup-h2h-none'}`}>{formatH2H(hH2H)}</span>}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ─── PREVIEW TAB ──────────────────────────────────── */
const WEATHER_ICONS = { '1':'☀️','2':'⛅','3':'🌥','4':'☁️','5':'🌧','6':'🌦','7':'🌩','8':'❄️','11':'🌫','12':'🌧','13':'🌨','14':'⛈','15':'⛈','16':'❄️','17':'⛈','18':'🌧','19':'🌨','20':'🌨','21':'🌨','22':'❄️','23':'🌬','25':'🌧','26':'🌧','29':'🌧','30':'🌡️','31':'🧊','32':'☀️','33':'🌙','34':'⛅','35':'⛅','36':'🌥','37':'🌧','38':'⛈','39':'🌧','40':'🌧','41':'❄️','42':'❄️','43':'❄️','44':'⛅' };

/* ─── Non-MLB preview sections ───────────────────────── */
function SportPreviewSections({ data, away, home, sport }) {
  const gameInfo = data?.gameInfo || {};
  const venue = gameInfo.venue;
  const wx = gameInfo.weather;
  const injuries = data?.injuries || [];
  const lastFive = data?.lastFiveGames || [];
  const pickcenter = data?.pickcenter?.[0];
  const article = data?.article;
  const newsArticles = data?.news?.articles || [];
  const leaders = data?.leaders || [];

  const statusBadgeColor = (s) => {
    const abbr = (s?.abbreviation || '').toUpperCase();
    if (abbr === 'OUT') return '#ef4444';
    if (abbr === 'IR') return '#991b1b';
    if (abbr === 'Q') return '#f59e0b';
    if (abbr === 'D') return '#f97316';
    return 'var(--text2)';
  };

  return (
    <>
      {/* Venue & Weather */}
      {(venue?.fullName || wx?.temperature) && (
        <div className="preview-card">
          <div className="preview-leaders-cat-label">Game Info</div>
          <div className="nfl-preview-info-grid">
            {venue?.fullName && (
              <div className="nfl-preview-info-item">
                <span className="nfl-preview-info-icon">🏟</span>
                <span className="nfl-preview-info-text">{venue.fullName}</span>
              </div>
            )}
            {wx?.temperature && (
              <div className="nfl-preview-info-item">
                <span className="nfl-preview-info-icon">{WEATHER_ICONS[wx.conditionId] || '🌤'}</span>
                <span className="nfl-preview-info-text">
                  {wx.temperature}°F
                  {wx.displayValue ? ` · ${wx.displayValue}` : ''}
                  {wx.gust ? ` · ${wx.gust} mph wind` : ''}
                </span>
              </div>
            )}
            {venue?.indoor && (
              <div className="nfl-preview-info-item">
                <span className="nfl-preview-info-icon">🏠</span>
                <span className="nfl-preview-info-text">Indoor / Dome</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Betting odds */}
      {pickcenter && (pickcenter.spread || pickcenter.overUnder) && (
        <div className="preview-card">
          <div className="preview-leaders-cat-label">Betting Lines</div>
          <div className="nfl-odds-grid">
            {pickcenter.spread != null && (
              <div className="nfl-odds-cell">
                <div className="nfl-odds-val">{pickcenter.homeTeamOdds?.favorite ? home?.team?.abbreviation : away?.team?.abbreviation} {pickcenter.spread > 0 ? `+${pickcenter.spread}` : pickcenter.spread}</div>
                <div className="nfl-odds-lbl">Spread</div>
              </div>
            )}
            {pickcenter.overUnder != null && (
              <div className="nfl-odds-cell">
                <div className="nfl-odds-val">O/U {pickcenter.overUnder}</div>
                <div className="nfl-odds-lbl">Total</div>
              </div>
            )}
            {pickcenter.awayTeamOdds?.moneyLine != null && (
              <div className="nfl-odds-cell">
                <div className="nfl-odds-val">{away?.team?.abbreviation} {pickcenter.awayTeamOdds.moneyLine > 0 ? `+${pickcenter.awayTeamOdds.moneyLine}` : pickcenter.awayTeamOdds.moneyLine}</div>
                <div className="nfl-odds-lbl">ML Away</div>
              </div>
            )}
            {pickcenter.homeTeamOdds?.moneyLine != null && (
              <div className="nfl-odds-cell">
                <div className="nfl-odds-val">{home?.team?.abbreviation} {pickcenter.homeTeamOdds.moneyLine > 0 ? `+${pickcenter.homeTeamOdds.moneyLine}` : pickcenter.homeTeamOdds.moneyLine}</div>
                <div className="nfl-odds-lbl">ML Home</div>
              </div>
            )}
          </div>
          {pickcenter.provider?.name && <div style={{fontSize:10,color:'var(--text2)',textAlign:'right',paddingTop:4}}>via {pickcenter.provider.name}</div>}
        </div>
      )}

      {/* Season leaders */}
      {leaders.filter(l => l.displayName && l.leaders?.length).length > 0 && (
        <GameLeaders leaders={leaders} away={away} home={home} />
      )}

      {/* Last 5 games */}
      {lastFive.length > 0 && (
        <div className="preview-card">
          <div className="preview-leaders-cat-label">Recent Form</div>
          <div className="nfl-last5-wrap">
            {lastFive.map((teamObj, ti) => {
              const abbr = teamObj.team?.abbreviation || (ti === 0 ? away?.team?.abbreviation : home?.team?.abbreviation);
              const events = teamObj.events || [];
              const recent = events.slice(0, 5);
              return (
                <div key={ti} className="nfl-last5-row">
                  <TeamLink sport={sport} team={teamObj.team} className="nfl-last5-abbr">{abbr}</TeamLink>
                  <div className="nfl-last5-games">
                    {recent.map((ev, ei) => (
                      <span key={ei} className={`nfl-last5-result nfl-last5-${(ev.gameResult||'').toLowerCase()}`}>
                        {ev.gameResult || '?'}
                      </span>
                    ))}
                  </div>
                  <span className="nfl-last5-record">{teamObj.team?.recordSummary || ''}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Injury report */}
      {injuries.some(t => t.injuries?.length > 0) && (
        <div className="preview-card">
          <div className="preview-leaders-cat-label">Injury Report</div>
          {injuries.map((teamObj, ti) => {
            const teamAbbr = teamObj.team?.abbreviation;
            const injList = (teamObj.injuries || []).filter(p => p.status?.abbreviation !== 'FULL');
            if (!injList.length) return null;
            return (
              <div key={ti} style={{marginBottom: ti === 0 && injuries.length > 1 ? 10 : 0}}>
                <TeamLink sport={sport} team={teamObj.team} className="nfl-inj-team-header">{teamAbbr}</TeamLink>
                {injList.slice(0, 8).map((inj, ii) => {
                  const ath = inj.athlete || {};
                  const pos = ath.position?.abbreviation || '';
                  const status = inj.status?.abbreviation || inj.type?.abbreviation || '?';
                  return (
                    <div key={ii} className="nfl-inj-row">
                      {ath.headshot?.href && (
                        <img src={ath.headshot.href} alt="" className="nfl-inj-headshot" onError={e=>e.target.style.display='none'} />
                      )}
                      <span className="nfl-inj-name">{ath.shortName || ath.displayName || '—'}</span>
                      {pos && <span className="nfl-inj-pos">{pos}</span>}
                      <span className="nfl-inj-status" style={{color: statusBadgeColor(inj.status)}}>{status}</span>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}

      {/* Preview article */}
      {article?.headline && (
        <div className="preview-card">
          <div className="preview-leaders-cat-label">Game Preview</div>
          <div className="nfl-article-headline">{article.headline}</div>
          {article.description && <div className="nfl-article-desc">{article.description}</div>}
        </div>
      )}

      {/* Related news */}
      {newsArticles.length > 0 && (
        <div className="preview-card">
          <div className="preview-leaders-cat-label">News</div>
          {newsArticles.slice(0, 4).map((n, i) => (
            <div key={i} className="nfl-news-item">
              {n.images?.[0]?.url && <img src={n.images[0].url} alt="" className="nfl-news-thumb" onError={e=>e.target.style.display='none'} />}
              <div className="nfl-news-text">
                <div className="nfl-news-headline">{n.headline}</div>
                {n.description && <div className="nfl-news-desc">{n.description?.slice(0, 120)}{n.description?.length > 120 ? '…' : ''}</div>}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function PreviewTab({ data, competitors, status, sport, lineups, lineupLoading, pitcherMlbIds }) {
  const gameInfo = data?.gameInfo || {};
  const venue = gameInfo.venue?.fullName;
  const wx = gameInfo.weather;
  const predictor = data?.predictor;
  const lastFiveGames = data?.lastFiveGames || [];
  const leaders = data?.leaders || [];

  const away = competitors?.find((c) => c.homeAway === 'away') || competitors?.[0];
  const home = competitors?.find((c) => c.homeAway === 'home') || competitors?.[1];

  const awayPct = parseFloat(predictor?.awayTeam?.gameProjection) || 0;
  const homePct = parseFloat(predictor?.homeTeam?.gameProjection) || 0;

  return (
    <div className="preview-wrap">

      {/* MLB: Starting pitchers */}
      {sport === 'mlb' && (
        <div className="preview-card">
          <div className="preview-leaders-cat-label">Pitcher Matchup</div>

          {/* Pitcher content: IDENTICAL to batting leaders — [stat-col][avatar] / [avatar][stat-col] */}
          <div className="preview-leaders-matchup">
            {[away, home].filter(Boolean).map((c, idx) => {
              const isHome = idx === 1;
              const probable = c.probables?.[0];
              const ath = probable?.athlete;
              const statsArr = Array.isArray(probable?.statistics) ? probable.statistics : [];
              const statCats = probable?.statistics?.splits?.categories || [];
              const statMap = {};
              statsArr.forEach(s => { statMap[s.abbreviation] = s.displayValue; });
              statCats.forEach(s => { statMap[s.abbreviation] = s.displayValue; });
              const wl  = statMap['W'] && statMap['L'] ? `${statMap['W']}-${statMap['L']}` : null;
              const era = statMap['ERA'] || null;
              const ip  = statMap['IP'] || (statMap['FI'] !== undefined ? `${statMap['FI']}.${statMap['PI']||0}` : null);
              const so  = statMap['SO'] || statMap['K'] || null;
              const statGrid = [wl&&{v:wl,l:'W-L'},era&&{v:era,l:'ERA'},ip&&{v:ip,l:'IP'},so&&{v:so,l:'SO'}].filter(Boolean);
              const name = ath?.shortName || ath?.fullName || 'TBD';
              const hand = ath?.throws?.abbreviation;
              const avatar = ath?.headshot?.href
                ? <img src={ath.headshot.href} alt="" className="preview-leaders-avatar" onError={e=>e.target.style.display='none'} />
                : <div className="preview-leaders-avatar preview-leaders-avatar-empty" />;

              return (
                <div key={c.team?.id} className={`preview-leaders-player${isHome ? ' preview-leaders-player-right' : ''}`}>
                  {isHome && avatar}
                  <div className={`preview-leaders-stat-col preview-leaders-stat-col-${isHome ? 'right' : 'left'}`}>
                    <span className="preview-leaders-name">{name}{hand ? <span className="preview-pitcher-sub" style={{marginLeft:3}}>{hand}HP</span> : null}</span>
                    {statGrid.length > 0 && (
                      <div className={`preview-leaders-stats${isHome ? ' preview-leaders-stats-right' : ''}`}>
                        {statGrid.map(s => (
                          <span key={s.l} style={{display:'flex',flexDirection:'column',alignItems:'center',padding:'0 4px'}}>
                            <span className="mlbc-pstat-val">{s.v}</span>
                            <span className="mlbc-pstat-lbl">{s.l}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  {!isHome && avatar}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* MLB: Season leaders */}
      {sport === 'mlb' && leaders.length > 0 && (
        <GameLeaders leaders={leaders} away={away} home={home} />
      )}

      {/* Matchup predictor — own section between leaders and lineups */}
      {predictor?.homeTeam && (
        <div className="preview-card">
          <div className="preview-leaders-cat-label">Matchup Predictor</div>
          {/* [abbr][%][logo][donut][logo][abbr][%] */}
          <div className="preview-prob-circle-wrap">
            <TeamLink sport={sport} team={away?.team} className="preview-prob-abbr">{away?.team?.abbreviation}</TeamLink>
            <span className="preview-prob-pct">{awayPct}%</span>
            <TeamLink sport={sport} team={away?.team}><LogoImg team={away?.team} className="preview-team-logo" /></TeamLink>
            <svg width="52" height="52" viewBox="0 0 52 52" className="preview-prob-donut">
              <circle cx="26" cy="26" r="20" fill="none" stroke="var(--bg3)" strokeWidth="7" />
              <circle cx="26" cy="26" r="20" fill="none" stroke="var(--accent)" strokeWidth="7"
                strokeDasharray={`${awayPct * 1.257} 125.7`}
                strokeDashoffset="31.4" strokeLinecap="butt" transform="rotate(-90 26 26)" />
              <circle cx="26" cy="26" r="20" fill="none" stroke="#60a5fa" strokeWidth="7"
                strokeDasharray={`${homePct * 1.257} 125.7`}
                strokeDashoffset={`${-(awayPct * 1.257) + 31.4}`}
                strokeLinecap="butt" transform="rotate(-90 26 26)" />
            </svg>
            <TeamLink sport={sport} team={home?.team}><LogoImg team={home?.team} className="preview-team-logo" /></TeamLink>
            <span className="preview-prob-pct">{homePct}%</span>
            <TeamLink sport={sport} team={home?.team} className="preview-prob-abbr">{home?.team?.abbreviation}</TeamLink>
          </div>
        </div>
      )}

      {/* MLB: Batting lineups */}
      {sport === 'mlb' && (
        <BattingLineups lineups={lineups} lineupLoading={lineupLoading} away={away} home={home} pitcherMlbIds={pitcherMlbIds} />
      )}

      {/* NFL / NBA / NHL: full preview sections */}
      {sport !== 'mlb' && (
        <SportPreviewSections data={data} away={away} home={home} sport={sport} />
      )}

    </div>
  );
}

/* ─── GAMECAST TAB ──────────────────────────────────── */
/* ─── Clean single-line play row for Gamecast ────────── */
function GcPlayRow({ atBat, isCurrent, onSelect }) {
  const pitches = (atBat.playEvents || []).filter((e) => e.type === 'pitch');
  const result  = atBat.result || {};
  const batterId = atBat.matchup?.batter?.id;
  const headshot = mlbHeadshot(batterId);
  const canTap   = !isCurrent && pitches.length > 0 && !!onSelect;

  return (
    <div
      className={`gc-play-clean${canTap ? ' gc-play-clean-tap' : ''}`}
      onClick={canTap ? () => onSelect(atBat) : undefined}
    >
      {headshot ? (
        <img src={headshot} alt="" className="gc-play-photo"
          onError={(e) => { e.target.style.display='none'; }} />
      ) : (
        <div className="gc-play-photo-placeholder" />
      )}
      <div className="gc-play-info">
        {result.event && (
          <span className={`ab-event-badge ab-event-${(result.event||'').toLowerCase().replace(/\s+/g,'')}`}>
            {result.event}
          </span>
        )}
        <span className="gc-play-desc">{result.description}
          {atBat.count?.outs != null && <strong> {atBat.count.outs} out{atBat.count.outs!==1?'s':''}.</strong>}
        </span>
      </div>
      {canTap && <span className="gc-play-chevron">›</span>}
    </div>
  );
}

function CountDots({ filled, total, color }) {
  return (
    <div className="bs-count-dots">
      {Array.from({length:total}).map((_,i) => (
        <span key={i} className={`bs-count-dot ${i < filled ? `bs-dot-${color}` : ''}`} />
      ))}
    </div>
  );
}

function MlbGamecast({ data, rosters, situation, competitors, status, mlbGamePk, homeTeam }) {
  const [selectedAtBat, setSelectedAtBat] = useState(null);
  const isLive = status?.type?.state === 'in';
  const feed = useMlbLiveFeed(mlbGamePk, isLive);
  const {
    pitches, lastPitch, szTop, szBot,
    matchup: mlbMatchup, count: mlbCount,
    onFirst, onSecond, onThird, outs,
    recentAtBats, currentResult, currentAbout,
    shortDetail: mlbShortDetail, inningDisplay,
    pitcherGameStats, batterGameStats, batterPosition,
    onDeck, inHole,
    isBetweenInnings, dueUp,
  } = feed;

  const balls   = mlbCount.balls   ?? situation?.balls   ?? 0;
  const strikes = mlbCount.strikes ?? situation?.strikes ?? 0;
  const outsVal = outs              ?? situation?.outs    ?? 0;
  const base1   = feed.raw ? onFirst  : !!situation?.onFirst;
  const base2   = feed.raw ? onSecond : !!situation?.onSecond;
  const base3   = feed.raw ? onThird  : !!situation?.onThird;

  const batterId  = mlbMatchup?.batter?.id;
  const pitcherId = mlbMatchup?.pitcher?.id;
  const batterPhoto  = mlbHeadshot(batterId);
  const pitcherPhoto = mlbHeadshot(pitcherId);
  // Last name only for compact display (handles suffixes: Acuña Jr. → "Acuña Jr.")
  const batterLastName  = displayLastName(mlbMatchup?.batter?.fullName);
  const pitcherLastName = displayLastName(mlbMatchup?.pitcher?.fullName);

  const inningStr = inningDisplay || mlbShortDetail || status?.type?.shortDetail || '';

  const away = competitors?.find((c) => c.homeAway === 'away') || competitors?.[0];
  const home = competitors?.find((c) => c.homeAway === 'home') || competitors?.[1];

  // Build the at-bat log: current at-bat (if has pitches) + recent completed
  const currentAtBatForLog = (pitches.length > 0) ? {
    result: currentResult,
    matchup: mlbMatchup,
    playEvents: pitches.map((p) => ({ ...p, type: 'pitch' })),
    count: mlbCount,
    about: currentAbout,
  } : null;

  const scoringPlays = (data?.plays || []).filter((p) => p.scoringPlay).slice(-5).reverse();

  return (
    <div className="gamecast-wrap">
      {isLive && (
        <>
          {/* Pitch view — inning already shown in compact header above */}
          <MlbPitchView
            pitches={pitches}
            lastPitch={lastPitch}
            szTop={szTop}
            szBot={szBot}
            matchup={mlbMatchup}
            count={mlbCount}
            situation={{ onFirst: base1, onSecond: base2, onThird: base3, balls, strikes, outs: outsVal }}
            venueId={home?.team?.id}
            teamColor={home?.team?.color}
            teamAltColor={home?.team?.alternateColor}
          />

          {/* Between innings: Due Up */}
          {isBetweenInnings && dueUp.length > 0 && (
            <div className="gc-due-up-card">
              <div className="gc-due-up-title">Due Up</div>
              {dueUp.map((p, i) => (
                <div key={i} className="gc-due-up-row">
                  <div className="gc-due-up-order">{p.order}</div>
                  <img
                    src={mlbHeadshot(p.id)} alt=""
                    className="gc-due-up-photo"
                    onError={(e) => { e.target.style.display='none'; }}
                  />
                  <div className="gc-due-up-info">
                    <span className="gc-due-up-name">{p.fullName}</span>
                    <span className="gc-due-up-meta">{p.position}{p.jerseyNumber ? ` · #${p.jerseyNumber}` : ''}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Pitcher | diamond+count | batter — card (hidden between innings) */}
          {!isBetweenInnings && (
          <div className="gc-matchup-card">
          <div className="gc-matchup-row">
            {/* Pitcher — stacked: photo → name/hand → stats */}
            <div className="gc-matchup-player">
              {pitcherPhoto && (
                <img src={pitcherPhoto} alt="" className="gc-matchup-photo"
                  onError={(e) => { e.target.style.display='none'; }} />
              )}
              <div className="gc-matchup-name">
                {pitcherLastName}
                {feed.raw?.liveData?.linescore?.defense?.pitcher?.pitchHand?.code &&
                  <span className="gc-matchup-hand"> {feed.raw.liveData.linescore.defense.pitcher.pitchHand.code}HP</span>}
              </div>
              {(pitcherGameStats.numberOfPitches != null) && (
                <div className="gc-matchup-stats">
                  {pitcherGameStats.numberOfPitches}P
                  {pitcherGameStats.inningsPitched && ` · ${pitcherGameStats.inningsPitched} IP`}
                  {pitcherGameStats.strikeOuts != null && `, ${pitcherGameStats.strikeOuts}K`}
                  {pitcherGameStats.earnedRuns != null && `, ${pitcherGameStats.earnedRuns}ER`}
                </div>
              )}
            </div>

            {/* Diamond + B/S/O */}
            <div className="gc-matchup-center">
              <BaseDiamond onFirst={base1} onSecond={base2} onThird={base3} size={44} />
              <div className="gc-count-col gc-count-col-sm">
                <div className="gc-count-row"><CountDots filled={balls}   total={4} color="green" /></div>
                <div className="gc-count-row"><CountDots filled={strikes} total={3} color="yellow" /></div>
                <div className="gc-count-row"><CountDots filled={outsVal} total={3} color="red" /></div>
              </div>
            </div>

            {/* Batter — stacked: photo → name/pos → stats */}
            <div className="gc-matchup-player gc-matchup-player-right">
              {batterPhoto && (
                <img src={batterPhoto} alt="" className="gc-matchup-photo"
                  onError={(e) => { e.target.style.display='none'; }} />
              )}
              <div className="gc-matchup-name">
                {batterLastName}
                {batterPosition && <span className="gc-matchup-pos"> {batterPosition}</span>}
              </div>
              {(batterGameStats.atBats != null) && (
                <div className="gc-matchup-stats">
                  {batterGameStats.hits ?? 0}-{batterGameStats.atBats}
                  {batterGameStats.strikeOuts != null && ` · ${batterGameStats.strikeOuts}K`}
                </div>
              )}
            </div>
          </div>

          {/* On deck / In the hole */}
          {(onDeck || inHole) && (
            <div className="gc-on-deck">
              {onDeck && <span>On deck: {displayLastName(onDeck.fullName)}</span>}
              {onDeck && inHole && <span className="gc-on-deck-sep"> · </span>}
              {inHole && <span>In the hole: {displayLastName(inHole.fullName)}</span>}
            </div>
          )}
          </div>
          )}{/* end gc-matchup-card conditional */}

          {/* Recent plays */}
          {(pitches.length > 0 || recentAtBats.length > 0) && (
            <div className="gc-plays-clean">

              {/* Current at-bat: show live pitch sequence newest-first */}
              {pitches.length > 0 && (
                <div className="gc-current-ab">
                  {[...pitches].reverse().map((p, i) => {
                    const det = p.details || {};
                    const pd  = p.pitchData || {};
                    const cnt = p.count || {};
                    const col = resultColor(det);
                    const num = pitches.length - i;
                    return (
                      <div key={i} className="gc-current-pitch">
                        <div className="gc-current-dot" style={{background: col}}>{num}</div>
                        <div className="gc-current-info">
                          <span className="gc-current-result">{det.description || ''}</span>
                          <span className="gc-current-detail">
                            {pd.startSpeed && <strong>{pd.startSpeed.toFixed(1)} mph</strong>}
                            {det.type?.description && <span> {det.type.description}</span>}
                          </span>
                        </div>
                        {i < pitches.length - 1 && (
                          <span className="gc-current-count">{cnt.balls ?? 0} - {cnt.strikes ?? 0}</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Completed at-bats — collapsed single-line, tap to open modal */}
              {recentAtBats.map((ab, i) => (
                <GcPlayRow key={i} atBat={ab} onSelect={setSelectedAtBat} />
              ))}
            </div>
          )}

          {/* At Bat Details modal */}
          {selectedAtBat && (
            <AtBatModal
              atBat={selectedAtBat}
              venueId={homeTeam?.team?.id}
              teamColor={homeTeam?.team?.color}
              teamAltColor={homeTeam?.team?.alternateColor}
              onClose={() => setSelectedAtBat(null)}
            />
          )}
        </>
      )}

      {!isLive && scoringPlays.length > 0 && (
        <div className="gc-plays-section">
          <div className="gc-section-label">Scoring Summary</div>
          {scoringPlays.map((p) => (
            <div key={p.id} className="gc-play-row gc-play-scoring">
              <div className="gc-play-period">{p.period?.displayValue}</div>
              <div className="gc-play-text">{p.text}</div>
              <div className="gc-play-score">{p.awayScore}-{p.homeScore}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ─── NFL GAMECAST ──────────────────────────────────── */
/* ── Extract top NFL player per stat category ────────── */
function getNflLeaders(boxPlayers) {
  const byTeam = {};
  for (const teamData of boxPlayers || []) {
    const teamId = String(teamData.team?.id || '');
    const teamInfo = teamData.team || {};
    for (const sg of teamData.statistics || []) {
      const grpName = (sg.name || '').toLowerCase();
      const labels  = sg.labels || [];
      const ydsIdx  = labels.indexOf('YDS');
      const totIdx  = labels.indexOf('TOT');   // tackles
      const sckIdx  = labels.indexOf('SACKS'); // sacks in defensive
      for (const ath of sg.athletes || []) {
        const stats = ath.stats || [];
        const sm = {};
        labels.forEach((l, i) => { sm[l] = stats[i]; });
        const player = ath.athlete || {};
        const entry = { player, sm, teamId, teamInfo };
        const push = (cat, val) => {
          const v = parseFloat(String(val || '0').split('/')[0]) || 0;
          if (!byTeam[cat]) byTeam[cat] = {};
          const cur = byTeam[cat][teamId];
          if (!cur || v > (parseFloat(String(cur.val || '0').split('/')[0]) || 0))
            byTeam[cat][teamId] = { ...entry, val: String(val || '0') };
        };
        if (grpName === 'passing' && ydsIdx !== -1) push('passing', stats[ydsIdx]);
        if (grpName === 'rushing' && ydsIdx !== -1) push('rushing', stats[ydsIdx]);
        if (grpName === 'receiving' && ydsIdx !== -1) push('receiving', stats[ydsIdx]);
        if (grpName === 'defensive') {
          if (sckIdx !== -1) push('sacks', stats[sckIdx]);
          if (totIdx !== -1) push('tackles', stats[totIdx]);
        }
      }
    }
  }
  return byTeam;
}

/* ─── NFL helpers ────────────────────────────────────── */
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

/** Look up a player's game stats from boxscore.players by athlete id */
function getNflPlayerStats(athleteId, boxscorePlayers) {
  if (!athleteId || !boxscorePlayers) return null;
  const id = String(athleteId);
  for (const team of boxscorePlayers) {
    for (const sg of (team.statistics || [])) {
      const labels = sg.labels || [];
      const found = (sg.athletes || []).find(a => String(a.athlete?.id) === id);
      if (found) {
        const sm = {};
        (found.stats || []).forEach((v, i) => { if (labels[i]) sm[labels[i]] = v; });
        return { group: sg.name, sm };
      }
    }
  }
  return null;
}

/** Return display stat triplet for player card */
function getNflStatTriplet(group, sm) {
  if (group === 'passing')   return [['C/ATT', sm['C/ATT']], ['YDS', sm['YDS']], ['TD', sm['TD']]];
  if (group === 'rushing')   return [['CAR', sm['CAR']], ['YDS', sm['YDS']], ['TD', sm['TD']]];
  if (group === 'receiving') return [['REC', sm['REC']], ['YDS', sm['YDS']], ['TD', sm['TD']]];
  if (group === 'defensive') return [['TOT', sm['TOT']], ['SOLO', sm['SOLO']], ['SACKS', sm['SACKS']]];
  if (group === 'kicking')   return [['FG', sm['FG/FGA']], ['LONG', sm['LONG']], ['XP', sm['XP/XPA']]];
  return Object.entries(sm).slice(0, 3);
}

/** Derive short play-type label like "0-yd Run" or "12-yd Pass" */
function nflPlayLabel(play) {
  if (!play) return '';
  const type = (play.type?.text || '').toLowerCase();
  const yds = play.statYardage ?? 0;
  if (/rush|run/i.test(type))                            return `${yds}-yd Run`;
  if (/pass reception|pass completion|completion/i.test(type)) return `${yds}-yd Pass`;
  if (/pass incompletion|incomplete/i.test(type))        return 'Incomplete Pass';
  if (/sack/i.test(type))                                return `${Math.abs(yds)}-yd Sack`;
  if (/touchdown/i.test(type))                           return 'Touchdown';
  if (/field goal good/i.test(type))                     return 'Field Goal';
  if (/field goal no good/i.test(type))                  return 'Missed FG';
  if (/punt/i.test(type))                                return 'Punt';
  if (/kickoff/i.test(type))                             return 'Kickoff';
  if (/penalty/i.test(type))                             return 'Penalty';
  if (/timeout/i.test(type))                             return 'Timeout';
  if (/two.point/i.test(type))                           return '2-Pt Conversion';
  return play.type?.text || '';
}

/** Pick the primary "ball carrier / featured" participant from a play */
function nflPrimaryParticipant(play) {
  const participants = play?.participants || [];
  if (!participants.length) return null;
  const type = (play?.type?.text || '').toLowerCase();
  const priority = /rush|run/i.test(type)                            ? ['rusher', 'runner']
                 : /pass reception|pass completion|completion/i.test(type) ? ['receiver', 'rusher']
                 : /pass incompletion|incomplete/i.test(type)        ? ['passer']
                 : /sack/i.test(type)                                ? ['rusher', 'passer']
                 : /field goal|kick/i.test(type)         ? ['kicker']
                 : /punt/i.test(type)                    ? ['punter']
                 : [];
  for (const t of priority) {
    const p = participants.find(x => x.type === t);
    if (p) return p;
  }
  return participants[0];
}

/* ─── NFL Field SVG ──────────────────────────────────── */
function NflFieldSvg({ away, home, ballPct, startPct, fdPct, awayDriving }) {
  const W = 360, H = 80, EZW = 32, FW = W - EZW * 2;
  const awayColor = away?.team?.color ? `#${away.team.color}` : '#1a4aee';
  const homeColor = home?.team?.color ? `#${home.team.color}` : '#003366';
  const awayAbbr  = (away?.team?.abbreviation || '').toUpperCase();
  const homeAbbr  = (home?.team?.abbreviation || '').toUpperCase();

  const pctX = (p) => EZW + clamp(p, 0, 100) / 100 * FW;
  const ballX  = ballPct  != null ? pctX(ballPct)  : null;
  const fdX    = fdPct    != null ? pctX(fdPct)    : null;
  const startX = startPct != null ? pctX(startPct) : null;

  // Alternating light-gray stripes per 10-yard section
  const stripes = [0,1,2,3,4,5,6,7,8,9].map(i => ({
    x: EZW + i * FW / 10,
    fill: i % 2 === 0 ? '#e2e2e2' : '#d6d6d6',
  }));
  const yardLines = [1,2,3,4,5,6,7,8,9].map(i => EZW + i * FW / 10);
  const yardLabels = [10,20,30,40,50,40,30,20,10];
  const mid = H / 2;

  // Arrow direction (rightward offset if away driving, leftward if home)
  const arrowDir = awayDriving ? -4 : 4;

  return (
    <div className="nfl-field-svg-outer">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <marker id="nfl-arr" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto">
            <path d="M0,0.5 L5.5,3 L0,5.5 Z" fill="rgba(30,30,30,0.6)" />
          </marker>
        </defs>

        {/* End zones */}
        <rect x={0}     y={0} width={EZW} height={H} fill={awayColor} />
        <rect x={W-EZW} y={0} width={EZW} height={H} fill={homeColor} />

        {/* Field stripes */}
        {stripes.map((s, i) => (
          <rect key={i} x={s.x} y={0} width={FW/10} height={H} fill={s.fill} />
        ))}

        {/* Subtle yard lines */}
        {yardLines.map((x, i) => (
          <line key={i} x1={x} y1={0} x2={x} y2={H}
            stroke="rgba(255,255,255,0.8)" strokeWidth="0.5" />
        ))}

        {/* First-down yellow line */}
        {fdX != null && (
          <line x1={fdX} y1={0} x2={fdX} y2={H} stroke="#FFD600" strokeWidth="2.5" />
        )}

        {/* Play arrow: only when ball actually moved */}
        {startX != null && ballX != null && Math.abs(startX - ballX) > 4 && (
          <line
            x1={startX} y1={mid}
            x2={ballX + arrowDir} y2={mid}
            stroke="rgba(30,30,30,0.55)" strokeWidth="1.5"
            markerEnd="url(#nfl-arr)"
          />
        )}

        {/* Ball position: clean pin marker */}
        {ballX != null && (
          <g>
            {/* Stem */}
            <line x1={ballX} y1={mid + 8} x2={ballX} y2={H - 4}
              stroke="rgba(0,0,0,0.35)" strokeWidth="1.5" />
            {/* White ring */}
            <circle cx={ballX} cy={mid - 6} r="12"
              fill="white" />
            {/* Team color fill */}
            <circle cx={ballX} cy={mid - 6} r="10"
              fill={awayDriving ? awayColor : homeColor} />
          </g>
        )}

        {/* Goal posts – away left */}
        <rect x={5}    y={14}    width={2} height={H - 28} fill="#FFD600" opacity="0.9" />
        <rect x={2}    y={24}    width={8} height={1.5}    fill="#FFD600" opacity="0.9" />
        <rect x={2}    y={H-26}  width={8} height={1.5}    fill="#FFD600" opacity="0.9" />

        {/* Goal posts – home right */}
        <rect x={W-7}  y={14}    width={2} height={H - 28} fill="#FFD600" opacity="0.9" />
        <rect x={W-10} y={24}    width={8} height={1.5}    fill="#FFD600" opacity="0.9" />
        <rect x={W-10} y={H-26}  width={8} height={1.5}    fill="#FFD600" opacity="0.9" />

        {/* End zone team names */}
        <text x={EZW/2} y={H/2} textAnchor="middle" dominantBaseline="central"
          fontSize="6.5" fontWeight="900" fill="rgba(255,255,255,0.92)" letterSpacing="1.5"
          transform={`rotate(-90, ${EZW/2}, ${H/2})`}>
          {awayAbbr}
        </text>
        <text x={W-EZW/2} y={H/2} textAnchor="middle" dominantBaseline="central"
          fontSize="6.5" fontWeight="900" fill="rgba(255,255,255,0.92)" letterSpacing="1.5"
          transform={`rotate(90, ${W-EZW/2}, ${H/2})`}>
          {homeAbbr}
        </text>
      </svg>

      {/* Yard labels */}
      <div className="nfl-field-yard-row">
        <span className="nfl-yd-abbr">{awayAbbr}</span>
        {yardLabels.map((y, i) => <span key={i} className="nfl-yd-num">{y}</span>)}
        <span className="nfl-yd-abbr">{homeAbbr}</span>
      </div>
    </div>
  );
}

/* ─── NFL Current Drive Section ─────────────────────── */
function NflCurrentDriveView({ drive, lastPlay, away, home, winProbEntry, boxscorePlayers, situation }) {
  const driveTeamAbbr = drive?.team?.abbreviation;
  const awayAbbr = away?.team?.abbreviation;
  const homeAbbr = home?.team?.abbreviation;
  const awayDriving = driveTeamAbbr && driveTeamAbbr === awayAbbr;
  const drivingComp = awayDriving ? away : home;

  const start = lastPlay?.start || {};
  const end   = lastPlay?.end   || {};

  // Always show the CURRENT state (end of last play = what's live on the field now)
  const downText   = end.shortDownDistanceText || situation?.downDistanceText || '';
  const ballOnText = end.possessionText || '';

  // Field positions
  // Ball is where it is NOW (end of last play)
  const endYte  = end.yardsToEndzone;
  const endDist = end.distance ?? 0;
  // Arrow origin is where the ball was snapped from
  const startYte = start.yardsToEndzone ?? endYte;

  // Percentages from left (away end zone = 0%, home end zone = 100%)
  const ballPct  = endYte   != null ? (awayDriving ? 100 - endYte   : endYte)   : null;
  const startPct = startYte != null ? (awayDriving ? 100 - startYte : startYte) : null;
  // First down marker: based on CURRENT down/distance
  const fdYte    = endYte != null && endDist > 0 ? endYte - endDist : null;
  const fdPct    = fdYte  != null ? (awayDriving ? 100 - fdYte : fdYte) : null;

  // Win probability
  const wp = winProbEntry;
  const homePct = wp?.homeWinPercentage;
  let wpTeam = null, wpVal = null;
  if (homePct != null) {
    const hp = Math.round(homePct * 100);
    const ap = 100 - hp;
    wpTeam = hp >= ap ? home : away;
    wpVal  = Math.max(hp, ap);
  }

  // Primary player
  const primaryPart = nflPrimaryParticipant(lastPlay);
  const athlete = primaryPart?.athlete;
  const partType = primaryPart?.type || '';
  const groupHint = /passer|qb/i.test(partType)   ? 'passing'
                  : /rusher|runner/i.test(partType) ? 'rushing'
                  : /receiver/i.test(partType)       ? 'receiving'
                  : null;
  const playerResult = athlete ? getNflPlayerStats(athlete.id, boxscorePlayers) : null;
  const displayGroup = playerResult?.group || groupHint;
  const statTriplet  = playerResult ? getNflStatTriplet(displayGroup, playerResult.sm) : [];

  const playLabel = nflPlayLabel(lastPlay);
  const driveDesc = drive?.description || '';

  return (
    <div className="nfl-cd-wrap">
      {/* Header: team logo + "CURRENT DRIVE" + drive description */}
      <div className="nfl-cd-header">
        <div className="nfl-cd-header-left">
          <TeamLink sport="nfl" team={drivingComp?.team}>
            <LogoImg team={drivingComp?.team} className="nfl-cd-logo" />
          </TeamLink>
          <div>
            <div className="nfl-cd-title">CURRENT DRIVE</div>
            {driveDesc && <div className="nfl-cd-desc">{driveDesc}</div>}
          </div>
        </div>
      </div>

      {/* Down & Ball on */}
      {(downText || ballOnText) && (
        <div className="nfl-cd-situation">
          <div className="nfl-cd-sit-cell">
            <div className="nfl-cd-sit-label">Down</div>
            <div className="nfl-cd-sit-val">{downText || '—'}</div>
          </div>
          <div className="nfl-cd-sit-divider" />
          <div className="nfl-cd-sit-cell">
            <div className="nfl-cd-sit-label">Ball on</div>
            <div className="nfl-cd-sit-val">{ballOnText || '—'}</div>
          </div>
        </div>
      )}

      {/* Field */}
      <NflFieldSvg
        away={away} home={home}
        ballPct={ballPct} startPct={startPct} fdPct={fdPct}
        awayDriving={awayDriving}
      />

      {/* Play type row: label + win% + Last Play badge */}
      <div className="nfl-cd-play-row">
        <span className="nfl-cd-play-label">{playLabel}</span>
        <div className="nfl-cd-play-right">
          {wpTeam && (
            <span className="nfl-cd-wp">
              Win %:&nbsp;<LogoImg team={wpTeam?.team} className="nfl-cd-wp-logo" />&nbsp;{wpVal}
            </span>
          )}
          {playLabel && <span className="nfl-cd-last-badge">Last Play</span>}
        </div>
      </div>

      {/* Play text */}
      {lastPlay?.text && (
        <div className="nfl-cd-play-text">{lastPlay.text}</div>
      )}

      {/* Player card */}
      {athlete && (
        <div className="nfl-cd-player-card">
          {athlete.headshot?.href
            ? <img src={athlete.headshot.href} alt="" className="nfl-cd-headshot" onError={e => e.target.style.display='none'} />
            : <div className="nfl-cd-headshot nfl-cd-headshot-empty" />}
          <div className="nfl-cd-player-info">
            <div className="nfl-cd-player-name">{athlete.displayName}</div>
            <div className="nfl-cd-player-meta">
              {[athlete.team?.abbreviation, athlete.position?.abbreviation, athlete.jersey ? `#${athlete.jersey}` : null]
                .filter(Boolean).join(', ')}
            </div>
          </div>
        </div>
      )}
      {athlete && statTriplet.length > 0 && (
        <div className="nfl-cd-stats-row">
          {statTriplet.map(([lbl, val]) => val != null && val !== '—' ? (
            <div key={lbl} className="nfl-cd-stat-cell">
              <div className="nfl-cd-stat-label">{lbl}</div>
              <div className="nfl-cd-stat-val">{val}</div>
            </div>
          ) : null)}
        </div>
      )}

      {/* Spacer below player card */}
      <div style={{ height: 12 }} />
    </div>
  );
}

function NflGamecast({ data, situation, competitors, status }) {
  const isLive  = status?.type?.state === 'in';
  const isFinal = status?.type?.state === 'post';
  const shortDetail = status?.type?.shortDetail || '';

  const away = competitors?.find(c => c.homeAway === 'away') || competitors?.[0];
  const home = competitors?.find(c => c.homeAway === 'home') || competitors?.[1];

  // Situation data (from scoreboard, real-time)
  const sit = situation || {};
  const downText   = sit.downDistanceText || '';
  const fieldPos   = sit.possessionText   || '';
  const isRedZone  = sit.isRedZone;
  const homeTimeouts = sit.homeTimeouts ?? 3;
  const awayTimeouts = sit.awayTimeouts ?? 3;
  const lastPlayText = sit.lastPlay?.text || '';
  const driveDesc  = sit.lastPlay?.drive?.description || '';
  const winPct     = sit.lastPlay?.probability;

  // Possession: which team id has the ball?
  const possTeamId = sit.possession?.id || sit.lastPlay?.team?.id;
  const awayHasBall = possTeamId && possTeamId === away?.team?.id;
  const homeHasBall = possTeamId && possTeamId === home?.team?.id;

  // Drives from summary
  const drives = data?.drives || {};
  const currentDrive = drives.current;
  const allDrivePlays = [
    ...(drives.previous || []).flatMap(d => d.plays || []),
    ...(drives.current?.plays || []),
  ];
  const plays = allDrivePlays.length > 0 ? allDrivePlays : (data?.plays || []);
  const scoringPlays = plays.filter(p => p.scoringPlay).reverse();

  // Team stats from boxscore
  const bsTeams = data?.boxscore?.teams || [];
  const getTeamStats = (teamId) => {
    const t = bsTeams.find(t => t.team?.id === String(teamId));
    const sm = {};
    (t?.statistics || []).forEach(s => { sm[s.name] = s.displayValue; });
    return sm;
  };
  const awayStats = getTeamStats(away?.team?.id);
  const homeStats = getTeamStats(home?.team?.id);

  // Player leaders
  const leaders = getNflLeaders(data?.boxscore?.players);

  const TEAM_STAT_ROWS = [
    { key:'totalYards',          label:'Total Yards' },
    { key:'turnovers',           label:'Turnovers' },
    { key:'firstDowns',          label:'1st Downs' },
    { key:'totalPenaltiesYards', label:'Penalties' },
    { key:'thirdDownEff',        label:'3rd Down' },
    { key:'fourthDownEff',       label:'4th Down' },
    { key:'redZoneAttempts',     label:'Red Zone' },
    { key:'possessionTime',      label:'Possession' },
  ];

  const LEADER_ROWS = [
    { key:'passing',   label:'Passing Yards',   sub:(sm)=>`${sm['C/ATT']||''}${sm['TD']&&sm['TD']!=='0'?`, ${sm['TD']} TD`:''}` },
    { key:'rushing',   label:'Rushing Yards',   sub:(sm)=>`${sm['CAR']||''} CAR` },
    { key:'receiving', label:'Receiving Yards', sub:(sm)=>`${sm['REC']||''} REC` },
    { key:'sacks',     label:'Sacks',           sub:(sm)=>'' },
    { key:'tackles',   label:'Tackles',         sub:(sm)=>`${sm['SOLO']||''} SOLO` },
  ];

  // Stat bar comparison
  const parseNum = (v) => parseFloat(String(v||'0').replace(/[^0-9.]/g,'')) || 0;
  const statBar = (av, hv) => {
    const a = parseNum(av), h = parseNum(hv), total = a + h;
    if (!total) return null;
    const awayPct = Math.round((a / total) * 100);
    return (
      <div className="nfl-statbar">
        <div className="nfl-statbar-away" style={{width:`${awayPct}%`}} />
      </div>
    );
  };

  // Get the most recent play for the current drive view
  const currDrivePlays = currentDrive?.plays || [];
  const prevDrives     = drives.previous || [];
  // Use current drive if it has plays; else fall back to last previous drive
  const activeDrive = currDrivePlays.length > 0 ? currentDrive
    : (prevDrives.length > 0 ? prevDrives[prevDrives.length - 1] : null);
  const activeDrivePlays = activeDrive?.plays || [];
  const lastDrivePlay = activeDrivePlays[activeDrivePlays.length - 1] || null;

  // Win probability: from data.winprobability array or scoreboard situation
  const winProbs = data?.winprobability || [];
  const latestWP = winProbs.length > 0 ? winProbs[winProbs.length - 1]
    : (winPct ? { homeWinPercentage: winPct.homeWinPercentage } : null);

  return (
    <div className="gamecast-wrap nfl-gamecast">

      {/* ── 0. Current Drive (live only) ── */}
      {isLive && activeDrive && lastDrivePlay && (
        <NflCurrentDriveView
          drive={activeDrive}
          lastPlay={lastDrivePlay}
          away={away}
          home={home}
          winProbEntry={latestWP}
          boxscorePlayers={data?.boxscore?.players}
          situation={sit}
        />
      )}

      {/* ── Quarter status bar for non-live ── */}
      {!isLive && (
        <div className="nfl-gc-section">
          <div className="nfl-gc-header-row">
            <span className="nfl-gc-quarter">{shortDetail}</span>
            {winPct && (() => {
              const pct = Math.round((winPct.homeWinPercentage || 0) * 100);
              const awayPct = 100 - pct;
              const leader = pct > awayPct ? home : away;
              return (
                <span className="nfl-gc-winpct">
                  Win %: <LogoImg team={leader?.team} className="nfl-gc-winpct-logo" /> {Math.max(pct, awayPct)}
                </span>
              );
            })()}
          </div>
        </div>
      )}

      {/* ── 2. Scoring plays ── */}
      {scoringPlays.length > 0 && (
        <div className="nfl-gc-section">
          <div className="nfl-gc-section-title">Scoring Plays</div>
          {scoringPlays.map((p, i) => (
            <div key={i} className="nfl-scoring-row">
              <div className="nfl-scoring-meta">Q{p.period?.number} {p.clock?.displayValue}</div>
              <div className="nfl-scoring-text">{p.text}</div>
              <div className="nfl-scoring-score">{p.awayScore}–{p.homeScore}</div>
            </div>
          ))}
        </div>
      )}

      {/* ── 3. Game Leaders ── */}
      {Object.keys(leaders).length > 0 && (
        <div className="nfl-gc-section">
          <div className="nfl-gc-section-title">Game Leaders</div>
          <div className="nfl-leaders-header">
            <TeamLink sport="nfl" team={away?.team} className="nfl-leaders-team">
              <LogoImg team={away?.team} className="nfl-leaders-logo" />
              <span>{away?.team?.abbreviation}</span>
            </TeamLink>
            <TeamLink sport="nfl" team={home?.team} className="nfl-leaders-team nfl-leaders-team-right">
              <span>{home?.team?.abbreviation}</span>
              <LogoImg team={home?.team} className="nfl-leaders-logo" />
            </TeamLink>
          </div>
          {LEADER_ROWS.map(({ key, label, sub }) => {
            const awayLdr = leaders[key]?.[String(away?.team?.id)];
            const homeLdr = leaders[key]?.[String(home?.team?.id)];
            if (!awayLdr && !homeLdr) return null;
            return (
              <div key={key} className="nfl-leader-row">
                {/* Away leader */}
                <div className="nfl-leader-player">
                  {awayLdr ? (
                    <>
                      <div className="nfl-leader-headshot-wrap">
                        {awayLdr.player.headshot?.href
                          ? <img src={awayLdr.player.headshot.href} alt="" className="nfl-leader-headshot" onError={e=>e.target.style.display='none'} />
                          : <div className="nfl-leader-headshot nfl-leader-headshot-empty" />}
                        <span className="nfl-leader-val">{awayLdr.val}</span>
                      </div>
                      <div className="nfl-leader-name">{awayLdr.player.shortName || awayLdr.player.displayName}</div>
                      <div className="nfl-leader-pos">{awayLdr.player.position?.abbreviation} · {sub(awayLdr.sm)}</div>
                    </>
                  ) : <div className="nfl-leader-empty">—</div>}
                </div>
                {/* Stat label */}
                <div className="nfl-leader-label">{label}</div>
                {/* Home leader */}
                <div className="nfl-leader-player nfl-leader-player-right">
                  {homeLdr ? (
                    <>
                      <div className="nfl-leader-headshot-wrap">
                        <span className="nfl-leader-val">{homeLdr.val}</span>
                        {homeLdr.player.headshot?.href
                          ? <img src={homeLdr.player.headshot.href} alt="" className="nfl-leader-headshot" onError={e=>e.target.style.display='none'} />
                          : <div className="nfl-leader-headshot nfl-leader-headshot-empty" />}
                      </div>
                      <div className="nfl-leader-name">{homeLdr.player.shortName || homeLdr.player.displayName}</div>
                      <div className="nfl-leader-pos">{homeLdr.player.position?.abbreviation} · {sub(homeLdr.sm)}</div>
                    </>
                  ) : <div className="nfl-leader-empty">—</div>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── 4. Team Stats ── */}
      {(awayStats.totalYards || homeStats.totalYards) && (
        <div className="nfl-gc-section">
          <div className="nfl-gc-section-title">Team Stats</div>
          <div className="nfl-teamstats-header">
            <TeamLink sport="nfl" team={away?.team} className="nfl-teamstats-team">
              <LogoImg team={away?.team} className="nfl-leaders-logo" />
              <span>{away?.team?.abbreviation}</span>
            </TeamLink>
            <TeamLink sport="nfl" team={home?.team} className="nfl-teamstats-team nfl-teamstats-team-right">
              <span>{home?.team?.abbreviation}</span>
              <LogoImg team={home?.team} className="nfl-leaders-logo" />
            </TeamLink>
          </div>
          {TEAM_STAT_ROWS.map(({ key, label }) => {
            const av = awayStats[key], hv = homeStats[key];
            if (av == null && hv == null) return null;
            return (
              <div key={key} className="nfl-teamstat-row">
                <span className="nfl-teamstat-val">{av ?? '—'}</span>
                <div className="nfl-teamstat-center">
                  <span className="nfl-teamstat-label">{label}</span>
                  {statBar(av, hv)}
                </div>
                <span className="nfl-teamstat-val nfl-teamstat-val-right">{hv ?? '—'}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Empty state */}
      {!isLive && !isFinal && scoringPlays.length === 0 && !awayStats.totalYards && (
        <div style={{padding:32, textAlign:'center', color:'var(--text2)', fontSize:13}}>
          Game hasn't started yet.
        </div>
      )}
    </div>
  );
}

function GenericGamecast({ data, situation, competitors, status, sport }) {
  const plays = data?.plays || [];
  const recentPlays = plays.slice(-8).reverse();
  const scoringPlays = plays.filter((p) => p.scoringPlay).slice(-8).reverse();
  const isLive = status?.type?.state === 'in';
  const shortDetail = status?.type?.shortDetail || '';

  return (
    <div className="gamecast-wrap">
      {isLive && (
        <div className="gc-inning-bar">
          <span className="gc-half">{shortDetail}</span>
          {situation?.balls !== undefined && (
            <span className="gc-count-text">
              {situation.balls}-{situation.strikes} · {situation.outs} out{situation.outs !== 1 ? 's' : ''}
            </span>
          )}
        </div>
      )}

      {recentPlays.length > 0 && (
        <div className="gc-plays-section">
          <div className="gc-section-label">{isLive ? 'Recent Plays' : 'Scoring Summary'}</div>
          {(isLive ? recentPlays : scoringPlays).slice(0, 8).map((p) => (
            <div key={p.id} className={`gc-play-row ${p.scoringPlay ? 'gc-play-scoring' : ''}`}>
              <div className="gc-play-period">{p.period?.displayValue}</div>
              <div className="gc-play-text">{p.text}</div>
              {p.scoringPlay && <div className="gc-play-score">{p.awayScore}-{p.homeScore}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ─── PLAY BY PLAY TAB ──────────────────────────────── */
/* ── NFL PBP: extract all plays from drives ─────────── */
function NflPlayByPlay({ data, competitors }) {
  const [showScoring, setShowScoring] = useState(false);
  const away = competitors?.find(c => c.homeAway === 'away') || competitors?.[0];
  const home = competitors?.find(c => c.homeAway === 'home') || competitors?.[1];

  const drives = data?.drives || {};
  const allDrives = [...(drives.previous || []), ...(drives.current ? [drives.current] : [])];

  // Top-level scoringPlays array is the authoritative source for scoring view
  const scoringPlays = (data?.scoringPlays || []).slice().reverse();

  const toggle = (
    <div className="pbp-toggle">
      <button className={`pbp-tog-btn ${!showScoring ? 'pbp-tog-active' : ''}`} onClick={() => setShowScoring(false)}>All Plays</button>
      <button className={`pbp-tog-btn ${showScoring ? 'pbp-tog-active' : ''}`} onClick={() => setShowScoring(true)}>Scoring Plays</button>
    </div>
  );

  /* ── Scoring Plays view ── */
  if (showScoring) {
    if (!scoringPlays.length) {
      return (
        <div className="pbp-wrap">
          {toggle}
          <div className="tp-loading">No scoring plays yet.</div>
        </div>
      );
    }
    return (
      <div className="pbp-wrap">
        {toggle}
        {scoringPlays.map((p, i) => {
          const abbr = p.team?.abbreviation || '';
          const isAway = abbr === away?.team?.abbreviation;
          const teamComp = isAway ? away : home;
          const scoreVal = p.scoringType?.abbreviation || p.type?.abbreviation || '';
          return (
            <div key={p.id || i} className="nfl-scoring-row">
              <div className="nfl-scoring-meta">
                Q{p.period?.number} {p.clock?.displayValue}
              </div>
              <div className="nfl-scoring-body">
                <div className="nfl-scoring-row-top">
                  <LogoImg team={teamComp?.team} className="pbp-team-logo" />
                  {scoreVal && <span className="nfl-scoring-badge">{scoreVal}</span>}
                  <span className="nfl-scoring-score-after">{away?.team?.abbreviation} {p.awayScore} – {home?.team?.abbreviation} {p.homeScore}</span>
                </div>
                <div className="nfl-scoring-text">{p.text}</div>
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  /* ── All Plays view (grouped by drive) ── */
  if (!allDrives.length) {
    return (
      <div className="pbp-wrap">
        {toggle}
        <div className="tp-loading">Play-by-play not available.</div>
      </div>
    );
  }

  const displayDrives = allDrives.slice().reverse();

  return (
    <div className="pbp-wrap">
      {toggle}
      {displayDrives.map((drive, di) => {
        const plays = (drive.plays || []).filter(p => p.text);
        if (!plays.length) return null;
        const teamComp = competitors?.find(c => c.team?.id === drive.team?.id);
        const lastPlay = plays[plays.length - 1];
        return (
          <div key={drive.id || di} className="pbp-group">
            <div className="pbp-group-header">
              <TeamLink sport="nfl" team={teamComp?.team || drive.team} className="pbp-team-link">
                <LogoImg team={teamComp?.team || drive.team} className="pbp-team-logo" />
                <span>{drive.team?.abbreviation}</span>
              </TeamLink>
              <span className="pbp-group-label">{drive.description}</span>
              {lastPlay && <span className="pbp-score">{away?.team?.abbreviation} {lastPlay.awayScore} · {home?.team?.abbreviation} {lastPlay.homeScore}</span>}
            </div>
            {plays.map((p, pi) => (
              <div key={p.id || pi} className={`pbp-play ${p.scoringPlay ? 'pbp-play-scoring' : ''}`}>
                <div className="pbp-play-icon">{p.scoringPlay ? '🏈' : '·'}</div>
                <div className="pbp-play-text">
                  <span className="pbp-play-clock">Q{p.period?.number} {p.clock?.displayValue}</span>
                  {' '}{p.text}
                </div>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function PlayByPlay({ data, competitors, sport }) {
  const [showScoring, setShowScoring] = useState(false);
  const plays = data?.plays || [];

  const away = competitors?.find((c) => c.homeAway === 'away') || competitors?.[0];
  const home = competitors?.find((c) => c.homeAway === 'home') || competitors?.[1];

  // Group plays by period/half-inning
  const groups = [];
  let current = null;
  const filtered = showScoring ? plays.filter((p) => p.scoringPlay) : plays;

  for (const p of filtered) {
    const t = p.type?.type || '';
    const key = p.period?.displayValue || '';

    // Start new group on new inning/period
    if (t === 'start-inning' || t === 'start-period' || !current || current.key !== key) {
      if (current) groups.push(current);
      const teamId = p.team?.id;
      const teamData = competitors?.find((c) => c.team?.id === teamId);
      current = {
        key,
        label: p.text || key,
        teamLogo: teamLogo(teamData?.team),
        teamName: teamData?.team?.shortDisplayName || teamData?.team?.abbreviation,
        plays: [],
        awayScore: p.awayScore,
        homeScore: p.homeScore,
      };
    } else if (t !== 'start-inning' && t !== 'start-period') {
      current.plays.push(p);
      current.awayScore = p.awayScore;
      current.homeScore = p.homeScore;
    }
  }
  if (current) groups.push(current);

  return (
    <div className="pbp-wrap">
      {/* Toggle */}
      <div className="pbp-toggle">
        <button className={`pbp-tog-btn ${!showScoring ? 'pbp-tog-active' : ''}`} onClick={() => setShowScoring(false)}>All Plays</button>
        <button className={`pbp-tog-btn ${showScoring ? 'pbp-tog-active' : ''}`} onClick={() => setShowScoring(true)}>Scoring Plays</button>
      </div>

      {plays.length === 0 && <div className="tp-loading">Play-by-play not available.</div>}

      {groups.slice().reverse().map((g, gi) => (
        <div key={gi} className="pbp-group">
          <div className="pbp-group-header">
            <LogoImg url={g.teamLogo} className="pbp-team-logo" />
            <span className="pbp-group-label">{g.label}</span>
            <span className="pbp-score">{away?.team?.abbreviation} {g.awayScore} · {home?.team?.abbreviation} {g.homeScore}</span>
          </div>
          {g.plays.filter((p) => p.text && p.type?.type !== 'end-inning').map((p) => (
            <div key={p.id} className={`pbp-play ${p.scoringPlay ? 'pbp-play-scoring' : ''}`}>
              <div className="pbp-play-icon">
                {p.scoringPlay ? '🔴' : p.type?.type?.includes('pitch') ? '⚾' : '·'}
              </div>
              <div className="pbp-play-text">{p.text}</div>
            </div>
          ))}
          {g.plays.length === 0 && <div className="pbp-play-text" style={{padding:'8px 12px',color:'var(--text2)'}}>No plays yet.</div>}
        </div>
      ))}
    </div>
  );
}

/* ─── BOX SCORE TAB (unchanged) ─────────────────────── */
const COLS = {
  mlb_batting:  ['AB','R','H','RBI','HR','BB','K','AVG','OBP','SLG'],
  mlb_pitching: ['IP','H','R','ER','BB','K','ERA','PC'],
  nba:          ['MIN','PTS','FG','3PT','FT','REB','AST','TO','STL','BLK','OREB','DREB','PF','+/-'],
  nfl_passing:  ['C/ATT','YDS','AVG','TD','INT','RTG'],
  nfl_rushing:  ['CAR','YDS','AVG','TD','LONG'],
  nfl_receiving:['REC','YDS','AVG','TD','LONG','TGTS'],
  nhl_skater:   ['G','A','+/-','S','SM','HT','BS','TK','GV','PIM','SHFT','TOI'],
  nhl_goalie:   ['SV','GA','SA','SV%','TOI','PIM'],
};
const HL = { mlb: ['H','HR','RBI','ERA'], nba: ['PTS','REB','AST'], nfl: ['YDS','TD'], nhl: ['G','A','SOG'] };

/* ── Convert MLB live boxscore → ESPN-compatible shape for StatsTable ── */
function buildMlbLiveGroups(mlbBoxscore, awayComp, homeComp, espnGroups) {
  if (!mlbBoxscore?.teams) return null;

  const BAT_LABELS = ['AB','R','H','RBI','HR','BB','K','AVG','OBP','SLG'];
  const PIT_LABELS = ['IP','H','R','ER','BB','K','ERA','PC'];

  // game = current-game counting stats; season = season-to-date rate stats
  const fmtBat = (game = {}, season = {}) => [
    String(game.atBats      ?? '—'), String(game.runs        ?? '—'),
    String(game.hits        ?? '—'), String(game.rbi         ?? '—'),
    String(game.homeRuns    ?? '—'), String(game.baseOnBalls ?? '—'),
    String(game.strikeOuts  ?? '—'),
    season.avg ?? game.avg ?? '.---',
    season.obp ?? game.obp ?? '.---',
    season.slg ?? game.slg ?? '.---',
  ];

  const fmtPit = (game = {}, season = {}) => [
    game.inningsPitched ?? '—',
    String(game.hits        ?? '—'), String(game.runs        ?? '—'),
    String(game.earnedRuns  ?? '—'), String(game.baseOnBalls ?? '—'),
    String(game.strikeOuts  ?? '—'),
    season.era ?? game.era ?? '-.--',
    String(game.numberOfPitches ?? game.pitchesThrown ?? '—'),
  ];

  const sn = (full = '') => {
    const parts = full.split(' ');
    return parts.length > 1 ? `${parts[0][0]}. ${parts.slice(1).join(' ')}` : full;
  };

  // Build ESPN-id lookup from ESPN groups so player nav links stay correct
  const normStr = (s) => (s || '').toLowerCase()
    .normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[^a-z]/g, '');
  const espnIds = {};
  for (const grp of (espnGroups || [])) {
    for (const sg of (grp?.statistics || [])) {
      for (const ath of (sg?.athletes || [])) {
        const n = normStr(ath.athlete?.displayName || '');
        if (n && ath.athlete?.id) espnIds[n] = ath.athlete.id;
      }
    }
  }

  const buildGroup = (side, espnComp) => {
    const td = mlbBoxscore.teams[side] || {};
    const pl = td.players || {};

    // Batters in batting-order sequence — exclude pitchers (who don't bat in DH era)
    const PITCHER_POS = new Set(['P','SP','RP','CP','CL','MR','SU']);
    const batterIds = td.batters || [];
    const batters = batterIds
      .map(id => pl[`ID${id}`])
      .filter(p => p && !PITCHER_POS.has(p.position?.abbreviation))
      .map(p => {
        const bo  = parseInt(p.battingOrder ?? '0', 10);
        const isSub = bo > 0 && bo % 100 !== 0;
        const full  = p.person?.fullName || '';
        const mlbId = p.person?.id;
        return {
          athlete: {
            id: espnIds[normStr(full)] || String(mlbId || ''),
            displayName: full,
            shortName: sn(full),
            headshot: mlbId ? `https://img.mlbstatic.com/mlb-photos/image/upload/d_people:generic:headshot:67:current.png/w_213,q_auto:best/v1/people/${mlbId}/headshot/67/current` : null,
          },
          position: { abbreviation: p.position?.abbreviation || '' },
          starter: !isSub,
          didNotPlay: !p.stats?.batting,
          stats: p.stats?.batting ? fmtBat(p.stats.batting, p.seasonStats?.batting || {}) : [],
        };
      });

    const batTotals = fmtBat(td.teamStats?.batting || {}, td.teamStats?.batting || {});

    // Pitchers in appearance order
    const pitcherIds = td.pitchers || [];
    const pitchers = pitcherIds
      .map(id => pl[`ID${id}`]).filter(p => p?.stats?.pitching)
      .map((p, i) => {
        const full = p.person?.fullName || '';
        const mlbId = p.person?.id;
        return {
          athlete: {
            id: espnIds[normStr(full)] || String(mlbId || ''),
            displayName: full,
            shortName: sn(full),
            headshot: mlbId ? `https://img.mlbstatic.com/mlb-photos/image/upload/d_people:generic:headshot:67:current.png/w_213,q_auto:best/v1/people/${mlbId}/headshot/67/current` : null,
          },
          position: { abbreviation: p.position?.abbreviation || 'P' },
          starter: i === 0,
          didNotPlay: false,
          stats: fmtPit(p.stats.pitching, p.seasonStats?.pitching || {}),
        };
      });

    const pitTotals = fmtPit(td.teamStats?.pitching || {}, td.teamStats?.pitching || {});

    return {
      team: espnComp?.team || {},
      statistics: [
        { type: 'batting',  name: 'batting',  labels: BAT_LABELS, athletes: batters,  totals: batTotals  },
        { type: 'pitching', name: 'pitching', labels: PIT_LABELS, athletes: pitchers, totals: pitTotals  },
      ],
    };
  };

  return [buildGroup('away', awayComp), buildGroup('home', homeComp)];
}

function getColKey(sport, type) {
  if (sport === 'mlb') return type === 'pitching' ? 'mlb_pitching' : 'mlb_batting';
  if (sport === 'nba') return 'nba';
  if (sport === 'nhl') return type === 'goalies' ? 'nhl_goalie' : 'nhl_skater';
  if (sport === 'nfl') {
    if (type?.includes('pass')) return 'nfl_passing';
    if (type?.includes('rush')) return 'nfl_rushing';
    return 'nfl_receiving';
  }
  return null;
}

/* ─── Player AB sheet (for Box Score tab) ───────────── */
function PlayerAbsSheet({ playerName, atBats, venueId, teamColor, teamAltColor, onClose }) {
  const [detailAtBat, setDetailAtBat] = useState(null);
  if (!atBats.length) {
    return (
      <div className="ab-modal-overlay" onClick={onClose}>
        <div className="ab-modal" onClick={(e) => e.stopPropagation()}>
          <div className="ab-modal-header">
            <span className="ab-modal-title">{playerName} — ABs</span>
            <button className="ab-modal-close" onClick={onClose}>✕</button>
          </div>
          <div style={{padding:24, color:'var(--text2)', textAlign:'center'}}>No at-bats recorded yet.</div>
        </div>
      </div>
    );
  }
  return (
    <div className="ab-modal-overlay" onClick={onClose}>
      <div className="ab-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ab-modal-header">
          <span className="ab-modal-title">{playerName}</span>
          <button className="ab-modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="ab-modal-pitches" style={{paddingTop:0}}>
          {atBats.map((ab, i) => {
            const result  = ab.result || {};
            const pitches = (ab.playEvents || []).filter((e) => e.type === 'pitch');
            const inning  = ab.about?.inning;
            const half    = ab.about?.halfInning === 'top' ? '▲' : '▼';
            const ev      = pitches.find((e) => e.hitData?.launchSpeed != null)?.hitData?.launchSpeed;
            return (
              <div key={i}
                className={`ab-modal-pitch-row${pitches.length ? ' abs-row-clickable' : ''}`}
                style={{alignItems:'flex-start', paddingTop:12, paddingBottom:12}}
                onClick={pitches.length ? () => setDetailAtBat(ab) : undefined}>
                <div className="abs-inning-chip">{half}{inning}</div>
                <div className="ab-modal-pitch-info">
                  <div style={{display:'flex', alignItems:'center', gap:6, marginBottom:3}}>
                    <span className={`ab-event-badge ab-event-${(result.event||'').toLowerCase().replace(/\s+/g,'')}`}>
                      {result.event}
                    </span>
                    {ev != null && (
                      <span className="abs-ev-chip">{Number(ev).toFixed(1)} mph</span>
                    )}
                  </div>
                  <span className="ab-modal-pitch-result" style={{fontSize:13}}>{result.description}</span>
                  <span className="ab-modal-pitch-detail" style={{fontSize:11}}>
                    {pitches.length} pitch{pitches.length!==1?'es':''}
                    {ab.count && ` · ${ab.count.balls}-${ab.count.strikes}`}
                  </span>
                </div>
                {pitches.length > 0 && <span className="mlb-pbp-chevron">›</span>}
              </div>
            );
          })}
        </div>
      </div>
      {detailAtBat && (
        <AtBatModal
          atBat={detailAtBat}
          venueId={venueId}
          teamColor={teamColor}
          teamAltColor={teamAltColor}
          onClose={() => setDetailAtBat(null)}
        />
      )}
    </div>
  );
}

function StatsTable({ statGroup, sport, allAtBats, onShowAbs, venueId, teamColor, teamAltColor, teamAbbr }) {
  const navigate = useNavigate();
  const labels   = statGroup.labels || [];
  const athletes = statGroup.athletes || [];
  const totals   = statGroup.totals || [];
  const type     = (statGroup.type || statGroup.name || '').toLowerCase();
  const isMlbBat = sport === 'mlb' && type !== 'pitching';
  const showAbs  = isMlbBat && !!allAtBats?.length;
  const key  = getColKey(sport, type);
  const want = key ? COLS[key] : [];
  const cols = want.length
    ? want.map((w) => ({ label: w, index: labels.indexOf(w) })).filter((c) => c.index !== -1)
    : labels.map((l, i) => ({ label: l, index: i })).slice(0, 8);
  const hl = HL[sport] || [];
  if (!athletes.length) return null;

  // Normalize a name for matching (strip diacritics, lowercase, letters only)
  const norm = (s) => (s||'').toLowerCase()
    .normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[^a-z]/g,'');

  const getPlayerAbs = (playerName) => {
    if (!allAtBats?.length || !playerName) return [];
    // Use suffix-aware last name so "Jr." players don't all match each other.
    // e.g. "L. García Jr." → search key "garciajr", not just "jr"
    const SUFFIXES = new Set(['jr','sr','ii','iii','iv','v']);
    const parts = playerName.trim().split(/\s+/);
    const last = parts[parts.length - 1];
    const lastNorm = norm(last);
    const key = SUFFIXES.has(lastNorm) && parts.length >= 2
      ? norm(parts[parts.length - 2]) + lastNorm   // e.g. "garciajr"
      : lastNorm;                                    // e.g. "grisham"
    return allAtBats.filter((ab) => {
      const battFull = norm(ab.matchup?.batter?.fullName || '');
      return battFull.includes(key);
    });
  };

  return (
    <div className="bsp-table-wrap">
      <table className="bsp-table">
        <thead>
          <tr>
            <th className="bsp-th bsp-th-player">
              {sport === 'mlb'
                ? (type === 'pitching' ? `Pitchers` : `Batters`) + (teamAbbr ? ` - ${teamAbbr}` : '')
                : sport === 'nfl'
                ? `${type.charAt(0).toUpperCase()}${type.slice(1)}${teamAbbr ? ` - ${teamAbbr}` : ''}`
                : sport === 'nhl'
                ? (type === 'goalies' ? 'Goalies' : type === 'defenses' ? 'Defensemen' : 'Forwards') + (teamAbbr ? ` - ${teamAbbr}` : '')
                : sport === 'nba'
                ? 'starters'
                : (type === 'pitching' ? 'PITCHERS' : 'HITTERS')}
            </th>
            {cols.map((c) => <th key={c.label} className="bsp-th">{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {athletes.map((a, i) => {
            const player = a.athlete || {};
            const stats  = a.stats || [];
            const dnp    = a.didNotPlay || !stats.length;
            const isSub  = isMlbBat && a.starter === false;
            const playerName = player.displayName || player.shortName || '';
            const playerAbs  = showAbs ? getPlayerAbs(playerName) : [];
            return (
              <tr key={i}
                className={`bsp-tr ${dnp ? 'bsp-dnp' : ''} ${player.id ? 'bsp-tr-clickable' : ''} ${isSub ? 'bsp-tr-sub' : ''}`}
                onClick={() => player.id && navigate(`/player/${sport}/${player.id}`)}>
                <td className="bsp-td bsp-td-player">
                  <div className="bsp-player-cell">
                    {player.headshot && (
                      <img src={player.headshot} alt="" className="bsp-player-headshot"
                        onError={e => { e.target.style.display='none'; }} />
                    )}
                    <span className={`bsp-player-name${isSub ? ' bsp-player-sub-name' : ''}`}>
                      {player.shortName || player.displayName}
                    </span>
                    {a.position?.abbreviation && (
                      <span className="bsp-player-pos">{a.position.abbreviation}</span>
                    )}
                    {showAbs && playerAbs.length > 0 && (
                      <button className="abs-pill" onClick={(e) => {
                        e.stopPropagation();
                        onShowAbs?.({ name: playerName, atBats: playerAbs });
                      }}>
                        {playerAbs.length} AB{playerAbs.length !== 1 ? 's' : ''}
                      </button>
                    )}
                  </div>
                </td>
                {dnp
                  ? <td className="bsp-td" colSpan={cols.length} style={{color:'var(--text2)',fontStyle:'italic',fontSize:11}}>DNP</td>
                  : cols.map((c) => {
                    const val = stats[c.index] ?? '—';
                    const isZero = val === '0' || val === '.000' || val === '.---';
                    const isHl = hl.includes(c.label);
                    return (
                      <td key={c.label}
                        className={`bsp-td${isHl ? ' bsp-hl' : ''}${isZero ? ' bsp-zero' : ''}`}>
                        {val}
                      </td>
                    );
                  })}
              </tr>
            );
          })}
          {totals.length > 0 && (
            <tr className="bsp-totals">
              <td className="bsp-td bsp-td-player bsp-totals-label">TEAM</td>
              {cols.map((c) => <td key={c.label} className="bsp-td">{totals[c.index] ?? ''}</td>)}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/* ── MLB batting/fielding notes (2B, HR, RBI, DP, etc.) ──────────── */
function MLBGameNotes({ details }) {
  if (!details?.length) return null;
  const batting  = details.find((d) => d.name === 'battingDetails');
  const fielding = details.find((d) => d.name === 'fieldingDetails');
  const sections = [batting, fielding].filter(Boolean);
  if (!sections.length) return null;
  return (
    <div className="bsp-mlb-notes">
      {sections.map((section) => (
        <div key={section.name} className="bsp-notes-section">
          <div className="bsp-notes-heading">{section.displayName?.toUpperCase()}</div>
          {(section.stats || []).map((stat) => (
            <div key={stat.abbreviation} className="bsp-notes-row">
              <span className="bsp-notes-label">{stat.shortDisplayName || stat.abbreviation}:</span>
              <span className="bsp-notes-value">{stat.displayValue}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function TeamStats({ group, sport, teamDetails, allAtBats, onShowAbs, venueId, teamColor, teamAltColor }) {
  const team  = group?.team || {};
  const stats = group?.statistics || [];

  if (sport === 'nba') {
    const statGroup = stats[0];
    if (!statGroup) return null;
    return (
      <div className="bs-team-stats">
        <NbaBoxScore statGroup={statGroup} />
      </div>
    );
  }

  if (sport === 'nfl') {
    // NFL: show passing, rushing, receiving groups separately
    const NFL_GROUPS = ['passing','rushing','receiving','defensive','kicking','punting','kickReturns','puntReturns'];
    const groups = NFL_GROUPS.map(n => stats.find(s => (s.type||s.name) === n)).filter(Boolean);
    return (
      <div className="bs-team-stats">
        {groups.map((sg, i) => (
          <div key={sg.name || i} className="bs-stat-section" style={{marginTop: i > 0 ? 14 : 0}}>
            <StatsTable statGroup={sg} sport={sport} teamAbbr={team.abbreviation} />
          </div>
        ))}
      </div>
    );
  }

  if (sport === 'nhl') {
    // NHL: forwards, defensemen, goalies
    const NHL_GROUPS = ['forwards', 'defenses', 'goalies'];
    const groups = NHL_GROUPS.map(n => stats.find(s => (s.type||s.name) === n)).filter(Boolean);
    return (
      <div className="bs-team-stats">
        {groups.map((sg, i) => (
          <div key={sg.name || i} className="bs-stat-section" style={{marginTop: i > 0 ? 14 : 0}}>
            <StatsTable statGroup={sg} sport={sport} teamAbbr={team.abbreviation} />
          </div>
        ))}
      </div>
    );
  }

  const batting  = stats.find((s) => (s.type||s.name) === 'batting')  || stats[0];
  const pitching = stats.find((s) => (s.type||s.name) === 'pitching') || stats[1];
  return (
    <div className="bs-team-stats">
      {batting && (
        <div className="bs-stat-section">
          <StatsTable statGroup={batting} sport={sport}
            allAtBats={allAtBats} onShowAbs={onShowAbs}
            venueId={venueId} teamColor={teamColor} teamAltColor={teamAltColor}
            teamAbbr={team.abbreviation} />
          {sport === 'mlb' && <MLBGameNotes details={teamDetails} />}
        </div>
      )}
      {pitching && (
        <div className="bs-stat-section" style={{marginTop: 16}}>
          <StatsTable statGroup={pitching} sport={sport}
            teamAbbr={team.abbreviation} />
        </div>
      )}
    </div>
  );
}

/* ─── Line Score ─────────────────────────────────────── */
/* mlbInnings: [{num,away:{runs,hits,errors},home:{...}}]
   mlbTotals:  {away:{runs,hits,errors}, home:{...}} */
function LineScore({ competitors, sport, mlbInnings, mlbTotals }) {
  if (!['mlb','milb','nhl'].includes(sport)) return null;

  const sorted = [...competitors].sort((a,b) => a.homeAway==='away' ? -1 : b.homeAway==='away' ? 1 : 0);

  // Prefer MLB innings data for MLB games
  const useMLB = (sport === 'mlb' || sport === 'milb') && mlbInnings?.length > 0;

  const maxPeriods = useMLB
    ? Math.max(mlbInnings.length, 9)
    : Math.max(...sorted.map((c) => (c.linescores||[]).length), sport === 'mlb' ? 9 : 3);
  const cols = Array.from({length: maxPeriods}, (_,i) => i+1);

  return (
    <div className="bsp-linescore-wrap">
      <table className="bsp-linescore">
        <thead>
          <tr>
            <th className="bsp-ls-th bsp-ls-team-col" />
            {cols.map((n) => <th key={n} className="bsp-ls-th">{n}</th>)}
            <th className="bsp-ls-th bsp-ls-rhe">R</th>
            <th className="bsp-ls-th bsp-ls-rhe">H</th>
            <th className="bsp-ls-th bsp-ls-rhe">E</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((c) => {
            const side = c.homeAway; // 'away' or 'home'
            const tot  = mlbTotals?.[side];
            return (
              <tr key={c.team?.id}>
                <td className="bsp-ls-td bsp-ls-team-col">
                  <TeamLink sport={sport} team={c.team} className="bsp-ls-team-link">
                    <LogoImg team={c.team} className="bsp-ls-logo" />
                    <span className="bsp-ls-abbr">{c.team?.abbreviation}</span>
                  </TeamLink>
                </td>
                {cols.map((_,i) => {
                  const inning = useMLB ? mlbInnings[i] : null;
                  const val = useMLB
                    ? (inning ? (inning[side]?.runs ?? '—') : '—')
                    : (c.linescores?.[i]?.displayValue ?? '—');
                  return <td key={i} className="bsp-ls-td">{val}</td>;
                })}
                <td className="bsp-ls-td bsp-ls-rhe bsp-ls-bold">{(useMLB ? tot?.runs : null) ?? c.score ?? '0'}</td>
                <td className="bsp-ls-td bsp-ls-rhe">{(useMLB ? tot?.hits : null) ?? c.hits ?? '0'}</td>
                <td className="bsp-ls-td bsp-ls-rhe">{(useMLB ? tot?.errors : null) ?? c.errors ?? '0'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ─── Game Header ────────────────────────────────────── */
/* Compact MLB.com-style game header */
function GameHeader({ competitors, status, sport, mlbTotals, mlbInningDisplay, miLBLevel }) {
  const away = competitors?.find((c) => c.homeAway === 'away') || competitors?.[0];
  const home = competitors?.find((c) => c.homeAway === 'home') || competitors?.[1];
  const isLive  = status?.type?.state === 'in';
  const isFinal = status?.type?.state === 'post';
  const isPre   = status?.type?.state === 'pre';
  const shortDetail = status?.type?.shortDetail || '';

  const awayScore = mlbTotals?.away?.runs ?? getScore(away);
  const homeScore = mlbTotals?.home?.runs ?? getScore(home);

  const centerLabel = isFinal ? finalStatusLabel(status, false)
    : isPre   ? null
    : mlbInningDisplay || shortDetail;

  // For pre-game, extract date + time from shortDetail
  // ESPN formats: "7:10 PM EDT"  |  "7/3 - 4:05 PM EDT"  |  "Sat, Jul 5 · 1:05 PM EDT"
  const gameDate = (() => {
    if (!isPre) return null;
    if (shortDetail.includes(' - ')) {
      const idx = shortDetail.indexOf(' - ');
      return { date: shortDetail.slice(0, idx).trim(), time: shortDetail.slice(idx + 3).trim() };
    }
    if (shortDetail.includes('·')) {
      const [datePart, timePart] = shortDetail.split('·').map(s => s.trim());
      return { date: datePart, time: timePart };
    }
    return { date: null, time: shortDetail };
  })();

  const rec = (c) => c?.records?.[0]?.displayValue || c?.record?.[0]?.displayValue || '';
  const standing = (c) => c?.records?.find(r => r.type === 'vsconf' || r.name === 'vs. Conf.')?.summary || null;

  return (
    <div className="bsp-gh">
      {miLBLevel && (
        <div className="bsp-gh-milb-level">
          <span className="milb-level-badge">{miLBLevel}</span>
        </div>
      )}
      {/* Away */}
      <TeamLink sport={sport} team={away?.team} className="bsp-gh-team bsp-gh-away">
        <div className="bsp-gh-text">
          <span className="bsp-gh-name bsp-gh-name-full">{away?.team?.displayName}</span>
          <span className="bsp-gh-name bsp-gh-name-abbr">{away?.team?.abbreviation}</span>
          <span className="bsp-gh-rec">{rec(away)}</span>
        </div>
        <LogoImg team={away?.team} className="bsp-gh-logo" />
        {(!isPre) && <span className={`bsp-gh-score${away?.winner ? ' bsp-gh-winner' : ''}`}>{awayScore ?? '—'}</span>}
      </TeamLink>

      {/* Center */}
      <div className="bsp-gh-center">
        {isPre ? (
          <>
            {gameDate?.date && <span className="bsp-gh-date">{gameDate.date}</span>}
            <span className="bsp-gh-time">{gameDate?.time || shortDetail}</span>
          </>
        ) : (
          <>
            {isLive && <span className="live-dot" style={{marginBottom:4}}/>}
            <span className={`bsp-gh-status${isLive ? ' bsp-gh-live' : ''}`}>{centerLabel}</span>
          </>
        )}
      </div>

      {/* Home */}
      <TeamLink sport={sport} team={home?.team} className="bsp-gh-team bsp-gh-home">
        {(!isPre) && <span className={`bsp-gh-score${home?.winner ? ' bsp-gh-winner' : ''}`}>{homeScore ?? '—'}</span>}
        <LogoImg team={home?.team} className="bsp-gh-logo" />
        <div className="bsp-gh-text bsp-gh-text-right">
          <span className="bsp-gh-name bsp-gh-name-full">{home?.team?.displayName}</span>
          <span className="bsp-gh-name bsp-gh-name-abbr">{home?.team?.abbreviation}</span>
          <span className="bsp-gh-rec">{rec(home)}</span>
        </div>
      </TeamLink>
    </div>
  );
}

/* ─── Main Page ──────────────────────────────────────── */
export default function BoxScorePage() {
  const { sport } = useParams();
  if (isSoccer(sport)) return <SoccerMatch />;
  return <LeagueBoxScorePage />;
}

function LeagueBoxScorePage() {
  const { sport, gameId } = useParams();
  const navigate = useNavigate();
  const { data, loading, error } = useBoxScore(sport, gameId);
  const location = useLocation();
  const [activeTab, setActiveTab] = useState(() => location.state?.tab || 'Gamecast');
  const [bsTeam, setBsTeam] = useState(0);

  // Lineup state (MLB pre-game only)
  const [lineups, setLineups] = useState({ away: null, home: null });
  const [lineupLoading, setLineupLoading] = useState({ away: false, home: false });
  const [pitcherMlbIds, setPitcherMlbIds] = useState({ away: null, home: null, awayName: '', homeName: '' });

  // MLB live game PK (for pitch tracker + live scoring)
  const [mlbGamePk, setMlbGamePk] = useState(null);
  // AB sheet state (Box Score tab)
  const [playerAbsData, setPlayerAbsData] = useState(null); // {name, atBats[]}

  const isMiLB = sport === 'milb';

  // For MiLB: gamePk is the URL gameId directly — set immediately
  useEffect(() => {
    if (isMiLB && gameId) setMlbGamePk(parseInt(gameId, 10));
  }, [isMiLB, gameId]);

  // Pull live innings + score from MLB feed for MLB and MiLB games
  const mlbFeed = useMlbLiveFeed(mlbGamePk, sport === 'mlb' || isMiLB);
  const mlbInnings       = mlbFeed.innings           || [];
  const mlbTotals        = mlbFeed.linescoreTotals   || {};
  const mlbInningDisplay = mlbFeed.inningDisplay     || '';

  // For MiLB: build all competitor/status data from the live feed (no ESPN data)
  const _miLBComp  = isMiLB ? buildMiLBComp(mlbFeed.raw) : null;
  const _espnComp  = data?.header?.competitions?.[0];
  const comp       = _miLBComp ?? _espnComp;
  const comps      = comp?.competitors || [];
  const status     = comp?.status;
  const isLive = status?.type?.state === 'in';
  const isFinal = status?.type?.state === 'post';
  const players      = data?.boxscore?.players || [];
  const bsTeams      = data?.boxscore?.teams   || [];  // contains .details with batting/fielding notes
  const situation    = data?.situation;
  const rosters      = data?.rosters || [];

  const away = comps.find((c) => c.homeAway === 'away') || comps[0];
  const home = comps.find((c) => c.homeAway === 'home') || comps[1];
  const awayGroup   = players.find((p) => p.team?.id === away?.team?.id) || players[0];
  const homeGroup   = players.find((p) => p.team?.id === home?.team?.id) || players[1];
  const groups      = [awayGroup, homeGroup].filter(Boolean);
  // Team details (batting/fielding notes) keyed by team id
  const awayDetails = bsTeams.find((t) => t.team?.id === away?.team?.id)?.details || [];
  const homeDetails = bsTeams.find((t) => t.team?.id === home?.team?.id)?.details || [];
  const groupDetails = [awayDetails, homeDetails];

  // MiLB always uses live feed groups; MLB uses them only when live
  const mlbLiveGroups = (
    ((isLive && sport === 'mlb') || isMiLB) && mlbFeed.raw?.liveData?.boxscore
  ) ? buildMlbLiveGroups(mlbFeed.raw.liveData.boxscore, away, home, groups)
    : null;
  const activeGroups = mlbLiveGroups || groups;

  const isPre = status?.type?.state === 'pre';

  // Fetch MLB batting lineups for pre-game pages
  useEffect(() => {
    if (!isPre || sport !== 'mlb' || !data) return;

    const awayTeam = away?.team;
    const homeTeam = home?.team;
    if (!awayTeam || !homeTeam) return;

    const gameDate = comp?.date?.slice(0, 10); // "YYYY-MM-DD"
    if (!gameDate) return;

    const ctrl = new AbortController();
    let cancelled = false;

    setLineups({ away: null, home: null });
    setLineupLoading({ away: true, home: true });

    getMlbGameForDate(gameDate, awayTeam.displayName, homeTeam.displayName).then(async (mlbGame) => {
      if (cancelled || !mlbGame) {
        setLineupLoading({ away: false, home: false });
        return;
      }

      // Set probable pitchers from this game (getMlbGameForDate hydrates probablePitcher
      // and handles both the ESPN UTC date AND the previous day for West Coast games)
      setPitcherMlbIds({
        away: mlbGame.teams?.away?.probablePitcher?.id ?? null,
        home: mlbGame.teams?.home?.probablePitcher?.id ?? null,
        awayName: mlbGame.teams?.away?.probablePitcher?.fullName || '',
        homeName: mlbGame.teams?.home?.probablePitcher?.fullName || '',
      });

      const awayId = mlbGame.teams?.away?.team?.id;
      const homeId = mlbGame.teams?.home?.team?.id;

      const confirmedAway = mlbGame.lineups?.awayPlayers;
      const confirmedHome = mlbGame.lineups?.homePlayers;

      // Fetch both sides in parallel (confirmed if available, else projected)
      const [awayResult, homeResult] = await Promise.allSettled([
        confirmedAway?.length > 0
          ? Promise.resolve({ players: confirmedAway, confirmed: true, fromDate: null })
          : awayId ? getProjectedLineup(awayId, ctrl.signal) : Promise.resolve({ players: [], confirmed: false, fromDate: null }),
        confirmedHome?.length > 0
          ? Promise.resolve({ players: confirmedHome, confirmed: true, fromDate: null })
          : homeId ? getProjectedLineup(homeId, ctrl.signal) : Promise.resolve({ players: [], confirmed: false, fromDate: null }),
      ]);

      if (cancelled) return;
      setLineups({
        away: awayResult.status === 'fulfilled' ? awayResult.value : { players: [], confirmed: false, fromDate: null },
        home: homeResult.status === 'fulfilled' ? homeResult.value : { players: [], confirmed: false, fromDate: null },
      });
      setLineupLoading({ away: false, home: false });
    }).catch(() => {
      if (!cancelled) setLineupLoading({ away: false, home: false });
    });

    return () => { cancelled = true; ctrl.abort(); };
  }, [isPre, sport, data, gameId]);

  // Resolve MLB gamePk for live pitch tracker (not needed for MiLB — set directly above)
  useEffect(() => {
    if (sport !== 'mlb' || !data) return;
    const awayTeam = away?.team;
    const homeTeam = home?.team;
    const gameDate = comp?.date?.slice(0, 10);
    if (!awayTeam || !homeTeam || !gameDate) return;
    getMlbGameForDate(gameDate, awayTeam.displayName, homeTeam.displayName)
      .then((game) => { if (game?.gamePk) setMlbGamePk(game.gamePk); })
      .catch(() => {});
  }, [sport, data, gameId]);

  // Auto-select best tab only if no tab was passed via navigation state
  useEffect(() => {
    if ((!loading || isMiLB) && !location.state?.tab) {
      if (isPre && !isMiLB) setActiveTab('Preview');
      else if (sport === 'nhl') setActiveTab('Gamecast');
      else if (isFinal) setActiveTab('Box Score');
      else if (isLive && (sport === 'mlb' || isMiLB)) setActiveTab('Live');
      else if (isMiLB) setActiveTab('Box Score');
      else setActiveTab('Gamecast');
    }
  }, [loading, isLive, isPre, sport]);

  const tabs = (isPre && !isMiLB)
    ? ['Preview']
    : sport === 'nhl'
    ? ['Gamecast', 'Box Score', 'Play-by-Play']
    : (isLive && (sport === 'mlb' || isMiLB))
    ? ['Live', 'Box Score', 'Play-by-Play', 'Scoring Plays']
    : isLive
    ? ['Gamecast', 'Box Score', 'Play-by-Play']
    : ['Box Score', 'Play-by-Play', 'Scoring Summary'];

  return (
    <div className="bsp-page">

      {(loading && !isMiLB) && <div className="tp-loading">Loading…</div>}
      {(isMiLB && !mlbFeed.raw) && <div className="tp-loading">Loading…</div>}
      {error && !isMiLB && <div className="error-banner">{error}</div>}

      {(!loading || isMiLB) && !error && (data || isMiLB) && comp && (
        <>
          <GameHeader competitors={comps} status={status} sport={sport}
            mlbTotals={mlbInnings.length > 0 ? mlbTotals : null}
            mlbInningDisplay={mlbInningDisplay}
            miLBLevel={isMiLB ? levelShort(mlbFeed.raw?.gameData?.sport?.id) : null} />

          {/* Tabs — hidden when only one tab (pre-game Preview) */}
          {tabs.length > 1 && (
            <div className="bsp-tabs-row">
              {tabs.map((tab) => (
                <button
                  key={tab}
                  className={`bsp-tab-btn ${activeTab === tab ? 'bsp-tab-btn-active' : ''}`}
                  onClick={() => setActiveTab(tab)}
                >
                  {tab}
                </button>
              ))}
            </div>
          )}

          {/* Tab content */}
          <div className="bsp-tab-content">
            {activeTab === 'Preview' && (
              <PreviewTab data={data} competitors={comps} status={status} sport={sport}
                lineups={lineups} lineupLoading={lineupLoading} pitcherMlbIds={pitcherMlbIds} />
            )}

            {(activeTab === 'Gamecast' || activeTab === 'Live') && (
              (sport === 'mlb' || isMiLB)
                ? <MlbGamecast data={data} rosters={rosters} situation={situation} competitors={comps} status={status} mlbGamePk={mlbGamePk} homeTeam={home} />
                : sport === 'nhl'
                ? <NhlGamecast data={data} comp={comp} competitors={comps} status={status} />
                : sport === 'nfl'
                ? <NflGamecast data={data} situation={situation} competitors={comps} status={status} />
                : sport === 'nba' && status?.type?.state === 'in'
                ? <NbaGamecast data={data} competitors={comps} onShowAll={() => setActiveTab('Play-by-Play')} />
                : <GenericGamecast data={data} situation={situation} competitors={comps} status={status} sport={sport} />
            )}

            {(activeTab === 'Scoring Summary' || activeTab === 'Scoring Plays') && (
              (sport === 'mlb' || isMiLB) && mlbGamePk
                ? <MlbScoringSummary mlbGamePk={mlbGamePk}
                    venueId={home?.team?.id}
                    teamColor={home?.team?.color}
                    teamAltColor={home?.team?.alternateColor} />
                : <GenericGamecast data={data} situation={situation} competitors={comps} status={status} sport={sport} />
            )}

            {activeTab === 'Box Score' && (
              <div className="bs-clean-wrap">
                {/* Line score */}
                <LineScore competitors={comps} sport={sport}
                  mlbInnings={mlbInnings} mlbTotals={mlbTotals} />

                {/* Team selector — clean segmented pill */}
                {activeGroups.length > 1 && (
                  <div className="bs-team-seg">
                    {[0, 1].map((idx) => {
                      const team = idx === 0 ? away : home;
                      const active = bsTeam === idx;
                      return (
                        <button key={idx}
                          className={`bs-team-seg-btn ${active ? 'bs-team-seg-active' : ''}`}
                          onClick={() => setBsTeam(idx)}
                          style={active ? { '--seg-color': team?.team?.color ? `#${team.team.color}` : 'var(--accent)' } : {}}>
                          <LogoImg team={team?.team} className="bs-seg-logo" />
                          <span>{team?.team?.abbreviation || (idx === 0 ? 'Away' : 'Home')}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {playerAbsData && (
                  <PlayerAbsSheet
                    playerName={playerAbsData.name}
                    atBats={playerAbsData.atBats}
                    venueId={home?.team?.id}
                    teamColor={home?.team?.color}
                    teamAltColor={home?.team?.alternateColor}
                    onClose={() => setPlayerAbsData(null)}
                  />
                )}

                {activeGroups[bsTeam] && (
                  <TeamStats
                    group={activeGroups[bsTeam]} sport={sport} teamDetails={groupDetails[bsTeam]}
                    allAtBats={mlbFeed.allAtBats || []}
                    onShowAbs={setPlayerAbsData}
                    venueId={home?.team?.id}
                    teamColor={home?.team?.color}
                    teamAltColor={home?.team?.alternateColor}
                  />
                )}
                {!activeGroups.length && <div className="empty-state"><div className="empty-icon">📋</div><p>Box score not available yet.</p></div>}
              </div>
            )}

            {activeTab === 'Play-by-Play' && (
              sport === 'mlb' && mlbGamePk
                ? <MlbGameSummary
                    mlbGamePk={mlbGamePk}
                    venueId={home?.team?.id}
                    teamColor={home?.team?.color}
                    teamAltColor={home?.team?.alternateColor}
                  />
                : sport === 'nfl'
                ? <NflPlayByPlay data={data} competitors={comps} />
                : sport === 'nhl'
                ? <NhlPbpTab data={data} competitors={comps} status={status} />
                : sport === 'nba'
                ? <NbaPlayByPlay data={data} competitors={comps} />
                : <PlayByPlay data={data} competitors={comps} sport={sport} />
            )}
          </div>
        </>
      )}
    </div>
  );
}
