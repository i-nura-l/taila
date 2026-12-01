-- Stage 2: reviews after pickup. Only a reservation the seller marked "picked up"
-- can be reviewed, once (it can be edited later). No fake reviews: you need the
-- reservation's secret token, which only the shopper's phone or account has.
-- Public pages show the shopper's first name only. Sellers can reply; they cannot
-- delete or hide a review (only TAILA can, by setting hidden after a report).

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  reservation_id uuid not null unique references public.reservations(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_title text not null,
  author text not null,
  rating smallint not null check (rating between 1 and 5),
  body text check (char_length(body) <= 500),
  reply text check (char_length(reply) <= 500),
  replied_at timestamptz,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index reviews_shop_idx on public.reviews(shop_id, created_at desc) where not hidden;
create index reviews_product_idx on public.reviews(product_id);
alter table public.reviews enable row level security;
-- No table policies: everyone goes through the functions below.

-- Shopper leaves or edits a review for a picked-up reservation.
create or replace function public.review_submit(p_token uuid, p_rating integer, p_body text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.reservations;
  v_body text := nullif(left(trim(coalesce(p_body, '')), 500), '');
  v_author text;
  v_id uuid;
begin
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'bad_rating'; end if;
  select * into r from public.reservations where token = p_token;
  if not found or r.status <> 'picked_up' then raise exception 'not_found'; end if;
  if r.created_at < now() - interval '120 days' then raise exception 'too_late'; end if;
  v_author := coalesce(nullif(split_part(trim(r.customer_name), ' ', 1), ''), 'Покупатель');
  insert into public.reviews(shop_id, reservation_id, product_id, product_title, author, rating, body)
  values (r.shop_id, r.id, r.product_id, r.product_title, left(v_author, 30), p_rating, v_body)
  on conflict (reservation_id) do update
    set rating = excluded.rating, body = excluded.body, updated_at = now()
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'rating', p_rating, 'body', v_body);
end $$;

-- Which of my picked-up reservations I already reviewed (guests send the tokens kept on the phone).
create or replace function public.my_reviews(p_tokens uuid[])
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('token', r.token, 'rating', v.rating, 'body', v.body, 'reply', v.reply)), '[]'::jsonb)
  from public.reservations r join public.reviews v on v.reservation_id = r.id
  where r.token = any(p_tokens[1:50]);
$$;

-- Public: rating summary and the latest reviews of a shop.
create or replace function private.shop_reviews_json(p_shop_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'count', (select count(*) from public.reviews where shop_id = p_shop_id and not hidden),
    'avg', (select round(avg(rating)::numeric, 1) from public.reviews where shop_id = p_shop_id and not hidden),
    'items', coalesce((select jsonb_agg(x order by x.created_at desc) from (
      select id, author, rating, body, reply, product_title, created_at
      from public.reviews where shop_id = p_shop_id and not hidden
      order by created_at desc limit 20) x), '[]'::jsonb));
$$;

-- Seller: all reviews of the shop, newest first, and a reply.
create or replace function public.seller_reviews(p_shop_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_member(p_shop_id) then raise exception 'forbidden'; end if;
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select id, author, rating, body, reply, product_title, hidden, created_at
    from public.reviews where shop_id = p_shop_id order by created_at desc limit 100) x), '[]'::jsonb);
end $$;

create or replace function public.review_reply(p_review_id uuid, p_reply text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_shop uuid;
begin
  select shop_id into v_shop from public.reviews where id = p_review_id;
  if v_shop is null or not private.is_member(v_shop) then raise exception 'not_found'; end if;
  update public.reviews
    set reply = nullif(left(trim(coalesce(p_reply, '')), 500), ''),
        replied_at = case when nullif(trim(coalesce(p_reply, '')), '') is null then null else now() end
  where id = p_review_id;
end $$;

-- Tell the seller in Telegram when a new review arrives.
create or replace function private.notify_new_review()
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
      'Новый отзыв ' || repeat('★', new.rating) || repeat('☆', 5 - new.rating) || E'\n' ||
      new.product_title || ' — ' || new.author ||
      coalesce(E'\n«' || new.body || '»', '') || E'\n' ||
      'Ответить можно в кабинете: ' || coalesce(private.setting('site_url'), 'https://taila.page') || '/seller/'),
    headers := jsonb_build_object('Content-Type', 'application/json'));
  return new;
exception when others then
  return new;
end $$;
create trigger reviews_notify after insert on public.reviews
  for each row execute function private.notify_new_review();

revoke execute on function public.review_submit(uuid, integer, text), public.my_reviews(uuid[]),
  public.seller_reviews(uuid), public.review_reply(uuid, text) from public, anon, authenticated;
revoke execute on function private.shop_reviews_json(uuid), private.notify_new_review() from public, anon, authenticated;
grant execute on function public.review_submit(uuid, integer, text), public.my_reviews(uuid[]) to anon, authenticated;
grant execute on function public.seller_reviews(uuid), public.review_reply(uuid, text) to authenticated;
