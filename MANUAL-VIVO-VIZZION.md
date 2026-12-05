# Manual Vivo da Vizzion

> Documento de governança, transparência e manutenção do projeto.  
> **Base:** inspeção do código/estrutura local em 2026-11-08 + builds/verificações executadas nesta conversa.  
> **Importante:** itens de comportamento em produção (Supabase real, Edge Function implantada, WhatsApp/Telegram/redes, DOM externo, credenciais, volume real de dados) estão marcados como **“validar em produção/ambiente real”** quando não foram executados aqui.

## 1. Objetivo deste manual

Este manual existe para que o dono do projeto consiga, em linguagem simples:

- entender **o que** cada parte faz;
- saber **onde** ela roda;
- saber **de que depende**;
- saber **como verificar** se está funcionando;
- saber **o que fazer quando falhar**;
- saber **como desativar/recuperar** com segurança.

**Regra operacional:** nenhuma mudança relevante deve ser considerada concluída sem atualização deste manual, sem explicação do impacto e sem plano de teste/recuperação.

## 2. Visão simples da arquitetura

```text
VOCÊ (operador)
  ↓ comandos, configuração, aprovação
PAINEL VIZZION
  - React/Vite empacotado em dist/ (aberto pela extensão)
  - Painel legado: app.html + app.js + chrome-shim.js
  ↓
CÉREBRO / ORQUESTRAÇÃO
  - IA (configurada por projeto/global, conforme implementação)
  - Regras, permissões, filas/lógica no painel e scripts
  ↓                    ↓
EXTENSÃO MV3            SUPABASE
background.js           Edge Function vizzion-api
content scripts         Auth / Postgres / Storage
(chrome.alarms,         (dados, autenticação, rotas)
mensagens, abas)
  ↓
PLATAFORMAS EXTERNAS
WhatsApp Web, Telegram Web, Instagram, Facebook,
TikTok, YouTube Studio, Shopee (hosts permitidos),
e integrações configuradas
```

### Caminhos de frontend (coexistentes)
| Caminho | Arquivos principais | Observação |
|---|---|---|
| Painel React (build) | `src/*` → `dist/index.html`, `dist/assets/*` | Usado pela extensão ao abrir o painel (`background.js` abre `dist/index.html`). |
| Painel legado | `app.html`, `app.js`, `chrome-shim.js` | Contém lógica extensa/legada; pode divergir do React por feature. |
| Servidor local/dev | `server.ts`, `index.html` (Vite) | Útil para desenvolvimento; não substitui automaticamente a Edge Function em produção. |

**Regra de ouro:** ao alterar `src/`, é necessário `npm run build` para atualizar `dist/`. Ao alterar content scripts (`whatsapp.js`, `telegram.js`, `social.js`, `common.js`, etc.) ou `manifest.json`/`background.js`, é necessário **recarregar a extensão** e **recarregar as abas das plataformas**.

## 3. Inventário de componentes

| Componente | Arquivo/pasta | Função resumida |
|---|---|---|
| Manifesto da extensão | `manifest.json` | Permissões, host permissions, service worker, content scripts. MV3, versão observada: 1.7.6. |
| Service worker | `background.js` | Abre painel, relógios `CC_SLEEP/CC_ALARM`, serviço local de agendamento/publicação, verificação admin remota, envio de sessão de serviço. |
| Utilitários de content script | `common.js` | Utilitários compartilhados para scripts injetados nas plataformas. |
| WhatsApp Web | `whatsapp.js`, `wa-visibility.js` | Leitura/envio/monitoramento no WhatsApp Web; fluxo de connect admin por comando. |
| Telegram Web | `telegram.js` | Integração com Telegram Web (monitoramento/ações conforme implementação). |
| Redes sociais | `social.js` | Instagram/Facebook/TikTok/YouTube Studio (ações dependem de seletores/DOM). |
| App React | `src/main.tsx`, `src/App.tsx`, `src/components/*`, `src/functions.js` | UI e lógica principal do painel React. |
| Backend principal | `supabase/functions/vizzion-api/index.ts` | API HTTP (Edge Function) para auth, equipe, estado, produtos, atividade, IA, automação, schedules, admins remotos etc. |
| Config Supabase | `supabase/config.toml` | Config local do Supabase; `verify_jwt=false` na função `vizzion-api` (validação manual no código). |
| Migrações | `supabase/migrations/*.sql` | Evolução incremental do banco. **Não aplicar em produção sem autorização explícita.** |
| Documentação base | `README.md`, `ARCHITECTURE.md`, `AGENTS.md`, `SECURITY-REVIEW.md`, `SUPABASE-EDGE-SETUP.md` | Setup, arquitetura, regras operacionais e segurança. |
| Garimpo MELI (frontend) | `meli/`, `modules/meli/`, `src/components/GarimpoView.tsx` | **Removidos** nesta conversa para refazer do zero. `dist/` recompilado. |

## 4. Fichas de módulo (linguagem simples)

### 4.1 Painel React (`dist/` / `src/`)
- **O que faz:** interface principal para operação (atendimento, chat IA, publicação, catálogo/ofertas, projetos/kanban, biblioteca, equipe, configurações, etc., conforme componentes existentes).
- **Onde funciona:** `src/*` no desenvolvimento; `dist/*` no painel empacotado. A extensão abre `dist/index.html`.
- **Do que depende:** build Vite, sessão/login, acesso à API (`VIZZION_API_URL` em `src/functions.js`), permissões da extensão quando usa `chrome.*`.
- **Como verificar:** `npm run build` deve concluir; abrir painel, navegar abas, confirmar carregamento sem erros no console. **Validar em produção/ambiente real:** login, chamadas reais à API e fluxos completos.
- **Diagnóstico local:** o painel salva eventos de autenticação/automação em `localStorage` (`vizzion_local_diagnostics`) para facilitar diagnóstico sem gravar dados sensíveis em produção; esse histórico é leve e limitado a 25 entradas.
- **Se der problema:** verificar console do painel, sessão expirada, URL da API, build desatualizado (`dist` antigo), extensão não recarregada.
- **Como desligar/recuperar:** não apagar `src/`; voltar a um commit anterior se necessário; rebuildar `dist`. Mudanças devem ser pequenas e revisáveis.

### 4.2 Painel legado (`app.html` / `app.js`)
- **O que faz:** interface/fluxos legados, incluindo atendimento e integrações históricas. Contém lógica extensa.
- **Onde funciona:** carregado por `app.html` (com `chrome-shim.js`).
- **Do que depende:** APIs do navegador/extensão (ou shim), rotas da Edge Function, estado/sessão.
- **Como verificar:** abrir `app.html` no contexto correto, testar fluxo específico. **Validar em produção/ambiente real.**
- **Se der problema:** conferir console, sessão, rota chamada, divergência com React.
- **Como desligar/recuperar:** não usar a aba/fluxo legado; manter mudanças isoladas por feature. Evitar remover sem confirmar que nenhum usuário/caminho depende dele.

### 4.3 Extensão: abertura do painel e permissões
- **O que faz:** ao clicar no ícone, abre ou foca o painel `dist/index.html`.
- **Onde funciona:** `manifest.json` + `background.js`.
- **Do que depende:** extensão carregada em modo desenvolvedor (ou instalada), permissões corretas.
- **Como verificar:** `chrome://extensions` → recarregar extensão → clicar ícone → painel abre.
- **Se der problema:** revisar erros do service worker em `chrome://extensions`; conferir `manifest.json`.
- **Como desligar/recuperar:** desativar extensão no Chrome; reverter alteração no manifesto/background.

### 4.4 Service worker: relógios e mensagens internas
- **O que faz:** fornece relógio para esperas (`CC_SLEEP`/`CC_ALARM`) usado por content scripts; mantém handlers de mensagens.
- **Onde funciona:** `background.js` (service worker MV3).
- **Do que depende:** APIs `chrome.runtime`, `chrome.alarms` quando aplicável.
- **Como verificar:** inspecionar service worker; observar ausência de erros ao usar fluxos que dependem de espera.
- **Se der problema:** MV3 pode suspender service worker; reidratação/alarms ajudam, mas **validar em produção/ambiente real**.
- **Como desligar/recuperar:** desativar feature dependente; recarregar extensão.

### 4.5 Agendamento/publicação local (extensão)
- **O que faz:** agenda e tenta executar publicações usando `chrome.alarms`, `chrome.storage`, abas do navegador e scripts da rede; consulta/atualiza schedules na API.
- **Onde funciona:** `background.js`; interage com `social.js`/abas de redes e API (`/post-schedules*`, autenticação de serviço).
- **Do que depende:** **sessão de serviço** (`SERVICE_SET_SESSION`/`vizzionServiceSession`), permissões `alarms/storage/tabs/scripting`, mídias locais (formato `data:` conforme implementação), usuário autenticado nas redes, Chrome aberto, rede/API disponível.
- **Como verificar:** criar agendamento de teste controlado, conferir alarmes/storage (inspeção), observar status na UI/API. **Validar em produção/ambiente real** antes de confiar.
- **Se der problema:** verificar se painel logado enviou sessão; conferir erro da API; confirmar aba/rede autenticada; seletores DOM podem ter mudado.
- **Como desligar/recuperar:** desligar bot/agendamento na configuração usada; remover/cancelar schedules pela UI/API permitida; desativar feature flag futura quando existir.
- **Limite do Brain:** antes de enfileirar, valida o projeto contra `/state` (que retorna apenas projetos acessíveis à conta) e exige mídia `data:` local. Links externos de imagens e fotos recebidas no WhatsApp não são mídia utilizável pelo agendador. Erros de projeto não indicam, por si só, falha de credenciais da rede social.

### 4.6 Atendimento WhatsApp/Telegram (painel + extensão)
- **O que faz:** monitora conversas e processa mensagens recebidas; pode responder automaticamente conforme configuração; exibe conversas separadas por contato/número na UI de Atendimento (ajuste recente).
- **Onde funciona:** `whatsapp.js`/`telegram.js` (abas das plataformas) + `common.js`; painel React (`App.tsx`, `AtendimentoView.tsx`) recebe/trata `INCOMING`; `background.js` auxilia conforme fluxo.
- **Do que depende:** abas WhatsApp Web/Telegram Web abertas e logadas, content scripts injetados, `CHAT_WATCH` ativo, robô ligado quando aplicável, IA/API para gerar resposta, permissões da extensão.
- **Como verificar:** recarregar extensão e abas das plataformas; ligar monitor/robô; enviar mensagem de teste controlada; confirmar `INCOMING` e resposta na conversa correta. **Validar em produção/ambiente real.**
- **Se der problema:** conferir se a aba da plataforma foi recarregada após mudança em content script; ver console do service worker e da aba; verificar se painel está logado; DOM/seletores podem ter mudado.
- **Como desligar/recuperar:** desligar robô/monitor; fechar aba da plataforma; recarregar extensão. Não usar automação em contas sensíveis sem teste.

### 4.7 Admin remoto via WhatsApp (connect/comandos)
- **O que faz:** pelo fluxo único `INCOMING`, o painel reconhece `Vizzion connect as admin`, valida o número real do remetente em `/remote-admins/verify` (admins remotos ativos ou WhatsApp oficial de conta admin/masteradmin) e, após autorização, encaminha mensagens seguintes ao Brain.
- **Onde funciona:** `whatsapp.js` apenas detecta mensagens novas para o monitor normal e inclui `senderPhone`; `App.tsx` é o único lugar que interpreta o comando e chama a Edge Function. Não há listener admin separado no content script nem no service worker.
- **Do que depende:** painel logado com perfil autorizado; API `/remote-admins/verify` disponível; número do remetente identificável pelo WhatsApp Web e vinculado em Equipe ou cadastrado como admin remoto ativo; monitor ligado e aba WhatsApp Web recarregada.
- **Como verificar (teste controlado):** recarregar extensão, painel e aba WhatsApp Web; com o painel logado, enviar `Vizzion connect as admin` de um número autorizado. Resposta esperada: `Chat AI Vizzion Operator Connected`; número não autorizado recebe uma recusa clara. **Validar em produção/ambiente real.**
- **Se der problema:** verificar `senderPhone` no evento `INCOMING`, estado do monitor e resposta de `/remote-admins/verify`; eventos locais ficam em `localStorage` sem guardar o número completo.
- **Como desligar/recuperar:** desativar/remover admin remoto nas Configurações (quando disponível), invalidar sessão, recarregar extensão/aba. Nunca expor PINs.
- **Respostas do Brain:** comandos autenticados são enviados ao Brain com origem `whatsapp_admin`; nesse contexto, a ferramenta de envio direto de mensagens fica indisponível porque a resposta do Brain já é espelhada para o admin conectado. Isso evita interpretar “WhatsApp Admin” como nome de rede ou enviar em outra conversa aberta.
- **Anexos do admin:** somente depois de validar o número conectado, o painel pede ao content script o arquivo da mensagem atual. Imagens JPG/PNG/WebP, CSV/TSV/XLSX, PDF e TXT usam a leitura de mídia do WhatsApp; vídeos MP4 abrem a visualização, clicam em Baixar e consultam os downloads concluídos daquela aba do Chrome. A pasta escolhida nas Configurações fica salva no IndexedDB da extensão até ser trocada; se o Chrome pedir autorização de leitura novamente, reautorize sem selecionar a pasta outra vez. Acesso à pasta é local e limitado a leitura. O limite é 50 MB por arquivo; análise multimodal também respeita o limite total de 8 MB por mensagem.
- **Confirmação remota:** agendamentos e importações iniciados pelo WhatsApp exibem prévia e aguardam `CONFIRMAR` ou `CANCELAR` do mesmo número em até 10 minutos. A importação adiciona/atualiza produtos sem remover os existentes.
- **Fila de publicação:** `POST /post-schedules` persiste no Supabase; o painel sincroniza o agendamento com o service worker, que cria `chrome.alarms` e, no vencimento, baixa a mídia autorizada e chama `POST_FILL` em `social.js` com `autoPost: true`. Pedidos do Chat IA/WhatsApp sem horário explícito ficam para cinco minutos após a mensagem. Alarmes vencidos executam assim que a fila os alcança. Publicações no mesmo horário seguem em série, ordenadas por horário e criação; cada item aguarda a execução anterior terminar. Falhas ficam registradas e a fila continua para o próximo item. O Chrome precisa estar aberto; a tentativa de clique de cada plataforma não equivale a confirmação final do post.

### 4.8 IA (geração, brain, configurações)
- **O que faz:** suporta geração de texto/imagem, brain operacional e configurações de chaves/modelos (global/projeto), conforme rotas e UI.
- **Onde funciona:** `src/functions.js`/componentes chamam API; `server.ts` pode atender rotas locais em dev; `vizzion-api` expõe `/ai/*`, `/ai-settings`, `/projects/:id/ai-key`, `/projects/:id/ai/generate` (conforme mapeamento).
- **Do que depende:** chaves/secrets válidos, modelos disponíveis, cotas, deploy correto, permissões.
- **Como verificar:** teste com prompt simples em ambiente autorizado; observar erro retornado. **Validar em produção/ambiente real.**
- **Se der problema:** conferir chaves, provider/modelo, limites, deploy da função, payload.
- **Como desligar/recuperar:** remover/desativar chave, trocar provider/modelo, usar fallback manual.

### 4.9 Catálogo, produtos e arquivo de catálogo
- **O que faz:** listar/importar/atualizar/excluir produtos, busca e gerenciamento de arquivo de catálogo/metadados.
- **Onde funciona:** painel React/legado + rotas `/products`, `/products/import`, `/search`, `/catalog-file` na Edge Function; tabelas `vizzion_products` e estado/arquivo conforme implementação.
- **Do que depende:** autenticação, permissões, schema/migrações aplicadas, volume de dados.
- **Como verificar:** importar amostra pequena, buscar, paginar, validar deduplicação/contagens. **Validar em produção/ambiente real** com cuidado (import/finalize pode substituir/remover itens fora do conjunto final).
- **Se der problema:** revisar lote, IDs/URLs, logs da API, sessão; não usar operações destrutivas em massa sem backup/autorização.
- **Como desligar/recuperar:** parar importações; restaurar por backup/processo autorizado (nunca por SQL destrutivo sem aval).

### 4.10 Autenticação, equipe e perfis
- **O que faz:** login/refresh/me, gestão de equipe/roles conforme permissões.
- **Onde funciona:** rotas `/auth/*`, `/team*`; tabelas como `vizzion_profiles`; Supabase Auth.
- **Do que depende:** Supabase Auth configurado, usuários criados, perfis/roles corretos, tokens válidos.
- **Como verificar:** login, `/auth/me`, listar equipe (com conta autorizada). **Validar em produção/ambiente real.**
- **Se der problema:** token expirado, perfil ausente, role insuficiente, deploy/config divergente.
- **Como desligar/recuperar:** encerrar sessão; ajustar perfis por processo autorizado.

### 4.11 Garimpo MELI (coleta/conversão Mercado Livre)
- **O que faz:** funcionalidade de coleta/conversão MELI.
- **Estado atual:** **removida do frontend/extensão** em 2026-11-08 para reconstrução do zero.
- **Removido:** `meli/`, `modules/meli/`, `src/components/GarimpoView.tsx`, refs MELI/ML no `manifest.json`, bloco MELI no `background.js`, refs Garimpo/MELI no `app.js` e tipos MELI no `src/types/index.ts`; `dist/` recompilado.
- **Não alterado:** banco/migrações/Edge Function. Observação: `/garimpo/shopee` permanece na API (não é MELI frontend); revisar apenas se desejado.
- **Como refazer com segurança:** pipeline por etapas (coleta → normalização → enriquecimento/afiliado → import/dedup), adaptadores DOM, logs, idempotência, laboratório/dry-run, sem acoplamento amplo.

## 5. Backend: rotas principais mapeadas (Edge Function `vizzion-api`)

> Mapeamento por inspeção estática; confirmar comportamento no ambiente implantado.

- **Auth/usuário:** `GET /auth/me` (+ fluxos de login/refresh conforme handler).
- **Equipe:** `GET /team`, `DELETE /team/*` (conforme match), `PUT/PATCH /team/role` (conforme handler), etc.
- **Estado compartilhado:** `GET /state`, `PUT /state`.
- **Produtos/catálogo:** `GET /products`, `PUT /products`, `DELETE /products`, `*/products/import`, `GET /search`, `GET/PUT /catalog-file` (conforme handler).
- **Atividade:** `GET /activity` (+ registro conforme handler).
- **IA:** `/ai-settings`, `/ai/generate`, `/ai/generate-image`, `/ai/check-product`, `/ai/brain`, `/projects/:id/ai-key`, `/projects/:id/ai/generate`.
- **Automação/agendamento:** `/automation-settings`, `GET/POST /post-schedules`, rotas de item/status conforme handler.
- **Admin remoto:** `GET/POST /remote-admins`, `/remote-admins/:id` (match), `POST /remote-admins/verify`.
- **Outros:** `/garimpo/shopee` (ainda presente na API).

**Atenção de segurança:** `verify_jwt=false` no `config.toml` significa que a função precisa validar autenticação/autorização internamente. A service role ignora RLS; toda rota deve fazer checagem explícita.

## 6. Dados e migrações (visão de manutenção)

Tabelas/estruturas relevantes citadas pela arquitetura/código/migrações recentes:
- `vizzion_state` (estado compartilhado).
- `vizzion_products` (catálogo/produtos).
- `vizzion_profiles` (perfis/roles).
- `vizzion_activity_log` (atividade).
- `vizzion_post_schedules`, `vizzion_automation_settings`, `vizzion_remote_admins` (automação/agendamento/admin remoto, migração `20261107153000_automation_service.sql`).
- Storage/bucket de catálogo: `vizzion-catalog-files` (conforme arquitetura).

**Regras obrigatórias:**
- Não executar/aplicar DROP/TRUNCATE/DELETE em massa/recriação/limpeza sem autorização explícita.
- Toda mudança estrutural = migração incremental em `supabase/migrations/`.
- Não aplicar deploy/migração em produção sem autorização.
- Revisar risco para dados reais, dependências, RLS/permissões/índices/constraints.

## 7. Checklist de teste seguro (antes de considerar concluído)

1. **Escopo:** qual módulo mudou? quais abas/fluxos podem ser afetados?
2. **Gate local:** executar `npm.cmd run verify:extension` no Windows (`npm run verify:extension` em outros sistemas). O comando verifica os tipos, compila o painel e confere o manifesto, os scripts referenciados, sua ordem no WhatsApp e os assets gerados. Não testa login nem comportamento em sites externos.
3. **Extensão:** `chrome://extensions` → Recarregar extensão.
4. **Content scripts:** recarregar abas do WhatsApp Web/Telegram/redes afetadas (F5/reabrir). Recarregar só o painel não atualiza scripts injetados.
5. **Sessão:** confirmar login no painel; para fluxos de serviço/admin remoto, confirmar que a sessão foi estabelecida após recarregar.
6. **Teste controlado:** usar dados de teste/conta de teste; evitar envios/publicações reais sem intenção.
7. **Evidência:** coletar resposta da UI, erro de API, console do service worker e console da aba da plataforma.
8. **Registro:** atualizar este manual com o que mudou, como verificar e como recuperar.

## 8. Procedimentos de recuperação

| Situação | Ação segura inicial |
|---|---|
| Mudança em `src/` não aparece | Rodar `npm run build`, recarregar painel/extensão. |
| Mudança em `whatsapp.js`/`telegram.js`/`social.js`/`manifest`/`background.js` não aparece | Recarregar extensão **e** recarregar a aba da plataforma. |
| Bot/admin connect falha | Confirmar robô ligado (se aplicável), painel logado, `SERVICE_SET_SESSION`, cadastro remoto ativo, permissões/roles, console do service worker e da aba. |
| Erro de API | Ler mensagem/código; verificar deploy da Edge Function, auth, payload, CORS, secrets. Não alterar banco para “corrigir rápido”. |
| Seletor DOM quebrou | Desativar automação afetada; registrar evidência; corrigir seletor de forma isolada; testar em conta/fluxo controlado. Futuro self-healing deve ser controlado, reversível e não destrutivo. |
| Dúvida sobre impacto em dados | **Parar** e pedir revisão humana. Não executar SQL destrutivo. |

## 9. Registro de mudanças recentes (desta conversa)

| Data | Mudança | Arquivos | Status de validação |
|---|---|---|---|
| 2026-11-08 | Remoção do Garimpo/Coletor MELI para refazer do zero | `meli/`, `modules/meli/`, `src/components/GarimpoView.tsx` removidos; `background.js`, `manifest.json`, `app.js`, `src/App.tsx`, `src/types/index.ts`, `dist/*` ajustados | Build OK; **validar extensão/abas após reload**. Banco/API não alterados. |
| 2026-11-08 | WhatsApp admin connect: interceptar frase de conexão antes do atendimento normal; usar mensagem relevante para evitar resposta da IA ao comando; manter lógica em `whatsapp.js` | `whatsapp.js` | **Pendente validação real** (recarregar extensão + aba WhatsApp Web + painel logado admin/masteradmin + cadastro remoto ativo). |
| 2026-11-08 | Atendimento: chats separados por conversa (contato/número/rede) na aba Atendimento; resposta automática centralizada no App para funcionar em qualquer aba do painel; espelhamento no ChatIA sem ativação manual no painel | `src/App.tsx`, `src/components/AtendimentoView.tsx`, `src/components/ChatIAView.tsx`, `dist/*` | Build OK; **pendente validação real** com WhatsApp/Telegram e IA. |
| 2026-11-08 | Painel “IAs de Apoio” no React: abre/ativa abas na mesma janela via `chrome.tabs.query/update/create` para ChatGPT, Grok, Gemini, Google Flow, Claude, Dreamina; sem `executeScript` | `src/components/IAsApoioView.tsx`, `src/App.tsx`, `dist/*` | Build OK; **validar após recarregar extensão**. |
| 2026-11-08 | Correção de tela escura no painel: `App.tsx` com handler `INCOMING` antes das declarações de estado e falta de `LayoutDashboard/pendingTasks` | `src/App.tsx`, `dist/*` | `tsc --noEmit` OK, build OK; **validar abertura do painel após recarregar extensão**. |
| 2026-11-08 | Backlog estratégico consolidado (32 iniciativas, fases, governança/transparência, níveis de autonomia) | `BACKLOG-ESTRATEGICO-VIZZION.md` | Documento de planejamento; sem mudança de runtime. |
| 2026-11-08 | Ajustes de consistência/encoding (sem alterar fluxo): textos do admin connect em `whatsapp.js` normalizados (UTF-8/acentos); mensagens de PIN alinhadas para 4–6 dígitos em `whatsapp.js`, `background.js` e `vizzion-api`; `schedule_post` do Brain/ação da IA passou a usar a fila persistente (`/post-schedules` + `SERVICE_SCHEDULE_UPSERT`) em vez de apenas estado local | `whatsapp.js`, `background.js`, `supabase/functions/vizzion-api/index.ts`, `src/App.tsx`, `dist/*` | `tsc --noEmit` OK, `vite build` OK. **Não validado em produção.** Rotas de agendamento/admin remoto e migração `20261107153000_automation_service.sql` **não aplicadas/deployadas** sem autorização explícita. |
| 2026-11-08 | Correções locais para problemas reportados (sem migração/deploy): **(1) Admin connect WA** — `whatsapp.js` detecta frase de conexão na última msg real (prioridade sobre filtro `lastRelevant`), aceita fluxo em 2 etapas (frase → próxima msg com número+PIN), adiciona fallback `ADMIN_CONNECT_PANEL` quando serviço/rota não está pronta; `background.js` tenta `serviceApi` e expõe relay ao painel; `App.tsx` valida `ADMIN_CONNECT` via `/remote-admins/verify` com token do painel logado (fallback) e mantém resposta clara. **(2) Chats de atendimento** — `App.tsx` cria/persiste conversas (`vizzion_atendimento_conversations`) em listener global de `INCOMING` (independente da aba aberta) e registra resposta do bot; `AtendimentoView` consome estado controlado/persistido e evita duplicar linhas. Textos/mojibake de `AtendimentoView` ajustados. | `whatsapp.js`, `background.js`, `src/App.tsx`, `src/components/AtendimentoView.tsx`, `dist/*` | `tsc --noEmit` OK, `vite build` OK. **Não validado em produção.** Exige recarregar extensão + recarregar aba WhatsApp Web + login no painel. Validação `/remote-admins/verify` depende de rota deployada/migração/autorização conforme ambiente; fallback ao painel só funciona com painel aberto e logado. |
| 2026-11-08 | Extensão não abria ao clicar no ícone: `manifest.json` tinha BOM UTF-8 (JSON inválido para o parser em alguns fluxos); removido BOM e validado parse. `background.js` `action.onClicked` reforçado com try/catch e fallback (encontra painel existente em qualquer janela, foca janela, cria aba mesmo sem `windowId`). | `manifest.json`, `background.js` | `node -e JSON.parse(manifest)` OK, `node --check background.js` OK. **Validar**: recarregar extensão em `chrome://extensions` e clicar no ícone. |
| 2026-11-08 | **Produção (autorizado explicitamente pelo usuário):** aplicada migração `20261107153000_automation_service.sql` e feito deploy da Edge Function `vizzion-api` no projeto Supabase `ttytmrjqjkdqeksyoxts` (VIZZION). Migração: cria `vizzion_post_schedules`, `vizzion_automation_settings`, `vizzion_remote_admins` + índices; `RLS` habilitado; grants `service_role`; **sem DROP/TRUNCATE/DELETE em massa**. Deploy: `supabase functions deploy vizzion-api --project-ref ttytmrjqjkdqeksyoxts --no-verify-jwt --yes` (compatível com `verify_jwt=false` da função). | `supabase/migrations/20261107153000_automation_service.sql`, `supabase/functions/vizzion-api/index.ts` (implantado) | `supabase db push --remote --yes` concluiu; `migration list --remote` mostra `20261107153000` aplicada. Deploy reportou `Deployed Functions on project ttytmrjqjkdqeksyoxts: vizzion-api` (ACTIVE v29). **Validar em produção**: recarregar extensão + aba WhatsApp Web + painel/login; cadastrar admin remoto `5524999820692` + PIN em Configurações; testar connect; testar fila persistente/estado do bot. |
| 2026-11-08 | Correção local “digitando só envia ao focar aba WA” e diagnósticos admin connect: `common.js` `CC.sleep` em aba oculta passa a aguardar `CC_ALARM` do service worker sem resolver por timeout prematuro (evita avanço rápido de `waitFor`/confirmação de envio em background). `whatsapp.js` retorna erro detalhado no fallback; `App.tsx` fallback `ADMIN_CONNECT` reenvia `SERVICE_SET_SESSION` e inclui detalhe; `background.js` tolera resposta sem `admin.phone`. | `common.js`, `whatsapp.js`, `src/App.tsx`, `background.js`, `dist/*` | `node --check` OK, `tsc --noEmit` OK, build OK. **Validar após recarregar extensão + aba WhatsApp Web.** |
| 2026-11-08 | Admin connect: `whatsapp.js` usa guarda `sendingText` para evitar respostas duplicadas (causa provável de “várias mensagens/indisponível”); `ConfigView` exige PIN de 6 dígitos no cadastro (alinhado ao uso no WhatsApp e ao backend). | `whatsapp.js`, `src/components/ConfigView.tsx`, `dist/*` | `tsc`/build OK. **Validar**: recarregar extensão+aba WA+painel; cadastrar `5524999820692` com PIN de 6 dígitos em Configurações; confirmar login admin/masteradmin; testar connect. |
| 2026-11-08 | Admin connect: aceita frase/credenciais mesmo quando a mensagem aparece como enviada (`dir=out`) — cobre caso de teste onde o comando foi enviado pelo próprio número da Vizzion na conversa. Mensagens mistas antigas indicam aba WA com content script desatualizado: **obrigatório recarregar aba WhatsApp Web após recarregar extensão**. | `whatsapp.js`, `dist/*` (sem mudança), manual | `node --check whatsapp.js` OK. **Validar** após reload da extensão e F5 na aba WA. |
| 2026-11-08 | Configurações: instrução do WhatsApp Admin Remoto corrigida (fluxo atual usa **número cadastrado + PIN**, não e-mail). Esclarecido que o número cadastrado é o que terá permissão de admin remoto. | `src/components/ConfigView.tsx`, `dist/*` | `tsc`/build OK. Recarregar painel/extensão para ver texto novo. |

## 9.1 Checklist rápido (quando voltar) — sem deploy/migração sem autorização
1. `chrome://extensions` → **Recarregar** extensão. Recarregar abas WhatsApp Web/Telegram/redes (F5).
2. Abrir painel, confirmar login (`/auth/me`).
3. Validar 1 fluxo por vez (conta/teste controlado): **(a)** atendimento WA/TG (robô ligado, aba aberta, mensagem teste, resposta na conversa correta), **(b)** publicação manual em abas, **(c)** IAs de Apoio, **(d)** Chat IA/Brain.
4. **Fila persistente / admin remoto via API / bot via API** dependem de: migração `supabase/migrations/20261107153000_automation_service.sql` aplicada **com autorização** + deploy da `vizzion-api` **com autorização**. Sem isso, esperar erros acionáveis nessas rotas.
5. Não executar SQL destrutivo, não aplicar migração/deploy em produção sem autorização explícita.

## 10. Como manter este manual vivo

- Atualizar ao final de cada implementação relevante.
- Registrar: data, objetivo, arquivos, dependências, migração (se houver), como testar, como recuperar, status de validação.
- Não registrar segredo, chave, token, PIN ou dado sensível.
- Quando houver dúvida entre “funciona no código” e “funciona em produção”, marcar como **não validado em produção**.
- Revisar este manual junto com `ARCHITECTURE.md` e `AGENTS.md` antes de mudanças estruturais.

## 11. Próximas evoluções aprovadas (não implementadas aqui)

Conforme planejamento consolidado: governança/transparência contínua; confiabilidade de atendimento/admin; camada de ferramentas e permissões; orquestração multi-IA; supervisor de operações; resiliência de automações; laboratório/dry-run; self-healing de seletores com validação, evidência, reversão e limites; inteligência de campanhas com dados reais; MELI v2 por etapas. Implementar sempre de forma incremental, com níveis de autonomia configuráveis (assistido, autônomo supervisionado, autônomo controlado) e sem refatorações amplas/destrutivas.
### 2026-11-08 (atualização) — Conexão admin remoto simplificada (contato, sem PIN)
- Fluxo: número registrado como admin é tratado como cliente comum até receber \Vizzion connect as admin\. O bot identifica o contato (best-effort DOM: cabeçalho/título/data-id) ou pede o número com DDI; valida via \/remote-admins/verify\ e libera operação remota. PIN opcional/legado.
- Arquivos: \whatsapp.js\ (\chatPhone()\, fluxo contato-first), \ackground.js\/\src/App.tsx\ (ADMIN_CONNECT PIN opcional), \supabase/functions/vizzion-api/index.ts\ (verify aceita contato ativo sem PIN), \src/components/ConfigView.tsx\, \dist/\.
- O deploy da Edge Function `vizzion-api` para validação sem PIN foi feito em 2026-11-08 (v30, conforme registro operacional abaixo).

- Deploy executado (autorizado): \
izzion-api\ **ACTIVE, VERSION 30, 2026-11-08 19:27:24 UTC** (projeto \	tytmrjqjkdqeksyoxts\, \--no-verify-jwt\). Validação sem PIN em produção ativa após recarregar extensão + F5 WhatsApp + painel logado.

- vizzion-api **v32** (2026-11-09): \/remote-admins/verify\ e vínculo de número oficial toleram variações BR (DDI 55, com/sem 9º dígito) via \phoneVariants\; erro inclui número mascarado detectado. Migração \20261109024100_account_official_phone.sql\ aplicada. \whatsapp.js\ mostra número tentado na recusa; requer reload extensão + F5 WhatsApp.

- vizzion-api **v33** (deploy solicitado): verify faz fallback varrendo admins/remotos e perfis ativos com \phoneVariants\ para tolerar formato salvo divergente. \whatsapp.js\ (local, requer reload): em recusa por número não autorizado, pede para responder com o número cadastrado (DDI, só dígitos) e usa esse valor no verify.

- **whatsapp.js (local, requer reload ext+F5 WA):** anti-tempestade em conexão admin — rate-limit de resposta de recusa (15s), \pending\ só consome credenciais com aparência de número em msg \dir=in\ (ignora eco/respostas do bot). Config UI: cadastro remoto por número/PIN removido; operação remota só via número oficial da conta em **Equipe**.

### 2026-11-11 — Anexos do WhatsApp Admin e confirmação explícita
- O fluxo `INCOMING` reconhece anexo na conversa monitorada; a transferência do conteúdo só ocorre após o telefone estar conectado/autorizado. `whatsapp.js` expõe os bytes disponíveis pelo DOM em blocos pequenos; `src/App.tsx` monta o `File` e entrega o anexo ao Brain.
- Importações de planilha e agendamentos remotos ficam pendentes por telefone e expiram após 10 minutos; `CONFIRMAR` executa a ação e `CANCELAR` descarta. A confirmação local do painel continua por diálogo.
- Limitação: o DOM do WhatsApp Web pode não expor o arquivo original de alguns documentos/mídias. Nesses casos, o sistema retorna erro claro em vez de afirmar que leu/publicou o anexo.
- Dependências: recarregar a extensão, o painel e a aba WhatsApp Web. A migração incremental foi aplicada ao projeto de produção e a Edge Function `vizzion-api` foi implantada nesta etapa; é necessário recarregar a extensão para usar as alterações locais.

### 2026-11-13 — Download de vídeo via lista do Chrome
- Removido o registro prévio do download em `chrome.storage.session`, que impedia chegar ao clique em Baixar quando o service worker não respondia à preparação.
- Depois do clique real no botão da visualização, `background.js` consulta os downloads recentes e prioriza o MP4 iniciado pela aba WhatsApp; se o Chrome não associar o download a uma aba, aceita um único MP4 recente. A visualização só é fechada depois que um download correspondente aparece, pelo controle visível ou, como fallback, com Escape. Se nenhum download for reconhecido, o modal fica aberto para evitar que um clique atrasado atinja os controles da conversa. O vídeo não é lido pela ponte de Blob.
- **Pendente validação real:** recarregar extensão, painel e aba WhatsApp Web; confirmar a pasta Downloads nas Configurações e testar com um vídeo. O gate local não simula Chrome nem downloads reais.
- Se a resposta do clique via service worker se perder, mas o Chrome tiver iniciado o download, a busca do download continua; o MP4 concluído confirma a ação e permite fechar a visualização.

### 2026-11-11 — Fila local e publicação automática
- A causa identificada para itens de IA sem execução era o horário padrão: sem `runAt`, o painel salvava `scheduledFor` como o instante atual e o service worker ignorava o alarme por estar no passado. Alarmes vencidos/agora são acionados imediatamente (com atraso mínimo de 1 segundo), e os alarmes persistidos são reconstruídos ao iniciar/instalar a extensão.
- Fluxo de execução: agendamento persistido → comando `SERVICE_SCHEDULE_UPSERT` → `chrome.storage.local` + `chrome.alarms` → download da mídia pelo endpoint autenticado → `POST_FILL` → handler da rede em `social.js`. A fila aguarda a confirmação de envio exibida pela interface da rede antes de iniciar a próxima publicação. A sincronização de comandos exige resposta positiva do service worker e registra erros.
- Limitação: as redes têm automações baseadas em DOM; `social.js` aguarda o fechamento do editor ou um status de sucesso da interface (e, no YouTube, a conclusão do upload), por até 10 minutos. Se não houver confirmação, o agendamento fica como falho; verifique a publicação na própria rede antes de tentar novamente para evitar duplicidade. Isso não garante que o post já esteja visível publicamente. Nenhum post de teste foi publicado nesta validação.
- Produção: o bucket `vizzion-post-media` está privado com limite de 50 MB; as colunas opcionais `media_path`, `media_mime_type` e `media_name` foram adicionadas à tabela existente. A função `vizzion-api` foi implantada após a migração. O CLI não encontrou registros no histórico remoto de migrações; `db push` não foi usado para evitar reaplicar arquivos antigos. A migração foi executada isoladamente e a estrutura resultante foi verificada por consulta somente leitura.
- A implantação confirmou `vizzion-api` ativa na versão 39 (`verify_jwt=false`, mantendo a validação de sessão interna); uma requisição sem autenticação respondeu HTTP 401 com a mensagem esperada. A fila foi verificada por inspeção estática e teste isolado do alarme vencido; não foi feita publicação real.
- Pedidos do Chat IA/WhatsApp sem horário explícito agora são agendados para cinco minutos após a mensagem original. O horário de solicitação é mantido durante o processamento do Brain; a resposta inclui o horário e informa que a execução é sequencial. A API entrega `createdAt` e desempata datas iguais por criação/ID.
- O service worker mantém um único consumidor da fila: seleciona todos os itens vencidos em ordem de horário/criação, executa cada publicação e redes escolhidas antes de iniciar a próxima, continua após falhas e registra falha por rede em vez de marcar sucesso parcial como publicado. Eventos de alarme ocorridos durante outra execução solicitam nova varredura para não deixar itens vencidos para trás.
- Atualização local (ainda sem deploy da Edge Function): o Chat IA não deve tratar URL de produto como arquivo de mídia para publicar. O painel agora rejeita a solicitação sem foto/vídeo anexado antes de consultar o projeto. Para projeto, usa o ID selecionado se autorizado, permite fallback apenas quando existe exatamente um projeto autorizado e exige escolha explícita se houver vários. A ação “Sincronizar estado” também atualiza a lista local de projetos com os projetos autorizados retornados pela API. Sem migração SQL; a alteração do prompt exige deploy autorizado de `vizzion-api`.

### 2026-11-13 — Gate local de release da extensão
- Adicionado `npm.cmd run verify:extension`: executa TypeScript, build Vite e verificações estáticas do Manifest V3, arquivos referenciados, dependências/ordem dos scripts WhatsApp e assets do painel compilado.
- O gate não substitui recarregar a extensão, testar sites externos ou validar produção.

### 2026-11-18 — Ciclo do catálogo Shopee por origem (implementação local)
- Os cards mostram os cupons vinculados, com filtro individual para cada cupom.
- Desvincular cupons atuais remove apenas associacoes. Os produtos permanecem no catalogo; nova importacao associa os cupons da coleta mais recente.
- O XLSX interno e multiplos CSVs externos entram pela mesma tela de enriquecimento. O Offer Link externo e preservado e nao passa por conversao afiliada.
- A acao **Atualizar itens da Shopee** reconsulta todos os produtos Shopee importados pelo feed e pelo enriquecimento direto. Falhas interrompem a finalizacao para preservar o catalogo; itens sem disponibilidade confirmada podem sair do catalogo se nao tiverem outra origem.
- Dependências: migração incremental `20261118030000_catalog_source_replacement.sql` e deploy da Edge Function `vizzion-api`. Ambos permanecem locais, não aplicados em produção. A migração contém exclusão transacional de produtos de origem Shopee comprovadamente ausentes; revisar o SQL antes de autorizar.
- Validação real com a Shopee e aplicação/deploy não realizados nesta etapa.
