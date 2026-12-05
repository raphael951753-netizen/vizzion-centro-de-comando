-- Guarda o resultado do processamento por rede para permitir retomadas sem
-- reenviar conteúdo que a plataforma já confirmou.
-- Incremental: registros existentes recebem {} e permanecem intactos.

alter table public.vizzion_post_schedules
  add column if not exists network_status jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'vizzion_post_schedules_network_status_object'
      and conrelid = 'public.vizzion_post_schedules'::regclass
  ) then
    alter table public.vizzion_post_schedules
      add constraint vizzion_post_schedules_network_status_object
      check (jsonb_typeof(network_status) = 'object') not valid;
  end if;
end $$;

alter table public.vizzion_post_schedules
  validate constraint vizzion_post_schedules_network_status_object;
