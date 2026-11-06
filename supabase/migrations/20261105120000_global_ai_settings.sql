-- Configuração global do Vizzion Brain.
-- Esta migração não armazena chaves em texto; ciphertext e iv são gerados pela Edge Function.
-- Não aplicar em produção sem revisão humana.

create table if not exists public.vizzion_ai_settings (
  id text primary key default 'global',
  provider text not null default 'gemini',
  ciphertext text not null,
  iv text not null,
  key_hint text not null,
  search_key_hint text,
  key_version integer not null default 1,
  general_model text not null default 'gemini-3.5-flash',
  search_model text not null default 'gemini-3.8-flash',
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint vizzion_ai_settings_provider_check check (provider = 'gemini'),
  constraint vizzion_ai_settings_key_version_check check (key_version > 0),
  constraint vizzion_ai_settings_id_check check (id = 'global')
);

alter table public.vizzion_ai_settings enable row level security;

revoke all on table public.vizzion_ai_settings from anon, authenticated;
grant select, insert, update, delete on table public.vizzion_ai_settings to service_role;

create index if not exists idx_vizzion_ai_settings_updated_at
  on public.vizzion_ai_settings (updated_at desc);
