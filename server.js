// server.js — Servidor Node.js / Express para o Centro de Comando Vizzion
// Binds to 0.0.0.0:3000 in accordance with AI Studio web runtime constraints.
// Integrates API endpoints with Supabase or provides in-memory fallback if credentials are absent.

const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const PORT = process.env.PORT || 3000;
const HOST = '0.0.0.0';

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

const hasSupabaseConfig = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY && SUPABASE_SERVICE_ROLE_KEY);

let publicAuth = null;
let admin = null;

if (hasSupabaseConfig) {
  try {
    const { createClient } = require('@supabase/supabase-js');
    publicAuth = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    console.log('[Vizzion Backend] Conectado ao Supabase:', SUPABASE_URL);
  } catch (err) {
    console.warn('[Vizzion Backend] Falha ao inicializar cliente Supabase, usando armazenamento em memória:', err.message);
  }
} else {
  console.log('[Vizzion Backend] Credenciais Supabase não fornecidas nas variáveis de ambiente.');
  console.log('[Vizzion Backend] Operando em modo de demonstração/local com persistência em memória.');
}

// In-memory fallback data store
const inMemoryStore = {
  users: [
    { id: 'usr-admin-1', name: 'Administrador', email: 'admin@vizzion.com', role: 'masteradmin' },
    { id: 'usr-raphael-2', name: 'Raphael Corsini', email: 'raphael@vizzion.com', role: 'admin' },
    { id: 'usr-member-3', name: 'Integrante', email: 'membro@vizzion.com', role: 'member' }
  ],
  sessions: new Map(),
  state: {
    general: {
      stages: [
        { id: 'stg-1', title: 'Definir produtos em destaque da semana', status: 'todo', urgency: 'yellow' },
        { id: 'stg-2', title: 'Revisar legendas e tags de afiliados', status: 'doing', urgency: 'green' },
        { id: 'stg-3', title: 'Atualizar planilhas de catálogo', status: 'done', urgency: 'green' }
      ],
      note: 'Bem-vindo ao Centro de Comando Vizzion.',
      messages: []
    },
    projects: [
      {
        id: 'proj-meli',
        name: 'Mercado Livre',
        bio: 'Operação de afiliados Mercado Livre Brasil.',
        logo: '',
        dailyPosts: 3,
        tasksPerDay: 2,
        memberIds: ['usr-admin-1', 'usr-raphael-2'],
        stages: [
          { id: 'stg-ml-1', title: 'Postar achados de eletrônicos no Instagram', status: 'doing', urgency: 'red' },
          { id: 'stg-ml-2', title: 'Enviar lista de transmissão WhatsApp', status: 'todo', urgency: 'yellow' }
        ],
        accounts: [
          { id: 'acc-wa-1', type: 'whatsapp', label: 'Lista VIP Ofertas', items: 'Grupo VIP Meli\nAchadinhos Brasil' }
        ],
        tools: [],
        bot: { brand: 'Achadinhos Meli', persona: 'Rápido, prestativo e simpático.' }
      },
      {
        id: 'proj-shopee',
        name: 'Shopee',
        bio: 'Afiliados Shopee Cupons e Ofertas.',
        logo: '',
        dailyPosts: 2,
        tasksPerDay: 2,
        memberIds: ['usr-admin-1', 'usr-raphael-2', 'usr-member-3'],
        stages: [
          { id: 'stg-shp-1', title: 'Separar produtos com cupom de frete grátis', status: 'todo', urgency: 'yellow' }
        ],
        accounts: [],
        tools: [],
        bot: { brand: 'Achados Shopee', persona: 'Divertido e focado em economia.' }
      }
    ],
    tasks: [],
    postsLog: [],
    activityLog: [],
    lastGen: '',
    updatedAt: Date.now()
  },
  products: [
    { id: 'MLB1', title: 'Cadeira Gamer Ergonômica Preta', price: 899.9, oldPrice: 1299.0, url: 'https://exemplo.com/cadeira', image: '', category: 'cadeira escritório gamer', store: 'Mercado Livre', sales: 1200, rating: 4.7, projectId: 'proj-meli' },
    { id: 'MLB2', title: 'Mesa de Escritório 120cm', price: 349.9, oldPrice: 499.0, url: 'https://exemplo.com/mesa', image: '', category: 'mesa escritório', store: 'Mercado Livre', sales: 800, rating: 4.5, projectId: 'proj-meli' },
    { id: 'SHP1', title: 'Fone Bluetooth com Cancelamento de Ruído', price: 129.9, oldPrice: 219.0, url: 'https://exemplo.com/fone', image: '', category: 'fone áudio', store: 'Shopee', sales: 5400, rating: 4.6, projectId: 'proj-shopee' },
    { id: 'SHP2', title: 'Luminária LED de Mesa Articulada', price: 59.9, oldPrice: 99.9, url: 'https://exemplo.com/luminaria', image: '', category: 'iluminação quarto escritório', store: 'Shopee', sales: 2100, rating: 4.8, projectId: 'proj-shopee' },
    { id: 'MLB3', title: 'Cama Box Solteiro com Colchão', price: 699.0, oldPrice: 999.0, url: 'https://exemplo.com/cama', image: '', category: 'cama quarto solteiro', store: 'Mercado Livre', sales: 300, rating: 4.4, projectId: 'proj-meli' },
    { id: 'MLB4', title: 'Guarda-roupa 6 Portas', price: 849.0, oldPrice: 1190.0, url: 'https://exemplo.com/guardaroupa', image: '', category: 'guarda-roupa quarto', store: 'Mercado Livre', sales: 210, rating: 4.3, projectId: 'proj-meli' }
  ],
  activity: [
    {
      id: 'act-init-1',
      user_id: 'usr-admin-1',
      display_name: 'Administrador',
      action: 'login',
      action_label: 'Entrou na Vizzion',
      entity_type: 'session',
      entity_id: 'usr-admin-1',
      details: { title: 'Sistema inicializado' },
      created_at: new Date(Date.now() - 3600000).toISOString()
    }
  ]
};

const app = express();
app.disable('x-powered-by');
app.use(cors());
app.use(express.json({ limit: '30mb' }));

// Helper to extract display name
const safeName = (u) => String(u?.user_metadata?.display_name || u?.user_metadata?.full_name || u?.email || 'Integrante').trim().slice(0, 100);

async function getProfileSupabase(user) {
  const display_name = safeName(user).split('@')[0] || 'Integrante';
  const { data, error } = await admin.from('vizzion_profiles').upsert(
    { user_id: user.id, display_name, role: 'member' },
    { onConflict: 'user_id', ignoreDuplicates: true }
  ).select('user_id,display_name,role').maybeSingle();

  if (error) throw error;
  if (data) return { id: user.id, name: data.display_name, email: user.email || '', role: data.role || 'member' };

  const { data: existing, error: readError } = await admin.from('vizzion_profiles').select('user_id,display_name,role').eq('user_id', user.id).single();
  if (readError) throw readError;
  return { id: user.id, name: existing.display_name || display_name, email: user.email || '', role: existing.role || 'member' };
}

// -------------------------------------------------------------
// Health Check
// -------------------------------------------------------------
app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'vizzion-centro-de-comando',
    supabaseConnected: Boolean(admin),
    mode: admin ? 'production-supabase' : 'in-memory-fallback'
  });
});

// -------------------------------------------------------------
// Auth Routes: Login, Refresh, Me
// -------------------------------------------------------------
app.post(['/auth/login', '/functions/v1/vizzion-api/auth/login'], async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!email || !password) {
    return res.status(400).json({ error: 'Informe e-mail e senha.' });
  }

  // If Supabase is connected, use real Supabase Auth
  if (publicAuth && admin) {
    try {
      const { data, error } = await publicAuth.auth.signInWithPassword({ email, password });
      if (error || !data?.session || !data?.user) {
        return res.status(401).json({ error: 'E-mail ou senha incorretos, ou conta ainda não confirmada.' });
      }
      const profile = await getProfileSupabase(data.user);
      return res.json({ session: data.session, profile });
    } catch (e) {
      console.error('profile on login error:', e.message);
      return res.status(500).json({ error: 'Login realizado, mas não foi possível carregar o perfil.' });
    }
  }

  // In-memory fallback authentication
  let existingUser = inMemoryStore.users.find(u => u.email.toLowerCase() === email);
  if (!existingUser) {
    existingUser = {
      id: 'usr-' + Math.random().toString(36).slice(2, 8),
      name: email.split('@')[0],
      email: email,
      role: inMemoryStore.users.length === 0 ? 'masteradmin' : 'admin'
    };
    inMemoryStore.users.push(existingUser);
  }

  const token = 'vizzion_tok_' + Math.random().toString(36).slice(2) + Date.now();
  const session = {
    access_token: token,
    refresh_token: 'refr_' + token,
    expires_at: Math.floor(Date.now() / 1000) + 86400 * 7,
    user: { id: existingUser.id, email: existingUser.email }
  };
  inMemoryStore.sessions.set(token, existingUser);

  inMemoryStore.activity.unshift({
    id: 'act-' + Math.random().toString(36).slice(2, 8),
    user_id: existingUser.id,
    display_name: existingUser.name,
    action: 'login',
    action_label: 'Entrou na Vizzion',
    entity_type: 'session',
    entity_id: existingUser.id,
    details: { title: 'Entrou na Vizzion' },
    created_at: new Date().toISOString()
  });

  return res.json({
    session,
    profile: existingUser
  });
});

app.post(['/auth/refresh', '/functions/v1/vizzion-api/auth/refresh'], async (req, res) => {
  const refresh_token = String(req.body?.refresh_token || '');
  if (!refresh_token) return res.status(400).json({ error: 'Token de renovação ausente.' });

  if (publicAuth && admin) {
    try {
      const { data, error } = await publicAuth.auth.refreshSession({ refresh_token });
      if (error || !data?.session || !data?.user) {
        return res.status(401).json({ error: 'Sessão expirada. Entre novamente.' });
      }
      const profile = await getProfileSupabase(data.user);
      return res.json({ session: data.session, profile });
    } catch (e) {
      return res.status(500).json({ error: 'Não foi possível carregar o perfil.' });
    }
  }

  const user = inMemoryStore.users[0];
  const token = 'vizzion_tok_' + Math.random().toString(36).slice(2) + Date.now();
  const session = {
    access_token: token,
    refresh_token,
    expires_at: Math.floor(Date.now() / 1000) + 86400 * 7,
    user: { id: user.id, email: user.email }
  };
  inMemoryStore.sessions.set(token, user);
  return res.json({ session, profile: user });
});

// -------------------------------------------------------------
// Authentication Middleware for Protected Routes
// -------------------------------------------------------------
const authMiddleware = async (req, res, next) => {
  const authHeader = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);

  if (admin && publicAuth) {
    if (!match) return res.status(401).json({ error: 'Entre com sua conta Vizzion.' });
    const { data, error } = await admin.auth.getUser(match[1]);
    if (error || !data?.user) return res.status(401).json({ error: 'Sessão inválida ou expirada.' });
    req.authUser = data.user;
    try {
      req.profile = await getProfileSupabase(data.user);
    } catch (e) {
      return res.status(500).json({ error: 'Não foi possível carregar o perfil.' });
    }
    return next();
  }

  // Fallback mode
  if (match && inMemoryStore.sessions.has(match[1])) {
    const usr = inMemoryStore.sessions.get(match[1]);
    req.authUser = { id: usr.id, email: usr.email };
    req.profile = usr;
  } else {
    // Default to first user in fallback mode
    const usr = inMemoryStore.users[0];
    req.authUser = { id: usr.id, email: usr.email };
    req.profile = usr;
  }
  next();
};

app.get(['/auth/me', '/functions/v1/vizzion-api/auth/me'], authMiddleware, (req, res) => {
  res.json({ profile: req.profile });
});

// -------------------------------------------------------------
// Team Routes
// -------------------------------------------------------------
app.get(['/team', '/functions/v1/vizzion-api/team'], authMiddleware, async (_req, res) => {
  if (admin) {
    const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (error) return res.status(500).json({ error: 'Não foi possível listar a equipe.' });
    const users = [];
    for (const u of (data?.users || [])) {
      if (u.deleted_at) continue;
      try { users.push(await getProfileSupabase(u)); } catch (e) {}
    }
    users.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'pt-BR'));
    return res.json({ users });
  }

  res.json({ users: inMemoryStore.users });
});

app.post(['/team', '/functions/v1/vizzion-api/team'], authMiddleware, async (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 100);
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (name.length < 2) return res.status(400).json({ error: 'Informe o nome da pessoa (mínimo de 2 caracteres).' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Informe um e-mail válido.' });
  if (password.length < 8) return res.status(400).json({ error: 'A senha inicial precisa ter pelo menos 8 caracteres.' });

  if (admin) {
    const { data, error } = await admin.auth.admin.createUser({
      email, password, email_confirm: true,
      user_metadata: { display_name: name, full_name: name }
    });
    if (error) {
      const msg = /already|registered|exists/i.test(error.message || '') ? 'Já existe uma conta com esse e-mail.' : 'Não foi possível criar a conta.';
      return res.status(400).json({ error: msg });
    }
    try {
      const profile = await getProfileSupabase(data.user);
      await admin.from('vizzion_activity_log').insert({
        user_id: req.authUser.id, action: 'team.created', entity_type: 'user', entity_id: data.user.id,
        details: { title: `Cadastrou ${name}`, email }
      });
      return res.status(201).json({ ok: true, user: profile, message: 'Conta criada com sucesso.' });
    } catch (e) {
      return res.status(201).json({ ok: true, user: { id: data.user.id, name, email, role: 'member' } });
    }
  }

  const newUser = { id: 'usr-' + Math.random().toString(36).slice(2, 8), name, email, role: 'member' };
  inMemoryStore.users.push(newUser);
  res.status(201).json({ ok: true, user: newUser, message: 'Conta criada com sucesso.' });
});

app.post(['/team/delete', '/functions/v1/vizzion-api/team/delete'], authMiddleware, async (req, res) => {
  const id = String(req.body?.id || '');
  if (!id) return res.status(400).json({ error: 'ID ausente.' });

  if (admin) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) return res.status(500).json({ error: 'Não foi possível excluir a conta.' });
    return res.json({ ok: true });
  }

  inMemoryStore.users = inMemoryStore.users.filter(u => u.id !== id);
  res.json({ ok: true });
});

// -------------------------------------------------------------
// State Management Routes
// -------------------------------------------------------------
app.get(['/state', '/functions/v1/vizzion-api/state'], authMiddleware, async (_req, res) => {
  if (admin) {
    const { data, error } = await admin.from('vizzion_state').select('state').eq('id', 'main').maybeSingle();
    if (error) return res.status(500).json({ error: 'Falha ao ler estado compartilhado.' });
    return res.json(data?.state || {});
  }

  res.json(inMemoryStore.state);
});

app.put(['/state', '/functions/v1/vizzion-api/state'], authMiddleware, async (req, res) => {
  const incoming = req.body && typeof req.body === 'object' ? req.body : {};
  delete incoming.users;

  if (admin) {
    const { data: current, error: readError } = await admin.from('vizzion_state').select('state').eq('id', 'main').maybeSingle();
    if (readError) return res.status(500).json({ error: 'Falha ao consultar estado.' });
    if (Number(incoming.updatedAt || 0) < Number(current?.state?.updatedAt || 0)) {
      return res.json({ ok: true, skipped: true, reason: 'estado remoto mais recente' });
    }
    const { error } = await admin.from('vizzion_state').upsert({ id: 'main', state: incoming, updated_at: new Date().toISOString() }, { onConflict: 'id' });
    if (error) return res.status(500).json({ error: 'Falha ao salvar estado compartilhado.' });
    return res.json({ ok: true });
  }

  inMemoryStore.state = { ...inMemoryStore.state, ...incoming, updatedAt: Date.now() };
  res.json({ ok: true });
});

// -------------------------------------------------------------
// Catalog / Products Routes
// -------------------------------------------------------------
app.get(['/products', '/functions/v1/vizzion-api/products'], authMiddleware, async (_req, res) => {
  if (admin) {
    const all = [];
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await admin.from('vizzion_products').select('product_data').order('title').range(offset, offset + pageSize - 1);
      if (error) return res.status(500).json({ error: 'Falha ao ler produtos.' });
      const page = data || [];
      all.push(...page);
      if (page.length < pageSize) break;
    }
    return res.json({ products: all.map(r => r.product_data).filter(Boolean) });
  }

  res.json({ products: inMemoryStore.products });
});

app.put(['/products', '/functions/v1/vizzion-api/products'], authMiddleware, async (req, res) => {
  const products = Array.isArray(req.body?.products) ? req.body.products : [];
  if (products.length > 50000) return res.status(413).json({ error: 'Catálogo muito grande; divida a importação.' });

  if (admin) {
    const rows = products.filter(p => p && p.id != null && (p.title || p.name)).map(p => ({
      id: String(p.id),
      title: String(p.title || p.name || ''),
      category: String(p.category || ''),
      product_data: p,
      updated_at: new Date().toISOString()
    }));
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await admin.from('vizzion_products').upsert(rows.slice(i, i + 500), { onConflict: 'id' });
      if (error) return res.status(500).json({ error: 'Falha ao salvar catálogo.' });
    }
    return res.json({ ok: true, count: rows.length });
  }

  inMemoryStore.products = products;
  res.json({ ok: true, count: products.length });
});

app.delete(['/products', '/functions/v1/vizzion-api/products'], authMiddleware, async (_req, res) => {
  if (admin) {
    const { error } = await admin.from('vizzion_products').delete().neq('id', '__keep_nothing__');
    if (error) return res.status(500).json({ error: 'Falha ao limpar catálogo.' });
    return res.json({ ok: true });
  }

  inMemoryStore.products = [];
  res.json({ ok: true });
});

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

app.post(['/search', '/functions/v1/vizzion-api/search'], authMiddleware, async (req, res) => {
  const query = String(req.body?.query || '');
  const limit = Math.max(1, Math.min(50, Number(req.body?.limit || 6)));
  const projectId = String(req.body?.projectId || '');

  let sourceList = inMemoryStore.products;
  if (admin) {
    const { data } = await admin.from('vizzion_products').select('product_data,title,category');
    if (data) sourceList = data.map(r => r.product_data).filter(Boolean);
  }

  const toks = norm(query).split(/\W+/).filter(t => t.length > 2);
  const products = sourceList
    .filter(p => !projectId || String(p.projectId || '') === projectId)
    .map(p => {
      const text = norm(`${p.title || ''} ${p.category || ''}`);
      const score = toks.filter(t => text.includes(t)).length;
      return { p, score };
    })
    .filter(x => toks.length === 0 || x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(x => x.p);

  res.json({ products });
});

// -------------------------------------------------------------
// Catalog Original File Storage Stub
// -------------------------------------------------------------
app.get(['/catalog-file', '/functions/v1/vizzion-api/catalog-file'], authMiddleware, async (_req, res) => {
  res.json({ url: '', name: 'catalogo.csv' });
});

app.post(['/catalog-file', '/functions/v1/vizzion-api/catalog-file'], authMiddleware, async (req, res) => {
  res.json({ ok: true });
});

// -------------------------------------------------------------
// Activity Log Routes
// -------------------------------------------------------------
const actionLabels = {
  login: 'Entrou na Vizzion',
  'team.created': 'Cadastrou um integrante',
  'task.completed': 'Concluiu uma tarefa',
  'task.reopened': 'Reabriu uma tarefa',
  'tasks.generated': 'Gerou tarefas do dia',
  'task.created': 'Criou uma etapa/tarefa',
  'stage.updated': 'Atualizou uma etapa',
  'project.created': 'Criou um projeto',
  'project.deleted': 'Excluiu um projeto',
  'post.recorded': 'Registrou uma publicação',
  'catalog.cleared': 'Limpou o catálogo'
};

app.get(['/activity', '/functions/v1/vizzion-api/activity'], authMiddleware, async (req, res) => {
  const limit = Math.max(1, Math.min(100, Number(req.query.limit || 100)));

  if (admin) {
    const { data, error } = await admin.from('vizzion_activity_log').select('id,user_id,action,entity_type,entity_id,details,created_at').order('created_at', { ascending: false }).limit(limit);
    if (!error && data) {
      const ids = [...new Set(data.map(x => x.user_id))];
      let profiles = [];
      if (ids.length) {
        const r = await admin.from('vizzion_profiles').select('user_id,display_name').in('user_id', ids);
        if (!r.error) profiles = r.data || [];
      }
      const names = new Map(profiles.map(p => [p.user_id, p.display_name]));
      return res.json({
        activity: data.map(a => ({
          ...a,
          display_name: names.get(a.user_id) || 'Integrante',
          action_label: actionLabels[a.action] || a.action
        }))
      });
    }
  }

  res.json({ activity: inMemoryStore.activity.slice(0, limit) });
});

app.post(['/activity', '/functions/v1/vizzion-api/activity'], authMiddleware, async (req, res) => {
  const action = String(req.body?.action || '').slice(0, 80);
  if (!action) return res.status(400).json({ error: 'Ação ausente.' });
  const details = req.body?.details && typeof req.body.details === 'object' ? req.body.details : {};

  if (admin) {
    const { data, error } = await admin.from('vizzion_activity_log').insert({
      user_id: req.authUser.id,
      action,
      entity_type: String(req.body?.entity_type || 'general').slice(0, 80),
      entity_id: req.body?.entity_id ? String(req.body.entity_id).slice(0, 120) : null,
      details
    }).select('id').single();
    if (!error && data) return res.json({ ok: true, id: data.id });
  }

  const actItem = {
    id: 'act-' + Math.random().toString(36).slice(2, 8),
    user_id: req.authUser.id,
    display_name: req.profile?.name || 'Integrante',
    action,
    action_label: actionLabels[action] || action,
    entity_type: String(req.body?.entity_type || 'general'),
    entity_id: req.body?.entity_id ? String(req.body.entity_id) : null,
    details,
    created_at: new Date().toISOString()
  };
  inMemoryStore.activity.unshift(actItem);
  res.json({ ok: true, id: actItem.id });
});

// -------------------------------------------------------------
// Project AI Key Management Stub
// -------------------------------------------------------------
app.get('/projects/:id/ai-key', authMiddleware, (req, res) => {
  res.json({ configured: Boolean(process.env.GEMINI_API_KEY) });
});
app.put('/projects/:id/ai-key', authMiddleware, (req, res) => {
  res.json({ configured: true });
});
app.delete('/projects/:id/ai-key', authMiddleware, (req, res) => {
  res.json({ configured: false });
});

// -------------------------------------------------------------
// Static File Serving & Frontend Entry
// -------------------------------------------------------------
app.use(express.static(__dirname, {
  dotfiles: 'ignore',
  index: false
}));

app.get(['/', '/index.html', '/app.html'], (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Start Server
app.listen(PORT, HOST, () => {
  console.log(`[Vizzion Centro de Comando] Servidor ativo em http://${HOST}:${PORT}`);
});
