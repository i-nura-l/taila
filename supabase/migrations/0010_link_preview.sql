-- Link previews: when a shop or item link is pasted into Telegram, WhatsApp or Instagram,
-- their robots read the page title, text and picture. The site is static, so the edge
-- worker asks this small function for those three things (robots only, never people).
-- Only public data of published shops and active products.
create or replace function public.link_preview(p_shop text default null, p_item uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object(
       'title', p.title || ' — ' || s.name,
       'description', replace(to_char(p.price, 'FM999G999G990'), ',', ' ') || ' сом · в наличии: ' ||
         coalesce((select string_agg(distinct v.size, ', ')
                   from public.product_variants v join public.stock st on st.variant_id = v.id
                   where v.product_id = p.id and st.quantity > 0), 'нет') ||
         ' · ' || s.city || '. Бронь на TAILA.',
       'image', p.photos[1])
     from public.products p join public.shops s on s.id = p.shop_id
     where p_item is not null and p.id = p_item and p.is_active and s.is_published),
    (select jsonb_build_object(
       'title', s.name || ' — TAILA',
       'description', coalesce(nullif(s.tagline, ''), nullif(left(s.description, 160), ''),
         'Размеры в наличии сегодня и бронь до поездки') || ' · ' || s.city,
       'image', coalesce(s.cover_photo, s.logo_photo,
         (select p.photos[1] from public.products p
          where p.shop_id = s.id and p.is_active and cardinality(p.photos) > 0
          order by p.created_at desc limit 1)))
     from public.shops s
     where p_shop is not null and s.slug = lower(p_shop) and s.is_published));
$$;
revoke execute on function public.link_preview(text, uuid) from public, anon, authenticated;
grant execute on function public.link_preview(text, uuid) to anon;
