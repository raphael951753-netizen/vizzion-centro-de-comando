-- Adds persistent Shopee coupon/product relationships without changing existing catalog rows.
create unique index if not exists idx_vizzion_products_project_id_id
  on public.vizzion_products (project_id, id);

create table if not exists public.vizzion_coupons (
  id text primary key,
  project_id text not null,
  name text not null,
  value text not null default '',
  status text not null default '',
  detail_url text not null default '',
  duration text not null default '',
  minimum_purchase text not null default '',
  collected_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint vizzion_coupons_project_id_id_key unique (project_id, id)
);

create table if not exists public.vizzion_coupon_products (
  project_id text not null,
  coupon_id text not null,
  product_id text not null,
  created_at timestamptz not null default now(),
  constraint vizzion_coupon_products_pkey primary key (project_id, coupon_id, product_id),
  constraint vizzion_coupon_products_coupon_fkey
    foreign key (project_id, coupon_id)
    references public.vizzion_coupons (project_id, id)
    on delete cascade,
  constraint vizzion_coupon_products_product_fkey
    foreign key (project_id, product_id)
    references public.vizzion_products (project_id, id)
    on delete cascade
);

create index if not exists idx_vizzion_coupons_project_name
  on public.vizzion_coupons (project_id, name);

create index if not exists idx_vizzion_coupon_products_project_product
  on public.vizzion_coupon_products (project_id, product_id);

alter table public.vizzion_coupons enable row level security;
alter table public.vizzion_coupon_products enable row level security;

revoke all on table public.vizzion_coupons from anon, authenticated;
revoke all on table public.vizzion_coupon_products from anon, authenticated;
grant select, insert, update, delete on table public.vizzion_coupons to service_role;
grant select, insert, update, delete on table public.vizzion_coupon_products to service_role;

create or replace function public.vizzion_import_garimpo_coupons(
  p_project_id text,
  p_coupons jsonb,
  p_products jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.vizzion_coupons (
    id, project_id, name, value, status, detail_url, duration, minimum_purchase, collected_at, updated_at
  )
  select
    coupon.id,
    p_project_id,
    coupon.name,
    coalesce(coupon.value, ''),
    coalesce(coupon.status, ''),
    coalesce(coupon.detail_url, ''),
    coalesce(coupon.duration, ''),
    coalesce(coupon.minimum_purchase, ''),
    coalesce(coupon.collected_at, now()),
    now()
  from jsonb_to_recordset(p_coupons) as coupon(
    id text,
    name text,
    value text,
    status text,
    detail_url text,
    duration text,
    minimum_purchase text,
    collected_at timestamptz
  )
  on conflict (project_id, id) do update
  set
    name = excluded.name,
    value = excluded.value,
    status = excluded.status,
    detail_url = excluded.detail_url,
    duration = excluded.duration,
    minimum_purchase = excluded.minimum_purchase,
    collected_at = excluded.collected_at,
    updated_at = now();

  insert into public.vizzion_products (
    id, project_id, title, category, search_text, product_data, updated_at
  )
  select
    p_project_id || ':' || product.id,
    p_project_id,
    coalesce(product.title, ''),
    coalesce(product.category, ''),
    lower(trim(coalesce(product.title, '') || ' ' || coalesce(product.category, ''))),
    product.product_data,
    now()
  from jsonb_to_recordset(p_products) as product(
    id text,
    title text,
    category text,
    product_data jsonb
  )
  on conflict (id) do update
  set
    project_id = excluded.project_id,
    title = excluded.title,
    category = excluded.category,
    search_text = excluded.search_text,
    product_data = excluded.product_data,
    updated_at = now();

  insert into public.vizzion_coupon_products (project_id, coupon_id, product_id)
  select distinct
    p_project_id,
    coupon.value,
    p_project_id || ':' || product.id
  from jsonb_to_recordset(p_products) as product(id text, product_data jsonb)
  cross join lateral jsonb_array_elements_text(
    case
      when jsonb_typeof(product.product_data->'couponIds') = 'array'
        then product.product_data->'couponIds'
      else '[]'::jsonb
    end
  ) as coupon(value)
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
      select p_project_id || ':' || incoming.id
      from jsonb_to_recordset(p_products) as incoming(id text)
    );
end;
$$;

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
  v_linked_product_ids text[];
  v_deleted_product_ids text[];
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

  delete from public.vizzion_coupon_products
  where project_id = p_project_id and coupon_id = p_coupon_id;

  with deleted as (
    delete from public.vizzion_products as product
    where product.project_id = p_project_id
      and product.id = any(v_linked_product_ids)
      and not exists (
        select 1
        from public.vizzion_coupon_products as remaining
        where remaining.project_id = p_project_id and remaining.product_id = product.id
      )
    returning product.id
  )
  select coalesce(array_agg(id), array[]::text[])
  into v_deleted_product_ids
  from deleted;

  update public.vizzion_products as product
  set product_data = jsonb_set(
    jsonb_set(
      product.product_data,
      '{couponIds}',
      coalesce((
        select jsonb_agg(to_jsonb(value))
        from jsonb_array_elements_text(
          case
            when jsonb_typeof(product.product_data->'couponIds') = 'array'
              then product.product_data->'couponIds'
            else '[]'::jsonb
          end
        ) as coupon_id(value)
        where value <> p_coupon_id
      ), '[]'::jsonb),
      true
    ),
    '{couponNames}',
    coalesce((
      select jsonb_agg(to_jsonb(value))
      from jsonb_array_elements_text(
        case
          when jsonb_typeof(product.product_data->'couponNames') = 'array'
            then product.product_data->'couponNames'
          else '[]'::jsonb
        end
      ) as coupon_name(value)
      where value <> v_coupon_name
    ), '[]'::jsonb),
    true
  ),
  updated_at = now()
  where product.project_id = p_project_id
    and product.id = any(v_linked_product_ids)
    and not (product.id = any(v_deleted_product_ids));

  delete from public.vizzion_coupons
  where project_id = p_project_id and id = p_coupon_id;

  return jsonb_build_object(
    'couponDeleted', true,
    'deletedProductIds', to_jsonb(v_deleted_product_ids)
  );
end;
$$;

revoke all on function public.vizzion_import_garimpo_coupons(text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.vizzion_delete_garimpo_coupon(text, text) from public, anon, authenticated;
grant execute on function public.vizzion_import_garimpo_coupons(text, jsonb, jsonb) to service_role;
grant execute on function public.vizzion_delete_garimpo_coupon(text, text) to service_role;
