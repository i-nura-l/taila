-- Security review, 1 Dec 2026.

-- 1) Supabase gives new tables full rights for anon/authenticated by default. Row-level
--    security blocked every row, but TRUNCATE ignores RLS. Take the rights away, and stop
--    future tables and functions from getting them automatically.
revoke all on public.looks, public.reviews from anon, authenticated;
grant select on public.looks to authenticated;                    -- cabinet reads its own looks (RLS)
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from public, anon, authenticated;

-- 2) Reservation limits used the first X-Forwarded-For address, which the visitor can set.
--    Use Cloudflare's cf-connecting-ip (set by Cloudflare, cannot be faked), else the last
--    X-Forwarded-For entry. Also: at most 60 reservations per shop per hour, so a script
--    cannot hold all of a shop's stock with made-up phone numbers.
do $$
declare
  src text := pg_get_functiondef('public.reserve_item(uuid,text,text,text)'::regprocedure);
  a text := $a$    v_ip := trim(split_part(coalesce(
      nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ''), ',', 1));$a$;
  b text := $b$    v_ip := trim(coalesce(
      nullif(current_setting('request.headers', true), '')::json ->> 'cf-connecting-ip',
      reverse(split_part(reverse(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', '')), ',', 1)),
      ''));$b$;
  c text := $c$  if not found then raise exception 'not_found'; end if;
  update public.stock$c$;
  d text := $d$  if not found then raise exception 'not_found'; end if;
  if (select count(*) from public.reservations
      where shop_id = v.shop_id and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'too_many';
  end if;
  update public.stock$d$;
  out text;
begin
  if position(a in src) = 0 or position(c in src) = 0 then raise exception 'reserve_item changed, patch by hand'; end if;
  out := replace(replace(src, a, b), c, d);
  execute out;
end $$;

-- 3) City size counter: only sizes that exist in some shop, so it cannot be filled with junk rows.
create or replace function public.track_size(p_size text, p_group text default 'clothes')
returns void language sql security definer set search_path = '' as $$
  insert into public.stat_sizes(size_group, size, n)
  select coalesce(nullif(p_group, ''), 'clothes'), upper(trim(p_size)), 1
  where char_length(trim(coalesce(p_size, ''))) between 1 and 12
    and coalesce(nullif(p_group, ''), 'clothes') in ('clothes', 'shoes', 'kids')
    and exists (select 1 from public.product_variants v where v.size = upper(trim(p_size)))
  on conflict (day, size_group, size) do update set n = public.stat_sizes.n + 1;
$$;
revoke execute on function public.track_size(text, text) from public;
grant execute on function public.track_size(text, text) to anon, authenticated;

-- 4) Demo accounts can be claimed once; after that the email is forgotten.
create or replace function private.claim_demo_account()
returns trigger language plpgsql security definer set search_path = '' as $$
declare d private.demo_accounts;
begin
  delete from private.demo_accounts where email = lower(new.email) returning * into d;
  if d.email is null then return new; end if;
  if d.kind = 'seller' then
    insert into public.shop_members(shop_id, user_id, role) values (d.shop_id, new.id, 'owner') on conflict do nothing;
  else
    perform private.seed_shopper(new.id, d.persona);
  end if;
  return new;
exception when others then
  return new;
end $$;

-- 5) AI listing helper: only members of the shop that owns the photo, 40 calls per person
--    per day, so one account cannot use up the free daily AI allowance for everyone.
create table if not exists private.ai_usage (
  user_id uuid not null,
  day date not null default current_date,
  n integer not null default 0,
  primary key (user_id, day)
);
create or replace function public.ai_quota_take(p_photo text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_shop text := split_part(coalesce(p_photo, ''), '/', 1); v_n integer;
begin
  if auth.uid() is null or not private.is_member_text(v_shop) then return false; end if;
  insert into private.ai_usage(user_id) values (auth.uid())
    on conflict (user_id, day) do update set n = private.ai_usage.n + 1
    returning n into v_n;
  delete from private.ai_usage where day < current_date - 7;
  return coalesce(v_n, 0) < 40;
end $$;
revoke execute on function public.ai_quota_take(text) from public, anon;
grant execute on function public.ai_quota_take(text) to authenticated;

drop function if exists public.tmp_header_probe();
