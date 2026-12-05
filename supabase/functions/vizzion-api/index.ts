import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
});
const publicAuth = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const safeName = (u: any) => String(u?.user_metadata?.display_name || u?.user_metadata?.full_name || u?.email || 'Integrante').trim().slice(0, 100);
const AI_CREDENTIAL_TABLE = 'vizzion_project_ai_credentials';
const SHOPEE_CREDENTIAL_TABLE = 'vizzion_project_shopee_credentials';
const GEMINI_PRIMARY_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_SECONDARY_MODEL = 'gemini-3.8';
const GEMINI_ALLOWED_MODELS = new Set([GEMINI_PRIMARY_MODEL, GEMINI_SECONDARY_MODEL]);
const GEMINI_MODEL_UNAVAILABLE = 'gemini_model_unavailable';
const SHOPEE_GRAPHQL_URL = 'https://open-api.affiliate.shopee.com.br/graphql';
const SHOPEE_REQUEST_INTERVAL_MS = 1000;
const SHOPEE_CUSTOMER_SEARCH_MAX_PAGES = 5;
const ADMIN_ROLES = new Set(['admin', 'masteradmin']);
let shopeeCategoryNamesPromise: Promise<Map<string, string>> | null = null;

async function getShopeeCategoryNames() {
  if (!shopeeCategoryNamesPromise) {
    shopeeCategoryNamesPromise = (async () => {
      const response = await fetch('https://shopee.com.br/api/v4/pages/get_category_tree', {
        headers: { Accept: 'application/json', Referer: 'https://shopee.com.br/', 'User-Agent': 'Mozilla/5.0 VizzionCatalog/1.0' },
        signal: AbortSignal.timeout(7000),
      });
      if (!response.ok) throw new Error(`shopee_category_tree_http_${response.status}`);
      const payload = await response.json();
      const names = new Map<string, string>();
      const visit = (categories: unknown) => {
        if (!Array.isArray(categories)) return;
        for (const category of categories as any[]) {
          const id = String(category?.catid ?? category?.category_id ?? category?.id ?? '').trim();
          const name = String(category?.display_name || category?.name || '').trim();
          if (id && name) names.set(id, name);
          visit(category?.children);
        }
      };
      visit(payload?.data?.category_list || payload?.data?.categories);
      if (!names.size) throw new Error('shopee_category_tree_empty');
      return names;
    })();
  }
  try {
    return await shopeeCategoryNamesPromise;
  } catch (error) {
    shopeeCategoryNamesPromise = null;
    console.warn('Shopee category tree unavailable', error instanceof Error ? error.message : 'unknown_error');
    return new Map<string, string>();
  }
}

function resolveShopeeCategory(categoryIds: unknown, categoryNames: Map<string, string>) {
  const ids = (Array.isArray(categoryIds) ? categoryIds : [categoryIds])
    .map((id) => String(id ?? '').trim())
    .filter((id) => id && id !== '0');
  const fallbackId = ids.at(-1);
  for (const id of ids.reverse()) {
    const name = categoryNames.get(id);
    if (name) return name;
  }
  return fallbackId ? `Categoria ${fallbackId}` : 'Categoria não identificada';
}

function withShopeeCategory(product: any, categoryNames: Map<string, string>) {
  const categoryIds = Array.isArray(product?.shopeeCategoryIds)
    ? product.shopeeCategoryIds
    : product?.shopeeOffer?.productCatIds;
  const currentCategory = String(product?.category || '').trim();
  if (!Array.isArray(categoryIds) || !categoryIds.length || (currentCategory && currentCategory.toLocaleLowerCase('pt-BR') !== 'shopee')) return product;
  return { ...product, category: resolveShopeeCategory(categoryIds, categoryNames) };
}

class ShopeeApiError extends Error {
  constructor(message: string, readonly code: string, readonly status: number) {
    super(message);
    this.name = 'ShopeeApiError';
  }
}

let shopeeRequestQueue: Promise<void> = Promise.resolve();
let nextShopeeRequestAt = 0;

async function waitForShopeeRequestSlot() {
  let releaseCurrent: () => void = () => {};
  const previous = shopeeRequestQueue;
  shopeeRequestQueue = new Promise<void>((resolve) => {
    releaseCurrent = resolve;
  });
  await previous;
  try {
    const waitMs = Math.max(0, nextShopeeRequestAt - Date.now());
    if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
    nextShopeeRequestAt = Date.now() + SHOPEE_REQUEST_INTERVAL_MS;
  } finally {
    releaseCurrent();
  }
}

function projectIdFromShopeeCredentialPath(path: string) {
  const match = /^\/projects\/([^/]+)\/shopee-credentials$/.exec(path);
  if (!match) return null;
  try { return decodeURIComponent(match[1]); } catch { return null; }
}

const normalizeShopeeCouponName = (value: unknown) => String(value || '')
  .trim()
  .toLocaleLowerCase('pt-BR')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/\s+/g, ' ');

const numericShopeeValue = (value: unknown) => {
  if (value == null || value === '') return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
};

function getShopeeProductIds(rawUrl: unknown) {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(String(rawUrl || ''));
  } catch {
    throw new Error('O link do produto não é uma URL válida.');
  }

  if (parsedUrl.protocol !== 'https:' ||
    (parsedUrl.hostname !== 'shopee.com.br' && !parsedUrl.hostname.endsWith('.shopee.com.br'))) {
    throw new Error('Use links HTTPS de produtos da Shopee Brasil.');
  }

  const match = parsedUrl.pathname.match(/-i\.(\d+)\.(\d+)/i)
    || parsedUrl.pathname.match(/\/product\/(\d+)\/(\d+)(?:\/|$)/i)
    || parsedUrl.pathname.match(/\/(\d{6,})\/(\d{6,})(?:\/|$)/);
  if (!match) throw new Error('Não consegui identificar shopId e itemId nesse link.');

  const shopId = Number(match[1]);
  const itemId = Number(match[2]);
  if (!Number.isSafeInteger(shopId) || shopId <= 0 || !Number.isSafeInteger(itemId) || itemId <= 0) {
    throw new Error('O shopId ou itemId do link não é válido.');
  }
  return { shopId, itemId };
}

async function shopeeGraphqlRequest<T>(
  appId: string,
  secret: string,
  operationName: string,
  query: string,
  variables: Record<string, unknown>,
): Promise<T> {
  await waitForShopeeRequestSlot();
  const requestBody = JSON.stringify({ query, operationName, variables });
  const timestamp = Math.floor(Date.now() / 1000);
  const signatureInput = new TextEncoder().encode(`${appId}${timestamp}${requestBody}${secret}`);
  const signatureBytes = new Uint8Array(await crypto.subtle.digest('SHA-256', signatureInput));
  const signature = [...signatureBytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const response = await fetch(SHOPEE_GRAPHQL_URL, {
    method: 'POST',
    headers: {
      Authorization: `SHA256 Credential=${appId}, Timestamp=${timestamp}, Signature=${signature}`,
      'Content-Type': 'application/json',
    },
    body: requestBody,
  });
  const payload = await response.json().catch(() => ({}));
  const graphErrors = Array.isArray(payload?.errors) ? payload.errors : [];
  if (!response.ok || graphErrors.length) {
    const firstError = graphErrors[0];
    const code = String(firstError?.extensions?.code ?? response.status);
    const message = String(firstError?.extensions?.message || firstError?.message ||
      payload?.error || `A Shopee recusou a consulta (HTTP ${response.status}).`);
    throw new ShopeeApiError(message, code, response.status);
  }
  if (!payload?.data) throw new ShopeeApiError('A resposta GraphQL da Shopee não contém dados.', 'invalid_response', response.status);
  return payload.data as T;
}

const bytesToBase64 = (bytes: Uint8Array) => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};
const base64ToBytes = (value: string) => Uint8Array.from(atob(value), c => c.charCodeAt(0));

async function getEncryptionKey() {
  const master = Deno.env.get('GEMINI_MASTER_KEY') || '';
  if (master.length < 32) throw new Error('encryption_unavailable');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(master));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

function sameMemberIds(left: unknown, right: unknown) {
  const a = Array.isArray(left) ? [...new Set(left.map(String))].sort() : [];
  const b = Array.isArray(right) ? [...new Set(right.map(String))].sort() : [];
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function unauthorizedMemberChanges(currentState: any, incomingState: any) {
  const currentProjects = Array.isArray(currentState?.projects) ? currentState.projects : [];
  const incomingProjects = Array.isArray(incomingState?.projects) ? incomingState.projects : [];
  const currentById = new Map<string, any>(currentProjects.map((project: any) => [String(project?.id || ''), project]));
  return incomingProjects.some((project: any) => {
    const id = String(project?.id || '');
    const current = currentById.get(id);
    return current && !sameMemberIds(current.memberIds, project.memberIds);
  });
}

function unauthorizedProjectSetChange(currentState: any, incomingState: any) {
  const currentIds = new Set((Array.isArray(currentState?.projects) ? currentState.projects : []).map((project: any) => String(project?.id || '')));
  const incomingIds = new Set((Array.isArray(incomingState?.projects) ? incomingState.projects : []).map((project: any) => String(project?.id || '')));
  if (currentIds.size !== incomingIds.size) return true;
  for (const id of currentIds) if (!incomingIds.has(id)) return true;
  return false;
}

function projectIdsForUser(state: any, userId: string, role: string) {
  if (role === 'masteradmin') return new Set((Array.isArray(state?.projects) ? state.projects : []).map((p: any) => String(p?.id || '')));
  return new Set((Array.isArray(state?.projects) ? state.projects : [])
    .filter((p: any) => Array.isArray(p?.memberIds) && p.memberIds.map(String).includes(userId))
    .map((p: any) => String(p?.id || '')));
}

function filterStateForUser(state: any, userId: string, role: string) {
  const allowed = projectIdsForUser(state, userId, role);
  if (role === 'masteradmin') return state || {};
  const projects = (Array.isArray(state?.projects) ? state.projects : []).filter((p: any) => allowed.has(String(p?.id || '')));
  const tasks = (Array.isArray(state?.tasks) ? state.tasks : []).filter((t: any) => !t?.projectId ? t?.userId === userId : allowed.has(String(t.projectId)));
  const postsLog = (Array.isArray(state?.postsLog) ? state.postsLog : []).filter((p: any) => allowed.has(String(p?.projectId || '')));
  return { ...(state || {}), projects, tasks, postsLog };
}

function mergeStateForUser(currentState: any, incomingState: any, userId: string, role: string) {
  const current = currentState || {};
  const incoming = incomingState || {};
  if (role === 'masteradmin') return incoming;
  const currentProjects = Array.isArray(current.projects) ? current.projects : [];
  const incomingProjects = Array.isArray(incoming.projects) ? incoming.projects : [];
  const allowed = projectIdsForUser(current, userId, role);
  const currentById = new Map(currentProjects.map((p: any) => [String(p?.id || ''), p]));
  const nextProjects = currentProjects.map((project: any) => {
    const id = String(project?.id || '');
    const candidate = incomingProjects.find((p: any) => String(p?.id || '') === id);
    if (!allowed.has(id)) return project;
    if (!candidate) return role === 'admin' ? null : project;
    if (role === 'member') return project;
    return { ...candidate, memberIds: project.memberIds };
  }).filter(Boolean);
  if (role === 'admin') {
    for (const project of incomingProjects) {
      const id = String(project?.id || '');
      if (!id || currentById.has(id)) continue;
      if (Array.isArray(project.memberIds) && project.memberIds.map(String).includes(userId)) nextProjects.push(project);
    }
  }
  const permittedProjectIds = new Set(nextProjects.filter((p: any) => allowed.has(String(p?.id || ''))).map((p: any) => String(p.id)));
  const currentTasks = Array.isArray(current.tasks) ? current.tasks : [];
  const incomingTasks = Array.isArray(incoming.tasks) ? incoming.tasks : [];
  const tasks = currentTasks.map((task: any) => {
    const candidate = incomingTasks.find((t: any) => String(t?.id || '') === String(task?.id || ''));
    if (!candidate) return task;
    const permitted = !task.projectId ? task.userId === userId : permittedProjectIds.has(String(task.projectId));
    if (!permitted) return task;
    if (role === 'member' && task.userId !== userId && task.completedBy !== userId) return task;
    return candidate;
  });
  for (const task of incomingTasks) {
    if (!currentTasks.some((t: any) => String(t?.id || '') === String(task?.id || '')) &&
      (!task.projectId ? task.userId === userId : permittedProjectIds.has(String(task.projectId)))) tasks.push(task);
  }
  const currentPosts = Array.isArray(current.postsLog) ? current.postsLog : [];
  const incomingPosts = Array.isArray(incoming.postsLog) ? incoming.postsLog : [];
  const postsLog = incomingPosts.filter((post: any) => permittedProjectIds.has(String(post?.projectId || '')));
  return {
    ...current,
    ...incoming,
    projects: nextProjects,
    tasks,
    postsLog: postsLog.length || !currentPosts.length ? postsLog : currentPosts,
    general: role === 'admin' ? incoming.general : current.general,
  };
}

async function encryptCredentialValue(plainText: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await getEncryptionKey();
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plainText));
  return { ciphertext: bytesToBase64(new Uint8Array(ciphertext)), iv: bytesToBase64(iv) };
}

async function decryptCredentialValue(ciphertext: string, iv: string) {
  const key = await getEncryptionKey();
  const plainText = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: base64ToBytes(iv) }, key, base64ToBytes(ciphertext));
  return new TextDecoder().decode(plainText);
}

async function resolveGeminiModel(apiKey: string, requestedModel = '') {
  const available = new Set<string>();
  let pageToken = '';
  let page = 0;
  const seenTokens = new Set<string>();
  do {
    const url = new URL('https://generativelanguage.googleapis.com/v1beta/models');
    if (pageToken) url.searchParams.set('pageToken', pageToken);
    const response = await fetch(url, {
      headers: { 'x-goog-api-key': apiKey },
    });
    const payload = await response.json().catch(() => ({}));
    const diagnostics = (Array.isArray(payload?.models) ? payload.models : []).map((model: any) => ({
      name: String(model?.name || ''),
      supportedGenerationMethods: Array.isArray(model?.supportedGenerationMethods)
        ? model.supportedGenerationMethods.map(String)
        : [],
    }));
    console.info('Gemini models.list diagnostic', {
      status: response.status,
      page,
      models: diagnostics,
    });
    if (!response.ok) throw new Error(GEMINI_MODEL_UNAVAILABLE);
    for (const model of diagnostics) {
      const normalizedName = model.name.replace(/^models\//, '').trim();
      if (normalizedName && model.supportedGenerationMethods.includes('generateContent')) {
        available.add(normalizedName);
      }
    }
    const nextPageToken = typeof payload?.nextPageToken === 'string' ? payload.nextPageToken : '';
    if (!nextPageToken || seenTokens.has(nextPageToken)) break;
    seenTokens.add(nextPageToken);
    pageToken = nextPageToken;
    page++;
  } while (page < 100);
  if (requestedModel && GEMINI_ALLOWED_MODELS.has(requestedModel) && available.has(requestedModel)) return requestedModel;
  if (available.has(GEMINI_PRIMARY_MODEL)) return GEMINI_PRIMARY_MODEL;
  if (available.has(GEMINI_SECONDARY_MODEL)) return GEMINI_SECONDARY_MODEL;
  throw new Error(GEMINI_MODEL_UNAVAILABLE);
}

function maskedKey(value: string) {
  return value.length <= 4 ? '••••' : `••••${value.slice(-4)}`;
}

async function getAuthorizedProject(projectId: string, userId: string, role: string) {
  if (!projectId || projectId.length > 200) return null;
  const { data, error } = await admin.from('vizzion_state').select('state').eq('id', 'main').maybeSingle();
  if (error) throw error;
  const projects = Array.isArray(data?.state?.projects) ? data.state.projects : [];
  const project = projects.find((item: any) => String(item?.id || '') === projectId);
  if (!project) return null;
  if (role !== 'masteradmin' && (!Array.isArray(project.memberIds) || !project.memberIds.map(String).includes(userId))) return null;
  return project;
}

async function getStoredShopeeCredentials(projectId: string) {
  const { data, error } = await admin.from(SHOPEE_CREDENTIAL_TABLE)
    .select('ciphertext,iv')
    .eq('project_id', projectId)
    .maybeSingle();
  if (error) throw new Error('shopee_credentials_read_failed');
  if (!data) throw new Error('shopee_credentials_missing');
  try {
    const value = JSON.parse(await decryptCredentialValue(data.ciphertext, data.iv));
    const appId = typeof value?.appId === 'string' ? value.appId : '';
    const appSecret = typeof value?.appSecret === 'string' ? value.appSecret : '';
    const affiliateId = typeof value?.affiliateId === 'string' ? value.affiliateId : '';
    if (!appId || !appSecret || !affiliateId) throw new Error('invalid_credentials');
    return { appId, appSecret, affiliateId };
  } catch {
    throw new Error('shopee_credentials_unavailable');
  }
}

async function recordAiCredentialActivity(userId: string, actorName: string, action: string, projectId: string) {
  const { error } = await admin.from('vizzion_activity_log').insert({
    user_id: userId,
    actor_name: actorName,
    action,
    entity_type: 'project_ai_credential',
    entity_id: projectId,
    details: { title: action },
  });
  if (error) throw new Error('audit_failed');
}

function projectIdFromAiCredentialPath(path: string) {
  const match = /^\/projects\/([^/]+)\/ai-key$/.exec(path);
  if (!match) return null;
  try { return decodeURIComponent(match[1]); } catch { return null; }
}

function projectIdFromAiGeneratePath(path: string) {
  const match = /^\/projects\/([^/]+)\/ai\/generate$/.exec(path);
  if (!match) return null;
  try { return decodeURIComponent(match[1]); } catch { return null; }
}

function projectIdFromShopeeSearchPath(path: string) {
  const match = /^\/projects\/([^/]+)\/shopee-search$/.exec(path);
  if (!match) return null;
  try { return decodeURIComponent(match[1]); } catch { return null; }
}

function isGlobalAiSettingsPath(path: string) {
  return path === '/ai-settings';
}

async function getGlobalAiConfig() {
  const { data, error } = await admin.from('vizzion_ai_settings')
    .select('ciphertext,iv,general_model,search_model').eq('id', 'global').maybeSingle();
  if (error) throw new Error('ai_settings_read_failed');
  if (!data) throw new Error('ai_settings_missing');
  const plain = await decryptCredentialValue(data.ciphertext, data.iv);
  const keys = JSON.parse(plain);
  return {
    generalKey: String(keys.generalKey || ''),
    searchKey: String(keys.searchKey || keys.generalKey || ''),
    generalModel: String(keys.generalModel || data.general_model || GEMINI_PRIMARY_MODEL),
    searchModel: String(keys.searchModel || data.search_model || GEMINI_SECONDARY_MODEL),
  };
}

async function getProjectAiConfig(projectId: string, requestedModel = '') {
  const { data, error } = await admin.from(AI_CREDENTIAL_TABLE)
    .select('ciphertext,iv')
    .eq('project_id', projectId)
    .maybeSingle();
  if (error) throw new Error('ai_project_credentials_read_failed');
  if (!data) {
    const global = await getGlobalAiConfig();
    return {
      apiKey: global.generalKey,
      model: requestedModel || global.generalModel,
      source: 'global',
    };
  }
  let apiKey = '';
  try {
    apiKey = await decryptCredentialValue(data.ciphertext, data.iv);
  } catch {
    throw new Error('ai_project_credentials_unavailable');
  }
  return {
    apiKey,
    model: requestedModel,
    source: 'project',
  };
}

async function callGemini(apiKey: string, requestedModel: string, payload: Record<string, unknown>) {
  const model = await resolveGeminiModel(apiKey, requestedModel);
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey }, body: JSON.stringify(payload),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = classifyGeminiFailure(response.status, result);
    throw new Error(`${code}:${geminiFailureMessage(code)}`);
  }
  return result;
}

const brainDeclarations = [
  { name: 'create_task', description: 'Cria uma tarefa no painel.', parameters: { type: 'OBJECT', properties: { title: { type: 'STRING' }, priority: { type: 'STRING', enum: ['low', 'medium', 'high', 'urgent'] } }, required: ['title'] } },
  { name: 'toggle_bot', description: 'Liga ou pausa o atendimento automático.', parameters: { type: 'OBJECT', properties: { active: { type: 'BOOLEAN' } }, required: ['active'] } },
  { name: 'query_catalog', description: 'Consulta produtos do catálogo local.', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' } }, required: ['query'] } },
  { name: 'search_shopee_products', description: 'Depois de consultar query_catalog, use esta ferramenta se não houver opção adequada ou se o usuário pedir busca ao vivo na Shopee. Extraia apenas palavras-chave do nome/marca; passe filtros naturais como "até R$ 20" em maxPrice: 20, faixas em minPrice/maxPrice e avaliação em minRating. Use o projeto selecionado. Retorna até três opções com links afiliados.', parameters: { type: 'OBJECT', properties: { keywords: { type: 'ARRAY', items: { type: 'STRING' } }, minPrice: { type: 'NUMBER' }, maxPrice: { type: 'NUMBER' }, minRating: { type: 'NUMBER' } }, required: ['keywords'] } },
  { name: 'import_catalog', description: 'Importa os produtos de uma planilha CSV, TSV ou XLSX anexada, somente quando o usuário pedir explicitamente. Sempre apresenta uma prévia e exige confirmação; no WhatsApp Admin, confirmar com CONFIRMAR ou CANCELAR. A importação nunca remove produtos existentes.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'schedule_post', description: 'Enfileira uma publicação para execução pela extensão, somente com uma foto ou vídeo realmente anexado à mensagem atual. Um link de produto não é um arquivo de mídia e não permite obter automaticamente a foto do produto. Redes aceitas neste fluxo: instagram, facebook_feed, facebook, tiktok e youtube; YouTube exige vídeo. Exige projeto autorizado e confirmação explícita antes de criar a fila. Se o usuário nomear um projeto, informe projectName. Se informar horário específico, retorne scheduledFor em ISO 8601 usando o horário de referência informado no contexto; caso contrário, omita scheduledFor e a aplicação agenda para trinta minutos após a mensagem. No WhatsApp Admin, a pessoa confirma respondendo CONFIRMAR ou CANCELAR.', parameters: { type: 'OBJECT', properties: { networks: { type: 'ARRAY', items: { type: 'STRING', enum: ['instagram', 'facebook_feed', 'facebook', 'tiktok', 'youtube'] } }, text: { type: 'STRING' }, projectName: { type: 'STRING', description: 'Nome exato do projeto informado pelo usuário, quando houver.' }, scheduledFor: { type: 'STRING', description: 'Data e hora ISO 8601, somente quando o usuário solicitar horário específico.' } }, required: ['networks', 'text'] } },
  { name: 'process_post_queue', description: 'Inicia o processamento manual de toda a fila pendente e ainda vÃ¡lida usando o mesmo processador do botÃ£o Processar fila do painel. NÃ£o cria agendamentos nem exige anexo.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'send_customer_message', description: 'Envia uma mensagem na conversa aberta.', parameters: { type: 'OBJECT', properties: { text: { type: 'STRING' }, network: { type: 'STRING' }, chat: { type: 'STRING' } }, required: ['text'] } },
];

function brainParts(files: any[], message: string) {
  const parts: any[] = [];
  if (message) parts.push({ text: message.slice(0, 30000) });
  for (const file of Array.isArray(files) ? files.slice(0, 5) : []) {
    if (file?.data && file?.mimeType) {
      parts.push({ text: `Arquivo anexado: ${String(file?.name || 'sem nome').slice(0, 180)} (${String(file.mimeType).slice(0, 120)}).` });
      parts.push({ inlineData: { mimeType: String(file.mimeType).slice(0, 120), data: String(file.data) } });
    }
  }
  return parts;
}

function classifyGeminiFailure(status: number | null, payload: any) {
  const error = payload?.error || payload || {};
  const reason = `${String(error?.status || '')} ${String(error?.message || '')} ${String(error?.code || '')}`.toLowerCase();
  if (status === 401 || reason.includes('api key') || reason.includes('api_key') || reason.includes('unauthenticated')) return 'invalid_api_key';
  if (status === 403 || reason.includes('permission_denied') || reason.includes('permission denied') || reason.includes('forbidden')) return 'permission_denied';
  if (status === 429 || reason.includes('resource_exhausted') || reason.includes('quota')) return 'quota_exceeded';
  if (status === 404 || reason.includes('not_found') || reason.includes('model') && reason.includes('available')) return 'model_unavailable';
  if (status !== null && status >= 400 && status < 500) return 'gemini_http_4xx';
  return 'gemini_http_5xx';
}

function geminiFailureMessage(code: string) {
  const messages: Record<string, string> = {
    invalid_api_key: 'A chave Gemini foi rejeitada pelo Google.',
    permission_denied: 'O Google não permitiu o uso desta chave Gemini.',
    quota_exceeded: 'A cota da chave Gemini foi excedida.',
    model_unavailable: 'O modelo Gemini configurado não está disponível.',
    gemini_http_4xx: 'O Google rejeitou a solicitação de teste Gemini.',
    gemini_http_5xx: 'O serviço Google Gemini não respondeu corretamente.',
  };
  return messages[code] || messages.gemini_http_5xx;
}

function isMasterAdmin(userId: string, email?: string) {
  const configuredId = Deno.env.get('MASTERADMIN_USER_ID')?.trim() || '';
  if (configuredId.length > 0 && configuredId === userId) return true;
  if (email && email.toLowerCase() === 'raphael951753@gmail.com') return true;
  return false;
}

function masterAdminConfigured() {
  return true;
}

function effectiveRole(userId: string, persistedRole: unknown, email?: string) {
  if (isMasterAdmin(userId, email)) return 'masteradmin';
  if (persistedRole === 'masteradmin') return 'masteradmin';
  return persistedRole === 'admin' ? 'admin' : 'member';
}

function hasRole(profile: any, roles: Set<string>) {
  return !!profile && roles.has(profile.role);
}

async function recordAdminActivity(userId: string, actorName: string, action: string, entityType: string, entityId: string, details: Record<string, unknown> = {}) {
  const { error } = await admin.from('vizzion_activity_log').insert({
    user_id: userId,
    actor_name: actorName,
    action,
    entity_type: entityType,
    entity_id: entityId || null,
    details,
  });
  if (error) throw new Error('audit_failed');
}

const REMOTE_ADMIN_TABLE = 'vizzion_remote_admins';
const SCHEDULE_TABLE = 'vizzion_post_schedules';

function validPhone(value: unknown) {
  const digits = String(value || '').replace(/\D/g, '');
  return /^\d{10,15}$/.test(digits) ? digits : '';
}

function phoneVariants(value: unknown): string[] {
  const d = validPhone(value);
  if (!d) return [];
  const set = new Set<string>([d]);
  // BR: tolera 9º dígito móvel ausente/presente (55 + DDD(2) + [9] + 8 dígitos)
  if (d.startsWith('55') && d.length === 13) set.add(d.slice(0, 4) + d.slice(5));       // remove 9 após DDD
  if (d.startsWith('55') && d.length === 12) set.add(d.slice(0, 4) + '9' + d.slice(4)); // insere 9
  if (!d.startsWith('55') && d.length === 11) set.add(d.slice(0, 2) + d.slice(3));
  if (!d.startsWith('55') && d.length === 10) set.add(d.slice(0, 2) + '9' + d.slice(2));
  // com/sem DDI 55 quando parece BR
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) set.add(d.slice(2));
  if (!d.startsWith('55') && (d.length === 10 || d.length === 11)) set.add('55' + d);
  // reexpande a partir das adições
  for (const v of [...set]) {
    if (v.startsWith('55') && v.length === 13) set.add(v.slice(0, 4) + v.slice(5));
    if (v.startsWith('55') && v.length === 12) set.add(v.slice(0, 4) + '9' + v.slice(4));
  }
  return [...set].filter((x) => /^\d{10,15}$/.test(x));
}

function validRemotePin(value: unknown) {
  const pin = String(value || '').trim();
  return /^\d{4,6}$/.test(pin) ? pin : '';
}

async function sha256(value: string) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return bytesToBase64(new Uint8Array(digest));
}

function remoteAdminPublic(row: any) {
  return {
    id: String(row.id), phone: String(row.phone_e164), label: String(row.label || ''),
    active: row.active !== false, lockedUntil: row.locked_until || null,
    createdAt: row.created_at || null, updatedAt: row.updated_at || null,
  };
}

function schedulePublic(row: any) {
  return {
    id: String(row.id), projectId: String(row.project_id), networks: Array.isArray(row.networks) ? row.networks : [],
    text: String(row.post_text || ''), mediaType: row.media_type, mediaUrl: row.media_url || undefined,
    mediaPath: row.media_path || undefined, mediaMimeType: row.media_mime_type || undefined, mediaName: row.media_name || undefined,
    scheduledFor: row.scheduled_for, status: row.status, networkStatus: row.network_status || {}, attemptCount: Number(row.attempt_count || 0),
    lastError: row.last_error || null, executedAt: row.executed_at || null, createdAt: row.created_at || null, updatedAt: row.updated_at,
  };
}

async function getProfile(user: any, defaultRole = 'member', officialPhone?: string) {
  const display_name = safeName(user).split('@')[0] || 'Integrante';
  const isMaster = isMasterAdmin(user.id, user.email);
  const targetRole = isMaster ? 'masteradmin' : (defaultRole === 'admin' ? 'admin' : 'member');
  const phone = validPhone(officialPhone);

  // Tenta upsert para criar/atualizar o perfil (não sobrescreve official_phone existente se não informado)
  const upsertRow: any = { user_id: user.id, display_name, role: targetRole };
  if (phone) upsertRow.official_phone_e164 = phone;
  const { data: upserted, error: upsertError } = await admin.from('vizzion_profiles')
    .upsert(upsertRow, { onConflict: 'user_id', ignoreDuplicates: !isMaster })
    .select('user_id,display_name,role,official_phone_e164').maybeSingle();

  if (!upsertError && upserted) {
    return { id: user.id, name: upserted.display_name, email: user.email || '', role: effectiveRole(user.id, upserted.role, user.email), officialPhone: upserted.official_phone_e164 || '' };
  }

  // Se o upsert falhou ou não retornou dados, tenta só o SELECT
  if (upsertError) console.warn('[getProfile] upsert error:', JSON.stringify(upsertError));

  const { data: existing, error: readError } = await admin.from('vizzion_profiles')
    .select('user_id,display_name,role,official_phone_e164').eq('user_id', user.id).maybeSingle();

  if (!readError && existing) {
    if (phone && existing.official_phone_e164 !== phone) {
      await admin.from('vizzion_profiles').update({ official_phone_e164: phone }).eq('user_id', user.id);
      existing.official_phone_e164 = phone;
    }
    return { id: user.id, name: existing.display_name || display_name, email: user.email || '', role: effectiveRole(user.id, existing.role, user.email), officialPhone: existing.official_phone_e164 || '' };
  }

  if (readError) console.warn('[getProfile] read error:', JSON.stringify(readError));

  // Fallback: para master admin, retorna perfil mínimo sem depender da tabela
  if (isMaster) {
    return { id: user.id, name: display_name, email: user.email || '', role: 'masteradmin', officialPhone: phone || '' };
  }

  // Para usuários comuns, lança o erro original do upsert
  throw upsertError || readError || new Error('profile_not_found');
}

const labels: Record<string, string> = {
  login: 'Entrou na Vizzion', 'team.created': 'Cadastrou um integrante', 'task.completed': 'Concluiu uma tarefa',
  'task.reopened': 'Reabriu uma tarefa', 'tasks.generated': 'Gerou tarefas do dia', 'task.created': 'Criou uma etapa/tarefa',
  'stage.updated': 'Atualizou uma etapa', 'project.created': 'Criou um projeto', 'project.deleted': 'Excluiu um projeto',
  'post.recorded': 'Registrou uma publicação',
};
const norm = (s: unknown) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
    return json({ error: 'Configure SUPABASE_URL, SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY nos secrets da função.' }, 500);
  }

  const url = new URL(req.url);
  // Permite usar a URL base da função e continuar os caminhos /auth/login, /team etc.
  const marker = '/vizzion-api';
  const markerIndex = url.pathname.indexOf(marker);
  const path = markerIndex >= 0 ? (url.pathname.slice(markerIndex + marker.length) || '/') : url.pathname;
  let body: any = {};
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    try { body = await req.json(); } catch { body = {}; }
  }

  if (req.method === 'POST' && path === '/auth/login') {
    const email = String(body?.email || '').trim();
    const password = String(body?.password || '');
    if (!email || !password) return json({ error: 'Informe e-mail e senha.' }, 400);
    const { data, error } = await publicAuth.auth.signInWithPassword({ email, password });
    if (error || !data?.session || !data?.user) return json({ error: 'E-mail ou senha incorretos, ou conta ainda não confirmada.' }, 401);
    try { return json({ session: data.session, profile: await getProfile(data.user) }); }
    catch (e) { console.error('profile on login', e); return json({ error: 'Login realizado, mas não foi possível preparar o perfil. Confira as tabelas do Supabase.' }, 500); }
  }

  if (req.method === 'POST' && path === '/auth/refresh') {
    const refresh_token = String(body?.refresh_token || '');
    if (!refresh_token) return json({ error: 'Token de renovação ausente.' }, 400);
    const { data, error } = await publicAuth.auth.refreshSession({ refresh_token });
    if (error || !data?.session || !data?.user) return json({ error: 'Sessão expirada. Entre novamente.' }, 401);
    try { return json({ session: data.session, profile: await getProfile(data.user) }); }
    catch (e) { console.error('profile on refresh', e); return json({ error: 'Não foi possível carregar o perfil.' }, 500); }
  }

  const authHeader = req.headers.get('authorization') || '';
  const tokenMatch = /^Bearer\s+(.+)$/i.exec(authHeader);
  if (!tokenMatch) return json({ error: 'Entre com sua conta Vizzion.' }, 401);
  const { data: authData, error: authError } = await admin.auth.getUser(tokenMatch[1]);
  if (authError || !authData?.user) return json({ error: 'Sessão inválida ou expirada. Entre novamente.' }, 401);
  const authUser = authData.user;
  let profile: any;
  try { profile = await getProfile(authUser); }
  catch (e) { console.error('auth profile', e); return json({ error: 'Não foi possível carregar o perfil do usuário.' }, 500); }

  if (req.method === 'GET' && path === '/auth/me') return json({ profile });

  if (isGlobalAiSettingsPath(path)) {
    if (profile.role !== 'masteradmin') return json({ error: 'Somente o MASTERADMIN pode configurar as chaves Gemini globais.' }, 403);
    if (req.method === 'GET') {
      const { data, error } = await admin.from('vizzion_ai_settings')
        .select('provider,key_hint,search_key_hint,general_model,search_model,updated_at')
        .eq('id', 'global').maybeSingle();
      if (error) return json({ error: 'Não foi possível consultar a configuração Gemini global.' }, 500);
      return json({ configured: !!data, provider: data?.provider || 'gemini', maskedKey: data?.key_hint || null, searchMaskedKey: data?.search_key_hint || null, generalModel: data?.general_model || 'gemini-3.5-flash', searchModel: data?.search_model || 'gemini-3.8', updatedAt: data?.updated_at || null });
    }
    if (req.method === 'PUT') {
      const commonKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';
      const generalKey = typeof body?.generalKey === 'string' && body.generalKey.trim() ? body.generalKey.trim() : commonKey;
      const searchKey = typeof body?.searchKey === 'string' && body.searchKey.trim() ? body.searchKey.trim() : (commonKey || generalKey);
      const generalModel = typeof body?.generalModel === 'string' && body.generalModel.trim() ? body.generalModel.trim().slice(0, 120) : 'gemini-3.5-flash';
      const searchModel = typeof body?.searchModel === 'string' && body.searchModel.trim() ? body.searchModel.trim().slice(0, 120) : 'gemini-3.8';
      if (generalKey.length < 20 || searchKey.length < 20 || /\s/.test(generalKey) || /\s/.test(searchKey)) return json({ error: 'Informe uma ou duas chaves Gemini válidas.' }, 400);
      const encrypted = await encryptCredentialValue(JSON.stringify({ generalKey, searchKey, generalModel, searchModel }));
      const now = new Date().toISOString();
      const { error } = await admin.from('vizzion_ai_settings').upsert({
        id: 'global', provider: 'gemini', ciphertext: encrypted.ciphertext, iv: encrypted.iv,
        key_hint: maskedKey(generalKey), search_key_hint: maskedKey(searchKey), key_version: 1,
        general_model: generalModel, search_model: searchModel, updated_by: authUser.id, updated_at: now,
        created_by: authUser.id, created_at: now,
      }, { onConflict: 'id' });
      if (error) return json({ error: 'Não foi possível salvar a configuração Gemini no Supabase.' }, 500);
      await recordAiCredentialActivity(authUser.id, profile.name, 'global.ai_settings.updated', 'global');
      return json({ ok: true, configured: true, maskedKey: maskedKey(generalKey), searchMaskedKey: maskedKey(searchKey), generalModel, searchModel });
    }
    if (req.method === 'DELETE') {
      await recordAiCredentialActivity(authUser.id, profile.name, 'global.ai_settings.removed', 'global');
      const { error } = await admin.from('vizzion_ai_settings').delete().eq('id', 'global');
      if (error) return json({ error: 'Não foi possível remover a configuração Gemini global.' }, 500);
      return json({ ok: true, configured: false });
    }
  }

  if (req.method === 'POST' && path === '/ai/generate') {
    const prompt = String(body?.prompt || body?.user || '').slice(0, 30000);
    if (!prompt) return json({ error: 'Conteúdo para geração ausente.' }, 400);
    try {
      const config = await getGlobalAiConfig();
      const result = await callGemini(config.generalKey, config.generalModel, {
        systemInstruction: { parts: [{ text: String(body?.systemInstruction || body?.system || 'Responda em português brasileiro com informações objetivas e verificáveis.') }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: Math.min(2000, Math.max(1, Number(body?.max || 1000))), temperature: 0.7 },
      });
      const text = (result?.candidates?.[0]?.content?.parts || []).map((part: any) => part?.text || '').join('').trim();
      if (!text) return json({ error: 'O Gemini não retornou conteúdo.' }, 502);
      return json({ text, provider: 'gemini-live' });
    } catch (error) {
      console.error('global ai generate', error);
      const message = error instanceof Error && error.message === 'ai_settings_missing'
        ? 'Configure a chave Gemini global em Configurações.'
        : error instanceof Error ? error.message.split(':').slice(1).join(':') || 'Não foi possível contactar o Gemini.' : 'Não foi possível contactar o Gemini.';
      return json({ error: message }, 502);
    }
  }

  if (req.method === 'POST' && path === '/ai/generate-image') {
    const prompt = String(body?.prompt || '').slice(0, 8000);
    if (!prompt) return json({ error: 'Descrição da imagem ausente.' }, 400);
    const inputImages = Array.isArray(body?.images) ? body.images.slice(0, 5)
      .filter((item: any) => item?.data && item?.mimeType)
      .map((item: any) => ({ inlineData: { mimeType: String(item.mimeType).slice(0, 120), data: String(item.data) } }))
      : [];
    try {
      const config = await getGlobalAiConfig();
      // Descobre os modelos de imagem realmente disponíveis para a chave configurada.
      const listResponse = await fetch('https://generativelanguage.googleapis.com/v1beta/models', { headers: { 'x-goog-api-key': config.generalKey } });
      const listPayload = await listResponse.json().catch(() => ({}));
      const candidates = (Array.isArray(listPayload?.models) ? listPayload.models : [])
        .map((model: any) => String(model?.name || '').replace(/^models\//, ''))
        .filter((name: string) => name.includes('image') || name.includes('imagen') || name.includes('nano-banana'));
      if (!candidates.length) return json({ error: `Nenhum modelo de imagem disponível para esta chave Gemini. Modelos com imagem: ${candidates.join(', ') || 'nenhum'}. Configure uma chave com acesso à geração de imagem.` }, 502);
      const ordered = ['gemini-2.5-flash-image', 'gemini-2.0-flash-preview-image-generation', ...candidates].filter((name, index, all) => all.indexOf(name) === index);
      let result: any = null;
      let usedModel = '';
      let lastError = '';
      for (const model of ordered) {
        try {
          result = await callGemini(config.generalKey, model, {
            contents: [{ role: 'user', parts: [...inputImages, { text: prompt }] }],
            generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
          });
          usedModel = model;
          break;
        } catch (error: any) {
          lastError = String(error?.message || error);
        }
      }
      if (!result) return json({ error: `Nenhum modelo de imagem respondeu. Último erro: ${lastError}` }, 502);
      const parts = result?.candidates?.[0]?.content?.parts || [];
      const imagePart = parts.find((part: any) => part?.inlineData?.data);
      const text = parts.map((part: any) => part?.text || '').join('').trim();
      if (!imagePart) return json({ error: text || `O modelo ${usedModel} não retornou uma imagem.` }, 502);
      return json({ ok: true, model: usedModel, imageBase64: imagePart.inlineData.data, mimeType: imagePart.inlineData.mimeType || 'image/png', text });
    } catch (error) {
      console.error('global ai generate-image', error);
      return json({ error: error instanceof Error ? error.message.split(':').slice(1).join(':') || 'Não foi possível gerar a imagem.' : 'Não foi possível gerar a imagem.' }, 502);
    }
  }

  if (req.method === 'POST' && path === '/ai/check-product') {
    const title = String(body?.title || '').slice(0, 500);
    if (!title) return json({ error: 'Título do produto é obrigatório.' }, 400);
    const currentPrice = Number(body?.price) || 0;
    try {
      const config = await getGlobalAiConfig();
      const prompt = `Pesquise no Google em tempo real este produto no Brasil: "${title}". Loja: "${String(body?.store || '')}". Preço cadastrado: R$ ${currentPrice.toFixed(2)}. Informe disponibilidade, preço mais recente e recomendação objetiva em português. Não invente dados.`;
      const result = await callGemini(config.searchKey, config.searchModel, { contents: [{ role: 'user', parts: [{ text: prompt }] }], tools: [{ googleSearch: {} }], generationConfig: { temperature: 0.2 } });
      const text = (result?.candidates?.[0]?.content?.parts || []).map((part: any) => part?.text || '').join('').trim();
      const priceMatch = text.match(/R\$\s*([\d.,]+)/i);
      let detectedPrice = currentPrice;
      if (priceMatch) { const parsed = Number(priceMatch[1].replace(/\./g, '').replace(',', '.')); if (parsed > 0 && parsed < Math.max(currentPrice * 5, 100000)) detectedPrice = parsed; }
      const chunks = result?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const sources = chunks.map((chunk: any) => chunk?.web).filter((item: any) => item?.uri).map((item: any) => ({ uri: item.uri, title: item.title || item.uri }));
      const lower = text.toLowerCase();
      return json({ status: 'success', available: !lower.includes('esgotado') && !lower.includes('indisponível'), currentCatalogPrice: currentPrice, detectedPrice, analysis: text, sources, provider: 'google-search-grounding' });
    } catch (error) {
      console.error('global ai product check', error);
      return json({ error: error instanceof Error ? error.message.split(':').slice(1).join(':') || 'Não foi possível consultar o Google Search.' : 'Não foi possível consultar o Google Search.' }, 502);
    }
  }

  if (req.method === 'POST' && path === '/ai/brain') {
    try {
      const config = await getGlobalAiConfig();
      const isRemoteAdmin = body?.context?.source === 'whatsapp_admin';
      const requestTime = String(body?.context?.requestedAt || '');
      const history = Array.isArray(body?.history) ? body.history.slice(-30) : [];
      const toolResults = Array.isArray(body?.toolResults) ? body.toolResults : [];
      const contents = toolResults.length
        ? [...history, { role: 'user', parts: [
          ...toolResults.map((item: any) => ({ functionResponse: { name: String(item?.name || ''), response: item?.response || {} } })),
        ] }]
        : [...history, { role: 'user', parts: brainParts(body?.files, String(body?.message || '')) }];
      const result = await callGemini(config.generalKey, config.generalModel, {
        systemInstruction: { parts: [{ text: `Você é o Vizzion Brain, operador central. Entenda ordens em português e use ferramentas quando necessário. Relate somente o resultado recebido da ferramenta; não especule causas internas nem afirme que verificou configurações sem ferramenta que faça isso. Não prometa que consegue publicar uma foto enviada no futuro: explique que só pode solicitar o agendamento quando uma foto/vídeo estiver realmente anexado à mensagem atual. URL de produto, link da Shopee ou imagem de prévia do link não é anexo e não fornece o arquivo de mídia; não afirme que consegue baixar ou extrair a foto do link. Para importar planilhas, use import_catalog somente após pedido explícito; a interface apresenta a prévia e exige confirmação, sem remover itens existentes. Para publicar, use schedule_post somente se uma foto ou vídeo estiver anexado à mensagem atual; a criação da fila exige confirmação explícita. Se o usuário indicar um projeto, passe seu nome em projectName; nunca invente um projeto nem alegue autorização. Sem horário pedido, omita scheduledFor: a aplicação agenda para trinta minutos após a mensagem. Se houver horário explícito, use scheduledFor em ISO 8601 calculado a partir desta referência local da mensagem: ${requestTime || 'não informada'}. A fila executa uma publicação por vez e respeita a ordem de horário, inclusive quando houver atraso. No WhatsApp Admin, a confirmação é enviada com CONFIRMAR ou CANCELAR em até 10 minutos. ${isRemoteAdmin ? 'Esta solicitação veio do WhatsApp Admin conectado e os anexos disponibilizados foram lidos após a validação do telefone. Sua resposta será encaminhada ao admin; não use ferramenta de envio direto nesta conversa.' : ''}` }] },
        contents,
        tools: [{ functionDeclarations: isRemoteAdmin
          ? brainDeclarations.filter((declaration) =>
            declaration.name !== 'send_customer_message')
          : brainDeclarations }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 1200 },
      });
      const parts = result?.candidates?.[0]?.content?.parts || [];
      const toolCalls = parts.filter((part: any) => part?.functionCall).map((part: any) => ({ name: part.functionCall.name, args: part.functionCall.args || {} }));
      const text = parts.map((part: any) => part?.text || '').join('').trim();
      return json({ text, toolCalls, history: [...contents, { role: 'model', parts }] });
    } catch (error) {
      console.error('global ai brain', error);
      return json({ error: error instanceof Error ? error.message.split(':').slice(1).join(':') || 'Não foi possível processar o Vizzion Brain.' : 'Não foi possível processar o Vizzion Brain.' }, 502);
    }
  }

  const shopeeCredentialProjectId = projectIdFromShopeeCredentialPath(path);
  if (shopeeCredentialProjectId) {
    if (profile.role !== 'masteradmin') return json({ error: 'Somente o MASTERADMIN pode configurar credenciais Shopee.' }, 403);
    let project;
    try { project = await getAuthorizedProject(shopeeCredentialProjectId, authUser.id, profile.role); }
    catch { return json({ error: 'Não foi possível validar o projeto.' }, 500); }
    if (!project) return json({ error: 'Projeto não encontrado ou acesso não autorizado.' }, 403);

    if (req.method === 'GET') {
      const { data, error } = await admin.from(SHOPEE_CREDENTIAL_TABLE)
        .select('app_id_hint,app_secret_hint,affiliate_id_hint')
        .eq('project_id', shopeeCredentialProjectId)
        .maybeSingle();
      if (error) return json({ error: 'Não foi possível consultar as credenciais Shopee do projeto.' }, 500);
      return json({
        configured: !!data,
        appIdHint: data?.app_id_hint || null,
        appSecretHint: data?.app_secret_hint || null,
        affiliateIdHint: data?.affiliate_id_hint || null,
      });
    }

    if (req.method === 'PUT') {
      const appId = typeof body?.appId === 'string' ? body.appId.trim() : '';
      const appSecret = typeof body?.appSecret === 'string' ? body.appSecret.trim() : '';
      const affiliateId = typeof body?.affiliateId === 'string' ? body.affiliateId.trim() : '';
      if (!appId || appId.length > 100 || /\s/.test(appId)) return json({ error: 'App ID Shopee inválido.' }, 400);
      if (!appSecret || appSecret.length > 512 || /\s/.test(appSecret)) return json({ error: 'App Secret Shopee inválido.' }, 400);
      if (!/^\d{1,20}$/.test(affiliateId)) return json({ error: 'Affiliate ID Shopee inválido.' }, 400);

      const { data: existing, error: existingError } = await admin.from(SHOPEE_CREDENTIAL_TABLE)
        .select('project_id')
        .eq('project_id', shopeeCredentialProjectId)
        .maybeSingle();
      if (existingError) return json({ error: 'Não foi possível consultar as credenciais Shopee do projeto.' }, 500);

      let encrypted;
      try { encrypted = await encryptCredentialValue(JSON.stringify({ appId, appSecret, affiliateId })); }
      catch { return json({ error: 'Não foi possível criptografar as credenciais. Verifique a chave mestra de criptografia do backend.' }, 503); }
      const now = new Date().toISOString();
      const { error } = await admin.from(SHOPEE_CREDENTIAL_TABLE).upsert({
        project_id: shopeeCredentialProjectId,
        ciphertext: encrypted.ciphertext,
        iv: encrypted.iv,
        app_id_hint: maskedKey(appId),
        app_secret_hint: maskedKey(appSecret),
        affiliate_id_hint: maskedKey(affiliateId),
        key_version: 1,
        updated_by: authUser.id,
        updated_at: now,
        ...(existing ? {} : { created_by: authUser.id, created_at: now }),
      }, { onConflict: 'project_id' });
      if (error) return json({ error: 'Não foi possível salvar as credenciais Shopee criptografadas.' }, 500);

      try {
        await recordAdminActivity(authUser.id, profile.name, existing ? 'project.shopee_credentials.replaced' : 'project.shopee_credentials.created', 'project_shopee_credentials', shopeeCredentialProjectId);
      } catch {
        return json({ error: 'As credenciais foram salvas, mas não foi possível registrar a auditoria.', committed: true }, 500);
      }
      return json({ ok: true, configured: true, appIdHint: maskedKey(appId), appSecretHint: maskedKey(appSecret), affiliateIdHint: maskedKey(affiliateId) });
    }

    if (req.method === 'DELETE') {
      const { error } = await admin.from(SHOPEE_CREDENTIAL_TABLE).delete().eq('project_id', shopeeCredentialProjectId);
      if (error) return json({ error: 'Não foi possível remover as credenciais Shopee do projeto.' }, 500);
      try {
        await recordAdminActivity(authUser.id, profile.name, 'project.shopee_credentials.removed', 'project_shopee_credentials', shopeeCredentialProjectId);
      } catch {
        return json({ error: 'As credenciais foram removidas, mas não foi possível registrar a auditoria.', committed: true }, 500);
      }
      return json({ ok: true, configured: false });
    }
    return json({ error: 'Método não permitido para as credenciais Shopee.' }, 405);
  }

  if (req.method === 'POST' && path === '/garimpo/shopee') {
    if (profile.role !== 'masteradmin') return json({ error: 'Somente o MASTERADMIN pode executar o garimpo da Shopee.' }, 403);
    const projectId = String(body?.projectId || '').trim();
    const inputProducts = Array.isArray(body?.products) ? body.products : [];
    const feedLookup = body?.mode === 'feed_lookup';
    if (!projectId) return json({ error: 'Selecione um projeto antes de enriquecer os produtos.' }, 400);
    if (!inputProducts.length || inputProducts.length > (feedLookup ? 2000 : 10)) {
      return json({ error: feedLookup
        ? 'Envie entre 1 e 2.000 links para cruzar com o feed.'
        : 'Envie entre 1 e 10 links de produtos por lote.' }, 400);
    }

    let appId = '';
    let secret = '';
    try {
      const credentials = await getStoredShopeeCredentials(projectId);
      appId = credentials.appId;
      secret = credentials.appSecret;
    } catch (error) {
      if (error instanceof Error && error.message === 'shopee_credentials_missing') {
        return json({ error: 'Configure App ID, App Secret e Affiliate ID da Shopee em Configurações para este projeto.' }, 404);
      }
      if (error instanceof Error && error.message === 'shopee_credentials_read_failed') {
        return json({ error: 'Não foi possível consultar as credenciais Shopee do projeto.' }, 500);
      }
      return json({ error: 'Não foi possível descriptografar as credenciais Shopee do projeto.' }, 500);
    }

    const categoryNames = await getShopeeCategoryNames();
    const productOfferFields = 'nodes { itemId shopId productName price priceMin priceMax priceDiscountRate imageUrl productCatIds productLink offerLink shopName sales ratingStar commissionRate appExistRate appNewRate webExistRate webNewRate periodStartTime periodEndTime shopType sellerCommissionRate shopeeCommissionRate commission } pageInfo { page limit hasNextPage scrollId }';
    const productOfferQuery = (itemId: number, shopId: number) => `query ProductOfferV2($page: Int!, $limit: Int!) {
      productOfferV2(itemId: ${itemId}, shopId: ${shopId}, page: $page, limit: $limit) {
        ${productOfferFields}
      }
    }`;
    const productOfferFeedQuery = `query ProductOfferV2Feed($page: Int!, $limit: Int!) {
      productOfferV2(listType: 0, page: $page, limit: $limit) {
        ${productOfferFields}
      }
    }`;
    const buildEnrichedProduct = (input: any, offer: any, productUrl: string, shopId: number, itemId: number) => {
      const title = String(offer.productName || '').trim();
      const price = Number(offer.price);
      const guaranteedFields: Array<[string, unknown]> = [
        ['itemId', offer.itemId],
        ['shopId', offer.shopId],
        ['productName', offer.productName],
        ['price', offer.price],
        ['priceMin', offer.priceMin],
        ['priceMax', offer.priceMax],
        ['priceDiscountRate', offer.priceDiscountRate],
        ['imageUrl', offer.imageUrl],
        ['productLink', offer.productLink],
        ['offerLink', offer.offerLink],
        ['shopName', offer.shopName],
        ['sales', offer.sales],
        ['ratingStar', offer.ratingStar],
        ['commissionRate', offer.commissionRate],
        ['appExistRate', offer.appExistRate],
        ['appNewRate', offer.appNewRate],
        ['webExistRate', offer.webExistRate],
        ['webNewRate', offer.webNewRate],
        ['periodStartTime', offer.periodStartTime],
        ['periodEndTime', offer.periodEndTime],
        ['sellerCommissionRate', offer.sellerCommissionRate],
        ['shopeeCommissionRate', offer.shopeeCommissionRate],
        ['commission', offer.commission],
      ];
      const missingFields = guaranteedFields
        .filter(([, value]) => value === undefined || value === null || (typeof value === 'string' && !value.trim()))
        .map(([field]) => field);
      if (missingFields.length) {
        throw new Error(`A Shopee retornou vazios campos garantidos pela API: ${missingFields.join(', ')}.`);
      }
      if (!title || !Number.isFinite(price) || price < 0) {
        throw new Error('A Shopee retornou um preço principal inválido para o produto.');
      }
      const sales = Number(offer.sales);
      const rating = Number(offer.ratingStar);
      const couponNames = Array.isArray(input?.couponNames)
        ? [...new Set(input.couponNames.map((name: unknown) => String(name || '').trim()).filter(Boolean))]
        : [];
      const suppliedOfferLink = String(input?.offerLink || '').trim();
      if (suppliedOfferLink) {
        try {
          const offerUrl = new URL(suppliedOfferLink);
          if (offerUrl.protocol !== 'https:' || (offerUrl.hostname !== 'shopee.com.br' && !offerUrl.hostname.endsWith('.shopee.com.br'))) throw new Error('invalid');
        } catch { throw new Error('O Offer Link precisa ser uma URL HTTPS válida da Shopee.'); }
      }
      return {
        id: `${shopId}:${itemId}`,
        title: title.slice(0, 200),
        price,
        url: suppliedOfferLink,
        productUrl,
        image: String(offer.imageUrl || '').slice(0, 2000),
        category: resolveShopeeCategory(offer.productCatIds, categoryNames),
        shopeeCategoryIds: Array.isArray(offer.productCatIds)
          ? offer.productCatIds.map((id: unknown) => String(id))
          : [],
        store: 'Shopee',
        sales: Number.isFinite(sales) ? sales : 0,
        rating: Number.isFinite(rating) ? rating : 0,
        shopeeOffer: {
          itemId: offer.itemId,
          shopId: offer.shopId,
          productName: offer.productName,
          price: offer.price,
          priceMin: offer.priceMin,
          priceMax: offer.priceMax,
          priceDiscountRate: offer.priceDiscountRate,
          imageUrl: offer.imageUrl,
          productCatIds: offer.productCatIds,
          productLink: offer.productLink,
          offerLink: suppliedOfferLink || offer.offerLink,
          shopName: offer.shopName,
          sales: offer.sales,
          ratingStar: offer.ratingStar,
          commissionRate: offer.commissionRate,
          appExistRate: offer.appExistRate,
          appNewRate: offer.appNewRate,
          webExistRate: offer.webExistRate,
          webNewRate: offer.webNewRate,
          periodStartTime: offer.periodStartTime,
          periodEndTime: offer.periodEndTime,
          shopType: offer.shopType,
          sellerCommissionRate: offer.sellerCommissionRate,
          shopeeCommissionRate: offer.shopeeCommissionRate,
          commission: offer.commission,
        },
        inStock: true,
        projectId,
        couponNames,
        affiliateLinkMode: suppliedOfferLink ? 'provided' : 'generated',
      };
    };

    const shortenAffiliateLinks = async (productsToShorten: any[]) => {
      const shortenedProducts: any[] = [];
      const errors: Array<{ url: string; message: string; code?: string }> = [];
      const batchSize = 50;
      let stopReason = '';

      for (let offset = 0; offset < productsToShorten.length; offset += batchSize) {
        const batch = productsToShorten.slice(offset, offset + batchSize);
        shortenedProducts.push(...batch.filter((product) => product.affiliateLinkMode === 'provided'));
        const generatedBatch = batch.filter((product) => product.affiliateLinkMode !== 'provided');
        if (!generatedBatch.length) continue;
        if (stopReason) {
          errors.push(...generatedBatch.map((product) => ({
            url: String(product.productUrl || ''), message: stopReason, code: 'short_link_interrupted',
          })));
          continue;
        }

        const linksInput = generatedBatch
          .map((product) => '{ originUrl: ' + JSON.stringify(String(product.productUrl || '')) + ' subIds: ["vizzion"] }')
          .join(', ');
        const query = [
          'mutation GenerateBatchShortLink {',
          '  generateBatchShortLink(input: { links: [' + linksInput + '] }) {',
          '    total successCount',
          '    links { originUrl shortLink success errorMessage }',
          '  }',
          '}',
        ].join('\n');

        try {
          const result = await shopeeGraphqlRequest<any>(appId, secret, 'GenerateBatchShortLink', query, {});
          const response = result?.generateBatchShortLink;
          if (!Array.isArray(response?.links) || response.links.length !== generatedBatch.length ||
            Number(response.total) !== generatedBatch.length) {
            throw new ShopeeApiError('Shopee returned an incomplete short-link response.', 'invalid_short_link_response', 502);
          }

          const responseByOrigin = new Map<string, any>();
          for (const link of response.links) {
            const originUrl = String(link?.originUrl || '');
            if (originUrl && !responseByOrigin.has(originUrl)) responseByOrigin.set(originUrl, link);
          }
          for (const product of generatedBatch) {
            const originUrl = String(product.productUrl || '');
            const linkResult = responseByOrigin.get(originUrl);
            const shortLink = String(linkResult?.shortLink || '').trim();
            if (linkResult?.success !== true || !shortLink) {
              errors.push({ url: originUrl, message: String(linkResult?.errorMessage || 'Shopee did not generate the short affiliate link.'), code: 'short_link_failed' });
              continue;
            }
            let parsedShortLink: URL;
            try { parsedShortLink = new URL(shortLink); }
            catch {
              errors.push({ url: originUrl, message: 'Shopee returned an invalid short link.', code: 'invalid_short_link' });
              continue;
            }
            if (parsedShortLink.protocol !== 'https:' || parsedShortLink.hostname !== 's.shopee.com.br' || parsedShortLink.pathname.length < 2) {
              errors.push({ url: originUrl, message: 'Shopee returned a short link outside the expected format.', code: 'invalid_short_link' });
              continue;
            }
            shortenedProducts.push({ ...product, url: parsedShortLink.toString() });
          }
        } catch (error) {
          const code = error instanceof ShopeeApiError ? error.code : 'short_link_request_failed';
          const message = error instanceof Error ? error.message : 'Short-link generation failed.';
          stopReason = 'Shopee short-link API failed (' + code + '): ' + message;
          errors.push(...generatedBatch.map((product) => ({ url: String(product.productUrl || ''), message: stopReason, code })));
        }
      }

      return { products: shortenedProducts, errors };
    };

    if (feedLookup) {
      const targets = new Map<string, { input: any; url: string; itemId: number; shopId: number }>();
      const errors: Array<{ url: string; message: string; code?: string }> = [];
      for (const input of inputProducts) {
        const url = String(input?.url || '').trim().slice(0, 1000);
        try {
          const { itemId, shopId } = getShopeeProductIds(url);
          targets.set(`${shopId}:${itemId}`, { input, url, itemId, shopId });
        } catch (error) {
          errors.push({
            url,
            message: error instanceof Error ? error.message : 'Não foi possível identificar o produto neste link.',
          });
        }
      }

      const offersById = new Map<string, any>();
      let page = 1;
      let hasNextPage = targets.size > 0;
      try {
        while (hasNextPage && offersById.size < targets.size && page <= 1000) {
          const feedData = await shopeeGraphqlRequest<any>(
            appId,
            secret,
            'ProductOfferV2Feed',
            productOfferFeedQuery,
            { page, limit: 50 },
          );
          const feed = feedData?.productOfferV2;
          if (!Array.isArray(feed?.nodes) || !feed?.pageInfo ||
            typeof feed.pageInfo.hasNextPage !== 'boolean') {
            throw new ShopeeApiError('A resposta do feed de produtos está incompleta.', 'invalid_response', 502);
          }
          for (const offer of feed.nodes) {
            const key = `${String(offer?.shopId || '')}:${String(offer?.itemId || '')}`;
            if (targets.has(key) && !offersById.has(key)) offersById.set(key, offer);
          }
          hasNextPage = feed.pageInfo.hasNextPage;
          page += 1;
        }
        if (hasNextPage && offersById.size < targets.size) {
          throw new ShopeeApiError('O feed excedeu o limite de páginas consultadas; não é seguro classificar os demais itens como ausentes.', 'feed_page_limit', 502);
        }
      } catch (error) {
        const code = error instanceof ShopeeApiError ? error.code : 'feed_lookup_failed';
          const message = error instanceof Error ? error.message : "Short-link generation failed.";
        console.error('garimpo shopee feed lookup', code, message);
        return json({ error: `Falha ao consultar o feed de produtos da Shopee (${code}): ${message}`, code }, 502);
      }

      const products: any[] = [];
      const unmatched: Array<{ url: string; couponNames: string[]; offerLink?: string }> = [];
      for (const [key, target] of targets) {
        const offer = offersById.get(key);
        if (!offer) {
          const couponNames = Array.isArray(target.input?.couponNames)
            ? [...new Set<string>(target.input.couponNames.map((name: unknown) => String(name || '').trim()).filter(Boolean))]
            : [];
          const offerLink = String(target.input?.offerLink || '').trim();
          unmatched.push({ url: target.url, couponNames, ...(offerLink ? { offerLink } : {}) });
          continue;
        }
        try {
          products.push(buildEnrichedProduct(target.input, offer, target.url, target.shopId, target.itemId));
        } catch (error) {
          errors.push({
            url: target.url,
            message: error instanceof Error ? error.message : 'A Shopee retornou dados incompletos para o produto.',
          });
        }
      }

      const shortLinkResult = await shortenAffiliateLinks(products);
      errors.push(...shortLinkResult.errors);

      try {
        await recordAdminActivity(authUser.id, profile.name, 'garimpo.shopee.feed_matched', 'garimpo', projectId, {
          requested: inputProducts.length,
          matched: shortLinkResult.products.length,
          unmatched: unmatched.length,
          failed: errors.length,
        });
      } catch (error) {
        console.error('garimpo shopee feed audit', error instanceof Error ? error.message : 'audit_failed');
        return json({ error: 'O cruzamento foi concluído, mas não foi possível registrar a auditoria.' }, 500);
      }
      return json({ products: shortLinkResult.products, unmatched, errors });
    }

    const products: any[] = [];
    const errors: Array<{ url: string; message: string; code?: string }> = [];
    let stopReason = '';

    for (const input of inputProducts) {
      const productUrl = String(input?.url || '').trim().slice(0, 1000);
      if (stopReason) {
        errors.push({ url: productUrl, message: stopReason });
        continue;
      }
      try {
        const { itemId, shopId } = getShopeeProductIds(productUrl);
        const offerData = await shopeeGraphqlRequest<any>(
          appId,
          secret,
          'ProductOfferV2',
          productOfferQuery(itemId, shopId),
          { page: 1, limit: 1 },
        );
        const offer = offerData?.productOfferV2?.nodes?.[0];
        if (!offer) throw new Error('O produto não foi encontrado na lista de ofertas da Shopee.');
        if (Number(offer.itemId) !== itemId || Number(offer.shopId) !== shopId) {
          throw new Error('A Shopee retornou um produto diferente do link informado.');
        }

        products.push(buildEnrichedProduct(input, offer, productUrl, shopId, itemId));
      } catch (error) {
        const code = error instanceof ShopeeApiError ? error.code : undefined;
        const message = error instanceof Error ? error.message : 'Falha ao consultar este produto na Shopee.';
        errors.push({ url: productUrl, message, ...(code ? { code } : {}) });
        if (code === '10000' || code === '10010' || code === '10020' || code === '10030' || code === '429' ||
          (error instanceof ShopeeApiError && error.status >= 400)) {
          stopReason = `Processamento interrompido pela Shopee (${code}): ${message}`;
        }
      }
    }
    const shortLinkResult = await shortenAffiliateLinks(products);
    errors.push(...shortLinkResult.errors);

    try {
      await recordAdminActivity(authUser.id, profile.name, 'garimpo.shopee.enriched', 'garimpo', projectId, {
        requested: inputProducts.length,
        enriched: shortLinkResult.products.length,
        failed: errors.length,
      });
    } catch (error) {
      console.error('garimpo shopee audit', error instanceof Error ? error.message : 'audit_failed');
      return json({ error: 'A consulta foi concluída, mas não foi possível registrar a auditoria.' }, 500);
    }
    return json({ products: shortLinkResult.products, errors });
  }

  if (req.method === 'POST' && path === '/catalog/source-import') {
    if (profile.role !== 'masteradmin') return json({ error: 'Somente o MASTERADMIN pode atualizar as origens do catálogo.' }, 403);
    const projectId = String(body?.projectId || '').trim();
    const importId = String(body?.importId || '').trim();
    const action = String(body?.action || '');
    if (!projectId || !importId || !/^[a-zA-Z0-9-]{8,80}$/.test(importId)) {
      return json({ error: 'Informe um projeto e um identificador de importação válido.' }, 400);
    }
    const { data: sourceState, error: sourceStateError } = await admin.from('vizzion_state').select('state').eq('id', 'main').maybeSingle();
    if (sourceStateError) return json({ error: 'Não foi possível validar o projeto da importação.' }, 500);
    const sourceAllowed = projectIdsForUser(sourceState?.state, authUser.id, profile.role);
    if (profile.role !== 'masteradmin' && !sourceAllowed.has(projectId)) return json({ error: 'Projeto não encontrado ou acesso não autorizado.' }, 403);

    if (action === 'start') {
      const source = String(body?.source || '');
      const expectedProducts = Number(body?.expectedProducts);
      if (!['coupon_scrape', 'store_scrape', 'store_upload'].includes(source) || !Number.isInteger(expectedProducts) || expectedProducts < 0 || expectedProducts > 50000) {
        return json({ error: 'Origem ou quantidade de produtos inválida.' }, 400);
      }
      const { error } = await admin.rpc('vizzion_catalog_source_import_start', {
        p_project_id: projectId, p_import_id: importId, p_source: source, p_expected_products: expectedProducts,
      });
      if (error) return json({ error: 'Não foi possível iniciar a importação por origem. Confira se a migração do catálogo foi aplicada.' }, 500);
      return json({ ok: true, importId });
    }

    if (action === 'stage') {
      const products = Array.isArray(body?.products) ? body.products : [];
      const coupons = Array.isArray(body?.coupons) ? body.coupons : [];
      if ((!products.length && !coupons.length) || products.length > 500 || coupons.length > 200) return json({ error: 'Envie até 500 produtos e 200 cupons por lote.' }, 400);
      const { data: importBatch, error: importBatchError } = await admin.from('vizzion_catalog_source_imports')
        .select('source').eq('project_id', projectId).eq('import_id', importId).maybeSingle();
      if (importBatchError || !importBatch) return json({ error: 'A importação não foi iniciada ou expirou.' }, 404);
      if (importBatch.source === 'coupon_scrape' && coupons.some((coupon: any) => {
        const name = String(coupon?.name || '').trim();
        const detailUrl = String(coupon?.detailUrl || '').trim();
        if (!name || name.length > 160) return true;
        if (!detailUrl) return false;
        try {
          const url = new URL(detailUrl);
          return url.protocol !== 'https:' || (url.hostname !== 'shopee.com.br' && !url.hostname.endsWith('.shopee.com.br'));
        } catch { return true; }
      })) return json({ error: 'Um cupom contém nome ou link inválido.' }, 400);
      const hashId = async (value: string) => {
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
        return [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
      };
      const couponIdsByName = new Map<string, string>();
      const stagedCoupons = importBatch.source === 'coupon_scrape' ? await Promise.all(coupons.map(async (coupon: any) => {
        const name = String(coupon?.name || '').trim().slice(0, 160);
        const detailUrl = String(coupon?.detailUrl || '').trim().slice(0, 1000);
        const source = detailUrl || normalizeShopeeCouponName(name);
        const id = `${projectId}:shopee:${await hashId(`${projectId}\n${source}`)}`;
        couponIdsByName.set(normalizeShopeeCouponName(name), id);
        return {
        id,
        coupon_data: {
          name, value: coupon?.value, status: coupon?.status, detail_url: detailUrl,
          duration: coupon?.duration, minimum_purchase: coupon?.minimumPurchase, collected_at: coupon?.collectedAtIso,
        },
      };
      })) : [];
      const stagedProducts = products.map((product: any) => {
        const couponNames = Array.isArray(product?.couponNames) ? product.couponNames : [];
        const couponIds = importBatch.source === 'coupon_scrape'
          ? [...new Set(couponNames.map((name: unknown) => couponIdsByName.get(normalizeShopeeCouponName(String(name || '')))).filter(Boolean))]
          : (Array.isArray(product?.couponIds) ? product.couponIds : []);
        return { id: String(product?.id || ''), product_data: { ...product, couponIds } };
      });
      if (stagedProducts.some((product: any) => !product.id || String(product.product_data?.projectId || '') !== projectId ||
        (importBatch.source === 'coupon_scrape' && Array.isArray(product.product_data?.couponNames) &&
          product.product_data.couponNames.some((name: string) => !couponIdsByName.has(normalizeShopeeCouponName(name)))))) {
        return json({ error: 'Todos os produtos do lote precisam ter ID e pertencer ao projeto selecionado.' }, 400);
      }
      const { error } = await admin.rpc('vizzion_catalog_source_import_stage', {
        p_project_id: projectId, p_import_id: importId, p_products: stagedProducts, p_coupons: stagedCoupons,
      });
      if (error) return json({ error: 'Não foi possível preparar o lote da importação por origem.' }, 500);
      return json({ ok: true, staged: products.length, coupons: coupons.length });
    }

    if (action === 'finalize') {
      const { data: finalized, error: finalizeError } = await admin.rpc('vizzion_catalog_source_import_finalize', {
        p_project_id: projectId, p_import_id: importId,
      });
      if (finalizeError) return json({ error: 'A importação não foi finalizada; os produtos existentes foram preservados.' }, 409);
      const changedIds = [...new Set([
        ...(Array.isArray(finalized?.updatedProductIds) ? finalized.updatedProductIds : []),
        ...(Array.isArray(finalized?.deletedProductIds) ? finalized.deletedProductIds : []),
      ].map((id: unknown) => `${projectId}:${String(id)}`))];
      const currentProducts: any[] = [];
      for (let offset = 0; offset < changedIds.length; offset += 50) {
        const { data, error } = await admin.from('vizzion_products').select('product_data').in('id', changedIds.slice(offset, offset + 50));
        if (error) return json({ error: 'Importação confirmada, mas não foi possível sincronizar o estado compartilhado.', committed: true }, 500);
        currentProducts.push(...(data || []).map((row: any) => row.product_data));
      }
      const changedSet = new Set(changedIds);
      const { data: currentStateRow, error: currentStateError } = await admin.from('vizzion_state').select('state').eq('id', 'main').maybeSingle();
      if (currentStateError || !currentStateRow?.state) return json({ error: 'Importação confirmada, mas o estado compartilhado não pôde ser lido.', committed: true }, 500);
      const stateProducts = Array.isArray(currentStateRow.state.products) ? currentStateRow.state.products : [];
      const syncedProducts = [
        ...stateProducts.filter((product: any) => String(product?.projectId || '') !== projectId ||
          !changedSet.has(`${projectId}:${String(product?.id || '')}`)),
        ...currentProducts,
      ];
      const { error: syncError } = await admin.from('vizzion_state').update({
        state: { ...currentStateRow.state, products: syncedProducts, updatedAt: Date.now() }, updated_at: new Date().toISOString(),
      }).eq('id', 'main');
      if (syncError) return json({ error: 'Importação confirmada, mas a sincronização do estado compartilhado falhou.', committed: true }, 500);
      await recordAdminActivity(authUser.id, profile.name, 'catalog.source_imported', 'catalog', projectId, {
        source: finalized?.source, updatedProducts: currentProducts.length,
        removedUnavailableProducts: Array.isArray(finalized?.deletedProductIds) ? finalized.deletedProductIds.length : 0,
      });
      return json({ ok: true, source: finalized?.source, products: currentProducts, deletedProductIds: finalized?.deletedProductIds || [] });
    }
    return json({ error: 'Ação de importação inválida.' }, 400);
  }

  if (req.method === 'POST' && path === '/garimpo/shopee/import') {
    if (profile.role !== 'masteradmin') return json({ error: 'Somente o MASTERADMIN pode importar o garimpo da Shopee.' }, 403);
    const projectId = String(body?.projectId || '').trim();
    const inputCoupons = Array.isArray(body?.coupons) ? body.coupons : [];
    const inputProducts = Array.isArray(body?.products) ? body.products : [];
    if (!projectId) return json({ error: 'Selecione um projeto antes de importar.' }, 400);
    if (!inputProducts.length || inputProducts.length > 500) return json({ error: 'Envie de 1 a 500 produtos por importação.' }, 400);
    if (inputCoupons.length > 200) return json({ error: 'O lote excede 200 cupons.' }, 400);

    const { data: stateForImport, error: stateReadError } = await admin.from('vizzion_state').select('state').eq('id', 'main').maybeSingle();
    if (stateReadError) return json({ error: 'Não foi possível validar o projeto da importação.' }, 500);
    const allowedProjects = projectIdsForUser(stateForImport?.state, authUser.id, profile.role);
    if (profile.role !== 'masteradmin' && !allowedProjects.has(projectId)) {
      return json({ error: 'Projeto não encontrado ou acesso não autorizado.' }, 403);
    }

    try {
      const categoryNames = await getShopeeCategoryNames();
      const couponByName = new Map<string, { id: string; name: string; value: string; status: string; detailUrl: string; duration: string; minimumPurchase: string; collectedAt: string }>();
      const couponsById = new Map<string, { id: string; name: string; value: string; status: string; detail_url: string; duration: string; minimum_purchase: string; collected_at: string }>();
      const hashId = async (value: string) => {
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
        return [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
      };
      const addCoupon = async (rawCoupon: any, fallbackName = '') => {
        const name = String(rawCoupon?.name || fallbackName).trim().slice(0, 160);
        if (!name) return;
        const detailUrl = String(rawCoupon?.detailUrl || '').trim().slice(0, 1000);
        if (detailUrl) {
          let parsedDetailUrl: URL;
          try { parsedDetailUrl = new URL(detailUrl); }
          catch { throw new Error(`O link do cupom "${name}" não é válido.`); }
          if (parsedDetailUrl.protocol !== 'https:' ||
            (parsedDetailUrl.hostname !== 'shopee.com.br' && !parsedDetailUrl.hostname.endsWith('.shopee.com.br'))) {
            throw new Error(`O link do cupom "${name}" não pertence à Shopee Brasil.`);
          }
        }
        const key = normalizeShopeeCouponName(name);
        const source = detailUrl || key;
        const id = `${projectId}:shopee:${await hashId(`${projectId}\n${source}`)}`;
        const collectedDateInput = rawCoupon?.collectedAtIso || rawCoupon?.collectedAt;
        const collectedDate = collectedDateInput ? new Date(String(collectedDateInput)) : new Date();
        const collectedAt = Number.isNaN(collectedDate.getTime()) ? new Date().toISOString() : collectedDate.toISOString();
        const coupon = {
          id,
          name,
          value: String(rawCoupon?.value || '').trim().slice(0, 160),
          status: String(rawCoupon?.status || 'Importado do CSV').trim().slice(0, 160),
          detailUrl,
          duration: String(rawCoupon?.duration || '').trim().slice(0, 240),
          minimumPurchase: String(rawCoupon?.minimumPurchase || '').trim().slice(0, 160),
          collectedAt,
        };
        couponByName.set(key, coupon);
        couponsById.set(id, {
          id,
          name,
          value: coupon.value,
          status: coupon.status,
          detail_url: detailUrl,
          duration: coupon.duration,
          minimum_purchase: coupon.minimumPurchase,
          collected_at: collectedAt,
        });
      };

      for (const coupon of inputCoupons) await addCoupon(coupon);
      for (const product of inputProducts) {
        const names = Array.isArray(product?.couponNames) ? product.couponNames : [];
        for (const name of names) {
          const value = String(name || '').trim();
          if (value && !couponByName.has(normalizeShopeeCouponName(value))) {
            await addCoupon({}, value);
          }
        }
      }

      const uniqueInputProducts = new Map<string, any>();
      for (const input of inputProducts) {
        const productUrl = String(input?.productUrl || '').trim();
        const { itemId, shopId } = getShopeeProductIds(productUrl);
        const key = `${shopId}:${itemId}`;
        const existing = uniqueInputProducts.get(key);
        const couponNames = Array.isArray(input?.couponNames)
          ? input.couponNames.map((name: unknown) => String(name || '').trim()).filter(Boolean)
          : [];
        uniqueInputProducts.set(key, {
          ...(existing || input),
          productUrl: existing?.productUrl || productUrl,
          couponNames: [...new Set([...(existing?.couponNames || []), ...couponNames])],
        });
      }

      const products = [...uniqueInputProducts.values()].map((input: any) => {
        const productUrl = String(input?.productUrl || '').trim();
        const affiliateUrl = String(input?.url || '').trim();
        const { itemId, shopId } = getShopeeProductIds(productUrl);
        const affiliateParsed = new URL(affiliateUrl);
        if (affiliateParsed.protocol !== 'https:' ||
          (affiliateParsed.hostname !== 'shopee.com.br' && !affiliateParsed.hostname.endsWith('.shopee.com.br'))) {
          throw new Error('Foi recebido um link afiliado fora do domínio oficial da Shopee.');
        }
        const couponNames = Array.isArray(input?.couponNames)
          ? [...new Set(input.couponNames.map((name: unknown) => String(name || '').trim()).filter(Boolean))]
          : [];
        const coupons = couponNames.map((name) => couponByName.get(normalizeShopeeCouponName(name))).filter(Boolean) as Array<{ id: string; name: string }>;
        if (!coupons.length) throw new Error(`O produto "${String(input?.title || 'sem título')}" não está associado a nenhum cupom.`);
        const title = String(input?.title || '').trim().slice(0, 200);
        const price = Number(input?.price);
        if (!title || !Number.isFinite(price) || price < 0) throw new Error('Um produto contém título ou preço inválido.');
        const image = String(input?.image || '').trim().slice(0, 2000);
        if (image) {
          const imageUrl = new URL(image);
          if (imageUrl.protocol !== 'https:') throw new Error('A imagem do produto precisa usar HTTPS.');
        }
        const categoryIds = Array.isArray(input?.shopeeCategoryIds)
          ? input.shopeeCategoryIds
          : input?.shopeeOffer?.productCatIds;
        const currentCategory = String(input?.category || '').trim();
        return {
          id: `${shopId}:${itemId}`,
          title,
          price,
          url: affiliateUrl,
          productUrl,
          image,
          category: !currentCategory || normalizeShopeeCouponName(currentCategory) === 'shopee'
            ? resolveShopeeCategory(categoryIds, categoryNames)
            : currentCategory,
          shopeeCategoryIds: Array.isArray(input?.shopeeCategoryIds)
            ? input.shopeeCategoryIds.map((id: unknown) => String(id))
            : [],
          store: 'Shopee',
          sales: Number.isFinite(Number(input?.sales)) ? Number(input.sales) : 0,
          rating: Number.isFinite(Number(input?.rating)) ? Number(input.rating) : 0,
          ...(input?.shopeeOffer && typeof input.shopeeOffer === 'object' && !Array.isArray(input.shopeeOffer)
            ? { shopeeOffer: input.shopeeOffer }
            : {}),
          inStock: true,
          projectId,
          couponIds: coupons.map((coupon) => coupon.id),
          couponNames: coupons.map((coupon) => coupon.name),
        };
      });

      const databaseCoupons = [...couponsById.values()];
      const databaseProducts = products.map((product) => ({
        id: product.id,
        title: product.title,
        category: product.category,
        product_data: product,
      }));
      const { error: importError } = await admin.rpc('vizzion_import_garimpo_coupons', {
        p_project_id: projectId,
        p_coupons: databaseCoupons,
        p_products: databaseProducts,
      });
      if (importError) {
        console.error('garimpo shopee import', importError.message);
        return json({ error: 'Falha ao salvar produtos e vínculos de cupons no catálogo.' }, 500);
      }

      const databaseProductIds = products.map((product) => `${projectId}:${product.id}`);
      const savedLinks: Array<{ product_id: string; coupon_id: string }> = [];
      for (let offset = 0; offset < databaseProductIds.length; offset += 50) {
        const { data, error } = await admin.from('vizzion_coupon_products')
          .select('product_id,coupon_id')
          .eq('project_id', projectId)
          .in('product_id', databaseProductIds.slice(offset, offset + 50));
        if (error) {
          console.error('garimpo shopee saved links lookup', error.code, error.message);
          return json({ error: 'Produtos e vínculos foram salvos, mas o catálogo atualizado não pôde ser consultado.', committed: true }, 500);
        }
        savedLinks.push(...(data || []));
      }
      const savedCouponIds = [...new Set(savedLinks.map((link) => String(link.coupon_id)))];
      const savedCoupons: Array<{ id: string; name: string }> = [];
      for (let offset = 0; offset < savedCouponIds.length; offset += 50) {
        const { data, error } = await admin.from('vizzion_coupons')
          .select('id,name')
          .eq('project_id', projectId)
          .in('id', savedCouponIds.slice(offset, offset + 50));
        if (error) {
          console.error('garimpo shopee saved coupons lookup', error.code, error.message);
          return json({ error: 'Produtos e vínculos foram salvos, mas os nomes dos cupons não puderam ser consultados.', committed: true }, 500);
        }
        savedCoupons.push(...(data || []));
      }
      const savedCouponNames = new Map(savedCoupons.map((coupon) => [String(coupon.id), String(coupon.name)]));
      const savedProducts = products.map((product) => {
        const linkedIds = savedLinks
          .filter((link) => String(link.product_id) === `${projectId}:${product.id}`)
          .map((link) => String(link.coupon_id))
          .sort((left: string, right: string) => {
            const nameOrder = String(savedCouponNames.get(left) || '').localeCompare(String(savedCouponNames.get(right) || ''));
            return nameOrder || left.localeCompare(right);
          });
        return {
          ...product,
          couponIds: linkedIds,
          couponNames: linkedIds.map((id) => savedCouponNames.get(id) || id),
        };
      });

      const { data: currentStateRow, error: currentStateError } = await admin.from('vizzion_state').select('state').eq('id', 'main').maybeSingle();
      if (currentStateError || !currentStateRow?.state) {
        return json({ error: 'Produtos e vínculos foram salvos, mas o estado compartilhado não pôde ser lido.', committed: true }, 500);
      }
      const currentProducts = Array.isArray(currentStateRow.state.products) ? currentStateRow.state.products : [];
      const nextStateProducts = [
        ...currentProducts.filter((existing: any) =>
          !savedProducts.some((product) => String(existing?.id) === product.id && String(existing?.projectId) === projectId)),
        ...savedProducts,
      ];
      const { error: stateUpdateError } = await admin.from('vizzion_state')
        .update({ state: { ...currentStateRow.state, products: nextStateProducts, updatedAt: Date.now() }, updated_at: new Date().toISOString() })
        .eq('id', 'main');
      if (stateUpdateError) {
        return json({ error: 'Produtos e vínculos foram salvos, mas a sincronização do estado compartilhado falhou.', committed: true }, 500);
      }

      await recordAdminActivity(authUser.id, profile.name, 'garimpo.shopee.imported', 'garimpo', projectId, { products: savedProducts.length, coupons: databaseCoupons.length });
      return json({ ok: true, products: savedProducts, couponCount: databaseCoupons.length });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : 'Não foi possível preparar a importação do Garimpo.' }, 400);
    }
  }

  if (req.method === 'POST' && path === '/garimpo/shopee/coupon/unlink-all') {
    if (profile.role !== 'masteradmin') return json({ error: 'Somente o MASTERADMIN pode desvincular os cupons do projeto.' }, 403);
    const projectId = String(body?.projectId || '').trim();
    if (!projectId) return json({ error: 'Informe o projeto para desvincular os cupons.' }, 400);
    const { data: result, error: unlinkError } = await admin.rpc('vizzion_unlink_all_garimpo_coupons', {
      p_project_id: projectId,
    });
    if (unlinkError) {
      console.error('garimpo shopee unlink all coupons', unlinkError.message);
      return json({ error: 'Falha ao desvincular os cupons atuais; confira se a migração do catálogo foi aplicada.' }, 500);
    }
    const { data: syncedState, error: syncedStateError } = await admin.from('vizzion_state').select('state').eq('id', 'main').maybeSingle();
    if (syncedStateError || !syncedState?.state) return json({ error: 'Cupons removidos, mas nao foi possivel ler o estado sincronizado.', committed: true }, 500);
    const updatedProducts = Array.isArray(syncedState.state.products) ? syncedState.state.products : [];
    await recordAdminActivity(authUser.id, profile.name, 'garimpo.shopee.coupons_unlinked', 'garimpo', projectId, {
      coupons: Number(result?.couponCount || 0), products: Number(result?.unlinkedProductIds?.length || 0),
    });
    return json({ ok: true, couponCount: Number(result?.couponCount || 0), productCount: Number(result?.unlinkedProductIds?.length || 0), products: updatedProducts });
  }

  if (req.method === 'POST' && path === '/garimpo/shopee/coupon/delete') {
    if (profile.role !== 'masteradmin') return json({ error: 'Somente o MASTERADMIN pode excluir cupons do Garimpo.' }, 403);
    const projectId = String(body?.projectId || '').trim();
    const couponId = String(body?.couponId || '').trim();
    if (!projectId || !couponId) return json({ error: 'Informe o projeto e o cupom a excluir.' }, 400);

    const { data: coupon, error: couponReadError } = await admin.from('vizzion_coupons')
      .select('id,name')
      .eq('project_id', projectId)
      .eq('id', couponId)
      .maybeSingle();
    if (couponReadError) return json({ error: 'Não foi possível consultar o cupom do catálogo.' }, 500);
    if (!coupon) return json({ error: 'Cupom não encontrado neste projeto.' }, 404);

    const { data: deleted, error: deleteError } = await admin.rpc('vizzion_delete_garimpo_coupon', {
      p_project_id: projectId,
      p_coupon_id: couponId,
    });
    if (deleteError) {
      console.error('garimpo shopee coupon delete', deleteError.message);
      return json({ error: 'Falha ao remover o cupom e seus vínculos do catálogo.' }, 500);
    }
    if (deleted?.couponDeleted !== true) return json({ error: 'O cupom já foi removido ou não existe neste projeto.' }, 404);

    const databaseProductIds = Array.isArray(deleted?.deletedProductIds) ? deleted.deletedProductIds.map(String) : [];
    const productPrefix = `${projectId}:`;
    const deletedProductIds = databaseProductIds
      .filter((id: string) => id.startsWith(productPrefix))
      .map((id: string) => id.slice(productPrefix.length));
    const deletedIdSet = new Set(deletedProductIds);
    const { data: currentStateRow, error: currentStateError } = await admin.from('vizzion_state').select('state').eq('id', 'main').maybeSingle();
    if (currentStateError || !currentStateRow?.state) {
      return json({ error: 'O cupom foi excluído, mas o estado compartilhado não pôde ser lido.', committed: true, deletedProductIds }, 500);
    }
    const currentProducts = Array.isArray(currentStateRow.state.products) ? currentStateRow.state.products : [];
    const updatedProducts = currentProducts.flatMap((product: any) => {
      if (String(product?.projectId || '') !== projectId) return [product];
      if (deletedIdSet.has(String(product?.id || ''))) return [];
      const couponIds = Array.isArray(product?.couponIds) ? product.couponIds : [];
      if (!couponIds.includes(couponId)) return [product];
      return [{
        ...product,
        couponIds: couponIds.filter((id: string) => id !== couponId),
        couponNames: Array.isArray(product?.couponNames)
          ? product.couponNames.filter((name: string) => name !== coupon.name)
          : [],
      }];
    });
    const { error: stateUpdateError } = await admin.from('vizzion_state')
      .update({ state: { ...currentStateRow.state, products: updatedProducts, updatedAt: Date.now() }, updated_at: new Date().toISOString() })
      .eq('id', 'main');
    if (stateUpdateError) {
      return json({ error: 'O cupom foi excluído, mas a sincronização do estado compartilhado falhou.', committed: true, deletedProductIds }, 500);
    }

    await recordAdminActivity(authUser.id, profile.name, 'garimpo.shopee.coupon_deleted', 'garimpo_coupon', couponId, {
      projectId,
      deletedProducts: deletedProductIds.length,
    });
    return json({ ok: true, couponId, deletedProductIds, products: updatedProducts });
  }

  const aiProjectId = projectIdFromAiCredentialPath(path);
  if (aiProjectId) {
    let project;
    try { project = await getAuthorizedProject(aiProjectId, authUser.id, profile.role); }
    catch { return json({ error: 'Não foi possível validar o projeto.' }, 500); }
    if (!project) return json({ error: 'Projeto não encontrado ou acesso não autorizado.' }, 403);

    if (req.method === 'GET') {
      const { data, error } = await admin.from(AI_CREDENTIAL_TABLE)
        .select('provider,key_hint,last_tested_at,last_test_status')
        .eq('project_id', aiProjectId)
        .maybeSingle();
      if (error) return json({ error: 'Não foi possível consultar a configuração de IA do projeto.' }, 500);
      return json({
        configured: !!data,
        provider: data?.provider || 'gemini',
        maskedKey: data?.key_hint || null,
        lastTestedAt: data?.last_tested_at || null,
        lastTestStatus: data?.last_test_status || null,
      });
    }

    if (req.method === 'PUT') {
      const apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';
      if (apiKey.length < 20 || apiKey.length > 300 || /\s/.test(apiKey)) return json({ error: 'Chave Gemini inválida.' }, 400);
      const { data: existing, error: existingError } = await admin.from(AI_CREDENTIAL_TABLE)
        .select('project_id')
        .eq('project_id', aiProjectId)
        .maybeSingle();
      if (existingError) return json({ error: 'Não foi possível consultar a chave Gemini do projeto.' }, 500);
      await recordAiCredentialActivity(authUser.id, profile.name, existing ? 'project.ai_key.replaced' : 'project.ai_key.created', aiProjectId);
      let encrypted;
      try { encrypted = await encryptCredentialValue(apiKey); }
      catch { return json({ error: 'Não foi possível proteger a chave Gemini.' }, 500); }
      const { error } = await admin.from(AI_CREDENTIAL_TABLE).upsert({
        project_id: aiProjectId,
        provider: 'gemini',
        ciphertext: encrypted.ciphertext,
        iv: encrypted.iv,
        key_hint: maskedKey(apiKey),
        key_version: 1,
        updated_by: authUser.id,
        updated_at: new Date().toISOString(),
        last_tested_at: null,
        last_test_status: null,
        last_error_code: null,
        ...(existing ? {} : { created_by: authUser.id, created_at: new Date().toISOString() }),
      }, { onConflict: 'project_id' });
      if (error) return json({ error: 'Não foi possível salvar a chave Gemini do projeto.' }, 500);
      return json({ ok: true, configured: true, provider: 'gemini', maskedKey: maskedKey(apiKey) });
    }

    if (req.method === 'POST') {
      const { data, error } = await admin.from(AI_CREDENTIAL_TABLE)
        .select('ciphertext,iv')
        .eq('project_id', aiProjectId)
        .maybeSingle();
      if (error) return json({ error: 'Não foi possível consultar a chave Gemini do projeto.' }, 500);
      if (!data) return json({ error: 'Este projeto ainda não possui uma chave Gemini configurada.' }, 404);
      await recordAiCredentialActivity(authUser.id, profile.name, 'project.ai_key.tested', aiProjectId);
      let apiKey = '';
      try { apiKey = await decryptCredentialValue(data.ciphertext, data.iv); }
      catch { return json({ error: 'Não foi possível proteger a chave Gemini do projeto.' }, 500); }
      try {
        const model = await resolveGeminiModel(apiKey, typeof body?.model === 'string' ? body.model : '');
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({ contents: [{ parts: [{ text: 'Respond only with OK.' }] }], generationConfig: { maxOutputTokens: 8, temperature: 0 } }),
        });
        if (!response.ok) {
          const errorPayload = await response.json().catch(() => ({}));
          const errorCode = classifyGeminiFailure(response.status, errorPayload);
          const { error: updateError } = await admin.from(AI_CREDENTIAL_TABLE).update({
            last_tested_at: new Date().toISOString(),
            last_test_status: 'error',
            last_error_code: errorCode,
            updated_by: authUser.id,
            updated_at: new Date().toISOString(),
          }).eq('project_id', aiProjectId);
          if (updateError) return json({ error: 'O teste falhou e não foi possível atualizar o status.' }, 500);
          return json({ error: geminiFailureMessage(errorCode), code: errorCode }, response.status >= 500 ? 502 : 400);
        }
        const { error: updateError } = await admin.from(AI_CREDENTIAL_TABLE).update({
          last_tested_at: new Date().toISOString(),
          last_test_status: 'success',
          last_error_code: null,
          updated_by: authUser.id,
          updated_at: new Date().toISOString(),
        }).eq('project_id', aiProjectId);
        if (updateError) return json({ error: 'A conexão funcionou, mas não foi possível atualizar o status.' }, 500);
        return json({ ok: true, status: 'connected' });
      } catch (error) {
        const errorCode = error instanceof Error && error.message === GEMINI_MODEL_UNAVAILABLE
          ? 'model_unavailable'
          : 'gemini_http_5xx';
        await admin.from(AI_CREDENTIAL_TABLE).update({
          last_tested_at: new Date().toISOString(),
          last_test_status: 'error',
          last_error_code: errorCode,
          updated_by: authUser.id,
          updated_at: new Date().toISOString(),
        }).eq('project_id', aiProjectId);
        return json({ error: errorCode === 'model_unavailable' ? 'Nenhum modelo Gemini compatível está disponível para esta chave.' : geminiFailureMessage(errorCode), code: errorCode }, 502);
      }
    }

    if (req.method === 'DELETE') {
      await recordAiCredentialActivity(authUser.id, profile.name, 'project.ai_key.removed', aiProjectId);
      const { error } = await admin.from(AI_CREDENTIAL_TABLE).delete().eq('project_id', aiProjectId);
      if (error) return json({ error: 'Não foi possível remover a chave Gemini do projeto.' }, 500);
      return json({ ok: true, configured: false });
    }
  }

  const aiGenerateProjectId = projectIdFromAiGeneratePath(path);
  if (aiGenerateProjectId && req.method === 'POST') {
    let project;
    try { project = await getAuthorizedProject(aiGenerateProjectId, authUser.id, profile.role); }
    catch { return json({ error: 'Não foi possível validar o projeto.' }, 500); }
    if (!project) return json({ error: 'Projeto não encontrado ou acesso não autorizado.' }, 403);
    const system = typeof body?.system === 'string' ? body.system.slice(0, 12000) : '';
    const user = typeof body?.user === 'string' ? body.user.slice(0, 30000) : '';
    const max = Math.max(1, Math.min(2000, Number(body?.max || 900)));
    if (!user) return json({ error: 'Conteúdo para geração ausente.' }, 400);
    try {
      const config = await getProjectAiConfig(
        aiGenerateProjectId,
        typeof body?.model === 'string' ? body.model : '',
      );
      const model = await resolveGeminiModel(config.apiKey, config.model);
      let response: Response | null = null;
      let result: any = {};
      for (let attempt = 0; attempt < 2; attempt++) {
        response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': config.apiKey },
          body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }], generationConfig: { maxOutputTokens: max, temperature: 0.7 } }),
        });
        result = await response.json().catch(() => ({}));
        if (response.ok) break;
        const retryable = response.status >= 500 ||
          String(result?.error?.status || '').toUpperCase() === 'UNAVAILABLE';
        if (!retryable || attempt === 1) break;
        await new Promise((resolve) => setTimeout(resolve, 900 * (attempt + 1)));
      }
      if (!response?.ok) {
        const status = Number(response?.status || 502);
        const errorCode = String(result?.error?.status || '').slice(0, 80);
        return json({ error: errorCode ? `A geração Gemini falhou (${errorCode}).` : `A geração Gemini falhou (HTTP ${status}).` }, 502);
      }
      const text = (result?.candidates?.[0]?.content?.parts || []).map((part: any) => part?.text || '').join('').trim();
      if (!text) return json({ error: 'O Gemini não retornou conteúdo.' }, 502);
      return json({ text });
    } catch (error) {
      if (error instanceof Error && error.message === GEMINI_MODEL_UNAVAILABLE) {
        return json({ error: 'Nenhum modelo Gemini compatível está disponível para esta chave.', code: 'model_unavailable' }, 503);
      }
      if (error instanceof Error && error.message === 'ai_settings_missing') {
        return json({ error: 'Configure a chave Gemini global ou uma chave específica para este projeto.' }, 404);
      }
      if (error instanceof Error && error.message === 'ai_project_credentials_read_failed') {
        return json({ error: 'Não foi possível consultar a configuração Gemini do projeto.' }, 500);
      }
      if (error instanceof Error && error.message === 'ai_project_credentials_unavailable') {
        return json({ error: 'Não foi possível usar a chave Gemini do projeto.' }, 500);
      }
      return json({ error: 'Não foi possível contactar o Gemini.' }, 502);
    }
  }

  const shopeeSearchProjectId = projectIdFromShopeeSearchPath(path);
  if (shopeeSearchProjectId && req.method === 'POST') {
    try {
      const project = await getAuthorizedProject(shopeeSearchProjectId, authUser.id, profile.role);
      if (!project) return json({ error: 'Projeto não encontrado ou acesso não autorizado.' }, 403);
    } catch (error) {
      console.error('customer Shopee search project validation', error instanceof Error ? error.message : 'unknown_error');
      return json({ error: 'Não foi possível validar o projeto para a busca de produtos.' }, 500);
    }

    const rawKeywords = Array.isArray(body?.keywords) ? body.keywords : [];
    const keywords = [...new Set(rawKeywords
      .filter((keyword: unknown) => typeof keyword === 'string')
      .map((keyword: string) => keyword.trim().slice(0, 50))
      .filter(Boolean))].slice(0, 8);
    if (!keywords.length || keywords.length !== Math.min(rawKeywords.length, 8)) {
      return json({ error: 'Informe palavras-chave válidas para buscar produtos.' }, 400);
    }
    const readSearchFilter = (value: unknown, label: string, maximum: number) => {
      if (value == null) return null;
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > maximum) {
        throw new Error(`O filtro de ${label} é inválido.`);
      }
      return value;
    };
    let minPrice: number | null;
    let maxPrice: number | null;
    let minRating: number | null;
    try {
      minPrice = readSearchFilter(body?.minPrice, 'preço mínimo', 1000000);
      maxPrice = readSearchFilter(body?.maxPrice, 'preço máximo', 1000000);
      minRating = readSearchFilter(body?.minRating, 'avaliação', 5);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : 'Os filtros informados são inválidos.' }, 400);
    }
    if (minPrice != null && maxPrice != null && minPrice > maxPrice) {
      return json({ error: 'O preço mínimo não pode ser maior que o preço máximo.' }, 400);
    }

    let credentials: { appId: string; appSecret: string; affiliateId: string };
    try {
      credentials = await getStoredShopeeCredentials(shopeeSearchProjectId);
    } catch (error) {
      if (error instanceof Error && error.message === 'shopee_credentials_missing') {
        return json({ error: 'Configure App ID, App Secret e Affiliate ID da Shopee em Configurações para este projeto.' }, 404);
      }
      if (error instanceof Error && error.message === 'shopee_credentials_read_failed') {
        return json({ error: 'Não foi possível consultar as credenciais Shopee do projeto.' }, 500);
      }
      return json({ error: 'Não foi possível usar as credenciais Shopee do projeto.' }, 500);
    }

    const searchStopWords = new Set([
      'ate', 'abaixo', 'acima', 'menos', 'mais', 'maximo', 'minimo', 'reais', 'real',
      'preco', 'precos', 'nota', 'avaliacao', 'avaliacoes', 'quero', 'queria', 'gostaria',
      'produto', 'produtos', 'barato', 'barata', 'baratos', 'baratas', 'com', 'para',
    ]);
    const searchTokens = [...new Set(keywords
      .flatMap((keyword) => normalizeShopeeCouponName(keyword).replace(/[^a-z0-9]+/g, ' ').split(/\s+/))
      .filter((token) => token.length > 1 && !searchStopWords.has(token)))];
    if (!searchTokens.length) return json({ error: 'Não foi possível identificar o nome do produto na busca.' }, 400);

    const productOfferFields = 'nodes { itemId shopId productName price priceMin priceMax priceDiscountRate imageUrl productCatIds productLink offerLink shopName sales ratingStar periodStartTime periodEndTime shopType } pageInfo { page limit hasNextPage scrollId }';
    const productOfferSearchQuery = `query ProductOfferV2Search($keyword: String, $page: Int!, $limit: Int!) {
      productOfferV2(keyword: $keyword, page: $page, limit: $limit) {
        ${productOfferFields}
      }
    }`;
    const matchedProducts: Array<{ product: any; score: number }> = [];
    const seenProductIds = new Set<string>();
    let page = 1;
    let pagesSearched = 0;
    let hasNextPage = true;
    let invalidOfferCount = 0;
    const minimumMatches = Math.max(1, Math.ceil(searchTokens.length * 0.5));
    try {
      while (hasNextPage && page <= SHOPEE_CUSTOMER_SEARCH_MAX_PAGES && matchedProducts.length < 5) {
        const feedData = await shopeeGraphqlRequest<any>(
          credentials.appId,
          credentials.appSecret,
          'ProductOfferV2Search',
          productOfferSearchQuery,
          { keyword: searchTokens.join(' '), page, limit: 50 },
        );
        const feed = feedData?.productOfferV2;
        if (!Array.isArray(feed?.nodes) || !feed?.pageInfo ||
          typeof feed.pageInfo.hasNextPage !== 'boolean') {
          throw new ShopeeApiError('A resposta da busca de produtos está incompleta.', 'invalid_response', 502);
        }
        pagesSearched = page;
        hasNextPage = feed.pageInfo.hasNextPage;
        page += 1;

        for (const offer of feed.nodes) {
          const itemId = String(offer?.itemId || '').trim();
          const shopId = String(offer?.shopId || '').trim();
          const id = `${shopId}:${itemId}`;
          if (!/^\d+$/.test(itemId) || !/^\d+$/.test(shopId) || seenProductIds.has(id)) continue;
          seenProductIds.add(id);
          const title = String(offer?.productName || '').trim();
          const price = numericShopeeValue(offer?.price);
          const productLink = String(offer?.productLink || '').trim();
          let parsedProductLink: URL | null = null;
          try { parsedProductLink = new URL(productLink); } catch { /* Invalid feed links are excluded below. */ }
          if (!title || price == null || price < 0 || !parsedProductLink ||
            parsedProductLink.protocol !== 'https:' ||
            (parsedProductLink.hostname !== 'shopee.com.br' && !parsedProductLink.hostname.endsWith('.shopee.com.br'))) {
            invalidOfferCount += 1;
            continue;
          }
          const rating = numericShopeeValue(offer?.ratingStar);
          const searchableTokens = new Set(normalizeShopeeCouponName(
            `${title} ${String(offer?.shopName || '')}`,
          ).replace(/[^a-z0-9]+/g, ' ').split(/\s+/).filter(Boolean));
          const score = searchTokens.filter((token) => searchableTokens.has(token)).length;
          if (score < minimumMatches) continue;
          if ((minPrice != null && price < minPrice) || (maxPrice != null && price > maxPrice) ||
            (minRating != null && (rating == null || rating < minRating))) continue;
          const sales = numericShopeeValue(offer?.sales);
          const priceMin = numericShopeeValue(offer?.priceMin);
          const priceMax = numericShopeeValue(offer?.priceMax);
          const discountPercent = numericShopeeValue(offer?.priceDiscountRate);
          matchedProducts.push({
            score,
            product: {
              id,
              title: title.slice(0, 200),
              price,
              category: '',
              store: String(offer?.shopName || 'Shopee').slice(0, 120),
              sales: sales != null && sales >= 0 ? sales : undefined,
              rating: rating != null && rating >= 0 ? rating : undefined,
              url: '',
              inStock: true,
              shopeeOffer: {
                priceMin,
                priceMax,
                priceDiscountRate: discountPercent,
                shopName: String(offer?.shopName || '').slice(0, 120),
                sales: sales != null && sales >= 0 ? sales : undefined,
                ratingStar: rating != null && rating >= 0 ? rating : undefined,
                periodStartTime: offer?.periodStartTime,
                periodEndTime: offer?.periodEndTime,
              },
              originUrl: productLink,
            },
          });
        }
      }

      matchedProducts.sort((a, b) => b.score - a.score ||
        Number(b.product.rating || 0) - Number(a.product.rating || 0) ||
        Number(b.product.sales || 0) - Number(a.product.sales || 0) ||
        a.product.price - b.product.price);
      const candidates = matchedProducts.slice(0, 3).map(({ product }) => product);
      let products: any[] = [];
      if (candidates.length) {
        const linksInput = candidates
          .map((product) => `{ originUrl: ${JSON.stringify(product.originUrl)} subIds: ["vizzion"] }`)
          .join(', ');
        const shortLinkQuery = [
          'mutation GenerateBatchShortLink {',
          '  generateBatchShortLink(input: { links: [' + linksInput + '] }) {',
          '    total links { originUrl shortLink success errorMessage }',
          '  }',
          '}',
        ].join('\n');
        const shortLinkData = await shopeeGraphqlRequest<any>(
          credentials.appId,
          credentials.appSecret,
          'GenerateBatchShortLink',
          shortLinkQuery,
          {},
        );
        const shortLinks = shortLinkData?.generateBatchShortLink?.links;
        if (!Array.isArray(shortLinks) || shortLinks.length !== candidates.length ||
          Number(shortLinkData?.generateBatchShortLink?.total) !== candidates.length) {
          throw new ShopeeApiError('A Shopee não confirmou todos os links afiliados.', 'invalid_short_link_response', 502);
        }
        const linksByOrigin = new Map<string, any>();
        for (const link of shortLinks) {
          const origin = String(link?.originUrl || '');
          if (origin && !linksByOrigin.has(origin)) linksByOrigin.set(origin, link);
        }
        products = candidates.map((product) => {
          const result = linksByOrigin.get(product.originUrl);
          let affiliateUrl: URL;
          try { affiliateUrl = new URL(String(result?.shortLink || '')); }
          catch { throw new ShopeeApiError('A Shopee retornou um link afiliado inválido.', 'invalid_short_link', 502); }
          if (result?.success !== true || affiliateUrl.protocol !== 'https:' ||
            affiliateUrl.hostname !== 's.shopee.com.br' || affiliateUrl.pathname.length < 2) {
            throw new ShopeeApiError('A Shopee não confirmou um link afiliado válido.', 'short_link_failed', 502);
          }
          const { originUrl: _originUrl, ...customerProduct } = product;
          return { ...customerProduct, url: affiliateUrl.toString() };
        });
      }
      if (invalidOfferCount) {
        console.warn('customer Shopee search skipped incomplete offers', { count: invalidOfferCount, pagesSearched });
      }
      return json({ products, pagesSearched, feedExhausted: !hasNextPage });
    } catch (error) {
      const code = error instanceof ShopeeApiError ? error.code : 'customer_search_failed';
      console.error('customer Shopee search failed', code, error instanceof Error ? error.message : 'unknown_error');
      return json({ error: `A busca ao vivo da Shopee falhou (${code}).` }, 502);
    }
  }

  if (req.method === 'GET' && path === '/team') {
    const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (error) return json({ error: 'Não foi possível listar a equipe.' }, 500);
    const users = [];
    const { data: stateRow, error: stateError } = await admin.from('vizzion_state').select('state').eq('id', 'main').maybeSingle();
    if (stateError) return json({ error: 'Não foi possível consultar os integrantes dos projetos.' }, 500);
    const allowedProjectIds = projectIdsForUser(stateRow?.state, authUser.id, profile.role);
    const allowedUserIds = new Set<string>([authUser.id]);
    for (const project of (Array.isArray(stateRow?.state?.projects) ? stateRow.state.projects : [])) {
      if (profile.role === 'masteradmin' || allowedProjectIds.has(String(project?.id || ''))) {
        for (const memberId of (Array.isArray(project?.memberIds) ? project.memberIds : [])) allowedUserIds.add(String(memberId));
      }
    }
    // Carrega números oficiais em lote (tolerante se coluna ainda não existir)
    const officialById = new Map<string, string>();
    try {
      const ids = (data?.users || []).map((u: any) => u.id).filter(Boolean);
      if (ids.length) {
        const { data: profs } = await admin.from('vizzion_profiles').select('user_id,official_phone_e164').in('user_id', ids);
        for (const p of (profs || [])) if (p?.user_id && p?.official_phone_e164) officialById.set(String(p.user_id), String(p.official_phone_e164));
      }
    } catch (_) {}
    for (const u of (data?.users || [])) {
      if (u.deleted_at) continue;
      if (profile.role !== 'admin' && profile.role !== 'masteradmin' && !allowedUserIds.has(u.id)) continue;
      try {
        const p = await getProfile(u);
        if (officialById.has(u.id) && !p.officialPhone) p.officialPhone = officialById.get(u.id) || '';
        users.push(p);
      } catch (e) { console.warn('skip team profile', e); }
    }
    users.sort((a: any, b: any) => a.name.localeCompare(b.name, 'pt-BR'));
    return json({ users });
  }

  if (req.method === 'POST' && path === '/team/delete') {
    const targetId = String(body?.id || '').trim();
    if (!targetId) return json({ error: 'Informe a conta que deseja excluir.' }, 400);
    if (targetId === authUser.id) return json({ error: 'Não é possível excluir a própria conta por esta tela.' }, 400);
    if (!hasRole(profile, ADMIN_ROLES)) return json({ error: 'Apenas administradores podem excluir contas.' }, 403);
    if (!masterAdminConfigured()) return json({ error: 'MASTERADMIN_USER_ID ainda não foi configurado; exclusões estão temporariamente bloqueadas.' }, 503);
    if (isMasterAdmin(targetId)) return json({ error: 'A conta MASTERADMIN não pode ser excluída por esta rota.' }, 403);
    const { data: targetData, error: targetError } = await admin.auth.admin.getUserById(targetId);
    if (targetError || !targetData?.user) return json({ error: 'Conta não encontrada.' }, 404);
    const targetProfile = await getProfile(targetData.user);
    if (targetProfile.role === 'admin' && profile.role !== 'masteradmin') {
      return json({ error: 'ADMINs só podem excluir contas MEMBER.' }, 403);
    }
    await recordAdminActivity(authUser.id, profile.name, 'team.deleted', 'user', targetId, { title: 'Excluiu uma conta da equipe', targetRole: targetProfile.role });
    const { data: stateRow, error: stateError } = await admin.from('vizzion_state').select('state').eq('id', 'main').maybeSingle();
    if (stateError) return json({ error: 'Não foi possível preparar a remoção das associações da conta.' }, 500);
    const cleanedState = structuredClone(stateRow?.state || {});
    if (Array.isArray(cleanedState.projects)) {
      cleanedState.projects = cleanedState.projects.map((project: any) => ({
        ...project,
        memberIds: Array.isArray(project.memberIds) ? project.memberIds.filter((id: unknown) => String(id) !== targetId) : project.memberIds,
      }));
    }
    if (Array.isArray(cleanedState.tasks)) {
      cleanedState.tasks = cleanedState.tasks.map((task: any) => ({
        ...task,
        userId: String(task.userId || '') === targetId ? null : task.userId,
        createdBy: String(task.createdBy || '') === targetId ? null : task.createdBy,
        completedBy: String(task.completedBy || '') === targetId ? null : task.completedBy,
      }));
    }
    if (Array.isArray(cleanedState.postsLog)) cleanedState.postsLog = cleanedState.postsLog.filter((post: any) => String(post.userId || '') !== targetId);
    const { error: stateWriteError } = await admin.from('vizzion_state').upsert({ id: 'main', state: cleanedState, updated_at: new Date().toISOString() }, { onConflict: 'id' });
    if (stateWriteError) return json({ error: 'Não foi possível remover as associações da conta.' }, 500);
    const { error } = await admin.auth.admin.deleteUser(targetId);
    if (error) return json({ error: 'Não foi possível excluir a conta: ' + String(error.message || 'erro do Supabase').slice(0, 180) }, 400);
    return json({ ok: true });
  }

  // Guarda o arquivo de origem separado dos produtos normalizados, para permitir baixar a planilha original.
  if (req.method === 'POST' && path === '/catalog-file') {
    if (!hasRole(profile, ADMIN_ROLES)) return json({ error: 'MEMBERs não podem enviar arquivos de catálogo.' }, 403);
    const name = String(body?.name || 'catalogo-original.csv').replace(/[\\/]/g, '_').slice(0, 180);
    const type = String(body?.type || 'application/octet-stream').slice(0, 120);
    const data = String(body?.data || '');
    const match = /^data:[^;]+;base64,([A-Za-z0-9+/=]+)$/.exec(data);
    if (!match) return json({ error: 'Arquivo original inválido. Reimporte um CSV ou JSON.' }, 400);
    const bytes = Uint8Array.from(atob(match[1]), c => c.charCodeAt(0));
    if (bytes.byteLength > 15 * 1024 * 1024) return json({ error: 'O arquivo original excede o limite de 15 MB.' }, 413);
    const bucket = 'vizzion-catalog-files';
    const { error: bucketError } = await admin.storage.createBucket(bucket, { public: false, fileSizeLimit: 15728640 });
    if (bucketError && !/already exists|duplicate/i.test(bucketError.message || '')) console.warn('catalog bucket', bucketError.message);
    const projectId = String(body?.projectId || '').trim();
    if (profile.role !== 'masteradmin' && !projectIdsForUser((await admin.from('vizzion_state').select('state').eq('id', 'main').maybeSingle()).data?.state, authUser.id, profile.role).has(projectId)) {
      return json({ error: 'ADMIN só pode enviar arquivos para projetos autorizados.' }, 403);
    }
    const pathName = `original/${projectId || 'global'}/${authUser.id}/${Date.now()}-${name}`;
    const { error: uploadError } = await admin.storage.from(bucket).upload(pathName, bytes, { contentType: type, upsert: true });
    if (uploadError) return json({ error: 'Não foi possível guardar a planilha original na nuvem. ' + String(uploadError.message || '').slice(0, 160) }, 500);
    const { error: metaError } = await admin.from('vizzion_state').upsert({ id: 'catalog_file', state: { path: pathName, name, type, size: bytes.byteLength, uploadedBy: authUser.id, uploadedAt: new Date().toISOString() }, updated_at: new Date().toISOString() }, { onConflict: 'id' });
    if (metaError) { console.warn('catalog file metadata', metaError.message); return json({ error: 'Arquivo enviado, mas não consegui registrar seus dados no catálogo.' }, 500); }
    return json({ ok: true, name, size: bytes.byteLength });
  }
  if (req.method === 'GET' && path === '/catalog-file') {
    if (!hasRole(profile, ADMIN_ROLES)) return json({ error: 'MEMBERs não podem baixar o arquivo original do catálogo.' }, 403);
    const { data: meta, error } = await admin.from('vizzion_state').select('state').eq('id', 'catalog_file').maybeSingle();
    if (error) return json({ error: 'Falha ao consultar o arquivo original.' }, 500);
    const info = meta?.state || {};
    if (!info.path) return json({ url: null, name: null });
    const { data, error: signError } = await admin.storage.from('vizzion-catalog-files').createSignedUrl(info.path, 120);
    if (signError || !data?.signedUrl) return json({ error: 'Não foi possível gerar o link de download do arquivo original.' }, 500);
    return json({ url: data.signedUrl, name: info.name || 'catalogo-original', size: info.size || 0 });
  }

  if (req.method === 'POST' && path === '/team') {
    const name = String(body?.name || '').trim().slice(0, 100);
    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '');
    const requestedRole = String(body?.role || 'member').toLowerCase();
    const officialPhone = validPhone(body?.officialPhone || body?.phone || '');
    if (!hasRole(profile, ADMIN_ROLES)) return json({ error: 'Apenas administradores podem criar contas.' }, 403);
    if (!['admin', 'member'].includes(requestedRole)) return json({ error: 'Papel inválido.' }, 400);
    if (requestedRole === 'admin' && profile.role !== 'masteradmin') {
      return json({ error: 'Somente o MASTERADMIN pode criar contas ADMIN.' }, 403);
    }
    if (name.length < 2) return json({ error: 'Informe o nome da pessoa (mínimo de 2 caracteres).' }, 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'Informe um e-mail válido.' }, 400);
    if (password.length < 8) return json({ error: 'A senha inicial precisa ter pelo menos 8 caracteres.' }, 400);
    if (body?.officialPhone && !officialPhone) return json({ error: 'Número oficial inválido. Use DDI+DDD+número (ex.: 5524999820692).' }, 400);
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { display_name: name, full_name: name } });
    if (error) {
      const msg = /already|registered|exists/i.test(error.message || '') ? 'Já existe uma conta com esse e-mail.' : 'Não foi possível criar a conta. Confira as configurações do Supabase.';
      return json({ error: msg }, 400);
    }
    try {
      const newProfile = await getProfile(data.user, requestedRole, officialPhone);
      if (officialPhone) try { await admin.from('vizzion_profiles').update({ official_phone_e164: officialPhone }).eq('user_id', data.user.id); newProfile.officialPhone = officialPhone; } catch (_) {}
      try {
        await recordAdminActivity(authUser.id, profile.name, 'team.created', 'user', data.user.id, { title: `Cadastrou ${name}`, email, role: requestedRole, officialPhone: officialPhone ? `${officialPhone.slice(0, -4)}****` : null });
      } catch {
        await admin.auth.admin.deleteUser(data.user.id);
        return json({ error: 'Não foi possível registrar a auditoria; a conta não foi criada.' }, 500);
      }
      return json({ ok: true, user: newProfile, message: 'Conta criada. Entregue a senha inicial à pessoa por um canal privado.' }, 201);
    } catch (e) {
      console.error('create team profile', e);
      await admin.auth.admin.deleteUser(data.user.id);
      return json({ error: 'Não foi possível preparar o perfil e registrar a auditoria; a conta não foi criada.' }, 500);
    }
  }

  // Vincula/atualiza número oficial da conta (reconhecimento admin/remoto pelo contato WhatsApp).
  if (req.method === 'POST' && path === '/team/phone') {
    if (!hasRole(profile, ADMIN_ROLES)) return json({ error: 'Apenas administradores podem vincular número oficial.' }, 403);
    const targetId = String(body?.id || '').trim();
    const officialPhone = validPhone(body?.officialPhone || body?.phone || '');
    const clear = body?.officialPhone === null || body?.phone === null || body?.clear === true;
    if (!targetId) return json({ error: 'Informe a conta.' }, 400);
    if (!clear && !officialPhone) return json({ error: 'Informe um número oficial válido com DDI (ex.: 5524999820692).' }, 400);
    if (officialPhone) {
      const variants = phoneVariants(officialPhone);
      for (const v of variants) {
        const { data: conflict } = await admin.from('vizzion_profiles').select('user_id').eq('official_phone_e164', v).neq('user_id', targetId).maybeSingle();
        if (conflict?.user_id) return json({ error: 'Este número (ou variação BR com/sem 9º dígito) já está vinculado a outra conta.' }, 409);
      }
    }
    // upsert garante vínculo mesmo se a linha do perfil não existir (conta criada antes do recurso)
    const upsertRow: any = { user_id: targetId, official_phone_e164: clear ? null : officialPhone };
    const { data: profRow } = await admin.from('vizzion_profiles').select('display_name,role').eq('user_id', targetId).maybeSingle();
    if (!profRow) {
      const { data: targetData } = await admin.auth.admin.getUserById(targetId);
      upsertRow.display_name = safeName(targetData?.user).split('@')[0] || 'Integrante';
      upsertRow.role = isMasterAdmin(targetId, targetData?.user?.email) ? 'masteradmin' : 'member';
    } else {
      upsertRow.display_name = profRow.display_name || 'Integrante';
      upsertRow.role = profRow.role || 'member';
    }
    const { data: saved, error } = await admin.from('vizzion_profiles')
      .upsert(upsertRow, { onConflict: 'user_id' })
      .select('user_id,official_phone_e164').maybeSingle();
    if (error) return json({ error: 'Não foi possível vincular o número oficial. Verifique se a migração do número oficial foi aplicada.' }, 500);
    if (!saved?.user_id) return json({ error: 'Não foi possível confirmar o vínculo do número oficial.' }, 500);
    await recordAdminActivity(authUser.id, profile.name, 'team.phone_linked', 'user', targetId, { officialPhone: officialPhone ? `${officialPhone.slice(0, -4)}****` : null, cleared: clear });
    return json({ ok: true, officialPhone: clear ? null : (saved.official_phone_e164 || officialPhone) });
  }

  if (req.method === 'POST' && path === '/team/role') {
    if (profile.role !== 'masteradmin') return json({ error: 'Somente o MASTERADMIN pode alterar papéis.' }, 403);
    const targetId = String(body?.id || '').trim();
    const nextRole = String(body?.role || '').toLowerCase();
    if (!targetId || !['admin', 'member'].includes(nextRole)) return json({ error: 'Informe uma conta e um papel válido.' }, 400);
    if (targetId === authUser.id || isMasterAdmin(targetId)) return json({ error: 'A conta MASTERADMIN não pode ser rebaixada por esta rota.' }, 403);
    const { data: targetData, error: targetError } = await admin.auth.admin.getUserById(targetId);
    if (targetError || !targetData?.user) return json({ error: 'Conta não encontrada.' }, 404);
    const targetProfile = await getProfile(targetData.user);
    await recordAdminActivity(authUser.id, profile.name, 'team.role_changed', 'user', targetId, { title: 'Alterou o papel da conta', previousRole: targetProfile.role, role: nextRole });
    const { error } = await admin.from('vizzion_profiles').update({ role: nextRole }).eq('user_id', targetId);
    if (error) return json({ error: 'Não foi possível alterar o papel da conta.' }, 500);
    return json({ ok: true, user: { ...targetProfile, role: nextRole } });
  }

  if (path === '/automation-settings') {
    if (req.method === 'GET') {
      const { data, error } = await admin.from('vizzion_automation_settings').select('bot_enabled,updated_at').eq('id', 'main').maybeSingle();
      if (error) return json({ error: 'Não foi possível ler a configuração de automação.' }, 500);
      return json({ botEnabled: data?.bot_enabled === true, updatedAt: data?.updated_at || null });
    }
    if (req.method === 'PUT') {
      if (!hasRole(profile, ADMIN_ROLES)) return json({ error: 'Somente administradores podem alterar a automação.' }, 403);
      if (typeof body?.botEnabled !== 'boolean') return json({ error: 'botEnabled precisa ser booleano.' }, 400);
      const { error } = await admin.from('vizzion_automation_settings').upsert({ id: 'main', bot_enabled: body.botEnabled, updated_by: authUser.id, updated_at: new Date().toISOString() }, { onConflict: 'id' });
      if (error) return json({ error: 'Não foi possível salvar a configuração de automação.' }, 500);
      await recordAdminActivity(authUser.id, profile.name, 'automation.bot.updated', 'automation', 'main', { botEnabled: body.botEnabled });
      return json({ ok: true, botEnabled: body.botEnabled });
    }
  }

  if (path === '/post-media/upload-url' && req.method === 'POST') {
    if (!hasRole(profile, ADMIN_ROLES)) return json({ error: 'Somente administradores podem enviar mídia para publicações.' }, 403);
    const projectId = String(body?.projectId || '').trim().slice(0, 200);
    const name = String(body?.name || 'media').replace(/[\\/]/g, '_').replace(/[^\w.-]/g, '_').slice(0, 120);
    const mimeType = String(body?.mimeType || '').toLowerCase().slice(0, 120);
    const size = Number(body?.size);
    const allowedMimeTypes = new Set([
      'image/jpeg', 'image/png', 'image/webp', 'video/mp4',
      'text/csv', 'text/plain', 'application/pdf',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ]);
    if (!projectId || !name || !allowedMimeTypes.has(mimeType)) return json({ error: 'Projeto, nome ou tipo de mídia inválido.' }, 400);
    if (!Number.isSafeInteger(size) || size <= 0 || size > 50 * 1024 * 1024) return json({ error: 'O arquivo precisa ter entre 1 byte e 50 MB.' }, 413);
    if (!await getAuthorizedProject(projectId, authUser.id, profile.role)) return json({ error: 'Projeto não encontrado ou acesso não autorizado.' }, 403);
    const pathName = `${projectId}/${authUser.id}/${crypto.randomUUID()}-${name}`;
    const { data, error } = await admin.storage.from('vizzion-post-media').createSignedUploadUrl(pathName);
    if (error || !data?.signedUrl || !data?.token) {
      console.error('[post-media/upload-url] signed upload URL failed', error);
      return json({ error: 'Não foi possível iniciar o upload. Verifique se a migração do armazenamento de mídia foi aplicada.' }, 500);
    }
    return json({ path: pathName, signedUrl: data.signedUrl, token: data.token, apiKey: SUPABASE_ANON_KEY, mimeType, size }, 201);
  }

  const postMediaDeleteMatch = /^\/post-media\/(.+)$/.exec(path);
  if (postMediaDeleteMatch && req.method === 'DELETE') {
    if (!hasRole(profile, ADMIN_ROLES)) return json({ error: 'Somente administradores podem remover mídia de publicações.' }, 403);
    let mediaPath = '';
    try { mediaPath = decodeURIComponent(postMediaDeleteMatch[1]); }
    catch { return json({ error: 'Caminho de mídia inválido.' }, 400); }
    const [projectId, ownerId] = mediaPath.split('/');
    if (!projectId || ownerId !== authUser.id || mediaPath.includes('..')) return json({ error: 'A mídia não pertence a este usuário.' }, 403);
    if (!await getAuthorizedProject(projectId, authUser.id, profile.role)) return json({ error: 'Projeto não encontrado ou acesso não autorizado.' }, 403);
    const { error } = await admin.storage.from('vizzion-post-media').remove([mediaPath]);
    if (error) return json({ error: 'Não foi possível remover o arquivo de mídia temporário.' }, 500);
    return json({ ok: true });
  }

  if (path === '/post-schedules' && req.method === 'GET') {
    const { data: state, error: stateError } = await admin.from('vizzion_state').select('state').eq('id', 'main').maybeSingle();
    if (stateError) return json({ error: 'Não foi possível verificar os projetos.' }, 500);
    const allowed = projectIdsForUser(state?.state, authUser.id, profile.role);
    let query = admin.from(SCHEDULE_TABLE).select('*')
      .order('scheduled_for', { ascending: true })
      .order('created_at', { ascending: true })
      .order('id', { ascending: true });
    if (profile.role !== 'masteradmin') {
      if (!allowed.size) return json({ schedules: [] });
      query = query.in('project_id', [...allowed]);
    }
    const { data, error } = await query;
    if (error) return json({ error: 'Não foi possível ler a fila de publicações.' }, 500);
    return json({ schedules: (data || []).map(schedulePublic) });
  }

  if (path === '/post-schedules' && req.method === 'POST') {
    if (!hasRole(profile, ADMIN_ROLES)) return json({ error: 'Somente administradores podem agendar publicações.' }, 403);
    const id = String(body?.id || '').trim().slice(0, 100);
    const projectId = String(body?.projectId || '').trim().slice(0, 200);
    const text = String(body?.text || '').trim().slice(0, 20000);
    const mediaType = body?.mediaType === 'video' ? 'video' : body?.mediaType === 'image' ? 'image' : '';
    const mediaUrl = typeof body?.mediaUrl === 'string' ? body.mediaUrl.slice(0, 2_000_000) : null;
    const mediaPath = typeof body?.mediaPath === 'string' ? body.mediaPath.trim().slice(0, 500) : '';
    const mediaMimeType = String(body?.mediaMimeType || '').toLowerCase().slice(0, 120);
    const mediaName = String(body?.mediaName || '').replace(/[\\/]/g, '_').slice(0, 180);
    const scheduledMs = Date.parse(String(body?.scheduledFor || ''));
    const scheduledFor = Number.isNaN(scheduledMs) ? '' : new Date(scheduledMs).toISOString();
    const networks = Array.isArray(body?.networks)
      ? [...new Set<string>(body.networks.map((network: unknown) => String(network).trim().toLowerCase()).filter(Boolean))].slice(0, 10)
      : [];
    if (!id || !projectId || !text || !mediaType || !networks.length || !scheduledFor || (!mediaPath && !mediaUrl)) return json({ error: 'Dados do agendamento inválidos.' }, 400);
    const supportedNetworks = new Set(['instagram', 'facebook', 'facebook_feed', 'facebook_marketplace', 'tiktok', 'youtube']);
    const unsupportedNetworks = networks.filter((network) => !supportedNetworks.has(network));
    if (unsupportedNetworks.length) return json({ error: `Rede(s) não suportada(s): ${unsupportedNetworks.join(', ')}.` }, 400);
    if ((mediaType === 'image' && networks.includes('youtube')) ||
      (mediaType === 'video' && networks.includes('facebook_marketplace'))) {
      return json({ error: 'O formato de mídia não é compatível com uma ou mais redes selecionadas.' }, 400);
    }
    if (!await getAuthorizedProject(projectId, authUser.id, profile.role)) return json({ error: 'Projeto não encontrado ou acesso não autorizado.' }, 403);
    if (mediaPath && (!mediaPath.startsWith(`${projectId}/${authUser.id}/`) || mediaPath.includes('..'))) return json({ error: 'A mídia enviada não pertence a este projeto ou usuário.' }, 403);
    if (mediaPath && !['image/jpeg', 'image/png', 'image/webp', 'video/mp4'].includes(mediaMimeType)) return json({ error: 'Formato de mídia inválido para publicação.' }, 400);
    const row = {
      id, project_id: projectId, created_by: authUser.id, networks, post_text: text, media_type: mediaType,
      media_url: mediaPath ? null : mediaUrl, media_path: mediaPath || null,
      media_mime_type: mediaPath ? mediaMimeType : null, media_name: mediaPath ? mediaName : null,
      scheduled_for: scheduledFor, status: 'scheduled', updated_at: new Date().toISOString(),
    };
    const { data, error } = await admin.from(SCHEDULE_TABLE).insert(row).select('*').single();
    if (error) return json({ error: 'Não foi possível criar o agendamento.' }, 500);
    await recordAdminActivity(authUser.id, profile.name, 'schedule.created', 'post_schedule', id, { projectId, scheduledFor, networks });
    return json({ schedule: schedulePublic(data) }, 201);
  }

  const scheduleMediaMatch = /^\/post-schedules\/([^/]+)\/media$/.exec(path);
  if (scheduleMediaMatch && req.method === 'GET') {
    const id = decodeURIComponent(scheduleMediaMatch[1]);
    const { data: schedule, error } = await admin.from(SCHEDULE_TABLE).select('id,project_id,media_path,media_url').eq('id', id).maybeSingle();
    if (error || !schedule) return json({ error: 'Agendamento ou mídia não encontrado.' }, 404);
    if (!await getAuthorizedProject(String(schedule.project_id), authUser.id, profile.role)) return json({ error: 'Acesso não autorizado à mídia.' }, 403);
    if (schedule.media_url) return json({ mediaUrl: schedule.media_url });
    if (!schedule.media_path) return json({ error: 'Agendamento não possui mídia armazenada.' }, 404);
    const { data, error: signedError } = await admin.storage.from('vizzion-post-media').createSignedUrl(String(schedule.media_path), 120);
    if (signedError || !data?.signedUrl) {
      console.error('[post-schedules/:id/media] signed download URL failed', signedError);
      return json({ error: 'Não foi possível acessar a mídia privada do agendamento.' }, 500);
    }
    return json({ mediaUrl: data.signedUrl });
  }

  const scheduleMatch = /^\/post-schedules\/([^/]+)$/.exec(path);
  if (scheduleMatch && ['PATCH', 'DELETE'].includes(req.method)) {
    const id = decodeURIComponent(scheduleMatch[1]);
    const { data: current, error: readError } = await admin.from(SCHEDULE_TABLE).select('*').eq('id', id).maybeSingle();
    if (readError || !current) return json({ error: 'Agendamento não encontrado.' }, 404);
    if (!await getAuthorizedProject(String(current.project_id), authUser.id, profile.role)) return json({ error: 'Acesso não autorizado ao agendamento.' }, 403);
    if (req.method === 'DELETE') {
      const { error } = await admin.from(SCHEDULE_TABLE).update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', id);
      if (error) return json({ error: 'Não foi possível cancelar o agendamento.' }, 500);
      await recordAdminActivity(authUser.id, profile.name, 'schedule.cancelled', 'post_schedule', id);
      return json({ ok: true });
    }
    const status = String(body?.status || '');
    if (!['processing', 'published', 'failed', 'scheduled'].includes(status)) return json({ error: 'Status de agendamento inválido.' }, 400);
    const update: any = { status, updated_at: new Date().toISOString() };
    if (body?.networkStatus !== undefined) {
      const supplied = body.networkStatus;
      if (!supplied || typeof supplied !== 'object' || Array.isArray(supplied) || Object.keys(supplied).length > 6) {
        return json({ error: 'Estado por rede invÃ¡lido.' }, 400);
      }
      const allowedNetworks = new Set(['instagram', 'facebook', 'facebook_feed', 'facebook_marketplace', 'tiktok', 'youtube']);
      const allowedNetworkStatuses = new Set(['pending', 'processing', 'processed', 'failed']);
      const invalid = Object.entries(supplied).some(([network, value]) =>
        !allowedNetworks.has(network) || typeof value !== 'string' || !allowedNetworkStatuses.has(value));
      if (invalid) return json({ error: 'O estado por rede contém uma rede ou situação inválida.' }, 400);
      const existing = current.network_status && typeof current.network_status === 'object' && !Array.isArray(current.network_status)
        ? current.network_status : {};
      update.network_status = { ...existing, ...supplied };
    }
    if (body?.lastError !== undefined && status === 'processing') {
      update.last_error = String(body.lastError || '').slice(0, 2000) || null;
    }
    if (status === 'processing') {
      if (current.status !== 'processing') update.attempt_count = Number(current.attempt_count || 0) + 1;
      if (body?.deviceId) update.execution_device_id = String(body.deviceId).slice(0, 160);
    }
    if (status === 'published') update.executed_at = new Date().toISOString();
    if (status === 'failed') update.last_error = String(body?.lastError || 'Falha desconhecida').slice(0, 2000);
    const { data, error } = await admin.from(SCHEDULE_TABLE).update(update).eq('id', id).select('*').single();
    if (error) return json({ error: 'Não foi possível atualizar o agendamento.' }, 500);
    await recordAdminActivity(authUser.id, profile.name, `schedule.${status}`, 'post_schedule', id, { error: update.last_error || null });
    return json({ schedule: schedulePublic(data) });
  }

  if (path === '/remote-admins' && req.method === 'GET') {
    if (!hasRole(profile, ADMIN_ROLES)) return json({ error: 'Somente administradores podem consultar administradores remotos.' }, 403);
    const { data, error } = await admin.from(REMOTE_ADMIN_TABLE).select('id,phone_e164,label,active,locked_until,created_at,updated_at').order('created_at', { ascending: false });
    if (error) return json({ error: 'Não foi possível listar administradores remotos.' }, 500);
    return json({ admins: (data || []).map(remoteAdminPublic) });
  }

  if (path === '/remote-admins' && req.method === 'POST') {
    if (!hasRole(profile, ADMIN_ROLES)) return json({ error: 'Somente administradores podem cadastrar administradores remotos.' }, 403);
    const phone = validPhone(body?.phone); const pin = body?.pin == null || body?.pin === '' ? String(Math.floor(100000 + Math.random() * 900000)) : validRemotePin(body?.pin); const label = String(body?.label || '').trim().slice(0, 100);
    if (!phone) return json({ error: 'Informe número com DDI (ex.: 5524998520677).' }, 400);
    if (!pin) return json({ error: 'PIN inválido.' }, 400);
    const salt = bytesToBase64(crypto.getRandomValues(new Uint8Array(16)));
    const row = { id: crypto.randomUUID(), phone_e164: phone, label, pin_salt: salt, pin_hash: await sha256(`${salt}:${pin}`), active: true, created_by: authUser.id, updated_at: new Date().toISOString() };
    const { data, error } = await admin.from(REMOTE_ADMIN_TABLE).insert(row).select('id,phone_e164,label,active,locked_until,created_at,updated_at').single();
    if (error) return json({ error: 'Não foi possível cadastrar o administrador remoto. Se o número já existir, remova o anterior antes.' }, 500);
    await recordAdminActivity(authUser.id, profile.name, 'remote_admin.created', 'remote_admin', row.id, { phone: `${phone.slice(0, -4)}****` });
    return json({ admin: remoteAdminPublic(data) }, 201);
  }

  const remoteAdminMatch = /^\/remote-admins\/([^/]+)$/.exec(path);
  if (remoteAdminMatch && ['PATCH', 'DELETE'].includes(req.method)) {
    if (!hasRole(profile, ADMIN_ROLES)) return json({ error: 'Somente administradores podem alterar administradores remotos.' }, 403);
    const id = decodeURIComponent(remoteAdminMatch[1]);
    if (req.method === 'DELETE') {
      const { error } = await admin.from(REMOTE_ADMIN_TABLE).delete().eq('id', id);
      if (error) return json({ error: 'Não foi possível remover o administrador remoto.' }, 500);
      await recordAdminActivity(authUser.id, profile.name, 'remote_admin.deleted', 'remote_admin', id);
      return json({ ok: true });
    }
    const update: any = { updated_at: new Date().toISOString() };
    if (typeof body?.active === 'boolean') update.active = body.active;
    if (typeof body?.label === 'string') update.label = body.label.trim().slice(0, 100);
    const pin = body?.pin == null ? '' : validRemotePin(body.pin);
    if (body?.pin != null && !pin) return json({ error: 'O PIN deve ter de 4 a 6 dígitos.' }, 400);
    if (pin) { const salt = bytesToBase64(crypto.getRandomValues(new Uint8Array(16))); update.pin_salt = salt; update.pin_hash = await sha256(`${salt}:${pin}`); update.failed_attempts = 0; update.locked_until = null; }
    const { data, error } = await admin.from(REMOTE_ADMIN_TABLE).update(update).eq('id', id).select('id,phone_e164,label,active,locked_until,created_at,updated_at').single();
    if (error) return json({ error: 'Não foi possível atualizar o administrador remoto.' }, 500);
    await recordAdminActivity(authUser.id, profile.name, 'remote_admin.updated', 'remote_admin', id);
    return json({ admin: remoteAdminPublic(data) });
  }

  if (path === '/remote-admins/verify' && req.method === 'POST') {
    if (!hasRole(profile, ADMIN_ROLES)) return json({ error: 'Operador não autorizado a validar comando remoto.' }, 403);
    const phone = validPhone(body?.phone);
    const variants = phoneVariants(phone);
    const rawPin = String(body?.pin ?? '').trim();
    const pin = rawPin ? validRemotePin(rawPin) : '';
    if (!phone) return json({ error: 'Número inválido.' }, 400);
    if (rawPin && !pin) return json({ error: 'PIN inválido.' }, 400);

    // 1) Admin remoto cadastrado explicitamente (compatibilidade; tolera variações BR 9º dígito/DDI e formatos salvos)
    let remote: any = null;
    for (const v of variants) {
      const { data } = await admin.from(REMOTE_ADMIN_TABLE).select('*').eq('phone_e164', v).maybeSingle();
      if (data) { remote = data; break; }
    }
    if (!remote) {
      const { data: allRemotes } = await admin.from(REMOTE_ADMIN_TABLE).select('*').eq('active', true);
      const vset = new Set(variants);
      remote = (allRemotes || []).find((r: any) => phoneVariants(r.phone_e164).some((x) => vset.has(x))) || null;
    }
    if (remote && remote.active) {
      if (!pin) {
        await admin.from(REMOTE_ADMIN_TABLE).update({ updated_at: new Date().toISOString() }).eq('id', remote.id);
        await recordAdminActivity(authUser.id, profile.name, 'remote_admin.connected_by_contact', 'remote_admin', remote.id, { phone: `${phone.slice(0, -4)}****` });
        return json({ ok: true, admin: remoteAdminPublic(remote), mode: 'contact' });
      }
      const now = Date.now();
      if (remote.locked_until && Date.parse(remote.locked_until) > now) return json({ error: 'PIN temporariamente bloqueado. Tente mais tarde.' }, 429);
      const correct = (await sha256(`${remote.pin_salt}:${pin}`)) === remote.pin_hash;
      if (!correct) {
        const attempts = Number(remote.failed_attempts || 0) + 1;
        const lockedUntil = attempts >= 5 ? new Date(now + 15 * 60_000).toISOString() : null;
        await admin.from(REMOTE_ADMIN_TABLE).update({ failed_attempts: attempts >= 5 ? 0 : attempts, locked_until: lockedUntil, updated_at: new Date().toISOString() }).eq('id', remote.id);
        await recordAdminActivity(authUser.id, profile.name, 'remote_admin.verify_failed', 'remote_admin', remote.id, { phone: `${phone.slice(0, -4)}****` });
        return json({ error: 'PIN inválido.' }, 403);
      }
      await admin.from(REMOTE_ADMIN_TABLE).update({ failed_attempts: 0, locked_until: null, updated_at: new Date().toISOString() }).eq('id', remote.id);
      await recordAdminActivity(authUser.id, profile.name, 'remote_admin.verified', 'remote_admin', remote.id, { phone: `${phone.slice(0, -4)}****` });
      return json({ ok: true, admin: remoteAdminPublic(remote), mode: 'pin' });
    }

    // 2) Número oficial da conta (admin/operador) — identificação fixa por contato.
    try {
      let account: any = null;
      for (const v of variants) {
        const { data } = await admin.from('vizzion_profiles').select('user_id,display_name,role,official_phone_e164').eq('official_phone_e164', v).maybeSingle();
        if (data?.user_id) { account = data; break; }
      }
      if (!account) {
        const { data: profs } = await admin.from('vizzion_profiles').select('user_id,display_name,role,official_phone_e164').not('official_phone_e164', 'is', null);
        const vset = new Set(variants);
        account = (profs || []).find((p: any) => phoneVariants(p.official_phone_e164).some((x) => vset.has(x))) || null;
      }
      if (account?.user_id) {
        let accRole = effectiveRole(account.user_id, account.role);
        if (accRole === 'member') {
          try {
            const { data: u } = await admin.auth.admin.getUserById(account.user_id);
            if (u?.user) accRole = effectiveRole(account.user_id, account.role, u.user.email);
          } catch (_) {}
        }
        if (account.user_id === authUser.id && (profile.role === 'masteradmin' || profile.role === 'admin')) {
          accRole = profile.role;
        }
        if (accRole === 'admin' || accRole === 'masteradmin') {
          try {
            await recordAdminActivity(authUser.id, profile.name, 'remote_admin.connected_official_account', 'user', account.user_id, { phone: `${phone.slice(0, -4)}****` });
          } catch (_) {}
          return json({ ok: true, admin: { id: account.user_id, phone: account.official_phone_e164 || phone, label: account.display_name || 'Conta oficial', active: true, officialAccount: true, role: accRole }, mode: 'official_account' });
        }
      }
    } catch (e) { console.warn('[remote-admins/verify] official account lookup', e); }

    const masked = `${phone.slice(0, 2)}****${phone.slice(-4)}`;
    return json({ error: `Número ${masked} não está cadastrado como admin/conta oficial autorizada. Vincule o número oficial na conta (Equipe) ou cadastre em Admins Remotos (com DDI, só dígitos).` }, 403);
  }
  if (req.method === 'GET' && path === '/state') {
    const { data, error } = await admin.from('vizzion_state').select('state').eq('id', 'main').maybeSingle();
    if (error) return json({ error: 'Falha ao ler estado compartilhado.' }, 500);
    return json(filterStateForUser(data?.state || {}, authUser.id, profile.role));
  }
  if (req.method === 'PUT' && path === '/state') {
    const incoming = body && typeof body === 'object' ? structuredClone(body) : {};
    delete incoming.users;
    const { data: current, error: readError } = await admin.from('vizzion_state').select('state').eq('id', 'main').maybeSingle();
    if (readError) return json({ error: 'Falha ao consultar estado.' }, 500);
    const currentState = current?.state || {};
    const allowedCurrentProjectIds = projectIdsForUser(currentState, authUser.id, profile.role);
    const incomingProjectIds = new Set((Array.isArray(incoming.projects) ? incoming.projects : []).map((p: any) => String(p?.id || '')));
    const memberProjectSetChanged = [...allowedCurrentProjectIds].some((id) => !incomingProjectIds.has(id)) ||
      [...incomingProjectIds].some((id) => !allowedCurrentProjectIds.has(id));
    if (profile.role === 'member' && memberProjectSetChanged) {
      return json({ error: 'MEMBERs não podem criar ou excluir projetos.' }, 403);
    }
    if (profile.role !== 'masteradmin' && unauthorizedMemberChanges(currentState, incoming)) {
      await recordAdminActivity(authUser.id, profile.name, 'state.membership_change_denied', 'state', 'main', { title: 'Tentativa não autorizada de alterar membros de projeto', role: profile.role });
      return json({ error: 'Somente o MASTERADMIN pode alterar os membros dos projetos.' }, 403);
    }
    if (Number(incoming.updatedAt || 0) < Number(currentState.updatedAt || 0)) return json({ ok: true, skipped: true, reason: 'estado remoto mais recente' });
    const nextState = mergeStateForUser(currentState, incoming, authUser.id, profile.role);
    const deletedProjectIds = profile.role === 'admin' || profile.role === 'masteradmin'
      ? (Array.isArray(currentState.projects) ? currentState.projects : []).map((p: any) => String(p?.id || '')).filter((id: string) => !new Set((nextState.projects || []).map((p: any) => String(p?.id || ''))).has(id))
      : [];
    if (deletedProjectIds.length) {
      await recordAdminActivity(authUser.id, profile.name, 'project.deleted', 'project', deletedProjectIds.join(','), { title: 'Excluiu projeto(s)' });
      const { error: credentialError } = await admin.from(AI_CREDENTIAL_TABLE).delete().in('project_id', deletedProjectIds);
      if (credentialError) return json({ error: 'Não foi possível remover as credenciais dos projetos excluídos.' }, 500);
      const { error: shopeeCredentialError } = await admin.from(SHOPEE_CREDENTIAL_TABLE).delete().in('project_id', deletedProjectIds);
      if (shopeeCredentialError) return json({ error: 'Não foi possível remover as credenciais Shopee dos projetos excluídos.' }, 500);
    }
    const { error } = await admin.from('vizzion_state').upsert({ id: 'main', state: nextState, updated_at: new Date().toISOString() }, { onConflict: 'id' });
    if (error) return json({ error: 'Falha ao salvar estado compartilhado.' }, 500);
    if (profile.role === 'masteradmin' && unauthorizedMemberChanges(currentState, nextState)) {
      await recordAdminActivity(authUser.id, profile.name, 'project.members.updated', 'state', 'main', { title: 'Atualizou membros de projetos' });
    }
    return json({ ok: true });
  }

  if (req.method === 'GET' && path === '/products') {
    // Pagina para não truncar catálogos grandes no limite padrão do Supabase (ex.: 5.672 produtos).
    const all: any[] = [];
    const pageSize = 1000;
    const { data: state } = await admin.from('vizzion_state').select('state').eq('id', 'main').maybeSingle();
    const allowed = projectIdsForUser(state?.state, authUser.id, profile.role);
    const requestedProjectId = String(url.searchParams.get('projectId') || '').trim();
    if (requestedProjectId && profile.role !== 'masteradmin' && !allowed.has(requestedProjectId)) {
      return json({ error: 'Projeto não encontrado ou acesso não autorizado.' }, 403);
    }
    const projectId = requestedProjectId || '';
    for (let offset = 0; ; offset += pageSize) {
      let query = admin.from('vizzion_products').select('product_data,project_id').order('title').range(offset, offset + pageSize - 1);
      if (projectId) query = query.eq('project_id', projectId);
      else if (profile.role !== 'masteradmin' && allowed.size) query = query.in('project_id', [...allowed]);
      else if (profile.role !== 'masteradmin') return json({ products: [] });
      const { data, error } = await query;
      if (error) return json({ error: 'Falha ao ler produtos.' }, 500);
      const page = data || [];
      all.push(...page);
      if (page.length < pageSize) break;
    }
    const products = all.map((r: any) => r.product_data).filter((product: any) => {
      const projectId = String(product?.projectId || '');
      return profile.role === 'masteradmin' || (profile.role === 'admin' && !projectId) || allowed.has(projectId);
    });
    return json({ products });
  }
  if (req.method === 'DELETE' && path === '/products') {
    if (!hasRole(profile, ADMIN_ROLES)) return json({ error: 'Somente administradores podem limpar o cat?logo.' }, 403);
    const projectId = String(body?.projectId || '').trim();
    if (!projectId) return json({ error: 'Informe o projeto para limpar o cat?logo.' }, 400);
    const { data: stateRow, error: stateReadError } = await admin.from('vizzion_state').select('state').eq('id', 'main').maybeSingle();
    if (stateReadError || !stateRow?.state) return json({ error: 'N?o foi poss?vel validar o projeto.' }, 500);
    const allowed = projectIdsForUser(stateRow.state, authUser.id, profile.role);
    if (profile.role !== 'masteradmin' && !allowed.has(projectId)) return json({ error: 'Projeto n?o encontrado ou acesso n?o autorizado.' }, 403);
    const { data: result, error } = await admin.rpc('vizzion_clear_catalog_project', { p_project_id: projectId });
    if (error) {
      console.error('catalog clear RPC failed', error.code, error.message, error.details, error.hint);
      return json({ error: `Falha ao apagar os produtos e cupons do projeto (${error.code || 'sem código'}): ${error.message}` }, 500);
    }
    return json({ ok: true, deletedCount: Number(result?.deletedCount || 0) });
  }
  if (req.method === 'POST' && path === '/products/import') {
    if (!hasRole(profile, ADMIN_ROLES)) return json({ error: 'MEMBERs não podem importar ou substituir catálogos.' }, 403);
    const projectId = String(body?.projectId || '').trim();
    const products = Array.isArray(body?.products) ? body.products : [];
    const finalize = body?.finalize === true;
    const productIds = Array.isArray(body?.productIds) ? body.productIds.map((id: unknown) => String(id)).filter(Boolean) : [];
    if (!projectId) return json({ error: 'Selecione um projeto para importar o catálogo.' }, 400);
    if (!products.length || products.length > 500) return json({ error: 'Envie um lote entre 1 e 500 produtos.' }, 400);
    if (finalize && !productIds.length) return json({ error: 'A finalização precisa confirmar os produtos importados.' }, 400);
    const { data: state } = await admin.from('vizzion_state').select('state').eq('id', 'main').maybeSingle();
    const allowed = projectIdsForUser(state?.state, authUser.id, profile.role);
    if (profile.role !== 'masteradmin' && !allowed.has(projectId)) {
      return json({ error: 'ADMIN só pode operar catálogos de projetos autorizados.' }, 403);
    }
    if (products.some((product: any) => String(product?.projectId || '') !== projectId)) {
      return json({ error: 'Todos os produtos do lote precisam pertencer ao projeto selecionado.' }, 400);
    }
    const categoryNames = products.some((product: any) => {
      const category = String(product?.category || '').trim().toLocaleLowerCase('pt-BR');
      return (!category || category === 'shopee') && (Array.isArray(product?.shopeeCategoryIds) || Array.isArray(product?.shopeeOffer?.productCatIds));
    }) ? await getShopeeCategoryNames() : new Map<string, string>();
    const normalizedProducts = products.map((product: any) => withShopeeCategory(product, categoryNames));
    const rows = normalizedProducts.filter((p: any) => p && p.id != null && (p.title || p.name)).map((p: any) => {
      const title = String(p.title || p.name || '');
      const category = String(p.category || '');
      return {
        id: `${projectId}:${String(p.id)}`,
        project_id: projectId,
        title,
        category,
        search_text: norm(`${title} ${category}`),
        product_data: p,
        updated_at: new Date().toISOString(),
      };
    });
    if (!rows.length) return json({ error: 'O lote não contém produtos válidos.' }, 400);
    const { error: upsertError } = await admin.from('vizzion_products').upsert(rows, { onConflict: 'id' });
    if (upsertError) return json({ error: 'Falha ao salvar o lote do catálogo.' }, 500);
    if (finalize) {
      const keepIds = new Set(productIds.map((id: string) => `${projectId}:${id}`));
      const staleIds: string[] = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await admin.from('vizzion_products').select('id').eq('project_id', projectId).range(offset, offset + 999);
        if (error) return json({ error: 'Lote salvo, mas não foi possível finalizar a substituição do catálogo.' }, 500);
        const page = data || [];
        staleIds.push(...page.map((row: any) => String(row.id)).filter((id: string) => !keepIds.has(id)));
        if (page.length < 1000) break;
      }
      for (let offset = 0; offset < staleIds.length; offset += 500) {
        const { error } = await admin.from('vizzion_products').delete().in('id', staleIds.slice(offset, offset + 500));
        if (error) return json({ error: 'Lote salvo, mas não foi possível remover versões antigas do catálogo.' }, 500);
      }
    }
    return json({ ok: true, count: rows.length, finalized: finalize });
  }
  if (req.method === 'PUT' && path === '/products') {
    if (!hasRole(profile, ADMIN_ROLES)) return json({ error: 'MEMBERs não podem importar ou substituir catálogos.' }, 403);
    const products = Array.isArray(body?.products) ? body.products : [];
    if (!products.length) return json({ error: 'A substituição vazia do catálogo é bloqueada; nenhum dado foi removido.' }, 400);
    if (products.length > 50000) return json({ error: 'Catálogo muito grande; divida a importação.' }, 413);
    const { data: state } = await admin.from('vizzion_state').select('state').eq('id', 'main').maybeSingle();
    const allowed = projectIdsForUser(state?.state, authUser.id, profile.role);
    if (profile.role !== 'masteradmin' && products.some((product: any) => !product?.projectId || !allowed.has(String(product.projectId)))) {
      return json({ error: 'ADMIN só pode operar catálogos de projetos autorizados.' }, 403);
    }
    const categoryNames = products.some((product: any) => {
      const category = String(product?.category || '').trim().toLocaleLowerCase('pt-BR');
      return (!category || category === 'shopee') && (Array.isArray(product?.shopeeCategoryIds) || Array.isArray(product?.shopeeOffer?.productCatIds));
    }) ? await getShopeeCategoryNames() : new Map<string, string>();
    const normalizedProducts = products.map((product: any) => withShopeeCategory(product, categoryNames));
    const rows = normalizedProducts.filter((p: any) => p && p.id != null && (p.title || p.name)).map((p: any) => {
      const title = String(p.title || p.name || '');
      const category = String(p.category || '');
      return {
        id: String(p.id),
        project_id: String(p.projectId || ''),
        title,
        category,
        search_text: norm(`${title} ${category}`),
        product_data: p,
        updated_at: new Date().toISOString(),
      };
    });
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await admin.from('vizzion_products').upsert(rows.slice(i, i + 500), { onConflict: 'id' });
      if (error) return json({ error: 'Falha ao salvar catálogo.' }, 500);
    }
    return json({ ok: true, count: rows.length });
  }
  if (req.method === 'POST' && path === '/search') {
    const query = String(body?.query || '');
    const limit = Math.max(1, Math.min(50, Number(body?.limit || 6)));
    const requestedProjectId = String(body?.projectId || '').trim();
    const requestedCategory = String(body?.category || '').trim();
    const titleOnly = body?.titleOnly === true;
    const excludeTerms = Array.isArray(body?.excludeTerms)
      ? body.excludeTerms.map((term: unknown) => norm(term)).filter((term: string) => term.length > 1 && term.length < 50).slice(0, 12)
      : [];
    const all: any[] = [];
    const pageSize = 1000;
    const { data: state } = await admin.from('vizzion_state').select('state').eq('id', 'main').maybeSingle();
    const allowed = projectIdsForUser(state?.state, authUser.id, profile.role);
    if (requestedProjectId && profile.role !== 'masteradmin' && !allowed.has(requestedProjectId)) {
      return json({ error: 'Projeto não encontrado ou acesso não autorizado.' }, 403);
    }
    const searchProjectIds = requestedProjectId ? [requestedProjectId] : [...allowed];
    if (profile.role !== 'masteradmin' && !searchProjectIds.length) return json({ products: [], searched: 0 });
    for (let offset = 0; ; offset += pageSize) {
      let productsQuery = admin.from('vizzion_products').select('product_data,project_id,title,category,search_text').range(offset, offset + pageSize - 1);
      if (requestedProjectId || profile.role !== 'masteradmin') productsQuery = productsQuery.in('project_id', searchProjectIds);
      if (requestedCategory) productsQuery = productsQuery.eq('category', requestedCategory);
      const { data, error } = await productsQuery;
      if (error) return json({ error: 'Falha na busca de produtos.' }, 500);
      const page = data || [];
      all.push(...page);
      if (page.length < pageSize) break;
    }
    const visible = all.filter((row: any) => {
      const projectId = String(row.project_id || row.product_data?.projectId || '');
      return profile.role === 'masteradmin' || allowed.has(projectId);
    });
    const toks = norm(query).split(/\W+/).filter(t => t.length > 2);
    const products = visible.filter((row: any) => {
      if (!excludeTerms.length) return true;
      const title = norm(row.title);
      return !excludeTerms.some((term: string) => title.includes(term));
    }).map((row: any) => {
      const title = norm(row.title);
      const category = norm(row.category);
      const titleMatches = toks.filter(t => title.includes(t)).length;
      const categoryMatches = toks.filter(t => category.includes(t)).length;
      return { p: row.product_data, score: titleOnly ? titleMatches : titleMatches * 3 + categoryMatches };
    })
      .filter((x: any) => x.score > 0).sort((a: any, b: any) => b.score - a.score).slice(0, limit).map((x: any) => x.p);
    return json({ products, searched: visible.length });
  }
  if (req.method === 'POST' && path === '/activity') {
    const action = String(body?.action || '').slice(0, 80);
    if (!action) return json({ error: 'Ação ausente.' }, 400);
    if (/^(team\.|user\.|project\.members\.|state\.membership)/.test(action)) {
      return json({ error: 'Ações administrativas são registradas exclusivamente pelo backend.' }, 403);
    }
    const details = body?.details && typeof body.details === 'object' ? body.details : {};
    const { data, error } = await admin.from('vizzion_activity_log').insert({ user_id: authUser.id, action, entity_type: String(body?.entity_type || 'general').slice(0, 80), entity_id: body?.entity_id ? String(body.entity_id).slice(0, 120) : null, details }).select('id').single();
    if (error) return json({ error: 'Falha ao registrar atividade. Verifique a tabela vizzion_activity_log.' }, 500);
    return json({ ok: true, id: data.id });
  }
  if (req.method === 'GET' && path === '/activity') {
    const limit = Math.max(1, Math.min(100, Number(url.searchParams.get('limit') || 100)));
    const { data, error } = await admin.from('vizzion_activity_log').select('id,user_id,action,entity_type,entity_id,details,created_at').order('created_at', { ascending: false }).limit(limit);
    if (error) return json({ error: 'Falha ao ler histórico. Verifique a tabela vizzion_activity_log.' }, 500);
    const ids = [...new Set((data || []).map((x: any) => x.user_id).filter(Boolean))];
    let profiles: any[] = [];
    if (ids.length) { const r = await admin.from('vizzion_profiles').select('user_id,display_name').in('user_id', ids); if (!r.error) profiles = r.data || []; }
    const names = new Map(profiles.map((p: any) => [p.user_id, p.display_name]));
    return json({ activity: (data || []).map((a: any) => ({ ...a, display_name: names.get(a.user_id) || 'Integrante', action_label: labels[a.action] || a.action })) });
  }
  return json({ error: `Rota não encontrada: ${req.method} ${path}` }, 404);
});
