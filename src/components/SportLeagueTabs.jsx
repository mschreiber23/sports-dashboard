import { isSoccer, readLastSoccerLeague, rememberSoccerLeague, SOCCER_LEAGUES } from '../utils/soccerLeagues';
import useSoccerEnabled from '../hooks/useSoccerEnabled';

const BASE_SPORTS = [
  { key: 'mlb', label: 'MLB' },
  { key: 'nba', label: 'NBA' },
  { key: 'nfl', label: 'NFL' },
  { key: 'nhl', label: 'NHL' },
];

function gameCountLabel(count) {
  return count === 1 ? '1 game' : `${count} games`;
}

function TabLabel({ label, count }) {
  return (
    <span className="ts-tab-stack">
      <span>{label}</span>
      {count != null && <span className="ts-tab-games">{gameCountLabel(count)}</span>}
    </span>
  );
}

export default function SportLeagueTabs({ activeSport, onChange, gameCount = null }) {
  const soccerOn = useSoccerEnabled();
  const soccer = soccerOn && isSoccer(activeSport);
  const showCount = Number.isFinite(gameCount);

  const pick = (sport) => {
    if (isSoccer(sport)) rememberSoccerLeague(sport);
    onChange(sport);
  };

  return (
    <>
      <div className="scores-sport-tabs">
        {BASE_SPORTS.map((sport) => (
          <button
            key={sport.key}
            type="button"
            className={`ts-tab ${activeSport === sport.key ? 'ts-tab-active' : ''}`}
            onClick={() => pick(sport.key)}
          >
            <TabLabel label={sport.label} count={showCount && activeSport === sport.key ? gameCount : null} />
          </button>
        ))}
        {soccerOn && (
          <button
            type="button"
            className={`ts-tab ${soccer ? 'ts-tab-active' : ''}`}
            onClick={() => pick(soccer ? activeSport : readLastSoccerLeague())}
          >
            Soccer
          </button>
        )}
      </div>
      {soccer && (
        <div className="scores-sport-tabs soccer-league-tabs">
          {SOCCER_LEAGUES.map((league) => (
            <button
              key={league.key}
              type="button"
              className={`ts-tab ${activeSport === league.key ? 'ts-tab-active' : ''}`}
              onClick={() => pick(league.key)}
            >
              <TabLabel label={league.short} count={showCount && activeSport === league.key ? gameCount : null} />
            </button>
          ))}
        </div>
      )}
    </>
  );
}
