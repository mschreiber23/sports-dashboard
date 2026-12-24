import { Fragment } from 'react';
import { useNavigate } from 'react-router-dom';
import { NBA_BOX_COLUMNS } from '../utils/nbaGamecast';

/* Basketball box score. Headers stay in this order.
   FT is free throws made-attempted (4-5). TO is turnovers.
   Shooting sits right after the main counting stats so a phone
   can show the line without a long sideways scroll. */
const COLS = ['MIN', 'PTS', 'REB', 'AST', 'FG', '3PT', 'FT', 'STL', 'BLK', 'TO', 'OREB', 'DREB', 'PF', '+/-']
  .map((key) => NBA_BOX_COLUMNS.find((col) => col.key === key))
  .filter(Boolean);
const HIGHLIGHT = new Set(['PTS', 'REB', 'AST']);
const SHOT = new Set(['FG', '3PT', 'FT']);

function reasonLabel(reason) {
  if (!reason) return '';
  return reason.toLowerCase().replace(/(^|\s)\S/g, (ch) => ch.toUpperCase());
}

function headshotSrc(player) {
  const shot = player?.headshot;
  if (typeof shot === 'string') return shot;
  return shot?.href || '';
}

function PlayerHeadshot({ player }) {
  const src = headshotSrc(player);
  if (!src) return null;
  return (
    <img
      src={src}
      alt=""
      className="bsp-player-headshot"
      onError={(event) => { event.currentTarget.style.display = 'none'; }}
    />
  );
}

function PlayerCells({ athlete, cols }) {
  const player = athlete.athlete || {};
  const stats = athlete.stats || [];
  const pos = athlete.position?.abbreviation || player.position?.abbreviation || '';
  return (
    <>
      <td className="bsp-td bsp-td-player">
        <div className="bsp-player-cell">
          <PlayerHeadshot player={player} />
          <span className="bsp-player-name">{player.shortName || player.displayName}</span>
          {pos && <span className="bsp-nba-pos">{pos}</span>}
          {player.jersey && <span className="bsp-nba-num">#{player.jersey}</span>}
        </div>
      </td>
      {cols.map((col) => {
        const val = stats[col.index] ?? '—';
        const isZero = val === '0' || val === '0-0';
        return (
          <td key={col.key} className={`bsp-td${HIGHLIGHT.has(col.key) ? ' bsp-hl' : ''}${isZero ? ' bsp-zero' : ''}${SHOT.has(col.key) ? ' bsp-shot' : ''}`}>
            {val}
          </td>
        );
      })}
    </>
  );
}

export default function NbaBoxScore({ statGroup }) {
  const navigate = useNavigate();
  const labels = statGroup?.labels || [];
  const athletes = statGroup?.athletes || [];
  const totals = statGroup?.totals || [];
  const cols = COLS
    .map((col) => ({ ...col, index: labels.indexOf(col.key) }))
    .filter((col) => col.index !== -1);

  const played = athletes.filter((athlete) => !athlete.didNotPlay && (athlete.stats || []).length);
  const starters = played.filter((athlete) => athlete.starter);
  const bench = played.filter((athlete) => !athlete.starter);
  const dnp = athletes.filter((athlete) => athlete.didNotPlay);
  const sections = [
    starters.length ? ['Starters', starters] : null,
    bench.length ? ['Bench', bench] : null,
  ].filter(Boolean);

  const open = (athlete) => {
    const id = athlete.athlete?.id;
    if (id) navigate(`/player/nba/${id}`);
  };

  if (!sections.length && !dnp.length) return null;

  return (
    <div className="bsp-nba">
      {sections.length > 0 && (
        <div className="bsp-table-wrap">
          <table className="bsp-table">
            <thead>
              <tr>
                <th className="bsp-th bsp-th-player">{sections[0][0]}</th>
                {cols.map((col) => <th key={col.key} className={`bsp-th${SHOT.has(col.key) ? ' bsp-shot' : ''}`}>{col.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {sections[0][1].map((athlete, i) => (
                <tr key={athlete.athlete?.id || i} className={`bsp-tr${athlete.athlete?.id ? ' bsp-tr-clickable' : ''}`} onClick={() => open(athlete)}>
                  <PlayerCells athlete={athlete} cols={cols} />
                </tr>
              ))}
              {sections.slice(1).map(([label, rows]) => (
                <Fragment key={label}>
                  <tr className="bsp-nba-divider">
                    <td className="bsp-td bsp-td-player">{label}</td>
                    {cols.map((col) => <td key={col.key} className="bsp-td" />)}
                  </tr>
                  {rows.map((athlete, i) => (
                    <tr key={athlete.athlete?.id || i} className={`bsp-tr${athlete.athlete?.id ? ' bsp-tr-clickable' : ''}`} onClick={() => open(athlete)}>
                      <PlayerCells athlete={athlete} cols={cols} />
                    </tr>
                  ))}
                </Fragment>
              ))}
              {totals.length > 0 && (
                <tr className="bsp-totals">
                  <td className="bsp-td bsp-td-player bsp-totals-label">team</td>
                  {cols.map((col) => <td key={col.key} className="bsp-td">{totals[col.index] ?? ''}</td>)}
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {dnp.length > 0 && (
        <div className="bsp-nba-dnp">
          <div className="bsp-nba-dnp-label">did not play</div>
          {dnp.map((athlete) => {
            const player = athlete.athlete || {};
            const reason = reasonLabel(athlete.reason);
            return (
              <button
                key={player.id || player.displayName}
                type="button"
                className="bsp-nba-dnp-row"
                onClick={() => open(athlete)}
              >
                <PlayerHeadshot player={player} />
                <span className="bsp-nba-dnp-name">{player.shortName || player.displayName}</span>
                {reason && <span className="bsp-nba-dnp-reason">{reason}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
