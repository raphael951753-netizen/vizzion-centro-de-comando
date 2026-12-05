-- Serviço local da extensão: agenda posts, mantém o estado do atendimento e
-- autoriza administradores remotos sem guardar PIN em texto puro.
-- Revisado localmente em 2026-11-07. Não aplicar em produção sem autorização.

create table if not exists public.vizzion_post_schedules (
  id text primary key,
  project_id text not null,
  created_by uuid references auth.users(id) on delete set null,
  networks jsonb not null default '[]'::jsonb,
  post_text text not null,
  media_type text not null check (media_type in ('image', 'video')),
  media_url text,
  scheduled_for timestamptz not null,
  status text not null default 'scheduled'
    check (status in ('scheduled', 'processing', 'published', 'failed', 'cancelled')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  last_error text,
  execution_device_id text,
  executed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_vizzion_post_schedules_due
  on public.vizzion_post_schedules (status, scheduled_for);

alter table public.vizzion_post_schedules enable row level security;
revoke all on table public.vizzion_post_schedules from anon, authenticated;
grant select, insert, update, delete on table public.vizzion_post_schedules to service_role;

create table if not exists public.vizzion_automation_settings (
  id text primary key default 'main' check (id = 'main'),
  bot_enabled boolean not null default false,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.vizzion_automation_settings enable row level security;
revoke all on table public.vizzion_automation_settings from anon, authenticated;
grant select, insert, update, delete on table public.vizzion_automation_settings to service_role;

create table if not exists public.vizzion_remote_admins (
  id text primary key,
  phone_e164 text not null unique,
  label text not null default '',
  pin_hash text not null,
  pin_salt text not null,
  active boolean not null default true,
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  locked_until timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_vizzion_remote_admins_active
  on public.vizzion_remote_admins (active, phone_e164);

alter table public.vizzion_remote_admins enable row level security;
revoke all on table public.vizzion_remote_admins from anon, authenticated;
grant select, insert, update, delete on table public.vizzion_remote_admins to service_role;
