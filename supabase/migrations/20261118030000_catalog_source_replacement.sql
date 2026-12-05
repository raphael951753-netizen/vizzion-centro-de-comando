create table if not exists public.vizzion_catalog_source_imports (
  project_id text not null,
  import_id text not null,
  source text not null check (source in ('coupon_scrape', 'store_scrape', 'store_upload')),
  expected_products integer not null check (expected_products >= 0 and expected_products <= 50000),
  created_at timestamptz not null default now(),
  constraint vizzion_catalog_source_imports_pkey primary key (project_id, import_id)
);

create table if not exists public.vizzion_catalog_source_import_products (
  project_id text not null,
  import_id text not null,
  product_id text not null,
  product_data jsonb not null,
  constraint vizzion_catalog_source_import_products_pkey primary key (project_id, import_id, product_id),
  constraint vizzion_catalog_source_import_products_import_fkey
    foreign key (project_id, import_id)
    references public.vizzion_catalog_source_imports (project_id, import_id)
    on delete cascade
);

create table if not exists public.vizzion_catalog_source_import_coupons (
  project_id text not null,
  import_id text not null,
  coupon_id text not null,
  coupon_data jsonb not null,
  constraint vizzion_catalog_source_import_coupons_pkey primary key (project_id, import_id, coupon_id),
  constraint vizzion_catalog_source_import_coupons_import_fkey
    foreign key (project_id, import_id)
    references public.vizzion_catalog_source_imports (project_id, import_id)
    on delete cascade
);

alter table public.vizzion_catalog_source_imports enable row level security;
alter table public.vizzion_catalog_source_import_products enable row level security;
alter table public.vizzion_catalog_source_import_coupons enable row level security;

revoke all on table public.vizzion_catalog_source_imports from public, anon, authenticated;
revoke all on table public.vizzion_catalog_source_import_products from public, anon, authenticated;
revoke all on table public.vizzion_catalog_source_import_coupons from public, anon, authenticated;
grant select, insert, update, delete on table public.vizzion_catalog_source_imports to service_role;
grant select, insert, update, delete on table public.vizzion_catalog_source_import_products to service_role;
grant select, insert, update, delete on table public.vizzion_catalog_source_import_coupons to service_role;

create or replace function public.vizzion_catalog_source_import_start(
  p_project_id text,
  p_import_id text,
  p_source text,
  p_expected_products integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_source not in ('coupon_scrape', 'store_scrape', 'store_upload') then
    raise exception 'invalid_catalog_source';
  end if;
  if p_expected_products is null or p_expected_products < 0 or p_expected_products > 50000 then
    raise exception 'invalid_expected_product_count';
  end if;

  insert into public.vizzion_catalog_source_imports (
    project_id, import_id, source, expected_products
  ) values (
    p_project_id, p_import_id, p_source, p_expected_products
  );
end;
$$;

create or replace function public.vizzion_catalog_source_import_stage(
  p_project_id text,
  p_import_id text,
  p_products jsonb,
  p_coupons jsonb default '[]'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if jsonb_typeof(coalesce(p_products, '[]'::jsonb)) <> 'array'
    or jsonb_typeof(coalesce(p_coupons, '[]'::jsonb)) <> 'array' then
    raise exception 'invalid_catalog_source_import_batch';
  end if;

  if not exists (
    select 1
    from public.vizzion_catalog_source_imports as batch
    where batch.project_id = p_project_id and batch.import_id = p_import_id
  ) then
    raise exception 'catalog_source_import_not_found';
  end if;

  insert into public.vizzion_catalog_source_import_products (
    project_id, import_id, product_id, product_data
  )
  select
    p_project_id,
    p_import_id,
    item.id,
    item.product_data
  from jsonb_to_recordset(coalesce(p_products, '[]'::jsonb)) as item(
    id text,
    product_data jsonb
  )
  where nullif(item.id, '') is not null
    and jsonb_typeof(item.product_data) = 'object'
  on conflict (project_id, import_id, product_id) do update
  set product_data = excluded.product_data;

  insert into public.vizzion_catalog_source_import_coupons (
    project_id, import_id, coupon_id, coupon_data
  )
  select
    p_project_id,
    p_import_id,
    item.id,
    item.coupon_data
  from jsonb_to_recordset(coalesce(p_coupons, '[]'::jsonb)) as item(
    id text,
    coupon_data jsonb
  )
  where nullif(item.id, '') is not null
    and jsonb_typeof(item.coupon_data) = 'object'
  on conflict (project_id, import_id, coupon_id) do update
  set coupon_data = excluded.coupon_data;
end;
$$;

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
  v_catalog_source text;
  v_expected_products integer;
  v_staged_products integer;
  v_deleted_product_ids text[] := array[]::text[];
  v_updated_product_ids text[] := array[]::text[];
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('vizzion_catalog_source:' || coalesce(p_project_id, ''), 0)
  );

  select batch.source, batch.expected_products
  into v_source, v_expected_products
  from public.vizzion_catalog_source_imports as batch
  where batch.project_id = p_project_id and batch.import_id = p_import_id
  for update;

  if not found then
    raise exception 'catalog_source_import_not_found';
  end if;
  v_catalog_source := case when v_source = 'store_upload' then 'store_scrape' else v_source end;

  select count(*)::integer
  into v_staged_products
  from public.vizzion_catalog_source_import_products as staged
  where staged.project_id = p_project_id and staged.import_id = p_import_id;

  if v_staged_products <> v_expected_products then
    raise exception 'catalog_source_import_incomplete: expected %, received %',
      v_expected_products, v_staged_products;
  end if;

  select coalesce(array_agg(distinct staged.product_data->>'id'), array[]::text[])
  into v_updated_product_ids
  from public.vizzion_catalog_source_import_products as staged
  where staged.project_id = p_project_id and staged.import_id = p_import_id;

  if v_source = 'coupon_scrape' then
    insert into public.vizzion_coupons (
      id, project_id, name, value, status, detail_url, duration, minimum_purchase, collected_at, updated_at
    )
    select
      staged.coupon_id,
      p_project_id,
      coalesce(staged.coupon_data->>'name', ''),
      coalesce(staged.coupon_data->>'value', ''),
      coalesce(staged.coupon_data->>'status', ''),
      coalesce(staged.coupon_data->>'detail_url', ''),
      coalesce(staged.coupon_data->>'duration', ''),
      coalesce(staged.coupon_data->>'minimum_purchase', ''),
      coalesce(nullif(staged.coupon_data->>'collected_at', '')::timestamptz, now()),
      now()
    from public.vizzion_catalog_source_import_coupons as staged
    where staged.project_id = p_project_id and staged.import_id = p_import_id
    on conflict (project_id, id) do update
    set name = excluded.name,
        value = excluded.value,
        status = excluded.status,
        detail_url = excluded.detail_url,
        duration = excluded.duration,
        minimum_purchase = excluded.minimum_purchase,
        collected_at = excluded.collected_at,
        updated_at = now();
  elsif v_source = 'store_scrape' then
    select coalesce(array_agg(product_data->>'id'), array[]::text[])
    into v_deleted_product_ids
    from public.vizzion_products as product
    where product.project_id = p_project_id
      and (product.product_data->'catalogSources' ? 'store_scrape'
        or product.product_data->'catalogSources' ? 'coupon_scrape')
      and not exists (
        select 1
        from public.vizzion_catalog_source_import_products as staged
        where staged.project_id = p_project_id
          and staged.import_id = p_import_id
          and product.id = p_project_id || ':' || staged.product_id
      )
      and not exists (
        select 1
        from jsonb_array_elements_text(
          case
            when jsonb_typeof(product.product_data->'catalogSources') = 'array'
              then product.product_data->'catalogSources'
            else '[]'::jsonb
          end
        ) as sources(source_name)
        where source_name not in ('store_scrape', 'coupon_scrape')
      );

    select coalesce(array_agg(distinct updated.product_data->>'id'), array[]::text[])
    into v_updated_product_ids
    from (
      select staged.product_data
      from public.vizzion_catalog_source_import_products as staged
      where staged.project_id = p_project_id and staged.import_id = p_import_id
      union all
      select product.product_data
      from public.vizzion_products as product
      where product.project_id = p_project_id
        and (product.product_data->'catalogSources' ? 'store_scrape'
          or product.product_data->'catalogSources' ? 'coupon_scrape')
        and not exists (
          select 1
          from public.vizzion_catalog_source_import_products as staged
          where staged.project_id = p_project_id
            and staged.import_id = p_import_id
            and product.id = p_project_id || ':' || staged.product_id
        )
    ) as updated;

    update public.vizzion_products as product
    set product_data = jsonb_set(
      product.product_data,
      '{catalogSources}',
      coalesce((
        select jsonb_agg(to_jsonb(source_name) order by source_name)
        from jsonb_array_elements_text(
          case
            when jsonb_typeof(product.product_data->'catalogSources') = 'array'
              then product.product_data->'catalogSources'
            else '[]'::jsonb
          end
        ) as sources(source_name)
        where source_name <> 'store_scrape'
      ), '[]'::jsonb),
      true
    ),
    updated_at = now()
    where product.project_id = p_project_id
      and product.product_data->'catalogSources' ? 'store_scrape'
      and not exists (
        select 1
        from public.vizzion_catalog_source_import_products as staged
        where staged.project_id = p_project_id
          and staged.import_id = p_import_id
          and product.id = p_project_id || ':' || staged.product_id
      )
      and not (product.id = any(array(
        select p_project_id || ':' || product_id
        from unnest(v_deleted_product_ids) as old(product_id)
      )));

    delete from public.vizzion_products as product
    where product.project_id = p_project_id
      and product.id = any(array(
        select p_project_id || ':' || product_id
        from unnest(v_deleted_product_ids) as old(product_id)
      ));
  end if;

  insert into public.vizzion_products (
    id, project_id, title, category, search_text, product_data, updated_at
  )
  select
    p_project_id || ':' || staged.product_id,
    p_project_id,
    coalesce(staged.product_data->>'title', ''),
    coalesce(staged.product_data->>'category', ''),
    lower(trim(coalesce(staged.product_data->>'title', '') || ' ' || coalesce(staged.product_data->>'category', ''))),
    jsonb_set(
      staged.product_data,
      '{catalogSources}',
      coalesce((
        select jsonb_agg(to_jsonb(source_name) order by source_name)
        from (
          select distinct existing_sources.source_name
          from public.vizzion_products as existing
          cross join lateral jsonb_array_elements_text(
            case
              when jsonb_typeof(existing.product_data->'catalogSources') = 'array'
                then existing.product_data->'catalogSources'
              when existing.id is null
                then '[]'::jsonb
              else case
                when coalesce(jsonb_array_length(existing.product_data->'couponIds'), 0) > 0
                  then '["coupon_scrape"]'::jsonb
                else '["other"]'::jsonb
              end
            end
          ) as existing_sources(source_name)
          where existing.id = p_project_id || ':' || staged.product_id
          union
          select v_catalog_source
        ) as sources
      ), jsonb_build_array(v_source)),
      true
    ),
    now()
  from public.vizzion_catalog_source_import_products as staged
  where staged.project_id = p_project_id and staged.import_id = p_import_id
  on conflict (id) do update
  set
    title = excluded.title,
    category = excluded.category,
    search_text = excluded.search_text,
    product_data = case
      when v_source in ('store_scrape', 'store_upload') then
        excluded.product_data || jsonb_strip_nulls(jsonb_build_object(
          'couponIds', nullif(public.vizzion_products.product_data->'couponIds', '[]'::jsonb),
          'couponNames', nullif(public.vizzion_products.product_data->'couponNames', '[]'::jsonb),
          'coupons', nullif(public.vizzion_products.product_data->'coupons', '[]'::jsonb)
        ))
      else excluded.product_data
    end,
    updated_at = now();

  if v_source = 'coupon_scrape' then
    insert into public.vizzion_coupon_products (project_id, coupon_id, product_id)
    select distinct
      p_project_id,
      coupon.value,
      p_project_id || ':' || staged.product_id
    from public.vizzion_catalog_source_import_products as staged
    cross join lateral jsonb_array_elements_text(
      case
        when jsonb_typeof(staged.product_data->'couponIds') = 'array'
          then staged.product_data->'couponIds'
        else '[]'::jsonb
      end
    ) as coupon(value)
    where staged.project_id = p_project_id and staged.import_id = p_import_id
    on conflict do nothing;

    update public.vizzion_products as product
    set product_data = jsonb_set(
      jsonb_set(
        product.product_data,
        '{couponIds}',
        coalesce((
          select jsonb_agg(to_jsonb(coupon.id) order by coupon.name, coupon.id)
          from public.vizzion_coupon_products as link
          join public.vizzion_coupons as coupon
            on coupon.project_id = link.project_id and coupon.id = link.coupon_id
          where link.project_id = p_project_id and link.product_id = product.id
        ), '[]'::jsonb),
        true
      ),
      '{couponNames}',
      coalesce((
        select jsonb_agg(to_jsonb(coupon.name) order by coupon.name, coupon.id)
        from public.vizzion_coupon_products as link
        join public.vizzion_coupons as coupon
          on coupon.project_id = link.project_id and coupon.id = link.coupon_id
        where link.project_id = p_project_id and link.product_id = product.id
      ), '[]'::jsonb),
      true
    ),
    updated_at = now()
    where product.project_id = p_project_id
      and product.id in (
        select p_project_id || ':' || staged.product_id
        from public.vizzion_catalog_source_import_products as staged
        where staged.project_id = p_project_id and staged.import_id = p_import_id
      );
  end if;

  delete from public.vizzion_catalog_source_imports
  where project_id = p_project_id and import_id = p_import_id;

  return jsonb_build_object(
    'source', v_source,
    'updatedProductIds', to_jsonb(v_updated_product_ids),
    'deletedProductIds', to_jsonb(v_deleted_product_ids)
  );
end;
$$;

-- Remover um cupom retira apenas seus vínculos. Os produtos ficam no catálogo
-- até a atualização geral identificar que deixaram de estar disponíveis.
create or replace function public.vizzion_delete_garimpo_coupon(
  p_project_id text,
  p_coupon_id text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_coupon_name text;
  v_linked_product_ids text[] := array[]::text[];
begin
  select name
  into v_coupon_name
  from public.vizzion_coupons
  where project_id = p_project_id and id = p_coupon_id
  for update;

  if not found then
    return jsonb_build_object('couponDeleted', false, 'deletedProductIds', '[]'::jsonb);
  end if;

  select coalesce(array_agg(product_id), array[]::text[])
  into v_linked_product_ids
  from public.vizzion_coupon_products
  where project_id = p_project_id and coupon_id = p_coupon_id;

  delete from public.vizzion_coupons
  where project_id = p_project_id and id = p_coupon_id;

  update public.vizzion_products as product
  set product_data = jsonb_set(
    jsonb_set(
      product.product_data,
      '{couponIds}',
      coalesce((
        select jsonb_agg(to_jsonb(link.coupon_id) order by coupon.name, link.coupon_id)
        from public.vizzion_coupon_products as link
        join public.vizzion_coupons as coupon
          on coupon.project_id = link.project_id and coupon.id = link.coupon_id
        where link.project_id = p_project_id and link.product_id = product.id
      ), '[]'::jsonb), true
    ),
    '{couponNames}',
    coalesce((
      select jsonb_agg(to_jsonb(coupon.name) order by coupon.name, link.coupon_id)
      from public.vizzion_coupon_products as link
      join public.vizzion_coupons as coupon
        on coupon.project_id = link.project_id and coupon.id = link.coupon_id
      where link.project_id = p_project_id and link.product_id = product.id
    ), '[]'::jsonb), true
  ), updated_at = now()
  where product.project_id = p_project_id
    and product.id = any(v_linked_product_ids);

  return jsonb_build_object('couponDeleted', true, 'deletedProductIds', '[]'::jsonb, 'couponName', v_coupon_name);
end;
$$;

create or replace function public.vizzion_unlink_all_garimpo_coupons(
  p_project_id text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_coupon_count integer := 0;
  v_unlinked_product_ids text[] := array[]::text[];
begin
  delete from public.vizzion_coupons
  where project_id = p_project_id;
  get diagnostics v_coupon_count = row_count;

  with updated as (
    update public.vizzion_products as product
    set product_data = jsonb_set(
      jsonb_set(product.product_data, '{couponIds}', '[]'::jsonb, true),
      '{couponNames}', '[]'::jsonb, true
    ),
    updated_at = now()
    where product.project_id = p_project_id
      and (
        coalesce(jsonb_array_length(case when jsonb_typeof(product.product_data->'couponIds') = 'array'
          then product.product_data->'couponIds' else '[]'::jsonb end), 0) > 0
        or coalesce(jsonb_array_length(case when jsonb_typeof(product.product_data->'couponNames') = 'array'
          then product.product_data->'couponNames' else '[]'::jsonb end), 0) > 0
      )
    returning product.product_data->>'id' as product_id
  )
  select coalesce(array_agg(distinct product_id), array[]::text[])
  into v_unlinked_product_ids
  from updated;

  return jsonb_build_object(
    'couponCount', v_coupon_count,
    'unlinkedProductIds', to_jsonb(v_unlinked_product_ids)
  );
end;
$$;

revoke all on function public.vizzion_catalog_source_import_start(text, text, text, integer) from public, anon, authenticated;
revoke all on function public.vizzion_catalog_source_import_stage(text, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.vizzion_catalog_source_import_finalize(text, text) from public, anon, authenticated;
grant execute on function public.vizzion_catalog_source_import_start(text, text, text, integer) to service_role;
grant execute on function public.vizzion_catalog_source_import_stage(text, text, jsonb, jsonb) to service_role;
grant execute on function public.vizzion_catalog_source_import_finalize(text, text) to service_role;
revoke all on function public.vizzion_delete_garimpo_coupon(text, text) from public, anon, authenticated;
grant execute on function public.vizzion_delete_garimpo_coupon(text, text) to service_role;
revoke all on function public.vizzion_unlink_all_garimpo_coupons(text) from public, anon, authenticated;
grant execute on function public.vizzion_unlink_all_garimpo_coupons(text) to service_role;
