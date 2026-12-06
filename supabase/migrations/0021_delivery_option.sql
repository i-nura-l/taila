-- Delivery option, cheapest version (6 Dec 2026).
-- TAILA takes no money and does no logistics: a shop switches on "we deliver" and writes
-- its zones, price and terms as free text. A shopper can then ask for delivery instead of
-- pickup; the seller arranges the courier (own, Yandex, Glovo…) and the shopper pays the
-- courier in cash or as agreed with the seller.
-- ASSUMPTION to test with online sellers: this is enough, and they do not need
-- price-by-zone calculation, courier integration or online payment.

-- 1. Shop settings. Free text, length-limited so a page cannot be flooded.
alter table public.shops
  add column if not exists delivers       boolean not null default false,
  add column if not exists delivery_zones text check (char_length(delivery_zones) <= 160),
  add column if not exists delivery_price text check (char_length(delivery_price) <= 80),
  add column if not exists delivery_terms text check (char_length(delivery_terms) <= 300);

-- Shop members read and edit these through the existing RLS policies
-- ("members read their shop", "members edit their shop"); shops only has column grants,
-- so the new columns must be granted one by one.
grant select (delivers, delivery_zones, delivery_price, delivery_terms) on public.shops to authenticated;
grant update (delivers, delivery_zones, delivery_price, delivery_terms) on public.shops to authenticated;

-- 2. What the shopper chose. Old reservations are all pickups.
alter table public.reservations
  add column if not exists fulfilment       text not null default 'pickup'
    check (fulfilment in ('pickup', 'delivery')),
  add column if not exists delivery_address text check (char_length(delivery_address) <= 200),
  add column if not exists delivery_pay     text check (delivery_pay in ('cash', 'seller'));

-- Shop members read them through "members read their reservations" (RLS); no one else
-- has table access. Shoppers see their own only through my_reservations / my_account_reservations.
grant select (fulfilment, delivery_address, delivery_pay) on public.reservations to authenticated;

-- 3. Public shop data now says whether and how the shop delivers.
create or replace function private.shop_public(s public.shops)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', s.id, 'slug', s.slug, 'name', s.name, 'kind', s.kind, 'description', s.description,
    'city', s.city, 'district', s.district, 'address', s.address, 'phone', s.phone,
    'whatsapp', s.whatsapp, 'instagram', s.instagram, 'working_hours', s.working_hours,
    'currency', s.currency, 'hold_hours', s.hold_hours, 'is_demo', s.is_demo,
    'template', s.template, 'brand_color', s.brand_color, 'tagline', s.tagline,
    'cover_photo', s.cover_photo, 'logo_photo', s.logo_photo,
    'delivers', s.delivers, 'delivery_zones', s.delivery_zones,
    'delivery_price', s.delivery_price, 'delivery_terms', s.delivery_terms);
$$;

-- 4. reserve_item gets three optional arguments. Same body as 0018 otherwise.
-- Old clients that send only the first four still work (defaults = pickup).
drop function if exists public.reserve_item(uuid, text, text, text);
create function public.reserve_item(
  p_variant_id uuid, p_name text, p_phone text, p_note text default null,
  p_fulfilment text default 'pickup', p_address text default null, p_pay text default null)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare
  v_name text := trim(coalesce(p_name, ''));
  v_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_how text := coalesce(nullif(p_fulfilment, ''), 'pickup');
  v_addr text := nullif(trim(coalesce(p_address, '')), '');
  v_pay text;
  v_phone text; v_ip text; v_iphash text; v_code text; v_try integer := 0;
  v record; v_shop public.shops; v_res public.reservations;
begin
  if char_length(v_name) not between 2 and 60 then raise exception 'bad_name'; end if;
  if char_length(v_digits) = 10 and left(v_digits, 1) = '0' then v_digits := '996' || substr(v_digits, 2); end if;
  if char_length(v_digits) = 9 then v_digits := '996' || v_digits; end if;
  if char_length(v_digits) not between 11 and 15 then raise exception 'bad_phone'; end if;
  v_phone := '+' || v_digits;
  if v_how not in ('pickup', 'delivery') then raise exception 'bad_fulfilment'; end if;
  if v_how = 'delivery' then
    if char_length(coalesce(v_addr, '')) not between 5 and 200 then raise exception 'bad_address'; end if;
    v_pay := case when p_pay = 'seller' then 'seller' else 'cash' end;
  else
    v_addr := null;  -- never keep an address that is not needed
  end if;
  perform private.expire_due();
  begin
    v_ip := trim(coalesce(
      nullif(current_setting('request.headers', true), '')::json ->> 'cf-connecting-ip',
      reverse(split_part(reverse(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', '')), ',', 1)),
      ''));
  exception when others then v_ip := '';
  end;
  if coalesce(v_ip, '') <> '' then
    v_iphash := md5(v_ip || ':taila');
    if (select count(*) from public.reservations
        where ip_hash = v_iphash and created_at > now() - interval '1 hour') >= 20 then
      raise exception 'too_many';
    end if;
  end if;
  if (select count(*) from public.reservations
      where customer_phone = v_phone and status in ('pending','confirmed')) >= 3 then
    raise exception 'too_many_active';
  end if;
  select pv.id as variant_id, pv.size, pv.color, p.id as product_id, p.title, p.price, p.shop_id,
         s.delivers into v
  from public.product_variants pv
  join public.products p on p.id = pv.product_id
  join public.shops s on s.id = p.shop_id
  where pv.id = p_variant_id and p.is_active and s.is_published;
  if not found then raise exception 'not_found'; end if;
  if v_how = 'delivery' and not v.delivers then raise exception 'no_delivery'; end if;
  if (select count(*) from public.reservations
      where shop_id = v.shop_id and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'too_many';
  end if;
  update public.stock set quantity = quantity - 1 where variant_id = p_variant_id and quantity >= 1;
  if not found then raise exception 'out_of_stock'; end if;
  select * into v_shop from public.shops where id = v.shop_id;
  loop
    v_code := 'T-' || (1000 + floor(random() * 9000))::int::text;
    exit when not exists (select 1 from public.reservations
      where shop_id = v.shop_id and code = v_code and status in ('pending','confirmed'));
    v_try := v_try + 1;
    if v_try >= 30 then v_code := 'T-' || (10000 + floor(random() * 90000))::int::text; exit; end if;
  end loop;
  insert into public.reservations(
    code, shop_id, product_id, variant_id, product_title, size, color, price,
    customer_name, customer_phone, note, expires_at, ip_hash, user_id,
    fulfilment, delivery_address, delivery_pay)
  values (
    v_code, v.shop_id, v.product_id, v.variant_id, v.title, v.size, v.color, v.price,
    v_name, v_phone, nullif(left(trim(coalesce(p_note, '')), 200), ''),
    now() + make_interval(hours => v_shop.hold_hours), v_iphash, auth.uid(),
    v_how, v_addr, v_pay)
  returning * into v_res;
  return jsonb_build_object(
    'token', v_res.token, 'code', v_res.code, 'status', v_res.status,
    'expires_at', v_res.expires_at, 'created_at', v_res.created_at,
    'title', v_res.product_title, 'size', v_res.size, 'color', v_res.color,
    'price', v_res.price, 'product_id', v_res.product_id,
    'fulfilment', v_res.fulfilment, 'delivery_address', v_res.delivery_address,
    'delivery_pay', v_res.delivery_pay,
    'shop', private.shop_public(v_shop));
end $function$;
revoke all on function public.reserve_item(uuid, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.reserve_item(uuid, text, text, text, text, text, text) to anon, authenticated;

-- 5. Shopper's own reservations show how they get the item.
create or replace function public.my_reservations(p_tokens uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $function$
begin
  perform private.expire_due();
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
        'token', r.token, 'code', r.code, 'status', r.status, 'title', r.product_title,
        'size', r.size, 'color', r.color, 'price', r.price, 'expires_at', r.expires_at,
        'created_at', r.created_at, 'product_id', r.product_id,
        'photo', (select p.photos[1] from public.products p where p.id = r.product_id),
        'fulfilment', r.fulfilment, 'delivery_address', r.delivery_address,
        'delivery_pay', r.delivery_pay,
        'shop', private.shop_public(s))
      order by r.created_at desc), '[]'::jsonb)
    from public.reservations r
    join public.shops s on s.id = r.shop_id
    where r.token = any((coalesce(p_tokens, '{}'))[1:20]));
end $function$;

create or replace function public.my_account_reservations()
returns jsonb language plpgsql security definer set search_path = '' as $function$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  perform private.expire_due();
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'token', r.token, 'code', r.code, 'status', r.status, 'title', r.product_title,
      'size', r.size, 'color', r.color, 'price', r.price, 'expires_at', r.expires_at,
      'created_at', r.created_at, 'product_id', r.product_id,
      'fulfilment', r.fulfilment, 'delivery_address', r.delivery_address,
      'delivery_pay', r.delivery_pay, 'shop', private.shop_public(s))
    order by r.created_at desc), '[]'::jsonb)
  from (select * from public.reservations where user_id = auth.uid() order by created_at desc limit 30) r
  join public.shops s on s.id = r.shop_id);
end $function$;

-- 6. Telegram alert to the seller says "delivery" and the address.
create or replace function private.notify_new_reservation()
returns trigger language plpgsql security definer set search_path = '' as $function$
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
      'Новая бронь ' || new.code ||
      case when new.fulfilment = 'delivery' then ' — ДОСТАВКА' else '' end || E'\n' ||
      new.product_title || ', размер ' || new.size ||
      case when new.color <> '' then ', ' || new.color else '' end || E'\n' ||
      new.customer_name || ', ' || new.customer_phone || E'\n' ||
      case when new.fulfilment = 'delivery' then
        'Адрес: ' || coalesce(new.delivery_address, '') || E'\n' ||
        'Оплата: ' || case when new.delivery_pay = 'seller' then 'как договоритесь' else 'наличными курьеру' end || E'\n' ||
        'Позвоните покупателю и отправьте курьера. Затем нажмите «Подтвердить».'
      else 'Отложите вещь и нажмите «Подтвердить».' end,
      'reply_markup', private.tg_reservation_buttons(new.id, 'pending')),
    headers := jsonb_build_object('Content-Type', 'application/json'));
  return new;
exception when others then
  return new;  -- an alert problem must never block a reservation
end $function$;

-- 7. The 90-day wipe also removes the delivery address.
create or replace function private.forget_old_shoppers()
returns integer language plpgsql security definer set search_path = '' as $function$
declare n integer;
begin
  update public.reservations
  set customer_name = '—', customer_phone = '—', note = null, ip_hash = null, delivery_address = null
  where created_at < now() - interval '90 days' and customer_phone <> '—'
    and status not in ('pending','confirmed');
  get diagnostics n = row_count;
  return n;
end $function$;
