-- 0006 (30 Nov 2026): brand-style shop pages.
-- Shops get a template, a brand colour, a tagline, a cover and a logo.
-- Products get an optional collection ("Зима 2026", "Вечерние").
-- Public pages read them through the same functions as before.

alter table public.shops
  add column template text not null default 'atelier',
  add column brand_color text not null default '#644c7d',
  add column tagline text,
  add column cover_photo text,
  add column logo_photo text,
  add constraint shops_template check (template in ('atelier', 'boutique', 'bazaar')),
  add constraint shops_brand_color check (brand_color ~ '^#[0-9a-f]{6}$'),
  add constraint shops_tagline_len check (tagline is null or char_length(tagline) <= 80),
  -- A cover or logo must live in the shop's own photo folder (demo shops: the demo folder).
  add constraint shops_cover_path check (cover_photo is null
    or cover_photo ~ ('^' || id::text || '/[A-Za-z0-9_.-]+$')
    or (is_demo and cover_photo ~ '^demo/[a-z0-9_.-]+$')),
  add constraint shops_logo_path check (logo_photo is null
    or logo_photo ~ ('^' || id::text || '/[A-Za-z0-9_.-]+$')
    or (is_demo and logo_photo ~ '^demo/[a-z0-9_.-]+$'));

alter table public.products
  add column collection text,
  add constraint products_collection_len check (collection is null or char_length(collection) between 1 and 30);

-- Sellers may change the new shop fields (row-level security still limits them to their own shop).
grant update (template, brand_color, tagline, cover_photo, logo_photo) on public.shops to authenticated;

-- What shoppers see of a shop, now with its branding.
create or replace function private.shop_public(s public.shops)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', s.id, 'slug', s.slug, 'name', s.name, 'kind', s.kind, 'description', s.description,
    'city', s.city, 'district', s.district, 'address', s.address, 'phone', s.phone,
    'whatsapp', s.whatsapp, 'instagram', s.instagram, 'working_hours', s.working_hours,
    'currency', s.currency, 'hold_hours', s.hold_hours, 'is_demo', s.is_demo,
    'template', s.template, 'brand_color', s.brand_color, 'tagline', s.tagline,
    'cover_photo', s.cover_photo, 'logo_photo', s.logo_photo);
$$;

-- Shop page: products now carry their collection and creation date ("New" = last 21 days).
create or replace function public.get_shop_page(p_slug text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'shop', private.shop_public(s),
    'products', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', p.id, 'title', p.title, 'price', p.price, 'old_price', p.old_price,
          'category', p.category, 'photos', to_jsonb(p.photos), 'collection', p.collection,
          'is_new', p.created_at > now() - interval '21 days',
          'variants', private.variants_public(p.id))
        order by p.created_at desc)
      from public.products p where p.shop_id = s.id and p.is_active), '[]'::jsonb))
  from public.shops s
  where s.slug = lower(trim(p_slug)) and s.is_published;
$$;

-- The "Shops" section: every published shop with something to show.
create or replace function public.list_shops()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x.j order by x.n desc, x.name), '[]'::jsonb) from (
    select s.name, count(p.id) as n,
      jsonb_build_object(
        'slug', s.slug, 'name', s.name, 'kind', s.kind, 'district', s.district,
        'tagline', s.tagline, 'brand_color', s.brand_color, 'template', s.template,
        'cover_photo', s.cover_photo, 'logo_photo', s.logo_photo, 'is_demo', s.is_demo,
        'count', count(p.id),
        'photos', coalesce((select jsonb_agg(q.photos[1]) from (
            select p2.photos from public.products p2
            where p2.shop_id = s.id and p2.is_active and cardinality(p2.photos) > 0
            order by p2.created_at desc limit 3) q), '[]'::jsonb)) as j
    from public.shops s
    left join public.products p on p.shop_id = s.id and p.is_active
    where s.is_published
    group by s.id
    having count(p.id) > 0) x;
$$;

-- Save a product: same as before, plus its collection.
create or replace function public.save_product(p_shop_id uuid, p_product jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := nullif(p_product ->> 'id', '')::uuid;
  v_is_demo boolean;
  v_photos text[];
  v_photo text;
  v_collection text := nullif(left(trim(coalesce(p_product ->> 'collection', '')), 30), '');
  v jsonb;
  v_size text;
  v_color text;
  v_qty integer;
  v_vid uuid;
  v_keep uuid[] := '{}';
  v_sort integer := 0;
begin
  if not private.is_member(p_shop_id) then raise exception 'forbidden'; end if;
  select is_demo into v_is_demo from public.shops where id = p_shop_id;

  select coalesce(array_agg(x), '{}') into v_photos
  from jsonb_array_elements_text(coalesce(p_product -> 'photos', '[]'::jsonb)) x;
  foreach v_photo in array v_photos loop
    if not (v_photo ~ ('^' || p_shop_id::text || '/[A-Za-z0-9_.-]+$')
            or (v_is_demo and v_photo ~ '^demo/[a-z0-9_.-]+$')) then
      raise exception 'bad_photo';
    end if;
  end loop;

  if jsonb_typeof(p_product -> 'variants') is distinct from 'array'
     or jsonb_array_length(p_product -> 'variants') not between 1 and 30 then
    raise exception 'bad_variants';
  end if;

  if v_id is null then
    if (select count(*) from public.products where shop_id = p_shop_id) >= 300 then
      raise exception 'product_limit';
    end if;
    insert into public.products(shop_id, title, description, category, price, old_price, photos, is_active, collection)
    values (p_shop_id, trim(p_product ->> 'title'), nullif(trim(p_product ->> 'description'), ''),
            coalesce(nullif(p_product ->> 'category', ''), 'other'),
            (p_product ->> 'price')::integer, nullif(p_product ->> 'old_price', '')::integer,
            v_photos, coalesce((p_product ->> 'is_active')::boolean, true), v_collection)
    returning id into v_id;
  else
    update public.products set
      title = trim(p_product ->> 'title'),
      description = nullif(trim(p_product ->> 'description'), ''),
      category = coalesce(nullif(p_product ->> 'category', ''), 'other'),
      price = (p_product ->> 'price')::integer,
      old_price = nullif(p_product ->> 'old_price', '')::integer,
      photos = v_photos,
      is_active = coalesce((p_product ->> 'is_active')::boolean, true),
      collection = v_collection
    where id = v_id and shop_id = p_shop_id;
    if not found then raise exception 'not_found'; end if;
  end if;

  for v in select * from jsonb_array_elements(p_product -> 'variants') loop
    v_size := upper(trim(coalesce(v ->> 'size', '')));
    v_color := trim(coalesce(v ->> 'color', ''));
    v_qty := least(greatest(coalesce((v ->> 'quantity')::integer, 0), 0), 9999);
    if v_size = '' then raise exception 'bad_variants'; end if;
    insert into public.product_variants(product_id, shop_id, size, color, sort)
    values (v_id, p_shop_id, v_size, v_color, v_sort)
    on conflict (product_id, size, color) do update set sort = excluded.sort
    returning id into v_vid;
    insert into public.stock(variant_id, shop_id, quantity, last_confirmed_at)
    values (v_vid, p_shop_id, v_qty, now())
    on conflict (variant_id) do update set quantity = excluded.quantity, last_confirmed_at = now();
    v_keep := v_keep || v_vid;
    v_sort := v_sort + 1;
  end loop;
  delete from public.product_variants where product_id = v_id and not (id = any(v_keep));
  return v_id;
end $$;

-- Demo shops show off the three templates.
update public.shops set template = 'atelier', brand_color = '#7a4b8c',
  tagline = 'Женственная одежда на каждый день' where slug = 'demo-aiym' and is_demo;
update public.shops set template = 'bazaar', brand_color = '#1f5c6b',
  tagline = 'Пальто, брюки и обувь по ценам рынка' where slug = 'demo-dordoi-27' and is_demo;
update public.shops set template = 'boutique', brand_color = '#8c2f39',
  tagline = 'Национальная и детская одежда, шьём на заказ' where slug = 'demo-kyial' and is_demo;
update public.products p set collection = c.collection
from (values ('Платье миди «Сирень»', 'Вечерние'), ('Платье-рубашка розовое', 'Лето'),
             ('Блуза льняная зелёная', 'Лето'), ('Пальто шерстяное тёмное', 'Зима'),
             ('Пальто бежевое прямое', 'Зима'), ('Чепкен с орнаментом', 'Праздник'),
             ('Жилет праздничный красный', 'Праздник')) as c(title, collection)
where p.title = c.title and p.shop_id in (select id from public.shops where is_demo);

revoke execute on function public.list_shops() from public, anon, authenticated;
grant execute on function public.list_shops() to anon, authenticated;
revoke execute on function public.save_product(uuid, jsonb) from public, anon;
grant execute on function public.save_product(uuid, jsonb) to authenticated;
