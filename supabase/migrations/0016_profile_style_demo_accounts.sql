-- 1) Shopper profile: name, usual sizes and style interests ("Мой стиль").
-- 2) Demo accounts: when the founder signs up with one of the reserved demo emails
--    (his own Gmail with +aiym, +kontainer, +aigerim, +nurlan, +meerim), the account is
--    attached to a demo shop or filled with a demo shopper's wardrobe and history.
--    The founder picks the password himself at sign-up; nothing here stores passwords.

alter table public.profiles
  add column if not exists display_name text check (char_length(display_name) <= 40),
  add column if not exists sizes jsonb not null default '{}'::jsonb,
  add column if not exists styles text[] not null default '{}' check (cardinality(styles) <= 8);

create or replace function public.my_profile()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.profiles; v_bot text := private.setting('telegram_bot_username');
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  insert into public.profiles(user_id) values (auth.uid()) on conflict do nothing;
  select * into r from public.profiles where user_id = auth.uid();
  return jsonb_build_object('telegram', r.telegram_chat_id is not null,
    'telegram_link', case when v_bot is null then null
      else 'https://t.me/' || v_bot || '?start=u' || r.telegram_link_code end,
    'name', r.display_name, 'sizes', r.sizes, 'styles', to_jsonb(r.styles));
end $$;

-- Save "Мой стиль": sizes per group (clothes / shoes / kids), up to 8 style words.
create or replace function public.profile_set(p_name text, p_sizes jsonb, p_styles text[])
returns void language plpgsql security definer set search_path = '' as $$
declare v_sizes jsonb := '{}'::jsonb; k text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  foreach k in array array['clothes', 'shoes', 'kids'] loop
    if nullif(trim(coalesce(p_sizes ->> k, '')), '') is not null then
      v_sizes := v_sizes || jsonb_build_object(k, upper(left(trim(p_sizes ->> k), 12)));
    end if;
  end loop;
  insert into public.profiles(user_id) values (auth.uid()) on conflict do nothing;
  update public.profiles set
    display_name = nullif(left(trim(coalesce(p_name, '')), 40), ''),
    sizes = v_sizes,
    styles = coalesce((select array_agg(distinct left(trim(x), 30)) from unnest(p_styles[1:8]) x where trim(x) <> ''), '{}')
  where user_id = auth.uid();
end $$;
revoke execute on function public.profile_set(text, jsonb, text[]) from public, anon;
grant execute on function public.profile_set(text, jsonb, text[]) to authenticated;

-- Reserved demo emails -> what the new account becomes.
create table private.demo_accounts (
  email text primary key,
  kind text not null check (kind in ('seller', 'shopper')),
  shop_id uuid references public.shops(id) on delete cascade,
  persona text
);

create or replace function private.claim_demo_account()
returns trigger language plpgsql security definer set search_path = '' as $$
declare d private.demo_accounts;
begin
  select * into d from private.demo_accounts where email = lower(new.email);
  if not found then return new; end if;
  if d.kind = 'seller' then
    insert into public.shop_members(shop_id, user_id, role) values (d.shop_id, new.id, 'owner') on conflict do nothing;
  else
    perform private.seed_shopper(new.id, d.persona);
  end if;
  return new;
exception when others then
  return new; -- demo setup must never block a real sign-up
end $$;
create trigger on_auth_user_demo after insert on auth.users
  for each row execute function private.claim_demo_account();
