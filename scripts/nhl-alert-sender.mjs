import fs from 'node:fs';
import webpush from 'web-push';
import { createClient } from '@supabase/supabase-js';
import {
  alertDate,
  alertsFromNhl,
  forgetSubscription,
  noteAlert,
  rememberSubscription,
  unsentSubscriptions,
} from '../src/utils/nhlCloseAlert.js';

const PUBLIC_KEY = 'BN83Dpq3qaMrCWdJF9Y4CcXZSmKtCa5gqSmBSXz9Z11YM30fbLLG_M6ssJWodNY49Ud9oYJJ7Dxkks_BmvGj5Pw';
const SUBS_PATH = new URL('../alert-subs.local', import.meta.url);
const KEYS_PATH = new URL('../vapid.local', import.meta.url);
const TEST_PATH = new URL('../alert-test.local', import.meta.url);
function pushBody({ title, body, tag, url }) {
  return {
    web_push: 8030,
    notification: {
      title,
      body,
      navigate: `https://shribely.com${url || '/#/scores'}`,
    },
    title,
    body,
    tag,
    url: url || '/#/scores',
  };
}

const TEST_PAYLOAD = pushBody({
  title: 'Shribely test',
  body: 'This is a test. Lock-screen alerts are reaching this phone.',
  tag: 'nhl-close-test',
  url: '/#/me',
});

function loadState() {
  try {
    const parsed = JSON.parse(fs.readFileSync(SUBS_PATH, 'utf8'));
    return { subs: parsed.subs || [], record: parsed.record || null, sent: parsed.sent || {} };
  } catch {
    return { subs: [], record: null, sent: {} };
  }
}

function saveState(state) {
  fs.writeFileSync(SUBS_PATH, JSON.stringify(state));
}

const keys = JSON.parse(fs.readFileSync(KEYS_PATH, 'utf8'));
if (keys.publicKey !== PUBLIC_KEY) {
  console.log('vapid public key mismatch');
  process.exit(1);
}
webpush.setVapidDetails('mailto:alerts@shribely.com', keys.publicKey, keys.privateKey);

const url = process.env.VITE_SUPABASE_URL;
const key = process.env.VITE_SUPABASE_ANON_KEY;
if (!url || !key) {
  console.log('missing supabase env');
  process.exit(1);
}

const state = loadState();
const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const channel = supabase.channel('nhl-close-alert');

function store() {
  saveState(state);
  console.log('phones', state.subs.length);
}

function testArmed() {
  try { return JSON.parse(fs.readFileSync(TEST_PATH, 'utf8')).pending === true; }
  catch { return false; }
}

function clearTest() {
  fs.writeFileSync(TEST_PATH, JSON.stringify({ pending: false }));
}

async function sendTest(subs, force = false) {
  if ((!force && !testArmed()) || subs.length === 0) return;
  let delivered = 0;
  for (const sub of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(TEST_PAYLOAD),
        { TTL: 120, urgency: 'high' },
      );
      delivered += 1;
    } catch (err) {
      const code = err?.statusCode;
      console.log('test', code || 'error');
      if (code === 400 || code === 403 || code === 404 || code === 410) dropDead(sub.endpoint);
    }
  }
  if (delivered > 0) {
    clearTest();
    saveState(state);
    console.log('test sent', delivered);
  }
}

channel.on('broadcast', { event: 'sub' }, ({ payload }) => {
  const next = rememberSubscription(state.subs, payload);
  const kept = next.some((sub) => sub.endpoint === payload?.endpoint);
  if (!kept) {
    if (payload?.endpoint) {
      try { console.log('ignored', new URL(payload.endpoint).hostname); } catch { console.log('ignored'); }
    }
    return;
  }
  const changed = JSON.stringify(next) !== JSON.stringify(state.subs);
  state.subs = next;
  if (changed) store();
  if (payload?.test === true || testArmed()) sendTest(state.subs, true);
});

channel.on('broadcast', { event: 'status' }, ({ payload }) => {
  const reason = String(payload?.reason || '').slice(0, 40);
  if (reason) console.log('phone', reason);
});

channel.on('broadcast', { event: 'drop' }, ({ payload }) => {
  if (!payload?.endpoint) return;
  state.subs = forgetSubscription(state.subs, payload.endpoint);
  store();
});

channel.on('broadcast', { event: 'hello' }, () => {
  channel.send({ type: 'broadcast', event: 'ready', payload: { t: Date.now() } }).catch(() => {});
});

channel.subscribe((status) => {
  console.log('channel', status);
  if (status === 'SUBSCRIBED') {
    channel.send({ type: 'broadcast', event: 'ready', payload: { t: Date.now() } }).catch(() => {});
  }
});

setInterval(() => {
  channel.send({ type: 'broadcast', event: 'ready', payload: { t: Date.now() } }).catch(() => {});
}, 8000);

function dropDead(endpoint) {
  state.subs = forgetSubscription(state.subs, endpoint);
}

async function deliver(alert, date) {
  const pending = unsentSubscriptions(state.subs, state.sent[alert.id]);
  if (pending.length === 0) return false;
  const delivered = new Set(state.sent[alert.id] || []);
  await Promise.all(pending.map(async (sub) => {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(pushBody(alert)),
        { TTL: 60, urgency: 'high' },
      );
      delivered.add(sub.endpoint);
    } catch (err) {
      const code = err?.statusCode;
      if (code === 400 || code === 403 || code === 404 || code === 410) dropDead(sub.endpoint);
      else console.log('push', code || 'error');
    }
  }));
  state.sent[alert.id] = [...delivered];
  const still = unsentSubscriptions(state.subs, state.sent[alert.id]);
  if (state.subs.length > 0 && still.length === 0) {
    const next = noteAlert(state.record, alert.id, date);
    state.record = { date: next.date, ids: next.ids };
    delete state.sent[alert.id];
    console.log('sent', alert.id, delivered.size);
  }
  return true;
}

async function poll() {
  const res = await fetch('https://api-web.nhle.com/v1/score/now');
  if (!res.ok) {
    console.log('nhl', res.status);
    return;
  }
  const data = await res.json();
  const date = alertDate();
  const alerts = alertsFromNhl(data.games || [], date);
  let changed = false;
  for (const alert of alerts) {
    const next = noteAlert(state.record, alert.id, date);
    if (!next.fresh) continue;
    if (state.subs.length === 0) continue;
    const did = await deliver(alert, date);
    changed = changed || did;
  }
  const prefix = `${date}:`;
  for (const id of Object.keys(state.sent)) {
    if (!id.startsWith(prefix)) {
      delete state.sent[id];
      changed = true;
    }
  }
  if (changed) saveState(state);
}

async function loop() {
  while (true) {
    const started = Date.now();
    try { await poll(); } catch (err) { console.log('poll', err?.message || 'error'); }
    const wait = Math.max(200, 1000 - (Date.now() - started));
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
}

console.log('sender up', state.subs.length);
loop();
