import { useEffect } from 'react';
import { getScoreboard } from '../api/espn';
import { alertDate, alertsFromEspn, noteAlert } from '../utils/nhlCloseAlert';
import { nhlAlertEnabled, showCloseAlert } from '../utils/webPush';

const STORE_KEY = 'nhl_close_alerted_v1';

function readRecord() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch { return null; }
}

function writeRecord(record) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify({ date: record.date, ids: record.ids })); } catch { /* ignore */ }
}

export default function NhlCloseWatcher() {
  useEffect(() => {
    let stopped = false;
    let timer = null;

    const tick = async () => {
      if (stopped || !nhlAlertEnabled()) return;
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      try {
        const date = alertDate();
        const events = await getScoreboard('nhl', date.replace(/-/g, ''));
        if (stopped) return;
        let record = readRecord();
        for (const alert of alertsFromEspn(events, date)) {
          const next = noteAlert(record, alert.id, date);
          record = next;
          if (!next.fresh) continue;
          writeRecord(next);
          await showCloseAlert(alert);
        }
      } catch { /* the next pass retries */ }
    };

    const loop = () => {
      tick().finally(() => {
        if (!stopped) timer = setTimeout(loop, 20000);
      });
    };
    loop();
    return () => { stopped = true; clearTimeout(timer); };
  }, []);

  return null;
}
