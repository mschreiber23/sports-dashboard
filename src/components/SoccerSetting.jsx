import useSoccerEnabled from '../hooks/useSoccerEnabled';
import { setSoccerEnabled } from '../utils/soccerPref';

export default function SoccerSetting() {
  const on = useSoccerEnabled();

  return (
    <section className="me-section">
      <div className="me-section-title">Sports</div>
      <div className="nhl-alert-card">
        <div className="nhl-alert-row">
          <div>
            <div className="nhl-alert-title">Soccer</div>
            <div className="nhl-alert-sub">Scores, teams, and players across the site.</div>
          </div>
          <button
            type="button"
            className={`nhl-alert-switch${on ? ' on' : ''}`}
            aria-pressed={on}
            aria-label="Show soccer"
            onClick={() => setSoccerEnabled(!on)}
          >
            <i />
          </button>
        </div>
      </div>
    </section>
  );
}
