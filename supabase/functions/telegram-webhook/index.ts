// Telegram webhook for the one TAILA bot.
// - POST from Telegram: when a seller opens the bot link from the cabinet and
//   presses Start, this ties their Telegram chat to their shop.
// - GET ?setup=1: one-time setup. Reads the bot token and webhook secret from the
//   function's secrets, registers this URL with Telegram and copies the token and
//   bot username into private.settings (used by the "new reservation" alert).
//   Safe to call by anyone: it only re-registers the same URL and never returns secrets.
// Secrets (Supabase > Edge Functions > Secrets): TELEGRAM_BOT_TOKEN,
// TELEGRAM_WEBHOOK_SECRET (letters, digits, _ or -). Service role key is built in.
// Deployed without JWT checks: Telegram cannot send one, so the secret header is the check.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body, null, 2), { status, headers: { 'Content-Type': 'application/json' } });

async function setup(req: Request): Promise<Response> {
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
  const secret = Deno.env.get('TELEGRAM_WEBHOOK_SECRET') ?? '';
  const missing = [!token && 'TELEGRAM_BOT_TOKEN', !secret && 'TELEGRAM_WEBHOOK_SECRET'].filter(Boolean);
  if (missing.length) return json({ ok: false, step: 'secrets', missing });
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(secret)) {
    return json({ ok: false, step: 'secrets', error: 'TELEGRAM_WEBHOOK_SECRET may only contain letters, digits, _ and -' });
  }
  const tg = (method: string, body?: unknown) =>
    fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}),
    }).then((r) => r.json());

  const me = await tg('getMe');
  if (!me.ok) return json({ ok: false, step: 'token', error: me.description ?? 'Telegram did not accept the token' });

  const self = `${Deno.env.get('SUPABASE_URL')}/functions/v1/telegram-webhook`;
  const hook = await tg('setWebhook', { url: self, secret_token: secret, allowed_updates: ['message'] });
  if (!hook.ok) return json({ ok: false, step: 'webhook', error: hook.description });

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { error } = await sb.rpc('telegram_store_settings', { p_token: token, p_username: me.result.username });
  if (error) return json({ ok: false, step: 'database', error: error.message });

  return json({ ok: true, bot: `@${me.result.username}`, webhook: 'set', database: 'saved' });
}

Deno.serve(async (req) => {
  if (req.method === 'GET' && new URL(req.url).searchParams.get('setup') === '1') return setup(req);

  const secret = Deno.env.get('TELEGRAM_WEBHOOK_SECRET');
  // Reject everything that does not come from Telegram with our secret.
  if (!secret || req.headers.get('x-telegram-bot-api-secret-token') !== secret) {
    return new Response('forbidden', { status: 403 });
  }
  const update = await req.json().catch(() => null);
  const chatId = update?.message?.chat?.id;
  const text: string = update?.message?.text ?? '';
  if (chatId && text.startsWith('/start')) {
    const code = text.split(' ')[1] ?? '';
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data } = code
      ? await sb.rpc('telegram_link', { p_code: code, p_chat_id: chatId })
      : { data: null };
    const reply = data
      ? `Готово! Брони магазина «${data}» будут приходить сюда.`
      : 'Откройте ссылку «Подключить Telegram» в кабинете продавца на taila.page.';
    await fetch(`https://api.telegram.org/bot${Deno.env.get('TELEGRAM_BOT_TOKEN')}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: reply }),
    });
  }
  return new Response('ok');
});
