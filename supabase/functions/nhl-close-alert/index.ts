import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { alertDate, alertsFromNhl } from '../../../src/utils/nhlCloseAlert.js';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey',
  'Content-Type': 'application/json',
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: cors });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY') || '';
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY') || '';
  const configured = Boolean(publicKey && privateKey);
  let body = {};
  try { body = await req.json(); } catch { body = {}; }
  if (body?.ping) return json({ ok: true, configured });
  if (!configured) return json({ ok: false, configured: false }, 503);

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL') || '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '',
  );
  const { data: subs, error: subError } = await supabase
    .from('push_subscriptions')
    .select('endpoint, p256dh, auth')
    .eq('enabled', true);
  if (subError) return json({ ok: false, error: subError.message }, 500);
  if (!subs?.length) return json({ ok: true, sent: 0 });

  const score = await fetch('https://api-web.nhle.com/v1/score/now').then((r) => r.json());
  const alerts = alertsFromNhl(score.games || [], alertDate());
  if (!alerts.length) return json({ ok: true, sent: 0 });

  webpush.setVapidDetails('mailto:alerts@shribely.com', publicKey, privateKey);
  let sent = 0;
  for (const alert of alerts) {
    const { error: claimError } = await supabase.from('nhl_close_alerts').insert({
      game_id: alert.id,
      body: alert.body,
    });
    if (claimError) continue;
    let delivered = 0;
    for (const sub of subs) {
      try {
        await webpush.sendNotification({
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        }, JSON.stringify({
          title: alert.title,
          body: alert.body,
          tag: alert.tag,
          url: alert.url,
        }));
        delivered += 1;
      } catch (err) {
        const status = err?.statusCode;
        if (status === 404 || status === 410) {
          await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
        }
      }
    }
    if (!delivered) {
      await supabase.from('nhl_close_alerts').delete().eq('game_id', alert.id);
    } else {
      sent += 1;
    }
  }
  return json({ ok: true, sent });
});
