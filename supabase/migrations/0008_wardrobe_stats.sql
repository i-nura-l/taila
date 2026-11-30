-- 0008 (30 Nov 2026): wardrobe (first version) and seller statistics (first version).

-- ---------- wardrobe ----------
create table public.wardrobe_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  category text not null default 'other'
    check (category in ('dress','outerwear','top','bottom','shoes','kids','national','accessory','other')),
  size text check (size is null or char_length(size) <= 12),
  color text check (color is null or char_length(color) <= 30),
  photo text check (photo is null or char_length(photo) <= 200),
  shop_id uuid references public.shops(id) on delete set null,
  product_id uuid references public.products(id) on delete set null,
  shop_name text,
  source text not null default 'own' check (source in ('own', 'taila')),
  created_at timestamptz not null default now()
);
create index wardrobe_user_idx on public.wardrobe_items(user_id, created_at desc);
create index wardrobe_shop_idx on public.wardrobe_items(shop_id);
create index wardrobe_product_idx on public.wardrobe_items(product_id);
alter table public.wardrobe_items enable row level security;
revoke all on public.wardrobe_items from anon, authenticated;
grant select, delete on public.wardrobe_items to authenticated;
grant insert (title, category, size, color, photo) on public.wardrobe_items to authenticated;
grant update (title, category, size, color, photo) on public.wardrobe_items to authenticated;
create policy "own wardrobe read" on public.wardrobe_items for select to authenticated using (user_id = (select auth.uid()));
create policy "own wardrobe add" on public.wardrobe_items for insert to authenticated with check (user_id = (select auth.uid()));
create policy "own wardrobe edit" on public.wardrobe_items for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own wardrobe delete" on public.wardrobe_items for delete to authenticated using (user_id = (select auth.uid()));
alter table public.wardrobe_items alter column user_id set default auth.uid();

-- 300 items per person is plenty for now.
create or replace function private.wardrobe_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.wardrobe_items where user_id = new.user_id) >= 300 then raise exception 'too_many'; end if;
  return new;
end $$;
create trigger wardrobe_limit before insert on public.wardrobe_items for each row execute function private.wardrobe_limit();

-- A picked-up reservation of a signed-in shopper lands in their wardrobe by itself.
create or replace function private.wardrobe_from_pickup()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'picked_up' and old.status is distinct from 'picked_up' and new.user_id is not null then
    insert into public.wardrobe_items(user_id, title, category, size, color, photo, shop_id, product_id, shop_name, source)
    select new.user_id, new.product_title, coalesce(p.category, 'other'), new.size, nullif(new.color, ''),
           p.photos[1], new.shop_id, new.product_id, s.name, 'taila'
    from public.shops s left join public.products p on p.id = new.product_id
    where s.id = new.shop_id;
  end if;
  return new;
exception when others then
  return new; -- the wardrobe must never block a pickup
end $$;
create trigger reservations_wardrobe after update of status on public.reservations
  for each row execute function private.wardrobe_from_pickup();

-- Own photos go to the folder u/<user id>/ in the photo bucket.
create policy "users upload own wardrobe photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'product-photos' and (storage.foldername(name))[1] = 'u'
              and (storage.foldername(name))[2] = (select auth.uid())::text);
create policy "users delete own wardrobe photos" on storage.objects for delete to authenticated
  using (bucket_id = 'product-photos' and (storage.foldername(name))[1] = 'u'
         and (storage.foldername(name))[2] = (select auth.uid())::text);

-- ---------- statistics: daily counters, no personal data ----------
create table public.stat_views (
  day date not null default current_date,
  shop_id uuid not null references public.shops(id) on delete cascade,
  product_id uuid references public.products(id) on delete cascade,
  views integer not null default 0
);
create unique index stat_views_key on public.stat_views(day, shop_id, product_id) nulls not distinct;
create index stat_views_product_idx on public.stat_views(product_id);
alter table public.stat_views enable row level security;
revoke all on public.stat_views from anon, authenticated;

create table public.stat_sizes (
  day date not null default current_date,
  size_group text not null,
  size text not null,
  n integer not null default 0,
  primary key (day, size_group, size)
);
alter table public.stat_sizes enable row level security;
revoke all on public.stat_sizes from anon, authenticated;

-- Count a view of a shop page (product null) or of an item page.
create or replace function public.track_view(p_shop_id uuid, p_product_id uuid default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.stat_views(shop_id, product_id, views)
  select s.id, p_product_id, 1 from public.shops s
  where s.id = p_shop_id and s.is_published
    and (p_product_id is null or exists (select 1 from public.products p where p.id = p_product_id and p.shop_id = s.id))
  on conflict (day, shop_id, product_id) do update set views = public.stat_views.views + 1;
$$;

-- Count a size chosen in the city-wide size picker (demand, not tied to a person).
create or replace function public.track_size(p_size text, p_group text default 'clothes')
returns void language sql security definer set search_path = '' as $$
  insert into public.stat_sizes(size_group, size, n)
  select coalesce(nullif(p_group, ''), 'clothes'), upper(trim(p_size)), 1
  where char_length(trim(coalesce(p_size, ''))) between 1 and 12
    and coalesce(nullif(p_group, ''), 'clothes') in ('clothes', 'shoes', 'kids')
  on conflict (day, size_group, size) do update set n = public.stat_sizes.n + 1;
$$;

-- Everything the seller dashboard shows, for the last p_days days.
create or replace function public.shop_stats(p_shop_id uuid, p_days integer default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_from date := current_date - least(greatest(coalesce(p_days, 30), 1), 365) + 1;
begin
  if not private.is_member(p_shop_id) then raise exception 'forbidden'; end if;
  return jsonb_build_object(
    'days', current_date - v_from + 1,
    'shop_views', coalesce((select sum(views) from public.stat_views
        where shop_id = p_shop_id and product_id is null and day >= v_from), 0),
    'item_views', coalesce((select sum(views) from public.stat_views
        where shop_id = p_shop_id and product_id is not null and day >= v_from), 0),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'views', d.v) order by d.day)
        from (select day, sum(views) as v from public.stat_views
              where shop_id = p_shop_id and day >= v_from group by day) d), '[]'::jsonb),
    'reservations', (select jsonb_build_object(
        'total', count(*),
        'picked_up', count(*) filter (where status = 'picked_up'),
        'expired', count(*) filter (where status = 'expired'),
        'cancelled', count(*) filter (where status = 'cancelled'),
        'active', count(*) filter (where status in ('pending', 'confirmed')))
      from public.reservations where shop_id = p_shop_id and created_at >= v_from),
    'top_items', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'title', u.title, 'views', u.views,
          'reservations', u.res) order by u.views desc, u.res desc) from (
        select p.id, p.title,
          coalesce((select sum(v.views) from public.stat_views v where v.product_id = p.id and v.day >= v_from), 0) as views,
          (select count(*) from public.reservations r where r.product_id = p.id and r.created_at >= v_from) as res
        from public.products p where p.shop_id = p_shop_id and p.is_active
        order by 3 desc, 4 desc limit 5) u where u.views > 0 or u.res > 0), '[]'::jsonb),
    'city_sizes', coalesce((select jsonb_agg(jsonb_build_object('group', z.size_group, 'size', z.size, 'n', z.n,
          'your_items', (select count(distinct v.product_id) from public.product_variants v
                         join public.stock st on st.variant_id = v.id
                         join public.products p on p.id = v.product_id and p.is_active
                         where v.shop_id = p_shop_id and v.size = z.size and st.quantity > 0
                           and private.size_group(p.category) = z.size_group)) order by z.n desc)
        from (select size_group, size, sum(n) as n from public.stat_sizes where day >= v_from
              group by size_group, size order by sum(n) desc limit 8) z), '[]'::jsonb));
end $$;

-- Keep counters for 400 days.
select cron.schedule('taila-trim-stats', '23 3 * * 0',
  $$delete from public.stat_views where day < current_date - 400; delete from public.stat_sizes where day < current_date - 400$$);

revoke execute on function public.track_view(uuid, uuid), public.track_size(text, text), public.shop_stats(uuid, integer) from public;
revoke execute on function public.shop_stats(uuid, integer) from anon;
grant execute on function public.track_view(uuid, uuid), public.track_size(text, text) to anon, authenticated;
grant execute on function public.shop_stats(uuid, integer) to authenticated;
revoke execute on all functions in schema private from public, anon;
grant execute on function private.is_member(uuid), private.is_member_text(text) to authenticated;
