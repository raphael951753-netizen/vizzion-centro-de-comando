-- Adiciona número oficial da conta (WhatsApp) para identificação de admin/remoto.
-- Incremental, sem DROP/TRUNCATE/DELETE. Dados existentes preservados.

alter table public.vizzion_profiles
  add column if not exists official_phone_e164 text;

-- Unicidade apenas quando preenchido (permite NULLs legados).
create unique index if not exists idx_vizzion_profiles_official_phone_unique
  on public.vizzion_profiles (official_phone_e164)
  where official_phone_e164 is not null and btrim(official_phone_e164) <> '';

comment on column public.vizzion_profiles.official_phone_e164 is
  'Número oficial WhatsApp da conta (DDI+DDD+número, só dígitos). Identifica admin/operação remota e pode vincular contas existentes.';
