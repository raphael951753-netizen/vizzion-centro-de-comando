# Vizzion — Backlog estratégico (handoff)

> Criado em 2026-11-08 para continuidade em novo chat. **Não implementar tudo de uma vez.** Sistema em produção: preservar dados/funcionamento, mudanças pequenas e revisáveis, sem SQL destrutivo, sem migração/deploy em produção sem autorização explícita.

## Base obrigatória
- Ler antes de agir: `AGENTS.md`, `ARCHITECTURE.md`, `MANUAL-VIVO-VIZZION.md`.
- Regra: explicar antes, implementar pequeno, explicar depois, teste demonstrável, plano de recuperação. Nenhuma dependência/arquitetura silenciosa.
- Níveis de autonomia por módulo/projeto/operação (futuro): **Assistido** (propõe/aprova/executa), **Autônomo supervisionado** (executa autorizado e reporta), **Autônomo controlado** (rotinas dentro de políticas).

## Estado recente (validar em ambiente real)
- Garimpo MELI frontend removido para refazer do zero (`meli/`, `modules/meli/`, refs em `manifest/background/app/React/types`); `dist/` rebuildado. Banco/API não alterados; `/garimpo/shopee` ainda existe na Edge Function.
- WhatsApp admin connect consolidado no fluxo global `INCOMING`: `whatsapp.js` apenas inclui o número do remetente; `src/App.tsx` reconhece o comando, valida `/remote-admins/verify` e encaminha mensagens autenticadas ao Brain. Removidos os listeners/relays paralelos em `background.js` e o interceptor admin separado no content script. **Pendente validação real**: build, recarregar extensão/painel/WhatsApp Web e testar com número oficial de Equipe autorizado.
- Atendimento React: chats separados por contato/número em `AtendimentoView`; resposta global `INCOMING` no `App.tsx` para funcionar em qualquer aba do painel; espelhamento no `ChatIAView` sem ativação manual no painel. `dist/` rebuildado. **Pendente validação real**.
- Novo painel React **IAs de Apoio** (`src/components/IAsApoioView.tsx`, aba `ias-apoio`): abre/ativa ChatGPT, Grok, Gemini, Google Flow, Claude, Dreamina via `chrome.tabs`/`chrome.windows` na mesma janela; fallback web. `chrome.scripting.executeScript` **não implementado**. `dist/` rebuildado.
- Correção: `App.tsx` tinha handler `INCOMING` antes de `projects/products/selectedProjectId` + falta de `LayoutDashboard/pendingTasks` — causava tela escura; corrigido e rebuildado.

## 32 iniciativas (resumo)
| # | Iniciativa | Pri. | Estrutura nova | Aproveita existente | Validação prod. |
|---:|---|:---:|:---:|:---:|:---:|
| 1 | Validar fluxos críticos (login/sessão, watch, INCOMING, connect admin, chats, agendamento) | P0 | Não | Sim | **Sim** |
| 2 | Telemetria leve local + erros acionáveis | P0 | Parcial | Sim | Útil |
| 3 | Checklist release/smoke + feature flags | P0 | Parcial (gate local implementado; feature flags pendentes) | Sim | Não |
| 4 | Idempotência forte (mensagens/comandos/ações) | P0 | Parcial | Sim | Recomendado |
| 5 | Fila + rate limit por conversa (WA/TG) | P1 | Parcial | Sim | Sim |
| 6 | Handoff humano por conversa | P1 | Parcial | Sim | Recomendado |
| 7 | Fallback determinístico catálogo vazio/sem match | P1 | Não | Sim | Recomendado |
| 8 | Intent router + contexto curto + memória operacional curta | P1 | Parcial | Sim | Recomendado |
| 9 | Admin remoto: expiração sessão, escopo, auditoria visível | P1 | Parcial | Sim | Sim |
| 10 | Contratos API `ok/data/error/code/requestId` | P1 | Parcial | Sim | Não |
| 11 | Observabilidade estruturada + Centro de saúde | P1 | Parcial | Sim | Útil |
| 12 | Autorização/auditoria/rate limit sistemáticos (rotas sensíveis) | P1 | Parcial | Sim | Recomendado |
| 13 | Contratos tipados mensagens extensão/painel/background | P1 | Parcial | Sim | Não |
| 14 | Ownership React/legado por feature | P1 | Não | Sim | Não |
| 15 | Estado leve vs catálogo pesado; paginação/cursor; virtualização | P1/P2 | Parcial | Sim | Sim |
| 16 | Debounce/diff sync + cache por versão | P2 | Parcial | Sim | Sim |
| 17 | Pipeline qualidade catálogo + validação afiliado + fila revisar | P2 | Parcial | Sim | Sim |
| 18 | Busca híbrida + filtros salvos | P2 | Parcial | Sim | Útil |
| 19 | Histórico preço/oferta | P2 | **Sim** | Parcial | Não |
| 20 | Elegibilidade por canal + templates variáveis seguras | P2 | Parcial | Sim | Útil |
| 21 | Fila unificada publicação + retry/evidência/cadência | P2 | Parcial/**Sim** | Sim | Sim |
| 22 | Recuperação automática inteligente (classificar erro → ação) | P2 | Parcial | Sim | Sim |
| 23 | Adaptadores por plataforma + health check/degradação | P2 | **Sim** | Sim | Sim |
| 24 | Laboratório automações / dry-run controlado | P2 | **Sim** | Sim | Útil |
| 25 | Self-healing seletores por IA (controlado, evidência, reversão, sem ações reais em teste) | P2 | **Sim** | Sim | **Sim** |
| 26 | Chat operacional com tool registry (permissões/confirmação/auditoria) | P2 | Parcial | Sim | Sim |
| 27 | Agente supervisor (decompor, coordenar, verificar) | P2/P3 | **Sim** | Sim | Sim |
| 28 | Jobs assíncronos (import/enriquecimento/lote) | P2/P3 | **Sim** | Parcial | Não |
| 29 | MELI v2 pipeline (coleta→normalização→afiliado→import/dedup) | P2 | Parcial/**Sim** | Sim | Sim |
| 30 | Relatórios operacionais verificáveis | P3 | Parcial | Sim | Útil |
| 31 | Inteligência de campanhas por dados reais | P3 | **Sim** | Parcial | **Sim** |
| 32 | Multi-provedor IA com roteamento capacidade/custo/disponibilidade | P2+ | Parcial | Sim | Útil |

## Ordem incremental (resumo)
- **Fase 0 (P0):** validar produção dos ajustes recentes; checklist/script smoke local implementado (comportamento real ainda exige teste); telemetria/erros acionáveis; feature flags; idempotência.
- **Fase 1:** confiabilidade atendimento/admin (fila, handoff, fallback, expiração/auditoria, contratos mensagens).
- **Fase 2:** fundação plataforma (contratos API, autorização/auditoria/rate limit, observabilidade/saúde, ownership React/legado, abstração IA).
- **Fase 3:** dados/catálogo (estado leve vs pesado, paginação, virtualização, sync seguro, qualidade/afiliado/busca, histórico preço).
- **Fase 4:** atendimento inteligente (intent, contexto curto, memória curta, guardrails).
- **Fase 5:** automação resiliente (classificação erro, adaptadores, laboratório/dry-run, self-healing controlado).
- **Fase 6:** chat operacional + tool registry verificável.
- **Fase 7:** supervisor/campanhas/fila unificada com evidência.
- **Fase 8:** MELI v2 + inteligência de campanhas com dados reais.

## Próximo chat — começar por aqui
1. Confirmar se o painel abre após recarregar extensão (correção `App.tsx` + rebuild já feito).
2. Validar **1 fluxo por vez**: (a) connect admin WhatsApp, (b) atendimento em aba não-Atendimento, (c) chats separados. Coletar: resposta no WhatsApp, console da aba WA, console do service worker, estado de login/cadastro remoto.
3. Só depois escolher **1 item P0** para implementar (ex.: telemetria local simples ou checklist/script de smoke) com explicação antes/depois e sem mexer em banco/produção.
