-- Stores Shopee API credentials encrypted by the vizzion-api Edge Function.
create table if not exists public.vizzion_project_shopee_credentials (
  project_id text primary key,
  ciphertext text not null,
  iv text not null,
  app_id_hint text not null,
  app_secret_hint text not null,
  affiliate_id_hint text not null,
  key_version integer not null default 1,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint vizzion_project_shopee_credentials_key_version_check check (key_version > 0)
);

alter table public.vizzion_project_shopee_credentials enable row level security;

revoke all on table public.vizzion_project_shopee_credentials from anon, authenticated;
grant select, insert, update, delete on table public.vizzion_project_shopee_credentials to service_role;
