-- Stage 1, section 4: buttons in the Telegram reservation alert, and shoppers can
-- connect Telegram for "size is back" alerts.

-- Buttons shown under a reservation alert, by status. callback_data is
-- "r:<reservation id>:<c|p|x>" (41 bytes; Telegram allows 64).
create or replace function private.tg_reservation_buttons(p_id uuid, p_status text)
returns jsonb language sql immutable set search_path = '' as $$
  select case p_status
    when 'pending' then jsonb_build_object('inline_keyboard', jsonb_build_array(
      jsonb_build_array(
        jsonb_build_object('text', '✅ Подтвердить', 'callback_data', 'r:' || p_id || ':c'),
        jsonb_build_object('text', '🛍 Выдано', 'callback_data', 'r:' || p_id || ':p')),
      jsonb_build_array(
        jsonb_build_object('text', '✖️ Отменить', 'callback_data', 'r:' || p_id || ':x'))))
    when 'confirmed' then jsonb_build_object('inline_keyboard', jsonb_build_array(
      jsonb_build_array(
        jsonb_build_object('text', '🛍 Выдано', 'callback_data', 'r:' || p_id || ':p'),
        jsonb_build_object('text', '✖️ Отменить', 'callback_data', 'r:' || p_id || ':x'))))
    else jsonb_build_object('inline_keyboard', '[]'::jsonb)
  end;
$$;

-- New-reservation alert, now with buttons.
create or replace function private.notify_new_reservation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_token text := private.setting('telegram_bot_token');
  v_chat bigint;
begin
  if v_token is null then return new; end if;
  select telegram_chat_id into v_chat from public.shop_private where shop_id = new.shop_id;
  if v_chat is null then return new; end if;
  perform net.http_post(
    url := 'https://api.telegram.org/bot' || v_token || '/sendMessage',
    body := jsonb_build_object('chat_id', v_chat, 'text',
      'Новая бронь ' || new.code || E'\n' ||
      new.product_title || ', размер ' || new.size ||
      case when new.color <> '' then ', ' || new.color else '' end || E'\n' ||
      new.customer_name || ', ' || new.customer_phone || E'\n' ||
      'Отложите вещь и нажмите «Подтвердить».',
      'reply_markup', private.tg_reservation_buttons(new.id, 'pending')),
    headers := jsonb_build_object('Content-Type', 'application/json'));
  return new;
exception when others then
  return new;  -- an alert problem must never block a reservation
end $$;

-- A button press from Telegram. Only the chat connected to the reservation's shop
-- may change it; the same status rules as the cabinet apply.
-- Called by the telegram-webhook function with the service role only.
create or replace function public.telegram_reservation_action(p_chat_id bigint, p_id uuid, p_action text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.reservations;
  v_status text := case p_action when 'c' then 'confirmed' when 'p' then 'picked_up' when 'x' then 'cancelled' end;
  v_ok boolean;
begin
  perform private.expire_due();
  select * into r from public.reservations where id = p_id for update;
  if not found or not exists (
    select 1 from public.shop_private sp where sp.shop_id = r.shop_id and sp.telegram_chat_id = p_chat_id
  ) then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  v_ok := v_status is not null and (
    (r.status = 'pending' and v_status in ('confirmed','picked_up','cancelled'))
    or (r.status = 'confirmed' and v_status in ('picked_up','cancelled')));
  if v_ok then
    update public.reservations set status = v_status where id = r.id;
    if v_status = 'cancelled' then
      update public.stock set quantity = least(quantity + r.quantity, 9999) where variant_id = r.variant_id;
    end if;
    r.status := v_status;
  end if;
  return jsonb_build_object('ok', v_ok, 'status', r.status, 'code', r.code,
    'buttons', private.tg_reservation_buttons(r.id, r.status));
end $$;

-- Shopper connects Telegram from their profile: /start u<code>.
create or replace function public.profile_telegram_link(p_code text, p_chat_id bigint)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set telegram_chat_id = p_chat_id where telegram_link_code = p_code;
  return found;
end $$;

revoke execute on function public.telegram_reservation_action(bigint, uuid, text),
  public.profile_telegram_link(text, bigint) from public, anon, authenticated;
grant execute on function public.telegram_reservation_action(bigint, uuid, text),
  public.profile_telegram_link(text, bigint) to service_role;
revoke execute on function private.tg_reservation_buttons(uuid, text) from public, anon, authenticated;
