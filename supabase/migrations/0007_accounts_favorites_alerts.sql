-- 0007 (30 Nov 2026): shopper accounts, favourites, "tell me when my size is back",
-- short links (reserved words), reservations linked to signed-in shoppers.

-- ---------- short links: app paths can never be a shop address ----------
create or replace function private.reserved_slug(p text)
returns boolean language sql immutable set search_path = '' as $$
  select p in ('shop','shops','item','seller','admin','api','taila','login','search','about','help',
    'demo','www','app','my','reservations','privacy','wardrobe','looks','events','blog','profile',
    'favorites','favourites','signin','signup','account','settings','stats','_astro','assets','static');
$$;

create or replace function public.create_shop(
  p_name text, p_slug text, p_kind text default 'shop', p_district text default null,
  p_address text default null, p_phone text default null, p_instagram text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_slug text := lower(trim(coalesce(p_slug, '')));
  v_id uuid;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  if (select count(*) from public.shop_members where user_id = v_uid) >= 10 then raise exception 'shop_limit'; end if;
  if v_slug !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' then raise exception 'bad_slug'; end if;
  if private.reserved_slug(v_slug) then raise exception 'slug_taken'; end if;
  if char_length(trim(coalesce(p_name, ''))) not between 2 and 60 then raise exception 'bad_name'; end if;
  if coalesce(nullif(p_kind, ''), 'shop') not in ('shop','stall','sewing') then raise exception 'bad_kind'; end if;
  begin
    insert into public.shops(slug, name, kind, district, address, phone, whatsapp, instagram)
    values (v_slug, trim(p_name), coalesce(nullif(p_kind, ''), 'shop'),
            nullif(trim(p_district), ''), nullif(trim(p_address), ''),
            nullif(trim(p_phone), ''), nullif(trim(p_phone), ''),
            nullif(trim(both ' @' from p_instagram), ''))
    returning id into v_id;
  exception when unique_violation then raise exception 'slug_taken';
  end;
  insert into public.shop_members(shop_id, user_id, role) values (v_id, v_uid, 'owner');
  insert into public.shop_private(shop_id) values (v_id);
  return jsonb_build_object('id', v_id, 'slug', v_slug);
end $$;

-- ---------- shopper profile (Telegram link for size alerts) ----------
create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  telegram_chat_id bigint,
  telegram_link_code text not null unique default replace(gen_random_uuid()::text, '-', ''),
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
create policy "users read their profile" on public.profiles
  for select to authenticated using (user_id = (select auth.uid()));

-- ---------- favourites ----------
create table public.favorites (
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);
create index favorites_product_idx on public.favorites(product_id);
alter table public.favorites enable row level security;
revoke all on public.favorites from anon, authenticated;

-- ---------- size alerts ----------
create table public.size_alerts (
  user_id uuid not null references auth.users(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  created_at timestamptz not null default now(),
  notified_at timestamptz,
  primary key (user_id, variant_id)
);
create index size_alerts_variant_idx on public.size_alerts(variant_id) where notified_at is null;
alter table public.size_alerts enable row level security;
revoke all on public.size_alerts from anon, authenticated;

-- ---------- reservations remember the signed-in shopper ----------
alter table public.reservations add column user_id uuid references auth.users(id) on delete set null;
create index reservations_user_idx on public.reservations(user_id) where user_id is not null;

-- reserve_item: unchanged except it records auth.uid() (null for guests).
create or replace function public.reserve_item(
  p_variant_id uuid, p_name text, p_phone text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_name text := trim(coalesce(p_name, ''));
  v_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_phone text; v_ip text; v_iphash text; v_code text; v_try integer := 0;
  v record; v_shop public.shops; v_res public.reservations;
begin
  if char_length(v_name) not between 2 and 60 then raise exception 'bad_name'; end if;
  if char_length(v_digits) = 10 and left(v_digits, 1) = '0' then v_digits := '996' || substr(v_digits, 2); end if;
  if char_length(v_digits) = 9 then v_digits := '996' || v_digits; end if;
  if char_length(v_digits) not between 11 and 15 then raise exception 'bad_phone'; end if;
  v_phone := '+' || v_digits;
  perform private.expire_due();
  begin
    v_ip := trim(split_part(coalesce(
      nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ''), ',', 1));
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
  select pv.id as variant_id, pv.size, pv.color, p.id as product_id, p.title, p.price, p.shop_id into v
  from public.product_variants pv
  join public.products p on p.id = pv.product_id
  join public.shops s on s.id = p.shop_id
  where pv.id = p_variant_id and p.is_active and s.is_published;
  if not found then raise exception 'not_found'; end if;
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
    customer_name, customer_phone, note, expires_at, ip_hash, user_id)
  values (
    v_code, v.shop_id, v.product_id, v.variant_id, v.title, v.size, v.color, v.price,
    v_name, v_phone, nullif(left(trim(coalesce(p_note, '')), 200), ''),
    now() + make_interval(hours => v_shop.hold_hours), v_iphash, auth.uid())
  returning * into v_res;
  return jsonb_build_object(
    'token', v_res.token, 'code', v_res.code, 'status', v_res.status,
    'expires_at', v_res.expires_at, 'created_at', v_res.created_at,
    'title', v_res.product_title, 'size', v_res.size, 'color', v_res.color,
    'price', v_res.price, 'product_id', v_res.product_id,
    'shop', private.shop_public(v_shop));
end $$;

-- After sign-in, reservations made as a guest on this phone become the account's.
create or replace function public.claim_reservations(p_tokens uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  update public.reservations set user_id = auth.uid()
  where user_id is null and token = any((coalesce(p_tokens, '{}'))[1:20]);
  get diagnostics n = row_count;
  return n;
end $$;

-- The account's reservations (any phone), newest first; tokens let the phone cancel them.
create or replace function public.my_account_reservations()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  perform private.expire_due();
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'token', r.token, 'code', r.code, 'status', r.status, 'title', r.product_title,
      'size', r.size, 'color', r.color, 'price', r.price, 'expires_at', r.expires_at,
      'created_at', r.created_at, 'product_id', r.product_id, 'shop', private.shop_public(s))
    order by r.created_at desc), '[]'::jsonb)
  from (select * from public.reservations where user_id = auth.uid() order by created_at desc limit 30) r
  join public.shops s on s.id = r.shop_id);
end $$;

-- ---------- favourites API ----------
create or replace function public.fav_set(p_product_id uuid, p_on boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_on then
    if (select count(*) from public.favorites where user_id = auth.uid()) >= 300 then raise exception 'too_many'; end if;
    insert into public.favorites(user_id, product_id) values (auth.uid(), p_product_id) on conflict do nothing;
  else
    delete from public.favorites where user_id = auth.uid() and product_id = p_product_id;
  end if;
  return p_on;
end $$;

create or replace function public.my_favorites()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'title', p.title, 'price', p.price, 'old_price', p.old_price, 'photo', p.photos[1],
      'shop_name', s.name, 'shop_slug', s.slug,
      'sizes', (select coalesce(jsonb_agg(v.size), '[]'::jsonb) from public.product_variants v
                join public.stock st on st.variant_id = v.id where v.product_id = p.id and st.quantity > 0))
    order by f.created_at desc), '[]'::jsonb)
  from public.favorites f
  join public.products p on p.id = f.product_id and p.is_active
  join public.shops s on s.id = p.shop_id and s.is_published
  where f.user_id = auth.uid());
end $$;

-- ---------- size alerts API ----------
create or replace function public.alert_set(p_variant_id uuid, p_on boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_on then
    if (select count(*) from public.size_alerts where user_id = auth.uid() and notified_at is null) >= 30 then
      raise exception 'too_many';
    end if;
    insert into public.size_alerts(user_id, variant_id) values (auth.uid(), p_variant_id)
    on conflict (user_id, variant_id) do update set notified_at = null, created_at = now();
  else
    delete from public.size_alerts where user_id = auth.uid() and variant_id = p_variant_id;
  end if;
  return p_on;
end $$;

create or replace function public.my_alerts()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'variant_id', a.variant_id, 'product_id', p.id, 'title', p.title, 'size', v.size, 'color', v.color,
      'shop_name', s.name, 'in_stock', st.quantity > 0, 'notified_at', a.notified_at)
    order by a.created_at desc), '[]'::jsonb)
  from public.size_alerts a
  join public.product_variants v on v.id = a.variant_id
  join public.stock st on st.variant_id = v.id
  join public.products p on p.id = v.product_id and p.is_active
  join public.shops s on s.id = p.shop_id and s.is_published
  where a.user_id = auth.uid());
end $$;

-- The profile row (created on first use) with the Telegram link for alerts.
create or replace function public.my_profile()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.profiles; v_bot text := private.setting('telegram_bot_username');
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  insert into public.profiles(user_id) values (auth.uid()) on conflict do nothing;
  select * into r from public.profiles where user_id = auth.uid();
  return jsonb_build_object('telegram', r.telegram_chat_id is not null,
    'telegram_link', case when v_bot is null then null
      else 'https://t.me/' || v_bot || '?start=u' || r.telegram_link_code end);
end $$;

-- When a size comes back in stock, tell everyone waiting for it (Telegram if connected).
create or replace function private.notify_size_back()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_token text := private.setting('telegram_bot_token');
  a record;
begin
  if not (old.quantity = 0 and new.quantity > 0) then return new; end if;
  for a in
    select al.user_id, pr.telegram_chat_id as chat, p.id as product_id, p.title, v.size, s.name as shop
    from public.size_alerts al
    join public.product_variants v on v.id = al.variant_id
    join public.products p on p.id = v.product_id
    join public.shops s on s.id = p.shop_id
    left join public.profiles pr on pr.user_id = al.user_id
    where al.variant_id = new.variant_id and al.notified_at is null
  loop
    if v_token is not null and a.chat is not null then
      begin
        perform net.http_post(
          url := 'https://api.telegram.org/bot' || v_token || '/sendMessage',
          body := jsonb_build_object('chat_id', a.chat, 'text',
            'Размер ' || a.size || ' снова в наличии: ' || a.title || ' — ' || a.shop || E'\n' ||
            coalesce(private.setting('site_url'), 'https://taila.page') || '/item/?id=' || a.product_id),
          headers := jsonb_build_object('Content-Type', 'application/json'));
      exception when others then null;
      end;
    end if;
  end loop;
  update public.size_alerts set notified_at = now() where variant_id = new.variant_id and notified_at is null;
  return new;
exception when others then
  return new; -- an alert problem must never block a stock change
end $$;
create trigger stock_size_back after update of quantity on public.stock
  for each row execute function private.notify_size_back();

-- ---------- grants ----------
revoke execute on function public.claim_reservations(uuid[]), public.my_account_reservations(),
  public.fav_set(uuid, boolean), public.my_favorites(), public.alert_set(uuid, boolean),
  public.my_alerts(), public.my_profile() from public, anon;
grant execute on function public.claim_reservations(uuid[]), public.my_account_reservations(),
  public.fav_set(uuid, boolean), public.my_favorites(), public.alert_set(uuid, boolean),
  public.my_alerts(), public.my_profile() to authenticated;
revoke execute on all functions in schema private from public, anon;
grant execute on function private.is_member(uuid), private.is_member_text(text) to authenticated;

-- Product cards for a list of ids (favourites kept in the phone, up to 60).
create or replace function public.products_by_ids(p_ids uuid[])
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'title', p.title, 'price', p.price, 'old_price', p.old_price,
      'photo', p.photos[1], 'photo2', p.photos[2], 'shop_name', s.name, 'shop_slug', s.slug,
      'sizes', (select coalesce(jsonb_agg(v.size), '[]'::jsonb) from public.product_variants v
                join public.stock st on st.variant_id = v.id where v.product_id = p.id and st.quantity > 0))
    order by array_position(p_ids, p.id)), '[]'::jsonb)
  from public.products p
  join public.shops s on s.id = p.shop_id and s.is_published
  where p.id = any((coalesce(p_ids, '{}'))[1:60]) and p.is_active;
$$;
revoke execute on function public.products_by_ids(uuid[]) from public;
grant execute on function public.products_by_ids(uuid[]) to anon, authenticated;
