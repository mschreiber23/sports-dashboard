import { useEffect, useState } from 'react';
import { isSoccer } from '../utils/soccerLeagues';
import { SOCCER_PREF_EVENT, soccerEnabled } from '../utils/soccerPref';

export default function useSoccerEnabled() {
  const [on, setOn] = useState(() => soccerEnabled());

  useEffect(() => {
    const sync = () => setOn(soccerEnabled());
    window.addEventListener(SOCCER_PREF_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(SOCCER_PREF_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  return on;
}

export function useVisibleSport(activeSport, setActiveSport) {
  const soccerOn = useSoccerEnabled();
  useEffect(() => {
    if (!soccerOn && isSoccer(activeSport)) setActiveSport('mlb');
  }, [soccerOn, activeSport, setActiveSport]);
  return soccerOn;
}
