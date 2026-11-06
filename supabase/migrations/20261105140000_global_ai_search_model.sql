-- Atualiza somente o identificador do modelo de pesquisa da configuração global.
-- Não altera chaves criptografadas, produtos, usuários ou histórico.
update public.vizzion_ai_settings
set search_model = 'gemini-3.8', updated_at = now()
where id = 'global' and search_model = 'gemini-3.8-flash';

alter table public.vizzion_ai_settings
  alter column search_model set default 'gemini-3.8';
