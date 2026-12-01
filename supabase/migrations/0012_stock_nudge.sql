-- Stage 2: "Is your stock still right?" A short Telegram message to sellers whose
-- stock has not been confirmed for 3 days, with a one-tap "Yes, all correct" button.
-- Shoppers see "stock checked <date>" on items, so this keeps that date fresh.
-- Sent at 10:00 Bishkek time, to the same chat as reservation alerts, at most every 3 days.

alter table public.shop_private add column if not exists stock_nudged_at timestamptz;

create or replace function private.stock_nudge()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_token text := private.setting('telegram_bot_token');
  v_site text := coalesce(private.setting('site_url'), 'https://taila.page');
  r record;
  n integer := 0;
begin
  if v_token is null then return 0; end if;
  for r in
    select s.id, s.name, sp.telegram_chat_id as chat,
           count(*) filter (where st.quantity > 0) as in_stock,
           min(st.last_confirmed_at) as oldest
    from public.shops s
    join public.shop_private sp on sp.shop_id = s.id
    join public.stock st on st.shop_id = s.id
    join public.product_variants v on v.id = st.variant_id
    join public.products p on p.id = v.product_id and p.is_active
    where s.is_published and not s.is_demo and sp.telegram_chat_id is not null
      and (sp.stock_nudged_at is null or sp.stock_nudged_at < now() - interval '3 days' + interval '1 hour')
    group by s.id, s.name, sp.telegram_chat_id
    having max(st.last_confirmed_at) < now() - interval '3 days'
  loop
    perform net.http_post(
      url := 'https://api.telegram.org/bot' || v_token || '/sendMessage',
      body := jsonb_build_object('chat_id', r.chat, 'text',
        'Доброе утро! Наличие в «' || r.name || '» всё ещё верное?' || E'\n' ||
        'Размеров в наличии: ' || r.in_stock || '. Последняя проверка: ' ||
        to_char(r.oldest at time zone 'Asia/Bishkek', 'DD.MM') || '.' || E'\n' ||
        'Покупатели видят дату проверки — свежая дата вызывает больше доверия.',
        'reply_markup', jsonb_build_object('inline_keyboard', jsonb_build_array(
          jsonb_build_array(jsonb_build_object('text', '✅ Да, всё верно', 'callback_data', 's:' || r.id || ':ok')),
          jsonb_build_array(jsonb_build_object('text', '✏️ Обновить в кабинете', 'url', v_site || '/seller/'))))),
      headers := jsonb_build_object('Content-Type', 'application/json'));
    update public.shop_private set stock_nudged_at = now() where shop_id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function private.stock_nudge() from public, anon, authenticated;

-- "Yes, all correct" pressed in Telegram. Only the chat connected to that shop counts.
create or replace function public.telegram_confirm_stock(p_chat_id bigint, p_shop_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not exists (select 1 from public.shop_private where shop_id = p_shop_id and telegram_chat_id = p_chat_id) then
    return -1;
  end if;
  update public.stock set last_confirmed_at = now() where shop_id = p_shop_id;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.telegram_confirm_stock(bigint, uuid) from public, anon, authenticated;
grant execute on function public.telegram_confirm_stock(bigint, uuid) to service_role;

-- 04:00 UTC = 10:00 in Bishkek.
select cron.schedule('taila-stock-nudge', '0 4 * * *', 'select private.stock_nudge()');
