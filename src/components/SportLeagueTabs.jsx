import { isSoccer, readLastSoccerLeague, rememberSoccerLeague, SOCCER_LEAGUES } from '../utils/soccerLeagues';

const BASE_SPORTS = [
  { key: 'mlb', label: 'MLB' },
  { key: 'nba', label: 'NBA' },
  { key: 'nfl', label: 'NFL' },
  { key: 'nhl', label: 'NHL' },
];

export default function SportLeagueTabs({ activeSport, onChange }) {
  const soccer = isSoccer(activeSport);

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
            {sport.label}
          </button>
        ))}
        <button
          type="button"
          className={`ts-tab ${soccer ? 'ts-tab-active' : ''}`}
          onClick={() => pick(soccer ? activeSport : readLastSoccerLeague())}
        >
          Soccer
        </button>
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
              {league.short}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
