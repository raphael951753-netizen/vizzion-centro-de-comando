# Vizzion — Documentação da Arquitetura

## 1. Objetivo

Este documento descreve a arquitetura atual do Centro de Comando Vizzion.

O GitHub Copilot deve consultar este documento antes de propor ou executar alterações no projeto, especialmente alterações no banco de dados, backend, autenticação e sincronização.

**Regra principal: preservar o funcionamento atual e todos os dados existentes.**

## 2. Tecnologias utilizadas

- Extensão Chrome Manifest V3.
- JavaScript na interface.
- Supabase como backend e banco de dados.
- PostgreSQL como banco relacional.
- Supabase Edge Functions com Deno e TypeScript.
- Supabase Auth para autenticação.
- Supabase Storage para arquivos.
- GitHub para versionamento e integração de migrações.

## 3. Estrutura do projeto

A estrutura principal inclui:

- `app.html`: interface do painel.
- `app.js`: lógica da interface.
- `manifest.json`: configuração da extensão.
- `supabase/config.toml`: configuração do Supabase.
- `supabase/functions/vizzion-api/index.ts`: API principal.
- `supabase/migrations/`: histórico de migrações SQL.

## 4. Banco de dados atual

O schema `public` possui quatro tabelas principais.

### vizzion_state

Armazena o estado compartilhado do painel.

Registro principal identificado:

- `id`: main
- `state`: JSONB
- `updated_at`: timestamp

Propriedades encontradas dentro de `state`:

- `tasks`
- `general`
- `lastGen`
- `postsLog`
- `projects`
- `updatedAt`

A API também utiliza um registro separado com `id = catalog_file` para guardar os metadados do arquivo original do catálogo.

Não presumir que todas as informações do painel estejam em tabelas individuais.

### vizzion_products

Armazena produtos normalizados.

Colunas:

- `id`: identificador do produto.
- `title`: nome.
- `category`: categoria.
- `product_data`: JSONB com os dados completos.
- `updated_at`: última atualização.

A API implementa leitura paginada de 1.000 registros e importação em lotes de 500.

A importação atual apaga os registros existentes antes de inserir os novos. Essa operação deve ser revisada antes de qualquer alteração.

### vizzion_profiles

Armazena perfis vinculados aos usuários do Supabase Auth.

Colunas:

- `user_id`
- `display_name`
- `role`
- `created_at`

Os papéis permitidos atualmente são `admin` e `member`.

A API atual retorna o papel `member` nos perfis preparados por `getProfile`. Não alterar o modelo de permissões sem revisar o fluxo completo.

### vizzion_activity_log

Armazena o histórico de atividades.

Colunas:

- `id`
- `user_id`
- `actor_name`
- `action`
- `entity_type`
- `entity_id`
- `details`
- `created_at`

Já existem registros históricos. Nunca apagar ou recriar essa tabela em uma migração comum.

## 5. Segurança atual

As quatro tabelas possuem Row Level Security (RLS) ativado.

Na inspeção realizada, nenhuma política RLS foi encontrada no schema `public`.

O backend utiliza duas instâncias do Supabase:

- `publicAuth`: utiliza a chave anon para autenticação.
- `admin`: utiliza a chave service role para operações administrativas.

A service role ignora as políticas RLS. Portanto, as rotas da Edge Function precisam validar autenticação, autorização e dados recebidos.

Não expor a service role no frontend, na extensão ou no repositório.

Revisar especialmente as rotas administrativas, incluindo criação e exclusão de integrantes.

## 6. Edge Function vizzion-api

A função está em:

`supabase/functions/vizzion-api/index.ts`

Rotas identificadas:

### Autenticação
- `POST /auth/login`
- `POST /auth/refresh`
- `GET /auth/me`

### Equipe
- `GET /team`
- `POST /team`
- `POST /team/delete`

### Estado compartilhado
- `GET /state`
- `PUT /state`

### Catálogo
- `GET /products`
- `PUT /products`
- `POST /search`
- `POST /catalog-file`
- `GET /catalog-file`

### Atendimento e busca de produtos
- `POST /projects/{id}/ai/generate` gera respostas com a configuração Gemini autorizada do projeto.
- `POST /projects/{id}/shopee-search` valida o acesso ao projeto e consulta `productOfferV2` por palavra-chave usando as credenciais Shopee criptografadas do projeto. É usada tanto pelo atendimento automático quanto pela ferramenta `search_shopee_products` do Vizzion Brain. Aplica filtros de preço e avaliação, percorre no máximo cinco páginas de 50 ofertas, gera links afiliados pela mutation oficial e retorna até cinco opções sem persistir os resultados.

### Auditoria
- `GET /activity`
- `POST /activity`

## 7. Arquivos e armazenamento

O arquivo original do catálogo é armazenado no Supabase Storage:

- Bucket: `vizzion-catalog-files`
- Caminho: `original/{user_id}/...`

Os metadados são registrados na tabela `vizzion_state`, com o identificador `catalog_file`.

Não confundir esse registro com o estado principal `main`.

### Garimpo e Cupons

- `src/components/GarimpoCuponsView.tsx` acrescenta uma aba dedicada que abre a página oficial de cupons da Shopee em outra aba e lê os links de cupons, detalhes e produtos com `chrome.scripting`.
- A coleta exporta um arquivo XLSX com as abas `Cupons` (valor/desconto, status, validade, compra mínima, horário da coleta e link) e `Produtos` (URL única e nomes de todos os cupons aplicáveis). Produtos repetidos são agrupados pelo ID da loja e do item; os nomes dos cupons ficam na mesma célula separados por vírgula.
- Cupons marcados como esgotados são registrados com status, mas a busca dos produtos é pulada. Os resultados permanecem na memória da tela até serem exportados; não são enviados ao catálogo nem ao banco.
- Cliques em botões reconhecidos como “Coletar” ou “Resgatar” são opcionais, desativados por padrão e pedem confirmação antes de alterar o estado da conta Shopee. CAPTCHA e bloqueios não são contornados; alterações na página podem exigir ajuste dos seletores.
- A importação aceita CSV e XLSX; no workbook gerado pela raspagem, lê os links e cupons da aba `Produtos` (a aba `Cupons` não é usada para enriquecer). A associação a cupom é exigida somente para linhas sem cupom ou `Offer Link` no XLSX interno; CSVs podem ser enriquecidos sem associação, com ou sem `Offer Link`. Um `Offer Link` fornecido é preservado como URL afiliada, mas não pula a consulta nem o preenchimento dos metadados do produto. Não há limite de 100 produtos por arquivo; permanecem o limite estrutural de 50.000 linhas e o limite de 15 MB compactados/100 MB descompactados. O enriquecimento primeiro consulta o feed paginado `productOfferV2` em lotes de até 2.000 links e cruza por `shopId:itemId`; apenas os itens sem correspondência passam ao enriquecimento direto, em lotes sequenciais de até 10. A consulta do feed usa páginas de até 50 ofertas e interrompe com erro explícito se exceder 1.000 páginas, sem classificar resultados incompletos como ausentes. A gravação no catálogo é dividida em chamadas de até 500 produtos e 200 nomes de cupom, particionando os lotes quando necessário. As consultas GraphQL usam `POST application/json` em `https://open-api.affiliate.shopee.com.br/graphql`; os IDs são validados e inseridos como literais numéricos na query direta, pois a Shopee pode rejeitar `Int64` enviado como variável GraphQL com erro `wrong type`. Os links afiliados curtos são gerados pela mutation `generateBatchShortLink`, em lotes de até 50 URLs, com `subIds=["----"]`; o `shortLink` retornado alimenta `Product.url` e `catalogAffiliateUrl`, enquanto `productLink` permanece como link oficial. Não há fallback para o `/an_redir` montado localmente: falhas da mutation são reportadas na aba `Falhas` e os produtos não são exportados/importados. A API retorna `price`, `priceMin` e `priceMax` como campos distintos; `price` alimenta o preço atual do catálogo, enquanto os limites permanecem em `shopeeOffer`. `oldPrice` não é inferido de nenhum deles.
- O importador genérico do catálogo aceita CSV e XLSX da planilha enriquecida da Shopee, mapeia `catalogAffiliateUrl` para o link do catálogo e mantém os campos brutos da API, cupons, categorias, comissão e vendedor em `shopeeOffer`. `offerLink` permanece separado do link afiliado curto gerado para o catálogo; `priceMax` não é usado como preço antigo. Arquivos Shopee contendo apenas URLs são recusados para evitar produtos com dados fictícios.
- Após a RPC de importação do Garimpo, a leitura de vínculos e nomes de cupons usa filtros `in` em grupos de até 50 IDs, evitando consultas grandes demais ao PostgREST depois que os dados já foram gravados.
- A prévia de enriquecimento oferece um XLSX com todos os campos de produto de `productOfferV2`: IDs, `price`, `priceMin`, `priceMax`, desconto, imagem, categorias, links, loja, vendas, avaliação, comissões total/separadas, taxas por app/web e cliente novo/existente, período da oferta e tipo de loja, além dos dados de cupom e do link afiliado curto gerado para o catálogo. Campos que o Explorer não marca como garantidos (`productCatIds` e `shopType`) podem permanecer vazios; se qualquer campo garantido vier ausente, o produto é recusado com os nomes dos campos na aba `Falhas`, em vez de exportar uma linha incompleta. `price` é o preço atual; `priceMin` e `priceMax` permanecem distintos. Os campos brutos também são preservados em `product_data.shopeeOffer`.
- As consultas GraphQL da Shopee são espaçadas por pelo menos um segundo por instância da Edge Function como proteção conservadora contra o código `10030`; isso não declara o limite oficial da API. Se o processo parar, a tela mantém os produtos concluídos e permite continuar pelos links pendentes sem repeti-los.
- A tela Configurações permite ao MASTERADMIN salvar App ID, App Secret e Affiliate ID por projeto. O par de API e o Affiliate ID são criptografados com AES-GCM pela Edge Function; somente ciphertext e dicas mascaradas ficam em `vizzion_project_shopee_credentials`, e os valores originais nunca são devolvidos. A chave mestra já usada pelo backend (`GEMINI_MASTER_KEY`) continua sendo necessária apenas para criptografia; não é preciso cadastrar as credenciais da Shopee nos secrets.
- A Edge Function assina o corpo GraphQL com SHA-256 de `AppId + Timestamp + Payload + Secret`, descriptografando as credenciais apenas no backend. A rota é restrita ao MASTERADMIN; a consulta do feed aceita até 2.000 links de entrada por chamada e o fallback direto processa até 10.
- A importacao grava produtos e associacoes persistentes nas tabelas de cupons e vinculos; o catalogo filtra cada cupom associado. Desvincular cupons atuais remove os vinculos e preserva os produtos.
- `supabase/migrations/20261112000000_shopee_coupon_catalog.sql` adiciona as tabelas, índices, RLS e funções RPC necessárias. Foi aplicada em produção em 2026-11-17 após revisão e autorização.
- `supabase/migrations/20261117010000_shopee_project_credentials.sql` cria a tabela privada das credenciais por projeto, acessível somente pela service role; também consta como aplicada em produção em 2026-11-17.
- Referências oficiais: [Autenticação](https://affiliate.shopee.com.br/open_api?type=authentication), [Product Offer](https://affiliate.shopee.com.br/open_api?type=product_offer) e [Short Link](https://affiliate.shopee.com.br/open_api?type=short_link).

- TikTok Business Suite identifies its message iframe by the `/messages` path and `scene=business` query when its inner DOM is not exposed in the outer page snapshot; when available, existing `dm-new-*` markers remain preferred for locating the chat UI.

### Processamento da fila de publicacoes

- A fila so publica quando o usuario aciona **Processar fila** no painel ou pelo comando `process_post_queue` do WhatsApp Admin; o botao consulta a fila atual no servidor antes de processar. A lista e os alarmes locais sao sincronizados ao abrir ou retornar ao painel e quando a fila e alterada; nao ha consulta periodica ao Supabase. Alarmes locais apenas removem itens vencidos, sem iniciar publicacoes.
- Antes do horario marcado, um item ainda nao iniciado pode ser enviado as paginas oficiais para publicacao/agendamento nativo. Se o horario chegar sem nenhuma rede confirmada como processada, o agendamento e removido. Itens com alguma rede ja confirmada permanecem para concluir as demais sem repetir a rede concluida.
- A extensao reutiliza uma unica aba visivel de publicacao e muda de rede/tipo de midia em sequencia. Aguarda o carregamento completo e confirma os handlers do publicador antes de transferir arquivos. Fotos do Facebook e Instagram/TikTok individuais sao submetidas uma de cada vez; videos do Facebook e TikTok usam seus editores em lote. O YouTube mantem seu assistente de envio aberto nessa mesma aba e processa um video por vez, pois o DOM fornecido mostra um assistente individual, nao uma tabela de multiplos videos.
- O resultado e persistido por rede em `network_status`, permitindo retomar redes nao confirmadas sem repetir as que ja concluiram. A migracao `20261119040000_post_schedule_network_status.sql` adiciona o campo incrementalmente e ainda precisa ser revisada/aplicada antes do deploy da Edge Function.
- O botao de publicacao imediata tambem reutiliza a aba gerenciada e executa as redes em sequencia. O fluxo de entrada e confirmacao de publicacoes pelo WhatsApp Admin permanece; o comando `process_post_queue` aciona o mesmo processador do painel.

### WhatsApp Admin e anexos

- A janela dedicada fixa o monitor em uma única aba WhatsApp Web e aceita `INCOMING` dessa aba para atendimento ao cliente e comandos Admin; o painel principal não mantém um monitor WhatsApp paralelo. Comandos e anexos de outras abas são ignorados.
- O atendimento inicia desligado ao abrir o painel; se a configuração compartilhada ainda estiver ligada, o painel registra a pausa no servidor. Para iniciar o WhatsApp e o bot, é necessária uma ativação explícita. Ao ligar o bot no painel principal, a janela dedicada abre/reutiliza também a aba do WhatsApp dentro dela; o painel principal não cria uma segunda aba para o atendimento comum.
- O monitor envia `INCOMING` ao painel sem aguardar o processamento assíncrono. O painel enfileira comandos e só depois solicita `CHAT_MEDIA`, mantendo a captura e o processamento na ordem de chegada sem bloquear a inclusão de novas mensagens.
- `chrome.downloads` fornece o caminho absoluto e o estado do arquivo, mas não seus bytes. Para entregar o vídeo ao Brain, o painel guarda o identificador da pasta de downloads no IndexedDB local (File System Access API), procura o arquivo concluído pelo nome retornado pelo Chrome e cria o `File` para a fila. A pasta permanece salva até ser trocada; se o Chrome pedir autorização de leitura novamente, a interface preserva a pasta salva e oferece reautorizar sem selecioná-la outra vez.
- A captura de vídeo está isolada em `whatsapp-video-capture.js`: antes de chamar o Brain, abre a visualização ao clicar no cartão associado à mensagem, aciona o botão Baixar habilitado dentro de `media-viewer-modal` e consulta os downloads recentes do Chrome. Só tenta fechar a visualização depois que o download dessa tentativa aparece; se não aparecer, mantém o modal aberto para evitar que um clique atrasado atinja os controles da conversa. Fecha pelo controle disponível ou usa Escape como fallback. A busca prioriza a aba de origem e aceita um único MP4 recente quando o Chrome não associa o download a uma aba. A confirmação do download prevalece sobre a resposta do clique, pois o Chrome pode iniciar o arquivo antes de o service worker responder. Não exige registro prévio do download nem tenta ler o Blob do vídeo, e não depende da seleção de mensagens.
- Os cliques nos controles e no cartão do vídeo usam `CC.clickDeep` no content script do WhatsApp. `wa-visibility.js` mantém a ponte de Blob apenas para anexos que não sejam vídeo; vídeos usam o arquivo concluído na pasta de downloads autorizada.
- As esperas do capturador usam `CC.sleep`, que delega temporizadores ao service worker quando a aba do WhatsApp está oculta. Evitar `setTimeout` nativo nesses loops: a limitação de temporizadores em segundo plano pode atrasar a automação enquanto o painel está aberto.
- A conexão “Vizzion connect as admin” permanece local: o painel valida o telefone em `/remote-admins/verify`, restaura a lista de telefones ativos autorizados e captura os anexos na aba de origem antes de enviar comandos e arquivos ao Brain. A extensão não aceita IDs fornecidos pelo modelo: usa o telefone Admin já validado, a aba de origem e o `messageId` guardados localmente.
- Fotos e vídeos só são enviados ao Brain para análise multimodal quando a mensagem pede explicitamente para criar/sugerir copy, legenda, descrição ou texto. Em pedidos de publicação com texto/descrição já fornecidos, o Brain recebe apenas os metadados do anexo; o arquivo continua disponível para a fila. O histórico multimodal antigo também é removido das chamadas sem pedido de copy.
- Cada administrador pode ter uma única ação pendente de confirmação por vez. `CONFIRMAR` ou `CANCELAR` é processado na mesma fila de comandos; outra solicitação é rejeitada com instrução explícita até a ação pendente ser resolvida.
- O atendimento multicanal abre `dist/index.html?view=attendance` em uma janela própria, sem receber nem reutilizar o ID da aba WhatsApp Admin. Ao selecionar uma rede, a janela reutiliza sua caixa de entrada já aberta ou abre uma vez uma aba inativa; as rotas de conversa `/direct/*` do Instagram e `/messages/*` do Messenger continuam sendo reconhecidas como inbox. Trocar a rede selecionada só muda o filtro visual e não recarrega nem ativa a página.
- Quando o bot é ligado, a janela dedicada abre/reutiliza o WhatsApp e descobre as demais caixas de entrada compatíveis abertas em sua própria janela, monitorando todas ao mesmo tempo. Também inicia o monitor de uma caixa aberta enquanto o bot está ligado e para o monitor quando a aba é fechada ou sai da respectiva caixa de entrada. A seleção de rede não liga nem desliga monitores.
- A janela dedicada mantém o monitor WhatsApp para conexão Admin e atendimento comum na mesma aba; mensagens recebidas por outras abas são confirmadas e ignoradas. Respostas automáticas ficam em fila serial e retornam à aba/frame de origem.
- A fila de publicações é carregada ao abrir o painel e sincronizada novamente ao retornar à janela, com intervalo mínimo de 15 segundos entre consultas causadas por foco/visibilidade. Adicionar ou remover um item atualiza imediatamente o armazenamento local do service worker. O botão consulta a fila remota antes de processar e envia a mesma lista ao service worker para reconciliar os alarmes, sem uma segunda leitura. Não há polling remoto periódico; alarmes persistentes apenas removem itens vencidos e não iniciam publicações.
- No Chat IA interno, cada telefone Admin autorizado tem uma conversa e histórico de IA separados. Respostas de comandos recebidos de um Admin são espelhadas somente para esse telefone; mensagens internas continuam usando a conversa geral.
- O Vizzion Brain disponibiliza `search_shopee_products` para o Chat IA e para o WhatsApp Admin conectado. A execução usa o projeto selecionado, passa pela mesma autorização de projeto da API e relata erros de credenciais ou consulta sem alegar que a ferramenta está indisponível.
- O chat/histórico de conversas fica apenas na janela dedicada de atendimento; a tela principal de Atendimento não mantém um chat interno e oferece acesso à janela multicanal e disparo manual para contatos salvos ou informados por telefone/nome no WhatsApp e Telegram. O disparo abre uma aba nova própria por rede e não reutiliza a aba do WhatsApp Admin.
- Na janela dedicada, as conversas e mensagens recebidas são mantidas no armazenamento local do navegador e cada conversa mostra a etapa/status mais recente. O fluxo comum é: content script detecta a mensagem → envia `INCOMING` com o ID da aba de origem → painel valida rede e aba monitorada → enfileira a mensagem → chama `/projects/{id}/ai/generate` com a chave e o prompt do projeto e o histórico recente da conversa → envia a resposta pela mesma aba/frame → registra a resposta confirmada. Erros de IA ou envio ficam visíveis no status da conversa e dos monitores ativos.
- O WhatsApp só marca uma mensagem como encaminhada depois de receber `VIZZION_INCOMING_ACK` do painel. Se não houver confirmação, tenta encaminhar novamente após 7 segundos, até três tentativas; o painel deduplica as repetições por ID. Mensagens intencionalmente ignoradas (robô pausado, mídia sem texto/copy, duplicata ou mensagem recebida no painel principal fora do fluxo Admin) também são confirmadas para não formar um ciclo de reenvio.
- Antes de iniciar o monitor de atendimento, `sendToTab` consulta `PING` e valida a versão do protocolo e, no WhatsApp, a presença dos handlers de monitoramento e confirmação. Uma aba com scripts antigos gera erro explícito e precisa ser atualizada/recarregada; não se considera o monitor iniciado apenas porque um handler antigo respondeu.
- As respostas automáticas usam um contexto de catálogo somente de leitura, limitado ao projeto e ranqueado pela mensagem e pelo histórico recente, incluindo cupons. Quando não há produto que atenda ao pedido e aos filtros, a IA pode extrair palavras-chave, preço mínimo/máximo e avaliação mínima para consultar `productOfferV2(keyword: ...)`; a busca percorre até cinco páginas de 50 ofertas, retorna até cinco produtos e gera links afiliados pela mutation oficial. A resposta pode detalhar preço/faixa, desconto, categoria, loja, avaliação, vendas, cupom e período quando esses dados existem, sem expor comissões. Resultados ao vivo não são gravados no catálogo. A rota exige acesso autorizado ao projeto e usa as credenciais Shopee cifradas no backend.
- No Instagram, TikTok e Facebook, quando a mensagem indicar divulgação do próprio perfil, link ou publicação, ou uma proposta de troca de engajamento, o atendimento oferece curtir de volta quem curtir pelo menos cinco publicações. A resposta não afirma que curtidas já foram feitas nem promete curtidas automáticas; as respostas sobre produtos e cupons continuam usando o contexto somente de leitura do catálogo. Não exige migração SQL nem alteração da Edge Function.
- `social-chat.js` adapts Messenger with pagelets `MWInboxThreadListContainer`, `MWInboxDetail` and `MWInboxDetail_MessageList_ThreadComposer`; it locates the conversation and editor by accessible labels and searches for Send inside the composer first. Instagram and Messenger paste the reply through a main-world page action, verify the full draft, and use one scoped send-button click before confirming the message in history.
- `social-chat.js` fica separado de `social.js` e não altera o publicador. Instagram e Facebook não abrem todas as conversas ao iniciar; no Messenger, a seleção usa somente linhas não lidas, a abertura usa o link da thread dentro da linha, aguarda mensagens e compositor estáveis e só avança depois da resposta ser confirmada. Se o carregamento ou o envio não puderem ser confirmados, a fila fica pausada naquela conversa. A linha de base espera a lista carregar para não tratar a renderização inicial como novas conversas. No Instagram, a direção usa o alinhamento do balão em relação ao contêiner `role="group"` da mensagem. A varredura do Instagram aguarda a conclusão e confirmação de cada resposta antes de abrir a próxima conversa; se a conversa mudar durante a geração, ela é reaberta e o envio é tentado novamente uma vez. Só respondem quando a direção é identificável. Se a conversa ou o botão de envio não puderem ser confirmados, o envio é bloqueado e o erro é exibido.
- No TikTok Business Suite, a lista de conversas fica em um iframe. O content script de atendimento é injetado em todos os frames do TikTok, mas só executa no frame da caixa de mensagens; os seletores usam `data-e2e` do snapshot e a busca por não lidas percorre a lista com limite, restaurando a posição original quando não houve interação do usuário. As respostas reutilizam o `frameId` de origem quando ele ainda está ativo, redescobrem o frame se a página o recriar e usam a entrada real do Chrome (`Input.insertText`) para atualizar o estado do editor; o envio usa Enter real pelo DevTools, após confirmar o texto.
- No atendimento automático, o Telegram só abre e responde contatos cujo `data-peer-id` seja um inteiro positivo; grupos, fóruns, tópicos e conversas sem identificação positiva são bloqueados. O disparo manual pode abrir grupos apenas quando a chamada inclui a permissão explícita `allowGroup`, e só é confirmado quando a nova mensagem aparece na conversa. A aba Telegram usa uma ponte `document_start` que mantém `visibilityState`/`rAF` ativos em segundo plano e um `MutationObserver` no chat, evitando que a renderização da plataforma pause enquanto a aba fica fora de foco.
- O gerador de copy cria uma variante por rede. Para Instagram/TikTok, usa link da bio e CTA “EU QUERO”; Facebook Feed e YouTube podem incluir link direto; Marketplace recebe copy de anúncio sem link externo. Variantes novas são serializadas no campo `text` existente com o marcador `vizzion-network-copies-v1`; textos antigos continuam sendo lidos como copy única. Não é necessária migração SQL nem alteração da Edge Function.
- `common.js` mantém arquivos temporários recebidos por `FILE_CHUNK`; o painel os libera com `FILE_RELEASE` após o consumidor terminar. Arquivos de agendamento no Supabase Storage não são removidos automaticamente: a retenção permanece sem política definida para evitar apagar dados sem autorização.
- Os agendamentos validam redes conhecidas e compatibilidade básica entre mídia e destino antes de entrar na fila. Isso não altera seletores nem a automação de publicação em `social.js`.
- Fallback do publicador: manter os fluxos já estáveis por rede/tipo de mídia e limitar ajustes ao ramo com falha. Se upload, transição ou legenda não forem confirmados, parar antes do envio final e deixar o editor aberto para revisão manual; não repetir upload/clique automaticamente quando o resultado for incerto. Só tentar de novo depois de confirmar na plataforma que a publicação anterior não aconteceu.
- A declaração e o comportamento das ferramentas também existem em `supabase/functions/vizzion-api/index.ts`; alterações nesse arquivo exigem deploy separado da Edge Function. Alterações locais não atualizam produção automaticamente.
- O token de sessão do usuário é mantido em `chrome.storage.session` e `chrome.storage.local`; a cópia persistente é fallback para que os alarmes da fila funcionem após reiniciar o service worker/Chrome. Não é uma chave `service_role`; qualquer mudança nessa persistência deve preservar a execução agendada e o controle de acesso do usuário.

## 8. Regras obrigatórias para o Copilot

Antes de modificar qualquer funcionalidade:

1. Inspecionar o código atual e identificar dependências.
2. Não presumir que a arquitetura desejada já esteja implementada.
3. Não recriar tabelas existentes.
4. Não apagar dados para facilitar uma migração.
5. Não substituir a estrutura JSON atual sem justificativa e plano de migração.
6. Preferir alterações incrementais e compatíveis.
7. Preservar rotas e contratos utilizados pela extensão.
8. Não alterar seletores, fluxos ou automações de redes sociais sem solicitação expressa.
9. Não alterar o fluxo de autenticação sem analisar frontend e backend.
10. Não inserir senhas, tokens ou chaves nos arquivos versionados.
11. Não executar comandos destrutivos no banco de produção.
12. Criar uma migração SQL separada para cada alteração de schema.
13. Explicar o objetivo e os impactos de cada migração.
14. Verificar se a migração preserva todos os dados existentes.
15. Não aplicar migrações sem revisão e autorização do responsável.

## 9. Processo de migração do banco

O repositório utiliza:

`supabase/migrations/`

A estrutura atual foi obtida do banco remoto por meio de `supabase db pull`.

O arquivo de referência gerado foi:

`20261030183058_remote_schema.sql`

Esse arquivo representa a estrutura já existente e está registrado como aplicado no histórico remoto.

Existe também o registro histórico:

`20261029181503_remote_schema.sql`

Não reaplicar nem recriar o baseline.

Para novas alterações:

1. Analisar o schema e o código dependente.
2. Criar uma nova migração SQL com timestamp único.
3. Preferir `ALTER TABLE`, criação de objetos novos e alterações incrementais.
4. Evitar `DROP`, `TRUNCATE` e recriação de tabelas.
5. Revisar constraints, índices, permissões e políticas RLS.
6. Testar a migração em ambiente seguro.
7. Revisar o SQL antes do commit.
8. Versionar a migração no GitHub.
9. Aplicar em produção somente após autorização.

## 10. Deploy

A integração GitHub-Supabase está configurada para acompanhar a branch `main` e aplicar migrações SQL.

A implantação de Edge Functions é um processo separado e não deve ser considerada automática pela integração de migrações.

Qualquer alteração em `vizzion-api` exige um procedimento próprio de deploy da função.

## 11. Estado conhecido do banco

Na última inspeção:

| Tabela | Quantidade de registros |
|---|---:|
| vizzion_state | 1 |
| vizzion_products | 0 |
| vizzion_profiles | 2 |
| vizzion_activity_log | 217 |

Essas quantidades são apenas uma fotografia do momento da inspeção e podem mudar.

## 12. Orientação final

A Vizzion já está em funcionamento e possui usuários, dados, histórico e integrações.

O objetivo do desenvolvimento é evoluir o sistema existente, não reconstruí-lo.

Quando houver dúvida sobre uma alteração, o Copilot deve primeiro explicar o risco e solicitar confirmação, em vez de executar uma mudança potencialmente destrutiva.
### Ciclo de atualização do catálogo por origem

- Produtos coletados por cupom sao deduplicados pelo identificador Shopee e a importacao associa os cupons lidos sem substituir vinculos existentes. A acao manual de desvincular limpa esses vinculos e preserva os produtos no catalogo.
- O card apresenta os nomes dos cupons vinculados e o filtro lista cada cupom atualmente associado a produtos do projeto.
- O CSV `BatchProductLinks` de raspagem por loja é aceito como entrada incompleta. O `Item Id` é combinado com o `shopId` extraído do `Product Link`, e os produtos são marcados com origem `store_scrape`.
- A acao **Atualizar itens da Shopee** consulta o feed para todos os produtos com origem Shopee, tenta enriquecimento direto nos ausentes e finaliza somente sem falhas ambiguas. Itens comprovadamente indisponiveis saem se nao tiverem outra origem; os demais ficam preservados.
- `supabase/migrations/20261118030000_catalog_source_replacement.sql` cria staging e RPCs para finalizar cada atualização em transação. Ela altera o comportamento de exclusão de cupom para remover apenas vínculos. A migração está local e exige revisão/aplicação autorizada; a Edge Function também requer deploy separado.
