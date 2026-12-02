-- Real pilot numbers for the About page. Demo shops and the founder's test shop are
-- flagged is_test and left out, so the page never shows made-up traction.
alter table public.shops add column if not exists is_test boolean not null default false;
update public.shops set is_test = true where slug like 'demo-%' or slug = 'taila-shop';
-- (sellers cannot change is_test: it is not in the column grant for shops)

create or replace function public.pilot_stats()
returns jsonb language sql stable security definer set search_path = '' as $$
  with s as (select id from public.shops where not is_test and is_published),
  r as (select status, created_at from public.reservations where shop_id in (select id from s))
  select jsonb_build_object(
    'shops',        (select count(*) from s),
    'items',        (select count(*) from public.products p where p.shop_id in (select id from s) and p.is_active),
    'reservations', (select count(*) from r),
    'res_30d',      (select count(*) from r where created_at > now() - interval '30 days'),
    'picked_up',    (select count(*) from r where status = 'picked_up'),
    'finished',     (select count(*) from r where status in ('picked_up','cancelled','expired')),
    'since',        (select min(created_at)::date from public.shops where not is_test)
  );
$$;
revoke all on function public.pilot_stats() from public, anon, authenticated;
grant execute on function public.pilot_stats() to anon, authenticated;
