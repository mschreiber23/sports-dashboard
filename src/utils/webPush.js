import { supabase } from '../lib/supabase';

export const VAPID_PUBLIC_KEY = 'BN83Dpq3qaMrCWdJF9Y4CcXZSmKtCa5gqSmBSXz9Z11YM30fbLLG_M6ssJWodNY49Ud9oYJJ7Dxkks_BmvGj5Pw';
export const NHL_ALERT_KEY = 'nhl_close_alert_v1';

const PUSH_WAIT_MS = 15000;

export function nhlAlertEnabled() {
  try { return localStorage.getItem(NHL_ALERT_KEY) === 'on'; } catch { return false; }
}

export function setNhlAlertEnabled(on) {
  try { localStorage.setItem(NHL_ALERT_KEY, on ? 'on' : 'off'); } catch { /* private mode */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('nhl-alert-change'));
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

export function iosNeedsHomeScreen() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent || '');
  const standalone = window.navigator.standalone === true
    || window.matchMedia('(display-mode: standalone)').matches
    || window.matchMedia('(display-mode: fullscreen)').matches;
  return ios && !standalone;
}

function withTimeout(promise, ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then((value) => { clearTimeout(timer); resolve(value); }, () => { clearTimeout(timer); resolve(null); });
  });
}

let channelReady = null;

function alertChannel() {
  if (!channelReady) {
    channelReady = new Promise((resolve) => {
      const channel = supabase.channel('nhl-close-alert');
      channel.on('broadcast', { event: 'ready' }, () => {
        window.dispatchEvent(new Event('nhl-alert-lock-ready'));
      });
      const timer = setTimeout(() => {
        channelReady = null;
        resolve(null);
      }, 8000);
      channel.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          clearTimeout(timer);
          resolve(channel);
        }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          clearTimeout(timer);
          channelReady = null;
          resolve(null);
        }
      });
    });
  }
  return channelReady;
}

export function listenForLockScreenSender() {
  return alertChannel();
}

async function saveSubscription(userId, sub) {
  if (!userId) return false;
  const json = sub.toJSON();
  const { error } = await supabase.from('push_subscriptions').upsert({
    endpoint: json.endpoint,
    user_id: userId,
    p256dh: json.keys?.p256dh,
    auth: json.keys?.auth,
    enabled: true,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'endpoint' });
  return !error;
}

async function obtainSubscription() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
  const reg = await withTimeout(navigator.serviceWorker.ready, PUSH_WAIT_MS);
  if (!reg?.pushManager) return null;
  const existing = await withTimeout(reg.pushManager.getSubscription(), 8000);
  if (existing) return existing;
  return withTimeout(reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
  }), PUSH_WAIT_MS);
}

async function announceSubscription(sub) {
  const channel = await alertChannel();
  if (!channel) return false;
  const json = sub.toJSON();
  if (!json?.endpoint || !json.keys?.p256dh || !json.keys?.auth) return false;
  const sent = await channel.send({
    type: 'broadcast',
    event: 'sub',
    payload: { endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth },
  });
  await channel.send({ type: 'broadcast', event: 'hello', payload: {} });
  return sent === 'ok';
}

let flight = null;

export function ensureLockScreenSubscription(userId) {
  if (!flight) flight = runEnsure(userId).finally(() => { flight = null; });
  return flight;
}

async function runEnsure(userId) {
  if (!nhlAlertEnabled()) return { subscribed: false, saved: false, published: false };
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
    return { subscribed: false, saved: false, published: false };
  }
  if (iosNeedsHomeScreen()) return { subscribed: false, saved: false, published: false, reason: 'home-screen' };
  listenForLockScreenSender();
  const sub = await obtainSubscription();
  if (!sub) return { subscribed: false, saved: false, published: false };
  const published = await announceSubscription(sub);
  let saved = false;
  try { saved = await saveSubscription(userId, sub); } catch { saved = false; }
  return { subscribed: true, saved, published };
}

export async function enableNhlAlert(userId) {
  if (!('Notification' in window)) return { ok: false, reason: 'unsupported' };
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return { ok: false, reason: perm === 'denied' ? 'blocked' : 'dismissed' };
  setNhlAlertEnabled(true);
  const result = await ensureLockScreenSubscription(userId);
  return { ok: true, ...result };
}

export async function currentPushSubscription() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
  const reg = await withTimeout(navigator.serviceWorker.ready, 8000);
  if (!reg?.pushManager) return null;
  return withTimeout(reg.pushManager.getSubscription(), 8000);
}

export async function disableNhlAlert() {
  setNhlAlertEnabled(false);
  try {
    const sub = await currentPushSubscription();
    const endpoint = sub?.endpoint;
    if (!endpoint) return;
    const channel = await alertChannel();
    if (channel) await channel.send({ type: 'broadcast', event: 'drop', payload: { endpoint } });
    await sub.unsubscribe();
    await supabase.from('push_subscriptions').delete().eq('endpoint', endpoint);
  } catch { /* the local switch is already off */ }
}

export async function showCloseAlert(alert) {
  const options = {
    body: alert.body,
    tag: alert.tag,
    renotify: false,
    icon: '/icons/icon-192x192.png',
    badge: '/icons/icon-192x192.png',
    data: { url: alert.url || '/#/scores' },
  };
  if ('serviceWorker' in navigator) {
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg?.showNotification) {
      await reg.showNotification(alert.title, options);
      return;
    }
  }
  if ('Notification' in window && Notification.permission === 'granted') {
    new Notification(alert.title, options);
  }
}

export async function lockScreenSenderReady() {
  const base = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!base || !key) return false;
  try {
    const res = await fetch(`${base}/functions/v1/nhl-close-alert`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: key,
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({ ping: true }),
    });
    if (!res.ok) return false;
    const data = await res.json();
    return data?.configured === true;
  } catch {
    return false;
  }
}
