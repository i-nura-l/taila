-- Stage 2: bulk upload. The cabinet parses the seller's table and sends up to 200
-- products in one call. All or nothing: if one row is wrong, nothing is saved and
-- the error names the row, so the seller fixes it and sends again.
-- Each row goes through save_product, so the same checks and limits apply
-- (shop membership, photo paths, 1-30 sizes, 300 products per shop).
create or replace function public.bulk_save_products(p_shop_id uuid, p_products jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v jsonb;
  i integer := 0;
begin
  if not private.is_member(p_shop_id) then raise exception 'forbidden'; end if;
  if jsonb_typeof(p_products) is distinct from 'array'
     or jsonb_array_length(p_products) not between 1 and 200 then
    raise exception 'bulk_size';
  end if;
  for v in select * from jsonb_array_elements(p_products) loop
    i := i + 1;
    begin
      perform public.save_product(p_shop_id, v);
    exception when others then
      -- "bad_variants@3": the code the cabinet already translates, plus the row number.
      raise exception '%@%', sqlerrm, coalesce(v ->> 'line', i::text);
    end;
  end loop;
  return i;
end $$;

revoke execute on function public.bulk_save_products(uuid, jsonb) from public, anon;
grant execute on function public.bulk_save_products(uuid, jsonb) to authenticated;
