import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  disableNhlAlert,
  enableNhlAlert,
  iosNeedsHomeScreen,
  lockScreenSenderReady,
  nhlAlertEnabled,
} from '../utils/webPush';

function statusCopy({ on, pushState, blocked, unsupported, lockScreen, homeScreen }) {
  if (unsupported) return 'This browser can’t send phone alerts.';
  if (blocked) return 'Notifications are blocked. On iPhone, allow them in Settings → Notifications → Shribely.';
  if (!on) return 'Off. Turn it on and the phone can buzz for a close game, including when the screen is locked.';
  if (homeScreen) return 'On for when Shribely is open. Add it to your Home Screen, then turn this on again there, or a locked iPhone will stay quiet.';
  if (lockScreen) return 'On. This phone gets the alert while it’s locked. Shribely doesn’t have to be open.';
  if (pushState === 'saved') return 'On while Shribely is open. Lock-screen delivery isn’t connected yet, so a locked phone will stay quiet.';
  if (pushState === 'local') return 'On while Shribely is open. This phone couldn’t register for a lock-screen alert.';
  return 'On. You’ll get the alert while Shribely is open.';
}

function initialAlertState() {
  const homeScreen = iosNeedsHomeScreen();
  if (typeof Notification === 'undefined') {
    return { on: false, blocked: false, unsupported: true, homeScreen };
  }
  const granted = Notification.permission === 'granted';
  return {
    on: nhlAlertEnabled() && granted,
    blocked: Notification.permission === 'denied',
    unsupported: false,
    homeScreen,
  };
}

export default function NhlAlertSetting() {
  const { user } = useAuth();
  const initial = initialAlertState();
  const [on, setOn] = useState(initial.on);
  const [pushState, setPushState] = useState('unknown');
  const [blocked, setBlocked] = useState(initial.blocked);
  const [unsupported, setUnsupported] = useState(initial.unsupported);
  const [lockScreen, setLockScreen] = useState(false);
  const [homeScreen, setHomeScreen] = useState(initial.homeScreen);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!on) return undefined;
    let stopped = false;
    lockScreenSenderReady().then((ready) => { if (!stopped) setLockScreen(ready); });
    return () => { stopped = true; };
  }, [on]);

  const toggle = async () => {
    if (busy || unsupported) return;
    if (on) {
      setBusy(true);
      await disableNhlAlert();
      setOn(false);
      setPushState('unknown');
      setLockScreen(false);
      setBusy(false);
      return;
    }
    setBusy(true);
    setOn(true);
    const result = await enableNhlAlert(user?.id);
    setBusy(false);
    if (!result.ok) {
      setBlocked(result.reason === 'blocked');
      setUnsupported(result.reason === 'unsupported');
      setOn(false);
      return;
    }
    setPushState(result.saved ? 'saved' : 'local');
    setHomeScreen(iosNeedsHomeScreen());
    if (result.saved) setLockScreen(await lockScreenSenderReady());
  };

  const copy = statusCopy({ on, pushState, blocked, unsupported, lockScreen, homeScreen });

  return (
    <section className="me-section">
      <div className="me-section-title">Alerts</div>
      <div className="nhl-alert-card">
        <div className="nhl-alert-row">
          <div>
            <div className="nhl-alert-title">NHL close games</div>
            <div className="nhl-alert-sub">The second it is within 2 goals with 5:00 left in the 3rd.</div>
          </div>
          <button
            type="button"
            className={`nhl-alert-switch${on ? ' on' : ''}`}
            aria-pressed={on}
            aria-label="NHL close-game alert"
            disabled={busy || unsupported}
            onClick={toggle}
          >
            <i />
          </button>
        </div>
        <p className="nhl-alert-note">{copy}</p>
      </div>
    </section>
  );
}
