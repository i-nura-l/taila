-- Demo data (made up, clearly marked as demo on the site):
--  * two demo shops (Aiym Style, Контейнер 27) get more items with drawings, covers,
--    75 days of views, reservations, reviews with replies, and looks;
--  * three demo shoppers (Айгерим, Нурлан, Мээрим) are created when the founder signs up
--    with the reserved emails (see private.demo_accounts).
-- Phones of made-up shoppers start with +996000 (no such operator), so they reach nobody.
-- City-wide size demand (stat_sizes) is NOT faked, so real shops' analytics stay honest.

-- ---------- helpers ----------
create or replace function private.demo_add_product(p_shop uuid, p_title text, p_cat text, p_price int, p_old int,
  p_photo text, p_col text, p_desc text, p_sizes text, p_age_days int)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; s text; i int := 0; v_vid uuid;
begin
  select id into v_id from public.products where shop_id = p_shop and title = p_title;
  if v_id is not null then return v_id; end if;
  insert into public.products(shop_id, title, description, category, price, old_price, photos, is_active, collection, created_at)
  values (p_shop, p_title, p_desc, p_cat, p_price, p_old, array[p_photo], true, p_col, now() - make_interval(days => p_age_days))
  returning id into v_id;
  -- p_sizes like 'S:2,M:3,L:1'
  foreach s in array string_to_array(p_sizes, ',') loop
    insert into public.product_variants(product_id, shop_id, size, color, sort)
    values (v_id, p_shop, split_part(s, ':', 1), '', i) returning id into v_vid;
    insert into public.stock(variant_id, shop_id, quantity, last_confirmed_at)
    values (v_vid, p_shop, split_part(s, ':', 2)::int, now());
    i := i + 1;
  end loop;
  return v_id;
end $$;

-- 75 days of views, reservations and reviews for one demo shop.
create or replace function private.demo_history(p_shop uuid, p_traffic numeric, p_prefix text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  names text[] := array['Айгуль','Бакыт','Жылдыз','Эрлан','Нургуль','Азамат','Динара','Тимур','Асель','Улан','Чолпон','Адилет','Самара','Канат','Гулнара','Руслан','Айжан','Медер'];
  goods text[] := array['Размер подошёл, как в описании.','Отложили быстро, всё было готово.','Качество хорошее, буду брать ещё.','Удобно, что видно размеры заранее — не зря съездила.','Цвет немного темнее, чем на фото, но нравится.','Продавец помог подобрать размер.','Хорошая ткань, не мнётся.','Цена нормальная для такого качества.'];
  bads text[] := array['Пришлось подождать, пока найдут вещь.','Размер маломерит, берите на один больше.'];
  replies text[] := array['Спасибо, что выбрали нас! Ждём снова.','Спасибо за отзыв! Новинки уже на странице.','Спасибо! Учтём и подпишем размеры точнее.'];
  d int; v_day date; p record; v_views int; v_res int; k int; w numeric; v_var record; v_at timestamptz;
  v_status text; v_name text; v_rid uuid; v_seq int := 1000; v_hold int; v_rating int;
begin
  select hold_hours into v_hold from public.shops where id = p_shop;
  for d in reverse 74..0 loop
    v_day := current_date - d;
    w := p_traffic * (0.55 + (74 - d) / 74.0 * 0.9)                                   -- grows over time
         * (case extract(isodow from v_day) when 6 then 1.45 when 7 then 1.3 when 5 then 1.15 else 1 end)
         * (0.75 + random() * 0.5);
    insert into public.stat_views(day, shop_id, product_id, views) values (v_day, p_shop, null, round(w * 0.9))
      on conflict (day, shop_id, product_id) do update set views = excluded.views;
    for p in select pr.id, pr.title, pr.price, pr.created_at,
                    (0.4 + (abs(hashtext(pr.id::text)) % 100) / 100.0) as pop,
                    (0.008 + (abs(hashtext(pr.title)) % 9) / 400.0) as conv
             from public.products pr where pr.shop_id = p_shop and pr.is_active loop
      continue when p.created_at::date > v_day;
      v_views := round(w * p.pop * (0.6 + random() * 0.8) * 0.45);
      continue when v_views <= 0;
      insert into public.stat_views(day, shop_id, product_id, views) values (v_day, p_shop, p.id, v_views)
        on conflict (day, shop_id, product_id) do update set views = excluded.views;
      v_res := floor(v_views * p.conv + random());
      for k in 1..v_res loop
        select v.id, v.size into v_var from public.product_variants v where v.product_id = p.id order by random() limit 1;
        -- most reservations in the evening
        v_at := v_day + make_interval(hours => (array[9,10,11,12,13,14,15,16,17,17,18,18,18,19,19,19,20,20,21,22])[1 + floor(random() * 20)::int],
                                    mins => floor(random() * 60)::int);
        continue when v_at > now();
        v_status := case
          when v_at > now() - interval '20 hours' then 'pending'
          when v_at > now() - interval '2 days' then 'confirmed'
          else (array['picked_up','picked_up','picked_up','picked_up','picked_up','picked_up','picked_up','expired','expired','cancelled'])[1 + floor(random() * 10)::int]
        end;
        continue when v_status = 'confirmed' and v_at + make_interval(hours => v_hold) < now();
        v_name := names[1 + floor(random() * array_length(names, 1))::int];
        v_seq := v_seq + 1;
        insert into public.reservations(code, shop_id, product_id, variant_id, product_title, size, price, customer_name,
          customer_phone, status, expires_at, created_at, updated_at)
        values (p_prefix || '-' || v_seq, p_shop, p.id, v_var.id, p.title, v_var.size, p.price, v_name,
          '+996000' || lpad((floor(random() * 1000000))::text, 6, '0'), v_status,
          v_at + make_interval(hours => v_hold), v_at, v_at + interval '5 hours')
        returning id into v_rid;
        if v_status = 'picked_up' and random() < 0.38 then
          v_rating := (array[5,5,5,5,5,5,4,4,4,3,2])[1 + floor(random() * 11)::int];
          insert into public.reviews(shop_id, reservation_id, product_id, product_title, author, rating, body, reply, replied_at, created_at, updated_at)
          values (p_shop, v_rid, p.id, p.title, v_name, v_rating,
            case when random() < 0.25 then null when v_rating >= 4 then goods[1 + floor(random() * array_length(goods, 1))::int]
                 else bads[1 + floor(random() * array_length(bads, 1))::int] end,
            case when random() < 0.5 then replies[1 + floor(random() * array_length(replies, 1))::int] end,
            case when random() < 0.5 then v_at + interval '3 days' end,
            v_at + interval '2 days', v_at + interval '2 days');
        end if;
      end loop;
    end loop;
  end loop;
end $$;

-- ---------- the two demo shops ----------
do $$
declare
  aiym uuid := (select id from public.shops where slug = 'demo-aiym');
  dor uuid := (select id from public.shops where slug = 'demo-dordoi-27');
  x uuid;
begin
  -- start clean for these two shops' history (only demo shops are touched)
  delete from public.looks where shop_id in (aiym, dor);
  delete from public.reviews where shop_id in (aiym, dor);
  delete from public.reservations where shop_id in (aiym, dor);
  delete from public.stat_views where shop_id in (aiym, dor);

  update public.shops set template = 'boutique', cover_photo = 'demo/cover-aiym.svg',
    tagline = 'Женственная одежда на каждый день', hold_hours = 24,
    description = 'Демо-магазин TAILA. Платья, жакеты и аксессуары для работы и вечера. Примерка в магазине, отложим вещь на сутки. Товары и цифры вымышленные.'
  where id = aiym;
  update public.shops set template = 'bazaar', cover_photo = 'demo/cover-dordoi.svg', hold_hours = 12,
    description = 'Демо-магазин TAILA: контейнер на Дордое. Джинсы, худи, обувь и зимние куртки по ценам рынка, есть опт от 5 штук. Товары и цифры вымышленные.'
  where id = dor;

  -- Aiym Style: 12 more items
  perform private.demo_add_product(aiym, 'Платье-трапеция горчичное', 'dress', 3600, null, 'demo/dress-mustard.svg', 'Новинки', 'Вискоза, длина до колена, свободный крой.', 'XS:1,S:2,M:3,L:1', 6);
  perform private.demo_add_product(aiym, 'Платье миди кирпичное', 'dress', 3900, 4600, 'demo/dress-brick.svg', 'Вечерние', 'Плотный трикотаж, рукав три четверти.', 'S:1,M:2,L:0', 50);
  perform private.demo_add_product(aiym, 'Платье-футляр чёрное', 'dress', 4200, null, 'demo/dress-ink.svg', 'Офис', 'Костюмная ткань, по фигуре, длина миди.', 'XS:0,S:2,M:2,L:1', 64);
  perform private.demo_add_product(aiym, 'Сарафан льняной песочный', 'dress', 2900, null, 'demo/dress-sand.svg', 'Лето', 'Лён с хлопком, на пуговицах.', 'S:2,M:1,L:2', 70);
  perform private.demo_add_product(aiym, 'Юбка плиссе сливовая', 'bottom', 2400, null, 'demo/skirt-plum.svg', 'Офис', 'Миди, на резинке, не мнётся.', 'S:2,M:2,L:1', 45);
  perform private.demo_add_product(aiym, 'Юбка джинсовая', 'bottom', 1900, 2300, 'demo/skirt-denim.svg', 'Лето', 'Деним, длина выше колена.', 'XS:1,S:2,M:1', 66);
  perform private.demo_add_product(aiym, 'Жакет классический чёрный', 'outerwear', 5200, null, 'demo/blazer-ink.svg', 'Офис', 'Прямой силуэт, подкладка, два кармана.', 'S:1,M:2,L:1', 58);
  perform private.demo_add_product(aiym, 'Жакет молочный', 'outerwear', 5400, null, 'demo/blazer-cream.svg', 'Новинки', 'Удлинённый, на одной пуговице.', 'S:1,M:1', 4);
  perform private.demo_add_product(aiym, 'Свитер вязаный горчичный', 'top', 2700, null, 'demo/sweater-mustard.svg', 'Новинки', 'Шерсть с акрилом, тёплый, не колется.', 'S:1,M:2,L:2', 9);
  perform private.demo_add_product(aiym, 'Сумка-тоут кирпичная', 'accessory', 2200, null, 'demo/bag-brick.svg', null, 'Экокожа, влезает ноутбук 13".', 'ЕДИНЫЙ:4', 40);
  perform private.demo_add_product(aiym, 'Сумка мини чёрная', 'accessory', 2600, null, 'demo/bag-ink.svg', 'Вечерние', 'На цепочке, одно отделение.', 'ЕДИНЫЙ:2', 30);
  perform private.demo_add_product(aiym, 'Рубашка белая базовая', 'top', 1700, null, 'demo/shirt-white.svg', 'Офис', 'Хлопок, прямой крой.', 'XS:2,S:3,M:3,L:2', 72);

  -- Контейнер 27: 13 more items
  perform private.demo_add_product(dor, 'Джинсы прямые синие', 'bottom', 1600, null, 'demo/pants-denim.svg', null, 'Плотный деним, не садятся после стирки. Опт от 5 шт.', '28:3,29:4,30:5,31:3,32:2,34:1', 70);
  perform private.demo_add_product(dor, 'Брюки карго оливковые', 'bottom', 1500, null, 'demo/pants-moss.svg', null, 'Шесть карманов, хлопок.', '46:2,48:3,50:2,52:1', 60);
  perform private.demo_add_product(dor, 'Худи серо-синее', 'top', 1400, null, 'demo/hoodie-sky.svg', null, 'Футер с начёсом, капюшон на шнурке.', 'S:3,M:5,L:4,XL:2', 72);
  perform private.demo_add_product(dor, 'Худи чёрное', 'top', 1400, null, 'demo/hoodie-ink.svg', null, 'Футер с начёсом, оверсайз.', 'M:4,L:3,XL:0,XXL:1', 72);
  perform private.demo_add_product(dor, 'Свитер кирпичный', 'top', 1300, null, 'demo/sweater-brick.svg', 'Зима', 'Крупная вязка, высокий ворот.', 'M:2,L:3,XL:1', 35);
  perform private.demo_add_product(dor, 'Пуховик оливковый', 'outerwear', 3900, 4500, 'demo/coat-moss.svg', 'Зима', 'Тёплый, до −25, капюшон.', '46:1,48:2,50:2,52:1', 28);
  perform private.demo_add_product(dor, 'Куртка кирпичная', 'outerwear', 3500, null, 'demo/coat-brick.svg', 'Зима', 'Утеплённая, на молнии.', 'S:1,M:2,L:1', 21);
  perform private.demo_add_product(dor, 'Кроссовки белые', 'shoes', 2100, null, 'demo/sneakers-white.svg', null, 'Экокожа, мягкая подошва.', '39:1,40:2,41:3,42:2,43:1,44:0', 68);
  perform private.demo_add_product(dor, 'Кроссовки чёрные', 'shoes', 2100, null, 'demo/sneakers-ink.svg', null, 'Экокожа, не скользят.', '40:1,41:2,42:2,43:1', 55);
  perform private.demo_add_product(dor, 'Ботинки зимние чёрные', 'shoes', 2800, null, 'demo/boots-ink.svg', 'Зима', 'Мех внутри, подошва не скользит.', '40:1,41:1,42:2,43:1,44:1', 25);
  perform private.demo_add_product(dor, 'Сапоги песочные', 'shoes', 3200, null, 'demo/boots-sand.svg', 'Зима', 'Замша, тёплые, до колена.', '36:1,37:2,38:2,39:1', 18);
  perform private.demo_add_product(dor, 'Шарф вязаный горчичный', 'accessory', 600, null, 'demo/scarf-mustard.svg', 'Зима', 'Длинный, тёплый.', 'ЕДИНЫЙ:8', 40);
  perform private.demo_add_product(dor, 'Калпак белый', 'national', 1800, null, 'demo/kalpak-white.svg', null, 'Войлок, классический узор.', 'ЕДИНЫЙ:5', 62);

  -- original demo items: count as older stock
  update public.products set created_at = now() - interval '73 days' where shop_id in (aiym, dor) and created_at > now() - interval '60 days' and photos[1] in ('demo/dress-plum.svg','demo/dress-rose.svg','demo/shirt-sky.svg','demo/shirt-moss.svg','demo/scarf-moss.svg','demo/pants-ink.svg','demo/pants-sand.svg','demo/shoes-ink.svg','demo/coat-ink.svg','demo/coat-sand.svg');

  perform private.demo_history(aiym, 24, 'A');
  perform private.demo_history(dor, 40, 'K');

  -- stock check dates: Aiym checked yesterday, Контейнер 27 five days ago (shows the reminder)
  update public.stock set last_confirmed_at = now() - interval '1 day' where shop_id = aiym;
  update public.stock set last_confirmed_at = now() - interval '5 days' where shop_id = dor;

  -- looks
  insert into public.looks(shop_id, photo, caption, product_ids, created_at) values
   (aiym, 'demo/look-evening.svg', 'Вечер в городе: платье миди и мини-сумка.',
     array(select id from public.products where shop_id = aiym and title in ('Платье миди «Сирень»','Сумка мини чёрная')), now() - interval '12 days'),
   (aiym, 'demo/look-office.svg', 'В офис без скучного: жакет, плиссе и яркая сумка.',
     array(select id from public.products where shop_id = aiym and title in ('Жакет классический чёрный','Юбка плиссе сливовая','Сумка-тоут кирпичная')), now() - interval '5 days'),
   (dor, 'demo/look-weekend.svg', 'Выходные: худи, прямые джинсы и белые кроссовки.',
     array(select id from public.products where shop_id = dor and title in ('Худи серо-синее','Джинсы прямые синие','Кроссовки белые')), now() - interval '9 days'),
   (dor, 'demo/look-city.svg', 'Тёплый город: пальто, классические брюки, ботинки.',
     array(select id from public.products where shop_id = dor and title in ('Пальто бежевое прямое','Брюки классические тёмные','Ботинки кожаные')), now() - interval '16 days'),
   (dor, 'demo/look-market.svg', 'Зима на Дордое: карго, сапоги и длинный шарф.',
     array(select id from public.products where shop_id = dor and title in ('Брюки карго оливковые','Сапоги песочные','Шарф вязаный горчичный')), now() - interval '2 days');
end $$;

-- ---------- demo shoppers (created when the founder signs up with the reserved emails) ----------
create or replace function private.seed_shopper(p_user uuid, p_persona text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  aiym uuid := (select id from public.shops where slug = 'demo-aiym');
  dor uuid := (select id from public.shops where slug = 'demo-dordoi-27');
  v_rid uuid;
  r record;
  -- pickups through TAILA (they reach the wardrobe by the normal trigger)
  picks jsonb := '[]'::jsonb;
begin
  insert into public.profiles(user_id) values (p_user) on conflict do nothing;

  if p_persona = 'aigerim' then
    update public.profiles set display_name = 'Айгерим (демо)', sizes = '{"clothes":"S","shoes":"37"}', styles = array['Классика','Минимализм','Вечерний'] where user_id = p_user;
    insert into public.wardrobe_items(user_id, title, category, size, color, photo, source, created_at) values
      (p_user, 'Чёрное платье-футляр', 'dress', 'S', 'чёрный', 'demo/dress-ink.svg', 'own', now() - interval '40 days'),
      (p_user, 'Белая рубашка', 'top', 'S', 'белый', 'demo/shirt-white.svg', 'own', now() - interval '35 days'),
      (p_user, 'Бежевое пальто', 'outerwear', 'S', 'бежевый', 'demo/coat-sand.svg', 'own', now() - interval '30 days'),
      (p_user, 'Чёрные туфли', 'shoes', '37', 'чёрный', 'demo/shoes-ink.svg', 'own', now() - interval '28 days');
    picks := replace(replace('[{"shop":"aiym","title":"Юбка плиссе сливовая","size":"S","days":20,"review":5,"body":"Юбка как на фото, размер подошёл.","active":false},{"shop":"aiym","title":"Сумка мини чёрная","size":"ЕДИНЫЙ","days":9,"review":5,"body":null,"active":false},{"shop":"aiym","title":"Жакет молочный","size":"S","days":0,"review":null,"body":null,"active":true}]', '"aiym"', '"' || aiym || '"'), '"dor"', '"' || dor || '"')::jsonb;
    insert into public.favorites(user_id, product_id)
      select p_user, id from public.products where shop_id = aiym and title in ('Платье миди «Сирень»','Жакет классический чёрный','Платье миди кирпичное','Свитер вязаный горчичный') on conflict do nothing;
    insert into public.size_alerts(user_id, variant_id)
      select p_user, v.id from public.product_variants v join public.products p on p.id = v.product_id
      where p.shop_id = aiym and p.title = 'Платье миди кирпичное' and v.size = 'L' on conflict do nothing;
  elsif p_persona = 'nurlan' then
    update public.profiles set display_name = 'Нурлан (демо)', sizes = '{"clothes":"L","shoes":"42"}', styles = array['Повседневный','Спорт'] where user_id = p_user;
    insert into public.wardrobe_items(user_id, title, category, size, color, photo, source, created_at) values
      (p_user, 'Тёмное пальто', 'outerwear', 'L', 'тёмно-синий', 'demo/coat-ink.svg', 'own', now() - interval '50 days'),
      (p_user, 'Чёрные брюки', 'bottom', '50', 'чёрный', 'demo/pants-ink.svg', 'own', now() - interval '44 days'),
      (p_user, 'Шарф зелёный', 'accessory', null, 'зелёный', 'demo/scarf-moss.svg', 'own', now() - interval '20 days');
    picks := replace(replace('[{"shop":"dor","title":"Джинсы прямые синие","size":"32","days":33,"review":4,"body":"Хорошие джинсы за свои деньги.","active":false},{"shop":"dor","title":"Кроссовки белые","size":"42","days":15,"review":5,"body":"Отложили, приехал — всё готово.","active":false},{"shop":"dor","title":"Худи чёрное","size":"L","days":6,"review":null,"body":null,"active":false}]', '"aiym"', '"' || aiym || '"'), '"dor"', '"' || dor || '"')::jsonb;
    insert into public.favorites(user_id, product_id)
      select p_user, id from public.products where shop_id = dor and title in ('Пуховик оливковый','Ботинки зимние чёрные','Калпак белый') on conflict do nothing;
    insert into public.size_alerts(user_id, variant_id)
      select p_user, v.id from public.product_variants v join public.products p on p.id = v.product_id
      where p.shop_id = dor and p.title = 'Худи чёрное' and v.size = 'XL' on conflict do nothing;
  elsif p_persona = 'meerim' then
    update public.profiles set display_name = 'Мээрим (демо)', sizes = '{"clothes":"M","shoes":"38"}', styles = array['Национальный','Повседневный','Яркие цвета'] where user_id = p_user;
    insert into public.wardrobe_items(user_id, title, category, size, color, photo, source, created_at) values
      (p_user, 'Чапан с вышивкой', 'national', 'M', 'сливовый', 'demo/chapan-plum.svg', 'own', now() - interval '60 days'),
      (p_user, 'Зелёное платье', 'dress', 'M', 'зелёный', 'demo/dress-moss.svg', 'own', now() - interval '25 days'),
      (p_user, 'Тёплый шарф', 'accessory', null, 'кирпичный', 'demo/scarf-brick.svg', 'own', now() - interval '18 days'),
      (p_user, 'Джинсовая куртка', 'outerwear', 'M', 'синий', 'demo/coat-ink.svg', 'own', now() - interval '12 days');
    picks := replace(replace('[{"shop":"dor","title":"Сапоги песочные","size":"38","days":11,"review":4,"body":"Тёплые, размер в размер.","active":false},{"shop":"aiym","title":"Свитер вязаный горчичный","size":"M","days":4,"review":null,"body":null,"active":false}]', '"aiym"', '"' || aiym || '"'), '"dor"', '"' || dor || '"')::jsonb;
    insert into public.favorites(user_id, product_id)
      select p_user, id from public.products where (shop_id = dor and title in ('Калпак белый','Куртка кирпичная')) or (shop_id = aiym and title in ('Сарафан льняной песочный')) on conflict do nothing;
  end if;

  for r in select * from jsonb_to_recordset(picks) as x(shop uuid, title text, size text, days int, review int, body text, active boolean) loop
    insert into public.reservations(code, shop_id, product_id, variant_id, product_title, size, price, customer_name,
      customer_phone, status, expires_at, created_at, user_id)
    select 'D-' || (1000 + floor(random() * 8999))::int, r.shop, p.id, v.id, p.title, v.size, p.price,
      (select split_part(display_name, ' ', 1) from public.profiles where user_id = p_user),
      '+996000' || lpad((floor(random() * 1000000))::text, 6, '0'),
      case when r.active then 'pending' else 'confirmed' end,
      now() - make_interval(days => r.days) + interval '1 day', now() - make_interval(days => r.days) - interval '2 hours', p_user
    from public.products p join public.product_variants v on v.product_id = p.id
    where p.shop_id = r.shop and p.title = r.title and v.size = r.size
    limit 1
    returning id into v_rid;
    continue when v_rid is null or r.active;
    update public.reservations set status = 'picked_up' where id = v_rid;  -- adds it to the wardrobe
    if r.review is not null then
      insert into public.reviews(shop_id, reservation_id, product_id, product_title, author, rating, body, created_at)
      select shop_id, id, product_id, product_title, customer_name, r.review, r.body, created_at + interval '2 days'
      from public.reservations where id = v_rid;
    end if;
  end loop;
end $$;

revoke execute on function private.demo_add_product(uuid, text, text, int, int, text, text, text, text, int),
  private.demo_history(uuid, numeric, text), private.seed_shopper(uuid, text) from public, anon, authenticated;

-- Reserved demo emails: the founder's own Gmail with a +tag, so mail (if ever sent) reaches him.
insert into private.demo_accounts(email, kind, shop_id, persona)
select lower(split_part(u.email, '@', 1) || '+' || x.tag || '@' || split_part(u.email, '@', 2)), x.kind, x.shop, x.persona
from auth.users u
join public.shop_members m on m.user_id = u.id
join public.shops s on s.id = m.shop_id and s.slug = 'taila-shop'
cross join (values
  ('aiym', 'seller', (select id from public.shops where slug = 'demo-aiym'), null),
  ('kontainer', 'seller', (select id from public.shops where slug = 'demo-dordoi-27'), null),
  ('aigerim', 'shopper', null::uuid, 'aigerim'),
  ('nurlan', 'shopper', null::uuid, 'nurlan'),
  ('meerim', 'shopper', null::uuid, 'meerim')) as x(tag, kind, shop, persona)
on conflict (email) do nothing;
