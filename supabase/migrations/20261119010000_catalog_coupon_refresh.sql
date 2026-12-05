-- Replace coupon scrape associations as one atomic catalog import and keep the
-- shared state in sync when all coupon links are removed.

alter function public.vizzion_catalog_source_import_finalize(text, text)
  rename to vizzion_catalog_source_import_finalize_legacy;

create or replace function public.vizzion_catalog_source_import_finalize(
  p_project_id text,
  p_import_id text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_source text;
  v_result jsonb;
  v_old_ids text[] := array[]::text[];
  v_state jsonb;
  v_products jsonb;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('vizzion_catalog_source:' || coalesce(p_project_id, ''), 0)
  );
  select source into v_source
  from public.vizzion_catalog_source_imports
  where project_id = p_project_id and import_id = p_import_id
  for update;
  if not found then raise exception 'catalog_source_import_not_found'; end if;

  if v_source = 'coupon_scrape' then
    select coalesce(array_agg(product.product_data->>'id'), array[]::text[])
    into v_old_ids
    from public.vizzion_products product
    where product.project_id = p_project_id
      and (coalesce(jsonb_array_length(product.product_data->'couponIds'), 0) > 0
        or coalesce(jsonb_array_length(product.product_data->'couponNames'), 0) > 0);

    delete from public.vizzion_coupons where project_id = p_project_id;
    update public.vizzion_products
    set product_data = jsonb_set(jsonb_set(product_data, '{couponIds}', '[]'::jsonb, true), '{couponNames}', '[]'::jsonb, true),
        updated_at = now()
    where project_id = p_project_id;

    select state into v_state from public.vizzion_state where id = 'main' for update;
    if v_state is not null then
      select coalesce(jsonb_agg(
        case when product->>'projectId' = p_project_id then
          jsonb_set(jsonb_set(product, '{couponIds}', '[]'::jsonb, true), '{couponNames}', '[]'::jsonb, true)
        else product end order by ordinal
      ), '[]'::jsonb)
      into v_products
      from jsonb_array_elements(case when jsonb_typeof(v_state->'products') = 'array' then v_state->'products' else '[]'::jsonb end)
        with ordinality as entries(product, ordinal);
      update public.vizzion_state
      set state = jsonb_set(jsonb_set(v_state, '{products}', v_products, true), '{updatedAt}', to_jsonb((extract(epoch from clock_timestamp()) * 1000)::bigint), true),
          updated_at = now()
      where id = 'main';
    end if;
  end if;

  v_result := public.vizzion_catalog_source_import_finalize_legacy(p_project_id, p_import_id);
  if v_source = 'coupon_scrape' then
    v_result := jsonb_set(v_result, '{updatedProductIds}',
      (select to_jsonb(array(select distinct unnest(coalesce(v_old_ids, array[]::text[]) || coalesce(array(select jsonb_array_elements_text(v_result->'updatedProductIds')), array[]::text[]))))), true);
  end if;
  return v_result;
end;
$$;

revoke all on function public.vizzion_catalog_source_import_finalize(text, text) from public, anon, authenticated;
grant execute on function public.vizzion_catalog_source_import_finalize(text, text) to service_role;
revoke all on function public.vizzion_catalog_source_import_finalize_legacy(text, text) from public, anon, authenticated;
grant execute on function public.vizzion_catalog_source_import_finalize_legacy(text, text) to service_role;

alter function public.vizzion_unlink_all_garimpo_coupons(text)
  rename to vizzion_unlink_all_garimpo_coupons_legacy;

create or replace function public.vizzion_unlink_all_garimpo_coupons(p_project_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_state jsonb;
  v_products jsonb;
  v_state_ids text[] := array[]::text[];
begin
  v_result := public.vizzion_unlink_all_garimpo_coupons_legacy(p_project_id);
  select state into v_state from public.vizzion_state where id = 'main' for update;
  if v_state is not null then
    select coalesce(array_agg(product->>'id'), array[]::text[])
    into v_state_ids
    from jsonb_array_elements(case when jsonb_typeof(v_state->'products') = 'array' then v_state->'products' else '[]'::jsonb end) entries(product)
    where product->>'projectId' = p_project_id
      and (coalesce(jsonb_array_length(product->'couponIds'), 0) > 0
        or coalesce(jsonb_array_length(product->'couponNames'), 0) > 0);
    select coalesce(jsonb_agg(
      case when product->>'projectId' = p_project_id then
        jsonb_set(jsonb_set(product, '{couponIds}', '[]'::jsonb, true), '{couponNames}', '[]'::jsonb, true)
      else product end order by ordinal
    ), '[]'::jsonb)
    into v_products
    from jsonb_array_elements(case when jsonb_typeof(v_state->'products') = 'array' then v_state->'products' else '[]'::jsonb end)
      with ordinality as entries(product, ordinal);
    update public.vizzion_state
    set state = jsonb_set(jsonb_set(v_state, '{products}', v_products, true), '{updatedAt}', to_jsonb((extract(epoch from clock_timestamp()) * 1000)::bigint), true),
        updated_at = now()
    where id = 'main';
  end if;
  return jsonb_set(v_result, '{unlinkedProductIds}',
    (select to_jsonb(array(select distinct unnest(
      coalesce(array(select jsonb_array_elements_text(v_result->'unlinkedProductIds')), array[]::text[]) || coalesce(v_state_ids, array[]::text[])
    )))), true);
end;
$$;

revoke all on function public.vizzion_unlink_all_garimpo_coupons(text) from public, anon, authenticated;
grant execute on function public.vizzion_unlink_all_garimpo_coupons(text) to service_role;
revoke all on function public.vizzion_unlink_all_garimpo_coupons_legacy(text) from public, anon, authenticated;
grant execute on function public.vizzion_unlink_all_garimpo_coupons_legacy(text) to service_role;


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
  delete from public.vizzion_products where project_id = p_project_id;
  get diagnostics v_count = row_count;
  delete from public.vizzion_coupons where project_id = p_project_id;
  delete from public.vizzion_catalog_source_imports where project_id = p_project_id;
  select state into v_state from public.vizzion_state where id = 'main' for update;
  if v_state is not null then
    select coalesce(jsonb_agg(product order by ordinal), '[]'::jsonb)
    into v_products
    from jsonb_array_elements(case when jsonb_typeof(v_state->'products') = 'array' then v_state->'products' else '[]'::jsonb end)
      with ordinality as entries(product, ordinal)
    where product->>'projectId' is distinct from p_project_id;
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
