import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { alertStatusCopy } from '../utils/nhlCloseAlert';
import {
  disableNhlAlert,
  enableNhlAlert,
  ensureLockScreenSubscription,
  iosNeedsHomeScreen,
  nhlAlertEnabled,
} from '../utils/webPush';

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
  const [subscribed, setSubscribed] = useState(false);
  const [checking, setChecking] = useState(initial.on);
  const [blocked, setBlocked] = useState(initial.blocked);
  const [unsupported, setUnsupported] = useState(initial.unsupported);
  const [lockScreen, setLockScreen] = useState(false);
  const [homeScreen, setHomeScreen] = useState(initial.homeScreen);
  const [busy, setBusy] = useState(false);
  const [testNote, setTestNote] = useState('');

  useEffect(() => {
    if (!on) return undefined;
    let stopped = false;
    const mark = () => { if (!stopped) setLockScreen(true); };
    window.addEventListener('nhl-alert-lock-ready', mark);
    ensureLockScreenSubscription(user?.id).then((result) => {
      if (stopped) return;
      setSubscribed(Boolean(result?.subscribed));
      setChecking(false);
      setHomeScreen(iosNeedsHomeScreen());
    });
    return () => {
      stopped = true;
      window.removeEventListener('nhl-alert-lock-ready', mark);
    };
  }, [on, user?.id]);

  const toggle = async () => {
    if (busy || unsupported) return;
    if (on) {
      setBusy(true);
      await disableNhlAlert();
      setOn(false);
      setSubscribed(false);
      setChecking(false);
      setLockScreen(false);
      setBusy(false);
      return;
    }
    setBusy(true);
    setOn(true);
    setChecking(true);
    const result = await enableNhlAlert(user?.id);
    setBusy(false);
    if (!result.ok) {
      setBlocked(result.reason === 'blocked');
      setUnsupported(result.reason === 'unsupported');
      setOn(false);
      return;
    }
    setSubscribed(Boolean(result.subscribed));
    setChecking(false);
    setHomeScreen(iosNeedsHomeScreen());
  };

  const sendTest = async () => {
    if (busy || unsupported) return;
    setBusy(true);
    setOn(true);
    setChecking(true);
    setTestNote('');
    const result = await enableNhlAlert(user?.id, { test: true });
    setBusy(false);
    if (!result.ok) {
      setBlocked(result.reason === 'blocked');
      setUnsupported(result.reason === 'unsupported');
      setOn(false);
      setChecking(false);
      return;
    }
    setSubscribed(Boolean(result.subscribed));
    setChecking(false);
    setHomeScreen(iosNeedsHomeScreen());
    if (result.subscribed && result.published) {
      setLockScreen(true);
      setTestNote('Test sent. Lock the phone. The banner says Shribely test.');
    }
  };

  const copy = testNote || alertStatusCopy({ on, subscribed, blocked, unsupported, lockScreen, homeScreen, checking });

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
        <button type="button" className="nhl-alert-test" disabled={busy || unsupported} onClick={sendTest}>
          Send a test
        </button>
      </div>
    </section>
  );
}
