import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { runPropSync } from '../api/propSync';
import { learnCalibration } from '../utils/propCalibration';
import { loadReads, loadScoreboard } from '../api/propStore';
import { loadTrades, loadUnit, saveTrades, saveUnit } from '../api/tradeStore';
import { countsInScore } from '../utils/scoredProps';
import { publicReads } from '../utils/readSync';
import { expectedProfit, quoteForUnit, tradeId } from '../utils/propBook';
import { mergeTradeLists } from '../utils/tradeSync';

const PropSyncContext = createContext(null);

function mergeTradeSnapshot(current, incoming) {
  if (!current) return incoming || [];
  return mergeTradeLists(current, incoming);
}

function propsRoute(pathname) {
  return pathname === '/props' || pathname.startsWith('/props/') || pathname === '/nhl-points';
}

export function PropSyncProvider({ children }) {
  const { user } = useAuth();
  const userId = user?.id || '';
  const { pathname } = useLocation();
  const propsOpen = propsRoute(pathname);
  const [reads, setReads] = useState(null);
  const [trades, setTrades] = useState(null);
  const [unit, setUnitState] = useState(25);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [calibration, setCalibration] = useState(() => learnCalibration([]));
  const [working, setWorking] = useState(false);
  const busy = useRef(false);
  const pendingForce = useRef(false);
  const stop = useRef(false);
  const propsOpenRef = useRef(propsOpen);
  propsOpenRef.current = propsOpen;
  const tradeLock = useRef(Promise.resolve());

  const refresh = useCallback((force = false) => {
    if (busy.current) {
      pendingForce.current = pendingForce.current || Boolean(force);
      return;
    }
    const runForce = Boolean(force) || pendingForce.current;
    pendingForce.current = false;
    busy.current = true;
    stop.current = false;
    setWorking(true);
    setError('');
    runPropSync({
      userId,
      force: runForce,
      onStatus: (text) => { if (!stop.current) setStatus(text || ''); },
      onUpdate: (next) => {
        if (stop.current) return;
        setReads(next.reads);
        setCalibration(next.calibration);
        if (next.trades) setTrades((current) => mergeTradeSnapshot(current, next.trades));
      },
      shouldStop: () => stop.current,
    }).then((result) => {
      if (stop.current || !result) return;
      setReads(result.reads);
      setCalibration(result.calibration);
      if (result.trades) setTrades((current) => mergeTradeSnapshot(current, result.trades));
    }).catch((err) => {
      if (!stop.current) setError(err?.message || 'Could not update the prop log.');
    }).finally(() => {
      busy.current = false;
      setWorking(false);
      if (pendingForce.current && propsOpenRef.current) {
        const again = pendingForce.current;
        pendingForce.current = false;
        refresh(again);
      } else {
        pendingForce.current = false;
      }
    });
  }, [userId]);

  useEffect(() => {
    let cancel = false;
    loadTrades(userId).then((rows) => { if (!cancel) setTrades(rows); });
    loadUnit().then((value) => { if (!cancel) setUnitState(value); });
    return () => { cancel = true; };
  }, [userId]);

  const addTrade = useCallback((draft) => {
    const run = tradeLock.current.then(async () => {
      const id = tradeId(draft);
      const quote = quoteForUnit(draft.price, unit);
      if (!quote) return;
      const current = await loadTrades(userId);
      if (current.some((trade) => trade.id === id)) return;
      const next = [...current, {
        ...draft,
        id,
        unit: quote.stake,
        payout: quote.payout,
        result: null,
        actual: null,
        gradedAt: null,
        recordedAt: Date.now(),
      }];
      setTrades(await saveTrades(userId, next));
    });
    tradeLock.current = run.then(() => {}, () => {});
    return run;
  }, [unit, userId]);

  const updateTrade = useCallback((id, patch) => {
    const run = tradeLock.current.then(async () => {
      const current = await loadTrades(userId);
      const next = current.map((trade) => {
        if (trade.id !== id) return trade;
        const row = { ...trade, editedAt: Date.now() };
        if (patch.unit != null || patch.profit != null) {
          const stake = patch.unit != null ? Number(patch.unit) : Number(trade.unit);
          const profit = patch.profit != null ? Number(patch.profit) : expectedProfit(trade);
          if (profit == null || !Number.isFinite(profit)) return trade;
          const unit = Math.round(stake * 100) / 100;
          const net = Math.round(profit * 100) / 100;
          if (!(unit > 0) || unit > 1000000 || net < 0 || net > 1000000) return trade;
          row.unit = unit;
          row.payout = Math.round((unit + net) * 100) / 100;
        }
        if (patch.price != null) {
          const price = Math.round(Number(patch.price) * 100) / 100;
          const old = Number(trade.price);
          if (!(price > 0 && price < 1) || !(old > 0 && old < 1)) return trade;
          row.price = price;
          if (typeof trade.edge === 'number') {
            row.edge = Math.round((trade.edge + (old - price)) * 100) / 100;
          }
        }
        return row;
      });
      setTrades(await saveTrades(userId, next));
    });
    tradeLock.current = run.then(() => {}, () => {});
    return run;
  }, [userId]);

  const removeTrade = useCallback((id) => {
    const run = tradeLock.current.then(async () => {
      const current = await loadTrades(userId);
      const next = current.filter((trade) => trade.id !== id || trade.result);
      setTrades(await saveTrades(userId, next));
    });
    tradeLock.current = run.then(() => {}, () => {});
    return run;
  }, [userId]);

  const setUnit = useCallback(async (value) => {
    const next = Math.min(10000, Math.max(1, Math.round(Number(value))));
    if (!Number.isFinite(next)) return;
    await saveUnit(next);
    setUnitState(next);
  }, []);

  // Saved reads are enough for the rest of the site. The full prop sync
  // searches and downloads a game log for every player on the slate, and
  // starting that on every page is what made the app stall.
  useEffect(() => {
    let cancel = false;
    Promise.all([
      loadReads(userId),
      loadScoreboard().catch(() => null),
    ]).then(([rows, shared]) => {
      if (cancel) return;
      const scored = publicReads(shared, rows || []).filter(countsInScore);
      setReads(scored);
      setCalibration(learnCalibration(scored));
    }).catch(() => {});
    return () => { cancel = true; };
  }, [userId]);

  useEffect(() => {
    if (!propsOpen) {
      stop.current = true;
      return undefined;
    }
    stop.current = false;
    refresh(false);
    return () => { stop.current = true; };
  }, [propsOpen, refresh]);

  useEffect(() => {
    if (!userId) return undefined;
    let cancel = false;
    const pullReads = () => {
      if (document.visibilityState === 'hidden' || busy.current) return;
      Promise.all([
        loadReads(userId),
        loadScoreboard().catch(() => null),
      ]).then(([rows, shared]) => {
        if (cancel || busy.current) return;
        const scored = publicReads(shared, rows || []).filter(countsInScore);
        setReads(scored);
        setCalibration(learnCalibration(scored));
      });
    };
    const onVis = () => {
      if (document.visibilityState !== 'visible') return;
      pullReads();
      loadTrades(userId).then((rows) => { if (!cancel) setTrades(rows); });
    };
    const timer = setInterval(pullReads, 20000);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancel = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [userId]);

  return (
    <PropSyncContext.Provider value={{ reads, trades, unit, addTrade, updateTrade, removeTrade, setUnit, status, error, calibration, working, refresh }}>
      {children}
    </PropSyncContext.Provider>
  );
}

export function usePropSync() {
  return useContext(PropSyncContext) || {
    reads: null,
    trades: null,
    unit: 25,
    addTrade: () => {},
    updateTrade: () => {},
    removeTrade: () => {},
    setUnit: () => {},
    status: '',
    error: '',
    calibration: learnCalibration([]),
    working: false,
    refresh: () => {},
  };
}
