import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  generateGeminiAtendimentoReply,
  getNetworkCopyText,
  isChatInboxUrl,
  parseNetworkCopyPayload,
  serializeNetworkCopyPayload,
} from '../src/functions.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
let checks = 0;

const check = (condition, message) => {
  checks += 1;
  if (!condition) errors.push(message);
};

const networkCopies = { instagram: 'Link na bio.', youtube: 'Link direto: https://example.test' };
const serializedCopies = serializeNetworkCopyPayload(networkCopies, networkCopies.instagram);
const parsedCopies = parseNetworkCopyPayload(serializedCopies);
check(parsedCopies.textByNetwork.instagram === networkCopies.instagram, 'A copy do Instagram não sobreviveu à serialização.');
check(getNetworkCopyText(serializedCopies, {}, 'youtube') === networkCopies.youtube, 'A copy do YouTube não foi selecionada para a rede correta.');
check(getNetworkCopyText(serializedCopies, {}, 'tiktok') === '', 'Uma rede sem variante recebeu silenciosamente a copy de outra rede.');
check(parseNetworkCopyPayload('Copy legada').text === 'Copy legada', 'Agendamentos com texto legado não foram preservados.');
check(isChatInboxUrl('instagram', 'https://www.instagram.com/direct/t/123456/'),
  'Uma conversa aberta do Instagram precisa ser reconhecida sem voltar à caixa de entrada.');
check(isChatInboxUrl('facebook', 'https://www.facebook.com/messages/e2ee/t/123456/'),
  'Uma conversa criptografada do Messenger precisa ser reconhecida como caixa aberta.');
check(isChatInboxUrl('tiktok', 'https://www.tiktok.com/business-suite/messages?from=conversation'),
  'A caixa do TikTok precisa ser reconhecida sem depender da ordem dos parâmetros da URL.');
check(!isChatInboxUrl('instagram', 'https://www.instagram.com/explore/'),
  'Uma página de exploração do Instagram não deve ser identificada como caixa de mensagens.');
const previousFetch = globalThis.fetch;
const previousLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
let aiRequest;
try {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => 'smoke-test-token' },
  });
  globalThis.fetch = async (url, options) => {
    aiRequest = { url: String(url), options, body: JSON.parse(options.body) };
    return { ok: true, json: async () => ({ text: 'Resposta de teste.' }) };
  };
  const aiReply = await generateGeminiAtendimentoReply({
    message: 'Vocês têm uma bolsa?',
    network: 'instagram',
    projectId: 'project-smoke',
    projectName: 'Loja teste',
    botConfig: { brand: 'Achadinhos', persona: 'Atenda com cordialidade.' },
    history: 'Cliente: Olá',
    products: [],
  });
  check(aiReply === 'Resposta de teste.' &&
    aiRequest.url.endsWith('/projects/project-smoke/ai/generate') &&
    aiRequest.options.headers.Authorization === 'Bearer smoke-test-token' &&
    aiRequest.body.system.includes('Achadinhos') &&
    aiRequest.body.user.includes('Cliente: Olá') &&
    aiRequest.body.user.includes('Vocês têm uma bolsa?'),
  'O atendimento precisa usar a chave Gemini do projeto e encaminhar histórico/contexto à IA.');
} catch (error) {
  check(false, `Falha no smoke check de entrega à IA: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  globalThis.fetch = previousFetch;
  if (previousLocalStorage) Object.defineProperty(globalThis, 'localStorage', previousLocalStorage);
  else delete globalThis.localStorage;
}
let oversizedCopyRejected = false;
try { serializeNetworkCopyPayload({ instagram: 'a'.repeat(19001) }); }
catch { oversizedCopyRejected = true; }
check(oversizedCopyRejected, 'Uma copy maior que o limite de texto do agendamento foi aceita.');

const resolveLocalFile = (relativePath, description) => {
  const absolutePath = path.resolve(root, relativePath);
  const relativeToRoot = path.relative(root, absolutePath);
  check(
    relativeToRoot && !relativeToRoot.startsWith(`..${path.sep}`) && relativeToRoot !== '..' && !path.isAbsolute(relativeToRoot),
    `${description} precisa apontar para um arquivo dentro do repositório: ${relativePath}`,
  );
  check(existsSync(absolutePath), `${description} não encontrado: ${relativePath}`);
  return absolutePath;
};

const manifestPath = resolveLocalFile('manifest.json', 'Manifesto');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

check(manifest.manifest_version === 3, 'A extensão precisa usar Manifest V3.');
check(manifest.background?.type === 'module', 'O service worker precisa continuar configurado como módulo.');
resolveLocalFile(manifest.background?.service_worker || '', 'Service worker');

for (const permission of ['downloads', 'debugger']) {
  check(manifest.permissions?.includes(permission), `Permissão obrigatória ausente no manifesto: ${permission}.`);
}

for (const [size, iconPath] of Object.entries(manifest.icons || {})) {
  resolveLocalFile(iconPath, `Ícone ${size}x${size}`);
}

const contentScripts = Array.isArray(manifest.content_scripts) ? manifest.content_scripts : [];
check(contentScripts.length > 0, 'O manifesto não declara content scripts.');
for (const [index, entry] of contentScripts.entries()) {
  check(Array.isArray(entry.matches) && entry.matches.length > 0, `Content script ${index + 1} sem matches.`);
  check(Array.isArray(entry.js) && entry.js.length > 0, `Content script ${index + 1} sem arquivos JavaScript.`);
  for (const scriptPath of entry.js || []) {
    resolveLocalFile(scriptPath, `Content script ${index + 1}`);
  }
}

const whatsappEntry = contentScripts.find((entry) => entry.matches?.includes('https://web.whatsapp.com/*') &&
  entry.js?.includes('whatsapp.js'));
check(Boolean(whatsappEntry), 'Não encontrei a entrada principal de content scripts do WhatsApp.');
if (whatsappEntry) {
  const expectedOrder = ['common.js', 'whatsapp-video-capture.js', 'whatsapp.js'];
  const actualOrder = expectedOrder.map((file) => whatsappEntry.js.indexOf(file));
  check(actualOrder.every((index) => index >= 0), 'A entrada do WhatsApp precisa carregar common.js, whatsapp-video-capture.js e whatsapp.js.');
  check(actualOrder.every((index, position) => position === 0 || actualOrder[position - 1] < index),
    'A ordem dos scripts do WhatsApp não respeita as dependências.');
  check(whatsappEntry.run_at === 'document_idle', 'Os scripts principais do WhatsApp precisam rodar em document_idle.');
}

const visibilityEntry = contentScripts.find((entry) => entry.matches?.includes('https://web.whatsapp.com/*') &&
  entry.js?.includes('wa-visibility.js'));
check(Boolean(visibilityEntry), 'Não encontrei a ponte de visibilidade do WhatsApp.');
if (visibilityEntry) {
  check(visibilityEntry.run_at === 'document_start', 'wa-visibility.js precisa rodar em document_start.');
  check(visibilityEntry.world === 'MAIN', 'wa-visibility.js precisa rodar no mundo MAIN.');
}

const socialChatEntries = contentScripts.filter((entry) => entry.js?.includes('social-chat.js'));
check(socialChatEntries.length >= 2, 'Não encontrei os monitores de mensagens sociais.');
for (const host of ['https://www.instagram.com/*', 'https://www.facebook.com/*', 'https://www.tiktok.com/*']) {
  const entry = socialChatEntries.find((item) => item.matches?.includes(host));
  check(Boolean(entry), `O monitor de mensagens não está habilitado em ${host}.`);
  if (!entry) continue;
  check(entry.js.indexOf('common.js') < entry.js.indexOf('social-chat.js'),
    `social-chat.js precisa carregar depois de common.js em ${host}.`);
  check(entry.run_at === 'document_idle', `O monitor social precisa rodar em document_idle em ${host}.`);
  if (host === 'https://www.tiktok.com/*') {
    check(entry.all_frames === true, 'O monitor do TikTok precisa alcançar o iframe da caixa de mensagens.');
  } else {
    check(entry.all_frames !== true, `O monitor de ${host} não deve ser injetado em todos os frames.`);
  }
}

const socialChatSource = readFileSync(resolveLocalFile('social-chat.js', 'Monitor social'), 'utf8');
const socialBackgroundSource = readFileSync(resolveLocalFile('background.js', 'Service worker'), 'utf8');
check(socialChatSource.includes('main [role="button"]'), 'O monitor do Instagram precisa reconhecer as linhas de conversa do snapshot.');
check(socialChatSource.includes("element.closest('[role=\"group\"]')") &&
  socialChatSource.includes('await waitForSocialReply(messageId)') &&
  socialChatSource.includes('CC.handlers.SOCIAL_REPLY_RESULT'),
  'O Instagram deve classificar pela linha da mensagem e aguardar a resposta da conversa antes de avançar.');
check(socialChatSource.includes('CC.handlers.CHAT_REOPEN') &&
  socialChatSource.includes('if (!await notifyUnansweredMessages(openedTitle))') &&
  socialChatSource.includes('waitForSocialReply(messageId)'),
  'O Instagram deve retomar a conversa original e confirmar a resposta antes de liberar a fila.');
check(socialChatSource.includes('[role="main"] [role="listitem"]') &&
  socialChatSource.includes('[role="main"] h3'), 'O monitor do Facebook precisa reconhecer mensagens e cabeçalho do snapshot.');
check(socialChatSource.includes('facebookConversationTarget(row)') &&
  socialChatSource.includes("row.querySelectorAll('a[href]')") &&
  socialChatSource.includes('CC.clickDeep(clickTarget.element)'),
  'O monitor do Facebook precisa abrir a conversa pelo link da thread dentro da linha.');
check(socialChatSource.includes('if (rows.length) rowBaselineReady = true'),
  'O monitor social só deve fixar a linha de base quando a lista de conversas estiver carregada.');
check(socialChatSource.includes("const candidates = network === 'facebook'") &&
  socialChatSource.includes('? unread'),
  'O Messenger deve limitar a varredura às conversas não lidas, sem usar mudanças da lista como candidatas.');
check(socialChatSource.includes('waitForFacebookConversationReady') &&
  socialChatSource.includes("element.querySelectorAll('div[dir=\"auto\"], span[dir=\"auto\"]')") &&
  socialChatSource.includes('facebook_conversation_load_timeout') &&
  socialChatSource.includes('facebook_reply_send_unconfirmed') &&
  socialChatSource.includes("network === 'facebook') await setSocialText(box, outgoingText, requestId)") &&
  socialChatSource.includes("await socialPageAction('send-button', requestId)") &&
  socialChatSource.includes('facebook_reply_duplicate_detected') &&
  socialChatSource.includes('const socialChatFillRequests = new Map') &&
  socialChatSource.includes('if (failedMessages.size) return false'),
  'O Messenger deve aguardar mensagens/compositor prontos e confirmar o envio antes de avançar.');
check(socialChatSource.includes("type: 'SOCIAL_PAGE_ACTION'") &&
  socialChatSource.includes('network,') &&
  socialBackgroundSource.includes("message?.type === 'SOCIAL_PAGE_ACTION'") &&
  socialBackgroundSource.includes("networkName === 'facebook'") &&
  socialBackgroundSource.includes('host !== expectedHost') &&
  socialBackgroundSource.includes("world: 'MAIN'") &&
  socialBackgroundSource.includes("new ClipboardEvent('paste'"),
  'O Messenger deve colar a resposta no mundo da página e validar a origem antes de executar a ação.');
check(socialChatSource.includes("awaitReply: ['instagram', 'facebook'].includes(network)") &&
  socialChatSource.includes('waitForSocialReply(messageId)'),
  'A fila do Messenger deve aguardar o resultado da resposta antes de abrir outra conversa.');
check(socialChatSource.includes('[data-e2e="dm-new-chat-item"]') &&
  socialChatSource.includes('[data-e2e="dm-new-chat-nickname"]'), 'O monitor do TikTok precisa usar os seletores observados no iframe.');
check(socialChatSource.includes('[data-e2e="dm-new-conversation-list"]') &&
  socialChatSource.includes('list.scrollTop'), 'A varredura do TikTok precisa percorrer a lista de conversas.');
check(!socialChatSource.includes('conversationRows().filter(inViewport)') &&
  socialChatSource.includes('scanRows(unreadRows(), token)'),
  'A inicialização social não deve abrir todas as conversas; só deve visitar conversas não lidas.');
check(socialChatSource.includes("await socialPageAction('fill', requestId, text)") &&
  socialChatSource.includes("await socialPageAction('enter', requestId)") &&
  socialChatSource.includes('tiktok_reply_send_confirmed') &&
  socialBackgroundSource.includes("networkName === 'tiktok'") &&
  socialBackgroundSource.includes("insertionMethod: 'execCommand-contenteditable'") &&
  socialBackgroundSource.includes("Input.insertText") &&
  socialBackgroundSource.includes("cdp-enter") &&
  socialBackgroundSource.includes('range-select-content-delete') &&
  socialBackgroundSource.includes('parei para não misturar o rascunho anterior') &&
  socialBackgroundSource.includes("key: 'Enter'") &&
  socialBackgroundSource.includes("new KeyboardEvent('keypress'") &&
  socialChatSource.includes('O TikTok não aceitou o texto no campo de resposta.') &&
  socialChatSource.includes('O TikTok não confirmou o envio após o Enter') &&
  socialBackgroundSource.includes("world: 'MAIN'") &&
  socialBackgroundSource.includes("new ClipboardEvent('paste'"),
  'O TikTok precisa validar o preenchimento do editor e acionar o envio no contexto da página.');

const telegramSource = readFileSync(resolveLocalFile('telegram.js', 'Monitor Telegram'), 'utf8');
const telegramVisibilityEntry = contentScripts.find((entry) =>
  entry.matches?.includes('https://web.telegram.org/*') &&
  entry.js?.includes('telegram-visibility.js')
);
check(Boolean(telegramVisibilityEntry) &&
  telegramVisibilityEntry?.run_at === 'document_start' &&
  telegramVisibilityEntry?.world === 'MAIN',
  'O Telegram precisa carregar a ponte de visibilidade no mundo MAIN antes dos demais scripts.');
const telegramVisibilitySource = readFileSync(resolveLocalFile('telegram-visibility.js', 'Ponte de visibilidade do Telegram'), 'utf8');
check(telegramVisibilitySource.includes("defineVisibility(Document.prototype, 'visibilityState', 'visible')") &&
  telegramVisibilitySource.includes('window.requestAnimationFrame =') &&
  telegramVisibilitySource.includes('setTimeout'),
  'A ponte do Telegram precisa manter visibilidade e rAF ativos em segundo plano.');
check(telegramSource.includes('isIndividualPeer') &&
  telegramSource.includes('só é permitido responder contatos individuais'), 'O Telegram precisa bloquear grupos, fóruns e tópicos.');
check(telegramSource.includes('const permittedChat = () => allowGroup === true || isIndividualChat()') &&
  telegramSource.includes('rows = chatRows().filter((row) => allowGroup === true || isIndividualPeer(row))') &&
  telegramSource.includes('O Telegram não confirmou a mensagem enviada'),
  'O Telegram deve permitir grupos somente no envio manual explícito e confirmar o envio da mensagem.');
check(telegramSource.includes('new MutationObserver') &&
  telegramSource.includes('startMessageObserver') &&
  telegramSource.includes('void tick()'),
  'O monitor do Telegram deve detectar mudanças da conversa sem depender apenas do polling em segundo plano.');

const appSource = readFileSync(resolveLocalFile('src/App.tsx', 'Painel de atendimento'), 'utf8');
check(appSource.includes('getOpenChatTabsInVizzionWindow') &&
  appSource.includes('attendanceNetworkTabIdsRef.current.get(senderTabId)') &&
  appSource.includes('sendWhatsAppTextInTab(reply, item.chat, item.tabId)') &&
  appSource.includes('getChatTab(network, { open: true, activate: false })'),
  'O atendimento precisa monitorar as abas abertas na janela dedicada sem reativar a página ao trocar a rede.');
check(appSource.includes('attendanceWindowIds.has(candidate.windowId)') &&
  appSource.includes('message.group === true'), 'O painel principal precisa preservar o monitor dedicado e ignorar grupos do Telegram.');
check(appSource.includes('const finishSocialReply') &&
  appSource.includes("['instagram', 'facebook'].includes(item.network)") &&
  appSource.includes("type: 'SOCIAL_REPLY_RESULT'"),
  'O painel deve devolver ao Messenger a confirmação de resposta para liberar a fila.');
check(appSource.includes('newTab: true') && appSource.includes('attendanceDispatchTabIdsRef'),
  'O disparo manual precisa usar uma aba própria, sem reutilizar a aba Admin.');

const atendimentoViewSource = readFileSync(resolveLocalFile('src/components/AtendimentoView.tsx', 'Tela de Atendimento'), 'utf8');
check(atendimentoViewSource.includes('Contatos salvos para disparo') &&
  atendimentoViewSource.includes('Telefone, nome do contato ou grupo') &&
  atendimentoViewSource.includes('{dedicatedMode && (') &&
  atendimentoViewSource.includes('Nenhuma mensagem detectada nesta rede') &&
  atendimentoViewSource.includes('const selectedNetwork = dedicatedMode ? activeNetwork : activeNetwork || localNetwork;'),
  'O chat deve existir somente na janela dedicada e não indicar rede ativa antes da seleção.');

const whatsappSource = readFileSync(resolveLocalFile('whatsapp.js', 'Monitor WhatsApp'), 'utf8');
check(whatsappSource.includes('wantedDigits.length < 7') &&
  whatsappSource.includes('return { ok: true, chat: title() }'), 'O WhatsApp deve localizar destinos por número e retornar o título confirmado da conversa.');
check(whatsappSource.includes('VIZZION_INCOMING_ACK') &&
  whatsappSource.includes('window.__CC_wa_ack = true') &&
  whatsappSource.includes('painel não confirmou o recebimento após três tentativas'),
  'O WhatsApp deve repetir mensagens de entrada sem confirmação e limitar as tentativas.');

const functionsSource = readFileSync(resolveLocalFile('src/functions.js', 'Utilitários de abas'), 'utf8');
check(functionsSource.includes("if (currentTab.status !== 'complete')") &&
  functionsSource.includes('await waitLoad(tabId)'), 'O monitor precisa aguardar o carregamento da nova aba antes de injetar scripts.');
check(functionsSource.includes('getTikTokChatFrameId(tabId, frameId)') &&
  functionsSource.includes('entry.frameId === preferredFrameId && matches(entry)'),
  'O envio ao TikTok precisa reaproveitar o frame de origem quando existe e redescobri-lo se mudou.');
check(functionsSource.includes('active: activate'), 'A rede selecionada precisa poder abrir em primeiro plano na janela de atendimento.');
check(functionsSource.includes('confirmedChat = opened.chat || expectedChat'),
  'O WhatsApp precisa validar o título resolvido quando a busca é feita pelo telefone.');
check(functionsSource.includes("const CHAT_PROTOCOL_VERSION = '2026-11-23-telegram-background-1'") &&
  functionsSource.includes('health.hasWhatsAppAckHandler') &&
  functionsSource.includes('health.hasInstagramReplyQueue'),
  'O início dos monitores deve validar a versão, o ACK do WhatsApp e a fila do Instagram.');
check(appSource.includes("type: 'VIZZION_INCOMING_ACK'") &&
  appSource.includes('IA analisando a mensagem recebida...') &&
  appSource.includes('IA respondeu; enviando para a conversa...') &&
  appSource.includes('Falha na resposta:'),
  'O painel deve confirmar mensagens aceitas e exibir as etapas de processamento e erro.');
check(appSource.includes('const generation = ++attendanceMonitorGenerationRef.current') &&
  appSource.includes('const cleanupGeneration = ++attendanceMonitorGenerationRef.current') &&
  appSource.includes('stopGeneration !== attendanceMonitorGenerationRef.current'),
  'Uma parada atrasada não deve cancelar um monitor iniciado por uma geração mais recente.');

const commonSource = readFileSync(resolveLocalFile('common.js', 'Protocolo dos content scripts'), 'utf8');
check(commonSource.includes("protocolVersion: '2026-11-23-telegram-background-1'") &&
  commonSource.includes('hasInstagramReplyQueue') &&
  commonSource.includes('hasWhatsAppAckHandler: window.__CC_wa_ack === true'),
  'PING deve informar a versão do protocolo e os handlers de resposta social e ACK.');

const backgroundSource = readFileSync(resolveLocalFile('background.js', 'Service worker'), 'utf8');
check(!backgroundSource.includes("searchParams.set('whatsappTabId'"), 'A janela dedicada não deve receber a aba WhatsApp Admin.');

const panelPath = resolveLocalFile('dist/index.html', 'Painel compilado');
if (existsSync(panelPath)) {
  const panelHtml = readFileSync(panelPath, 'utf8');
  check(panelHtml.includes('id="root"'), 'O painel compilado não contém o elemento root do React.');
  const localAssets = [...panelHtml.matchAll(/(?:src|href)="([^"]+)"/g)]
    .map((match) => match[1])
    .filter((asset) => !/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(asset));
  check(localAssets.length > 0, 'Não encontrei referências locais de assets no painel compilado.');
  for (const asset of localAssets) {
    const assetPath = path.resolve(path.dirname(panelPath), decodeURIComponent(asset.split(/[?#]/)[0]));
    check(existsSync(assetPath), `Asset local do painel não encontrado: ${asset}`);
  }
}

if (errors.length) {
  console.error(`Falha no smoke check da extensão (${errors.length} de ${checks} verificações):`);
  for (const error of errors) console.error(`- ${error}`);
  process.exitCode = 1;
} else {
  console.log(`Smoke check da extensão passou: ${checks} verificações de pacote.`);
}
