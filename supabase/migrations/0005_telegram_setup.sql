-- 0005 (30 Nov 2026): let the Telegram webhook function copy the bot token and
-- username from its Supabase secrets into private.settings, so the founder pastes
-- the token in one place only (Edge Function secrets). Only the service role
-- (the function itself) may call this.
create or replace function public.telegram_store_settings(p_token text, p_username text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(p_token, '') !~ '^[0-9]+:[A-Za-z0-9_-]{30,}$' then raise exception 'bad_token'; end if;
  insert into private.settings(key, value) values
    ('telegram_bot_token', p_token),
    ('telegram_bot_username', ltrim(coalesce(p_username, ''), '@'))
  on conflict (key) do update set value = excluded.value;
end $$;
revoke execute on function public.telegram_store_settings(text, text) from public, anon, authenticated;
grant execute on function public.telegram_store_settings(text, text) to service_role;
