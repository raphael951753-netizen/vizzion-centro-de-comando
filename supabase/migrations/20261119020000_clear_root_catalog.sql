-- The root Vizzion view contains products from the root and all subprojects.
-- Clearing from that view therefore clears the complete catalog. A subproject
-- selection remains scoped to that project only.
create or replace function public.vizzion_clear_catalog_project(p_project_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer := 0;
  v_state jsonb;
  v_products jsonb;
begin
  if nullif(p_project_id, '') is null then raise exception 'project_id_required'; end if;

  if p_project_id = 'proj-vizzion' then
    delete from public.vizzion_products;
    get diagnostics v_count = row_count;
    delete from public.vizzion_coupons;
    delete from public.vizzion_catalog_source_imports;
  else
    delete from public.vizzion_products where project_id = p_project_id;
    get diagnostics v_count = row_count;
    delete from public.vizzion_coupons where project_id = p_project_id;
    delete from public.vizzion_catalog_source_imports where project_id = p_project_id;
  end if;

  select state into v_state from public.vizzion_state where id = 'main' for update;
  if v_state is not null then
    if p_project_id = 'proj-vizzion' then
      v_products := '[]'::jsonb;
    else
      select coalesce(jsonb_agg(product order by ordinal), '[]'::jsonb)
      into v_products
      from jsonb_array_elements(case when jsonb_typeof(v_state->'products') = 'array' then v_state->'products' else '[]'::jsonb end)
        with ordinality as entries(product, ordinal)
      where product->>'projectId' is distinct from p_project_id;
    end if;
    update public.vizzion_state
    set state = jsonb_set(jsonb_set(v_state, '{products}', v_products, true), '{updatedAt}', to_jsonb((extract(epoch from clock_timestamp()) * 1000)::bigint), true),
        updated_at = now()
    where id = 'main';
  end if;
  return jsonb_build_object('deletedCount', v_count);
end;
$$;
revoke all on function public.vizzion_clear_catalog_project(text) from public, anon, authenticated;
grant execute on function public.vizzion_clear_catalog_project(text) to service_role;
