import { useEffect } from 'react';
import { getScoreboard } from '../api/espn';
import { CLOSE_WATCH_MS, alertDate, alertsFromEspn, closeWatchHot, noteAlert } from '../utils/nhlCloseAlert';
import { ensureLockScreenSubscription, nhlAlertEnabled, showCloseAlert } from '../utils/webPush';

const STORE_KEY = 'nhl_close_alerted_v1';
const IDLE_MS = 10000;

function readRecord() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch { return null; }
}

function writeRecord(record) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify({ date: record.date, ids: record.ids })); } catch { /* ignore */ }
}

export default function NhlCloseWatcher({ userId }) {
  useEffect(() => {
    ensureLockScreenSubscription(userId);
    const refresh = () => { ensureLockScreenSubscription(userId); };
    window.addEventListener('nhl-alert-change', refresh);
    return () => window.removeEventListener('nhl-alert-change', refresh);
  }, [userId]);

  useEffect(() => {
    let stopped = false;
    let timer = null;
    let hot = false;

    const tick = async () => {
      const started = Date.now();
      if (stopped || !nhlAlertEnabled()) return { hot: false, started };
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return { hot: false, started };
      try {
        const date = alertDate();
        const events = await getScoreboard('nhl', date.replace(/-/g, ''));
        if (stopped) return { hot, started };
        hot = closeWatchHot(events);
        let record = readRecord();
        for (const alert of alertsFromEspn(events, date)) {
          const next = noteAlert(record, alert.id, date);
          record = next;
          if (!next.fresh) continue;
          writeRecord(next);
          await showCloseAlert(alert);
        }
      } catch { /* keep the previous pace and try again */ }
      return { hot, started };
    };

    const loop = () => {
      tick().then((result) => {
        if (stopped) return;
        const enabled = nhlAlertEnabled();
        const pace = enabled && result?.hot ? CLOSE_WATCH_MS : IDLE_MS;
        const elapsed = result?.started ? Date.now() - result.started : 0;
        timer = setTimeout(loop, Math.max(0, pace - elapsed));
      });
    };

    const kick = () => {
      clearTimeout(timer);
      loop();
    };
    window.addEventListener('nhl-alert-change', kick);
    loop();
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener('nhl-alert-change', kick);
    };
  }, []);

  return null;
}
