-- Seller analytics: everything the cabinet's "Сводка" and "Аналитика" screens need, in one call.
-- Numbers only; no shopper names or phones leave this function.
-- Days are counted in Bishkek time for reservations; view counters are daily totals.
create or replace function public.shop_insights(p_shop_id uuid, p_days integer default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_days integer := least(greatest(coalesce(p_days, 30), 7), 180);
  v_today date := (now() at time zone 'Asia/Bishkek')::date;
  v_from date := v_today - v_days + 1;
  v_prev date := v_from - v_days;
  s public.shops;
  v_tg boolean;
begin
  if not private.is_member(p_shop_id) then raise exception 'forbidden'; end if;
  select * into s from public.shops where id = p_shop_id;
  select telegram_chat_id is not null into v_tg from public.shop_private where shop_id = p_shop_id;

  return jsonb_build_object(
    'days', v_days, 'from', v_from, 'to', v_today,

    -- One row per day, zeros included, so charts have no gaps.
    'series', (select jsonb_agg(jsonb_build_object(
        'day', d.day,
        'views', coalesce((select sum(views) from public.stat_views w where w.shop_id = p_shop_id and w.day = d.day), 0),
        'res', (select count(*) from public.reservations r where r.shop_id = p_shop_id
                and (r.created_at at time zone 'Asia/Bishkek')::date = d.day),
        'picked', (select count(*) from public.reservations r where r.shop_id = p_shop_id and r.status = 'picked_up'
                and (r.created_at at time zone 'Asia/Bishkek')::date = d.day)) order by d.day)
      from (select generate_series(v_prev, v_today, interval '1 day')::date as day) d),

    'now', (select jsonb_build_object(
        'views', coalesce((select sum(views) from public.stat_views where shop_id = p_shop_id and day >= v_from), 0),
        'item_views', coalesce((select sum(views) from public.stat_views where shop_id = p_shop_id and product_id is not null and day >= v_from), 0),
        'res', count(*),
        'picked', count(*) filter (where status = 'picked_up'),
        'expired', count(*) filter (where status = 'expired'),
        'cancelled', count(*) filter (where status = 'cancelled'),
        'revenue', coalesce(sum(price * quantity) filter (where status = 'picked_up'), 0))
      from public.reservations where shop_id = p_shop_id and (created_at at time zone 'Asia/Bishkek')::date >= v_from),

    'prev', (select jsonb_build_object(
        'views', coalesce((select sum(views) from public.stat_views where shop_id = p_shop_id and day >= v_prev and day < v_from), 0),
        'res', count(*),
        'picked', count(*) filter (where status = 'picked_up'),
        'revenue', coalesce(sum(price * quantity) filter (where status = 'picked_up'), 0))
      from public.reservations where shop_id = p_shop_id
        and (created_at at time zone 'Asia/Bishkek')::date >= v_prev and (created_at at time zone 'Asia/Bishkek')::date < v_from),

    -- When shoppers reserve: by weekday (1 = Monday) and by hour, last 90 days.
    'weekday', (select jsonb_agg(jsonb_build_object('d', g.d,
        'res', (select count(*) from public.reservations r where r.shop_id = p_shop_id
                and r.created_at > now() - interval '90 days'
                and extract(isodow from r.created_at at time zone 'Asia/Bishkek') = g.d),
        'views', coalesce((select sum(views) from public.stat_views w where w.shop_id = p_shop_id
                and w.day > v_today - 90 and extract(isodow from w.day) = g.d), 0)) order by g.d)
      from generate_series(1, 7) g(d)),
    'hours', (select jsonb_agg(coalesce(h.n, 0) order by g.h)
      from generate_series(0, 23) g(h)
      left join (select extract(hour from created_at at time zone 'Asia/Bishkek')::int as h, count(*) as n
                 from public.reservations where shop_id = p_shop_id and created_at > now() - interval '90 days'
                 group by 1) h on h.h = g.h),

    -- Items: views, reservations, pickups, stock left. "slow": in stock, seen, never reserved.
    'items', coalesce((select jsonb_agg(x order by x.views desc, x.res desc) from (
        select p.id, p.title, p.category, p.price, p.photos[1] as photo,
          coalesce((select sum(v.views) from public.stat_views v where v.product_id = p.id and v.day >= v_from), 0) as views,
          (select count(*) from public.reservations r where r.product_id = p.id
             and (r.created_at at time zone 'Asia/Bishkek')::date >= v_from) as res,
          (select count(*) from public.reservations r where r.product_id = p.id and r.status = 'picked_up'
             and (r.created_at at time zone 'Asia/Bishkek')::date >= v_from) as picked,
          coalesce((select sum(st.quantity) from public.product_variants pv join public.stock st on st.variant_id = pv.id
             where pv.product_id = p.id), 0) as stock,
          p.created_at
        from public.products p where p.shop_id = p_shop_id and p.is_active) x), '[]'::jsonb),

    'categories', coalesce((select jsonb_agg(jsonb_build_object('category', c.category, 'res', c.res, 'items', c.items) order by c.res desc, c.items desc)
      from (select p.category, count(distinct p.id) as items,
              count(r.id) filter (where (r.created_at at time zone 'Asia/Bishkek')::date >= v_from) as res
            from public.products p left join public.reservations r on r.product_id = p.id
            where p.shop_id = p_shop_id and p.is_active group by p.category) c), '[]'::jsonb),

    'city_sizes', coalesce((select jsonb_agg(jsonb_build_object('group', z.size_group, 'size', z.size, 'n', z.n,
          'your_items', (select count(distinct v.product_id) from public.product_variants v
                         join public.stock st on st.variant_id = v.id
                         join public.products p on p.id = v.product_id and p.is_active
                         where v.shop_id = p_shop_id and v.size = z.size and st.quantity > 0
                           and private.size_group(p.category) = z.size_group)) order by z.n desc)
        from (select size_group, size, sum(n) as n from public.stat_sizes where day >= v_from
              group by size_group, size order by sum(n) desc limit 10) z), '[]'::jsonb),

    -- Stock health for the to-do list.
    'stock', (select jsonb_build_object(
        'products', (select count(*) from public.products where shop_id = p_shop_id),
        'active', (select count(*) from public.products where shop_id = p_shop_id and is_active),
        'no_photo', (select count(*) from public.products where shop_id = p_shop_id and is_active and cardinality(photos) = 0),
        'sizes_in_stock', count(*) filter (where st.quantity > 0),
        'last_one', count(*) filter (where st.quantity = 1),
        'sold_out', count(*) filter (where st.quantity = 0),
        'checked_at', max(st.last_confirmed_at))
      from public.stock st join public.product_variants v on v.id = st.variant_id
      join public.products p on p.id = v.product_id and p.is_active
      where st.shop_id = p_shop_id),

    'todo', (select jsonb_build_object(
        'pending', count(*) filter (where status = 'pending'),
        'confirmed', count(*) filter (where status = 'confirmed'),
        'expiring', count(*) filter (where status in ('pending', 'confirmed') and expires_at < now() + interval '3 hours'))
      from public.reservations where shop_id = p_shop_id and status in ('pending', 'confirmed')),

    'setup', jsonb_build_object(
        'logo', s.logo_photo is not null, 'cover', s.cover_photo is not null,
        'about', coalesce(s.tagline, s.description, '') <> '',
        'contacts', coalesce(s.whatsapp, s.phone, '') <> '' and coalesce(s.address, '') <> '',
        'instagram', coalesce(s.instagram, '') <> '',
        'telegram', coalesce(v_tg, false), 'published', s.is_published,
        'products5', (select count(*) >= 5 from public.products where shop_id = p_shop_id and is_active and cardinality(photos) > 0)),

    'reviews', (select jsonb_build_object('count', count(*), 'avg', round(avg(rating)::numeric, 1),
        'unanswered', count(*) filter (where reply is null))
      from public.reviews where shop_id = p_shop_id and not hidden)
  );
end $$;

revoke execute on function public.shop_insights(uuid, integer) from public, anon;
grant execute on function public.shop_insights(uuid, integer) to authenticated;
