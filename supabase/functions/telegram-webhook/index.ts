// Telegram webhook for the one TAILA bot.
// - POST from Telegram:
//   /start <code>   a seller opened the link from the cabinet: tie this chat to their shop
//   /start u<code>  a shopper opened the link from their profile: "size is back" alerts
//   button press    Confirm / Picked up / Cancel under a reservation alert,
//                   "Yes, stock is correct" under the stock reminder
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
  const hook = await tg('setWebhook', { url: self, secret_token: secret, allowed_updates: ['message', 'callback_query'] });
  if (!hook.ok) return json({ ok: false, step: 'webhook', error: hook.description });

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { error } = await sb.rpc('telegram_store_settings', { p_token: token, p_username: me.result.username });
  if (error) return json({ ok: false, step: 'database', error: error.message });

  return json({ ok: true, bot: `@${me.result.username}`, webhook: 'set', database: 'saved' });
}

const STATUS: Record<string, string> = {
  confirmed: 'подтверждена', picked_up: 'выдана', cancelled: 'отменена', expired: 'истекла', pending: 'ждёт',
};

function tg(method: string, body: unknown) {
  return fetch(`https://api.telegram.org/bot${Deno.env.get('TELEGRAM_BOT_TOKEN')}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
}

const db = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

async function onStart(chatId: number, text: string) {
  const code = (text.split(' ')[1] ?? '').trim();
  let reply = 'Откройте ссылку «Подключить Telegram» в кабинете продавца или в профиле на taila.page.';
  if (code.startsWith('u')) {
    const { data } = await db().rpc('profile_telegram_link', { p_code: code.slice(1), p_chat_id: chatId });
    if (data) reply = 'Готово! Напишем сюда, когда нужный размер снова появится в магазине.';
  } else if (code) {
    const { data } = await db().rpc('telegram_link', { p_code: code, p_chat_id: chatId });
    if (data) reply = `Готово! Брони магазина «${data}» будут приходить сюда. Под каждой бронью есть кнопки.`;
  }
  await tg('sendMessage', { chat_id: chatId, text: reply });
}

type Button = { id: string; data?: string; message?: { chat: { id: number }; message_id: number; text?: string } };

// "Yes, all correct" under the stock reminder: mark every size in the shop as checked today.
async function onStockOk(q: Button, shopId: string) {
  const { data, error } = await db().rpc('telegram_confirm_stock', { p_chat_id: q.message!.chat.id, p_shop_id: shopId });
  if (error || data === -1) {
    return tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Магазин не найден', show_alert: true });
  }
  const today = new Date().toLocaleDateString('ru-RU', { timeZone: 'Asia/Bishkek', day: '2-digit', month: '2-digit' });
  await tg('editMessageText', {
    chat_id: q.message!.chat.id, message_id: q.message!.message_id,
    text: `${q.message!.text ?? ''}\n\n✅ Спасибо! Наличие подтверждено ${today}.`,
    reply_markup: { inline_keyboard: [] },
  });
  return tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Подтверждено' });
}

// A button under a reservation alert. The database checks that this chat belongs to the shop.
async function onButton(q: Button) {
  const s = /^s:([0-9a-f-]{36}):ok$/.exec(q.data ?? '');
  if (s && q.message) return onStockOk(q, s[1]);
  const m = /^r:([0-9a-f-]{36}):([cpx])$/.exec(q.data ?? '');
  if (!m || !q.message) return tg('answerCallbackQuery', { callback_query_id: q.id });
  const { data, error } = await db().rpc('telegram_reservation_action', {
    p_chat_id: q.message.chat.id, p_id: m[1], p_action: m[2],
  });
  if (error || !data || data.error) {
    return tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Бронь не найдена', show_alert: true });
  }
  const label = STATUS[data.status] ?? data.status;
  const base = (q.message.text ?? '').replace(/\n\nСтатус: .*$/s, '');
  await tg('editMessageText', {
    chat_id: q.message.chat.id, message_id: q.message.message_id,
    text: `${base}\n\nСтатус: ${label}`, reply_markup: data.buttons,
  });
  return tg('answerCallbackQuery', {
    callback_query_id: q.id,
    text: data.ok ? `Бронь ${data.code} ${label}` : `Уже ${label} — изменить нельзя`,
  });
}

Deno.serve(async (req) => {
  if (req.method === 'GET' && new URL(req.url).searchParams.get('setup') === '1') return setup(req);

  const secret = Deno.env.get('TELEGRAM_WEBHOOK_SECRET');
  // Reject everything that does not come from Telegram with our secret.
  if (!secret || req.headers.get('x-telegram-bot-api-secret-token') !== secret) {
    return new Response('forbidden', { status: 403 });
  }
  const update = await req.json().catch(() => null);
  try {
    if (update?.callback_query) await onButton(update.callback_query);
    const chatId = update?.message?.chat?.id;
    const text: string = update?.message?.text ?? '';
    if (chatId && text.startsWith('/start')) await onStart(chatId, text);
  } catch (e) {
    console.error('telegram update failed', e);
  }
  // Always 200, or Telegram keeps re-sending the same update.
  return new Response('ok');
});
