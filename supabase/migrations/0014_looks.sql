-- Stage 2: looks (lookbooks). A seller posts an outfit photo and tags 1-6 of the
-- shop's own items; shoppers see the look on the Looks page and the shop page and
-- reserve any tagged item in one tap. Sellers only for now (no open posting, so no
-- moderation work). Also shop_extras: reviews + looks for the shop page in one call.

create table public.looks (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  photo text not null,
  caption text check (char_length(caption) <= 300),
  product_ids uuid[] not null check (cardinality(product_ids) between 1 and 6),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create index looks_feed_idx on public.looks(created_at desc) where is_active;
create index looks_shop_idx on public.looks(shop_id, created_at desc);
alter table public.looks enable row level security;
create policy "members read their looks" on public.looks for select to authenticated
  using (private.is_member(shop_id));
-- Writes only through save_look / delete_look below.

create or replace function public.save_look(p_shop_id uuid, p_look jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := nullif(p_look ->> 'id', '')::uuid;
  v_photo text := p_look ->> 'photo';
  v_caption text := nullif(left(trim(coalesce(p_look ->> 'caption', '')), 300), '');
  v_products uuid[];
begin
  if not private.is_member(p_shop_id) then raise exception 'forbidden'; end if;
  if v_photo is null or v_photo !~ ('^' || p_shop_id::text || '/[A-Za-z0-9_.-]+$') then raise exception 'bad_photo'; end if;
  select coalesce(array_agg(distinct x::uuid), '{}') into v_products
  from jsonb_array_elements_text(coalesce(p_look -> 'product_ids', '[]'::jsonb)) x;
  if cardinality(v_products) not between 1 and 6
     or exists (select 1 from unnest(v_products) pid
                where not exists (select 1 from public.products p where p.id = pid and p.shop_id = p_shop_id)) then
    raise exception 'bad_look_items';
  end if;
  if v_id is null then
    if (select count(*) from public.looks where shop_id = p_shop_id) >= 60 then raise exception 'look_limit'; end if;
    insert into public.looks(shop_id, photo, caption, product_ids, is_active)
    values (p_shop_id, v_photo, v_caption, v_products, coalesce((p_look ->> 'is_active')::boolean, true))
    returning id into v_id;
  else
    update public.looks set photo = v_photo, caption = v_caption, product_ids = v_products,
      is_active = coalesce((p_look ->> 'is_active')::boolean, true)
    where id = v_id and shop_id = p_shop_id;
    if not found then raise exception 'not_found'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.delete_look(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_shop uuid;
begin
  select shop_id into v_shop from public.looks where id = p_id;
  if v_shop is null or not private.is_member(v_shop) then raise exception 'not_found'; end if;
  delete from public.looks where id = p_id;
end $$;

-- A look as shoppers see it: only active items, each with the sizes in stock now.
create or replace function private.look_json(l public.looks)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', l.id, 'photo', l.photo, 'caption', l.caption, 'created_at', l.created_at,
    'shop', jsonb_build_object('id', s.id, 'slug', s.slug, 'name', s.name, 'brand_color', s.brand_color),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'title', p.title, 'price', p.price, 'old_price', p.old_price, 'photo', p.photos[1],
        'sizes', coalesce((select jsonb_agg(v.size order by v.sort)
                           from public.product_variants v join public.stock st on st.variant_id = v.id
                           where v.product_id = p.id and st.quantity > 0), '[]'::jsonb))
        order by array_position(l.product_ids, p.id))
      from public.products p where p.id = any(l.product_ids) and p.is_active), '[]'::jsonb))
  from public.shops s where s.id = l.shop_id;
$$;

-- Looks page: newest looks from all published shops, 12 at a time.
create or replace function public.looks_feed(p_before timestamptz default null, p_limit integer default 12)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(private.look_json(l) order by l.created_at desc), '[]'::jsonb)
  from (select l.* from public.looks l join public.shops s on s.id = l.shop_id
        where l.is_active and s.is_published and (p_before is null or l.created_at < p_before)
        order by l.created_at desc limit least(greatest(p_limit, 1), 24)) l;
$$;

-- Shop page extras, loaded after the products: reviews and the shop's looks.
create or replace function public.shop_extras(p_shop_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'reviews', private.shop_reviews_json(p_shop_id),
    'looks', coalesce((select jsonb_agg(private.look_json(l) order by l.created_at desc)
                       from (select * from public.looks where shop_id = p_shop_id and is_active
                             order by created_at desc limit 12) l), '[]'::jsonb))
  from public.shops s where s.id = p_shop_id and s.is_published;
$$;

revoke execute on function public.save_look(uuid, jsonb), public.delete_look(uuid),
  public.looks_feed(timestamptz, integer), public.shop_extras(uuid) from public, anon, authenticated;
revoke execute on function private.look_json(public.looks) from public, anon, authenticated;
grant execute on function public.save_look(uuid, jsonb), public.delete_look(uuid) to authenticated;
grant execute on function public.looks_feed(timestamptz, integer), public.shop_extras(uuid) to anon, authenticated;
