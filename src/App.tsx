import React, { useState, useEffect, useRef } from 'react';
import { 
  Home, 
  Bot, 
  MessageSquare, 
  Send, 
  ShoppingBag, 
  CheckSquare, 
  Layers, 
  Users, 
  Settings, 
  Menu, 
  X, 
  Sparkles, 
  Smartphone, 
  Power, 
  Download, 
  FolderSync,
  Bell,
  CheckCircle2
} from 'lucide-react';

import { Product, Task, Project, Member, MediaAsset, ChatMessage, PostSchedule, TaskStatus } from './types';
import { 
  INITIAL_PROJECTS, 
} from './data/mockData';

import { HojeView } from './components/HojeView';
import { ChatIAView } from './components/ChatIAView';
import { AtendimentoView } from './components/AtendimentoView';
import { PublicarView } from './components/PublicarView';
import { OfertasView } from './components/OfertasView';
import { KanbanView } from './components/KanbanView';
import { BibliotecaView } from './components/BibliotecaView';
import { EquipeView } from './components/EquipeView';
import { ConfigView } from './components/ConfigView';
import { CriativoView } from './components/CriativoView';
import { GarimpoView } from './components/GarimpoView';
import { getDailyPostTasks, sendText, supabaseAiRequest, publishPost } from './functions';
import { getNetTab, sendToTab } from './functions';

const MOCK_PRODUCT_IDS = new Set(['MLB-101', 'SHP-202', 'AMZ-303', 'MGL-404', 'MLB-105', 'SHP-206']);
const MOCK_PROJECT_IDS = new Set(['proj-meli', 'proj-shopee', 'proj-geral']);
const MOCK_MEMBER_IDS = new Set(['usr-1', 'usr-2', 'usr-3']);
const MOCK_MEDIA_IDS = new Set(['med-1', 'med-2', 'med-3']);
const removeKnownFixtures = <T extends { id?: string }>(items: T[] | null | undefined, ids: Set<string>) => (Array.isArray(items) ? items : []).filter((item) => !ids.has(String(item.id || '')));

export default function App() {
  const supabaseApiUrl = 'https://ttytmrjqjkdqeksyoxts.supabase.co/functions/v1/vizzion-api';
  const [authProfile, setAuthProfile] = useState<any>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem('vizzion_supabase_access_token');
    if (!token) { setAuthChecking(false); return; }
    fetch(`${supabaseApiUrl}/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (response) => {
        if (!response.ok) throw new Error('Sessão expirada.');
        const data = await response.json();
        setAuthProfile(data.profile);
      })
      .catch(() => localStorage.removeItem('vizzion_supabase_access_token'))
      .finally(() => setAuthChecking(false));
  }, []);

  const handleAuthLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    setAuthSubmitting(true);
    setAuthError('');
    try {
      const response = await fetch(`${supabaseApiUrl}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: authEmail.trim(), password: authPassword }) });
      const data = await response.json();
      if (!response.ok || !data?.session?.access_token) throw new Error(data?.error || 'E-mail ou senha incorretos.');
      localStorage.setItem('vizzion_supabase_access_token', data.session.access_token);
      setAuthProfile(data.profile);
      setAuthPassword('');
    } catch (error: any) { setAuthError(error?.message || 'Não foi possível iniciar a sessão.'); }
    finally { setAuthSubmitting(false); }
  };

  const handleAuthLogout = () => {
    localStorage.removeItem('vizzion_supabase_access_token');
    setAuthProfile(null);
  };

  const [activeTab, setActiveTab] = useState('hoje');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [botActive, setBotActive] = useState(true);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // O controle do robô fica no App para funcionar mesmo quando o usuário está em outra aba.
  useEffect(() => {
    let cancelled = false;
    const setRealWatch = async (on: boolean) => {
      try {
        const tab = await getNetTab('whatsapp', { open: false });
        if (!cancelled && tab?.id != null) await sendToTab(tab.id, 'whatsapp', { type: 'CHAT_WATCH', on });
      } catch (error) {
        if (on) console.warn('[Vizzion] WhatsApp Web não está disponível para o monitor:', error);
      }
    };
    void setRealWatch(botActive);
    const timer = window.setInterval(() => { void setRealWatch(botActive); }, 5000);
    return () => { cancelled = true; window.clearInterval(timer); void setRealWatch(false); };
  }, [botActive]);

  // Persistência da sessão admin remota e espelhamento no Brain.
  const [adminConnections, setAdminConnections] = useState<any[]>(() => {
    try { return JSON.parse(localStorage.getItem('vizzion_admin_connections') || '[]'); } catch { return []; }
  });
  const brainHistoryMirrorRef = useRef<any[]>([]);

  useEffect(() => {
    localStorage.setItem('vizzion_admin_connections', JSON.stringify(adminConnections));
  }, [adminConnections]);

  // Espelha o histórico do Brain para a conexão admin conectada no WhatsApp.
  useEffect(() => {
    const runtime = (globalThis as any).chrome?.runtime;
    if (!runtime?.onMessage) return;
    const handleMirror = (message: any) => {
      if (message?.type !== 'BRAIN_MIRROR') return;
      setAdminConnections((current) => current.map((item) => item.pending
        ? { ...item, connected: true, pending: false }
        : item));
    };
    runtime.onMessage.addListener(handleMirror);
    return () => runtime.onMessage.removeListener(handleMirror);
  }, []);

  const mirrorToAdminConnections = async (role: 'user' | 'assistant', text: string) => {
    for (const connection of adminConnections.filter((item) => item.connected)) {
      try {
        const tab = await getNetTab('whatsapp', { open: false });
        if (tab?.id != null) await sendToTab(tab.id, 'whatsapp', { type: 'ADMIN_MIRROR', to: connection.phone, phone: connection.phone, role, text });
      } catch { /* aba não aberta: espelhamento silencioso */ }
    }
  };

  // Fila de comandos vindos do WhatsApp admin aguardando processamento pelo Brain.
  const adminCommandQueueRef = useRef<any[]>([]);
  const adminConnectionsRef = useRef<any[]>([]);
  useEffect(() => { adminConnectionsRef.current = adminConnections; }, [adminConnections]);

  useEffect(() => {
    const runtime = (globalThis as any).chrome?.runtime;
    if (!runtime?.onMessage) return;
    const handleAdminTraffic = async (message: any, _sender: any, sendResponse: any) => {
      if (message?.type === 'ADMIN_CONNECT') {
        // Fluxo: um número registrado enviou "enter as admin" (ou "Vizzion connect as admin").
        // Valida o PIN contra a lista salva nas Configurações; e-mail é conferencial apenas como registro.
        const digits = String(message?.phone || '').replace(/\D/g, '');
        const candidates = adminConnectionsRef.current.filter((item) => !digits || item.phone.slice(-8) === digits.slice(-8));
        const connection = String(message?.pin || '')
          ? candidates.find((item) => item.pin === String(message.pin))
          : candidates[0];
        if (!connection) {
          sendResponse({ ok: false, error: 'PIN ou número não correspondem a uma conexão autorizada ativa.' });
          return;
        }
        if (!String(message?.pin || '')) {
          // Primeira etapa (probe): informa o e-mail salvo para o WhatsApp pedir as credenciais.
          sendResponse({ ok: false, email: connection.email || '', pending: true });
          return;
        }
        setAdminConnections((current) => current.map((item) => item.id === connection.id ? { ...item, connected: true, pending: false } : item));
        showToast(`Admin conectado pelo WhatsApp: +${connection.phone} (${message?.email || connection.email || 'sem e-mail informado'})`);
        sendResponse({ ok: true, connected: true, phone: connection.phone, email: message?.email || connection.email || '' });
        return;
      }
      if (message?.type === 'ADMIN_COMMAND') {
        adminCommandQueueRef.current.push(message);
        void processAdminCommandQueue();
        sendResponse({ ok: true, queued: true });
        return;
      }
      if (message?.type === 'BRAIN_MIRROR') {
        setAdminConnections((current) => current.map((item) => item.pending ? { ...item, connected: true, pending: false } : item));
        return;
      }
    };
    runtime.onMessage.addListener(handleAdminTraffic);
    return () => runtime.onMessage.removeListener(handleAdminTraffic);
  }, []);
  useEffect(() => {
    const runtime = (globalThis as any).chrome?.runtime;
    if (!runtime?.onMessage) return;
    const handleAdminCommand = (message: any) => {
      if (message?.type !== 'ADMIN_COMMAND') return;
      adminCommandQueueRef.current.push(message);
      processAdminCommandQueue();
    };
    runtime.onMessage.addListener(handleAdminCommand);
    return () => runtime.onMessage.removeListener(handleAdminCommand);
  });

  const processAdminCommandQueue = async () => {
    if (processingAdminRef.current) return;
    processingAdminRef.current = true;
    try {
      while (adminCommandQueueRef.current.length) {
        const command = adminCommandQueueRef.current.shift();
        const normalized = String(command?.text || '').trim();
        if (!normalized) continue;
        const connection = adminConnections.find((item) => item.phone === String(command?.from || '').replace(/\D/g, ''));
        if (!connection?.connected) continue;
        await handleBrainSendMessage(`[WhatsApp Admin ${connection.phone}] ${normalized}`, undefined, { skipMirrorUser: true });
      }
    } finally { processingAdminRef.current = false; }
  };
  const processingAdminRef = useRef(false);
  const [products, setProducts] = useState<Product[]>(() => {
    const saved = localStorage.getItem('vizzion_products');
    return removeKnownFixtures(saved ? JSON.parse(saved) : [], MOCK_PRODUCT_IDS);
  });

  const [tasks, setTasks] = useState<Task[]>(() => {
    const saved = localStorage.getItem('vizzion_tasks');
    return removeKnownFixtures(saved ? JSON.parse(saved) : [], new Set(['tsk-1', 'tsk-2', 'tsk-3', 'tsk-4', 'tsk-5']));
  });

  const [projects, setProjects] = useState<Project[]>(() => {
    const saved = localStorage.getItem('vizzion_projects');
    if (!saved) return [INITIAL_PROJECTS[0]];
    const storedProjects = JSON.parse(saved) as Project[];
    const cleanedProjects = storedProjects.filter((project) => !MOCK_PROJECT_IDS.has(project.id));
    if (cleanedProjects.some(project => project.id === 'proj-vizzion')) return cleanedProjects;
    return [
      INITIAL_PROJECTS[0],
      ...cleanedProjects.map(project => ({ ...project, parentId: project.parentId ?? 'proj-vizzion' }))
    ];
  });
  const [selectedProjectId, setSelectedProjectId] = useState<string>('proj-vizzion');

  const [members, setMembers] = useState<Member[]>(() => {
    const saved = localStorage.getItem('vizzion_members');
    return removeKnownFixtures(saved ? JSON.parse(saved) : [], MOCK_MEMBER_IDS);
  });

  useEffect(() => {
    const token = localStorage.getItem('vizzion_supabase_access_token');
    if (!authProfile || !token) return;
    fetch(`${supabaseApiUrl}/team`, { headers: { Authorization: `Bearer ${token}` } })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('team_fetch_failed')))
      .then((data) => {
        const users = Array.isArray(data?.users) ? data.users : [];
        setMembers(users.map((user: any) => ({
          id: String(user.id), name: String(user.name || user.email || 'Integrante'), email: String(user.email || ''),
          role: user.role === 'masteradmin' ? 'Master Admin' : user.role === 'admin' ? 'Operador' : 'Afiliado', active: true,
        })));
      })
      .catch(() => undefined);
  }, [authProfile, supabaseApiUrl]);

  const [media, setMedia] = useState<MediaAsset[]>(() => {
    const saved = localStorage.getItem('vizzion_media');
    return removeKnownFixtures(saved ? JSON.parse(saved) : [], MOCK_MEDIA_IDS);
  });

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() => {
    const saved = localStorage.getItem('vizzion_chat_messages');
    return saved ? JSON.parse(saved) : [];
  });
  const brainHistoryRef = useRef<any[]>([]);

  const [schedules, setSchedules] = useState<PostSchedule[]>(() => {
    const saved = localStorage.getItem('vizzion_schedules');
    return saved ? removeKnownFixtures(JSON.parse(saved), new Set(['post-1'])) : [];
  });
  const runningSchedulesRef = useRef(new Set<string>());

  // Sync to LocalStorage
  useEffect(() => {
    localStorage.setItem('vizzion_products', JSON.stringify(products));
  }, [products]);

  useEffect(() => {
    localStorage.setItem('vizzion_tasks', JSON.stringify(tasks));
  }, [tasks]);

  useEffect(() => {
    localStorage.setItem('vizzion_members', JSON.stringify(members));
  }, [members]);

  useEffect(() => {
    localStorage.setItem('vizzion_media', JSON.stringify(media));
  }, [media]);

  useEffect(() => {
    localStorage.setItem('vizzion_chat_messages', JSON.stringify(chatMessages));
  }, [chatMessages]);

  useEffect(() => {
    localStorage.setItem('vizzion_schedules', JSON.stringify(schedules));
  }, [schedules]);

  // Executor local da fila: o agendamento precisa abrir as redes e preencher/publicar
  // nas abas, não apenas mudar o status visual da publicação.
  useEffect(() => {
    const parseRunAt = (value: string) => {
      const raw = String(value || '').trim();
      const time = raw.match(/(\d{1,2}):(\d{2})/);
      if (!time) return null;
      const date = raw.match(/(\d{4})-(\d{2})-(\d{2})/);
      const target = new Date();
      if (date) target.setFullYear(Number(date[1]), Number(date[2]) - 1, Number(date[3]));
      target.setHours(Number(time[1]), Number(time[2]), 0, 0);
      return target.getTime();
    };
    const runDueSchedules = async () => {
      const now = Date.now();
      const due = schedules.filter((post) => post.status === 'scheduled' && (parseRunAt(post.runAt) ?? Infinity) <= now && !runningSchedulesRef.current.has(post.id));
      for (const post of due) {
        runningSchedulesRef.current.add(post.id);
        try {
          if (!post.mediaUrl) throw new Error('A publicação não possui mídia salva para execução automática.');
          const response = await fetch(post.mediaUrl);
          if (!response.ok) throw new Error('Não foi possível baixar a mídia agendada.');
          const blob = await response.blob();
          const file = new File([blob], `${post.id}.${blob.type.split('/')[1] || 'jpg'}`, { type: blob.type || 'image/jpeg' });
          const results = await publishPost({ text: post.text, networks: post.networks, files: [file], autoPost: true });
          const values = Object.values(results) as any[];
          if (!values.some((item) => item?.success)) throw new Error(values.map((item) => item?.error).filter(Boolean).join('; ') || 'Nenhuma rede confirmou a publicação.');
          const published = { ...post, status: 'published' as const, runAt: new Date().toLocaleString('pt-BR') };
          setSchedules((previous) => previous.map((item) => item.id === post.id ? published : item));
          handlePublishedPost(published);
          showToast(`Publicação da fila concluída em ${values.filter((item) => item?.success).length} rede(s).`);
        } catch (error: any) {
          setSchedules((previous) => previous.map((item) => item.id === post.id ? { ...item, status: 'failed' as const, hookTitle: error?.message || 'Falha na publicação automática.' } : item));
          showToast(`Falha na publicação agendada: ${error?.message || 'erro desconhecido'}`);
        } finally {
          runningSchedulesRef.current.delete(post.id);
        }
      }
    };
    void runDueSchedules();
    const timer = window.setInterval(() => { void runDueSchedules(); }, 15000);
    return () => window.clearInterval(timer);
  }, [schedules]);

  useEffect(() => {
    localStorage.setItem('vizzion_projects', JSON.stringify(projects));
  }, [projects]);

  useEffect(() => {
    const dailyPostTasks = getDailyPostTasks(projects, tasks);
    if (dailyPostTasks.length) setTasks(prev => [...(dailyPostTasks as Task[]), ...prev]);
  }, [projects]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Temporário até o Supabase Auth fornecer o papel real da sessão atual.
  const currentUserRole: Member['role'] = authProfile?.role === 'masteradmin'
    ? 'Master Admin'
    : authProfile?.role === 'admin' ? 'Operador' : 'Afiliado';

  const handleDeleteMember = (memberId: string) => {
    if (currentUserRole !== 'Master Admin') return;
    setMembers((previous) => previous.filter((member) => member.id !== memberId));
    showToast('Integrante removido localmente. A exclusão definitiva será conectada ao Supabase depois.');
  };

  const handlePublishedPost = (post: PostSchedule) => {
    const asset: MediaAsset = {
      id: `media-${post.id}`,
      name: post.text.split('\n')[0]?.slice(0, 80) || 'Publicação concluída',
      type: post.mediaType,
      url: post.mediaUrl || '',
      category: 'Publicação em redes sociais',
      date: new Date().toLocaleDateString('pt-BR'),
      source: 'upload',
      networks: post.networks,
      status: 'published',
      text: post.text,
      scheduleId: post.id
    };
    setMedia((previous) => [asset, ...previous.filter((item) => item.scheduleId !== post.id)]);
  };

  const handleCompleteSchedule = (post: PostSchedule) => {
    const published = { ...post, status: 'published' as const };
    setSchedules((previous) => previous.map((item) => item.id === post.id ? published : item));
    handlePublishedPost(published);
  };

  const handleDeleteMedia = (mediaId: string) => {
    setMedia((previous) => previous.filter((item) => item.id !== mediaId));
  };

  const handleQueueAdd = (post: PostSchedule) => {
    // A ação “jogar na fila” do painel é uma fila de execução imediata.
    setSchedules((previous) => [{ ...post, runAt: new Date().toISOString() }, ...previous]);
  };

  const handleDeleteSchedule = (postId: string) => {
    setSchedules((previous) => previous.filter((post) => post.id !== postId));
    showToast('Publicação removida da fila.');
  };

  // Task handlers
  const handleToggleTask = (taskId: string) => {
    setTasks(prev => prev.map(t => {
      if (t.id === taskId) {
        const nextStatus = t.status === 'done' ? 'todo' : 'done';
        return { ...t, status: nextStatus };
      }
      return t;
    }));
  };

  const handleAddTask = (newTask: Task) => {
    setTasks(prev => [newTask, ...prev]);
    showToast('Tarefa adicionada com sucesso!');
  };

  const handleDeleteTask = (taskId: string) => {
    setTasks((previous) => previous.filter((task) => task.id !== taskId));
    showToast('Task excluída.');
  };

  const handleAddProject = (project: Project) => {
    setProjects(prev => [...prev, project]);
    setSelectedProjectId(project.id);
    showToast(`Subprojeto "${project.name}" criado com sucesso!`);
  };

  const handleDeleteProject = (projectId: string) => {
    if (projectId === 'proj-vizzion') return;
    setProjects((previous) => previous.filter((project) => project.id !== projectId));
    setTasks((previous) => previous.filter((task) => task.projectId !== projectId));
    setProducts((previous) => previous.map((product) => product.projectId === projectId ? { ...product, projectId: 'proj-vizzion' } : product));
    setSchedules((previous) => previous.map((post) => post.projectId === projectId ? { ...post, projectId: 'proj-vizzion' } : post));
    setSelectedProjectId('proj-vizzion');
    showToast('Subprojeto excluído. Tasks, produtos e publicações foram preservados no Projeto Vizzion.');
  };

  const handleUpdateProject = (updatedProject: Project) => {
    setProjects((previous) => previous.map((project) => project.id === updatedProject.id ? updatedProject : project));
  };

  const handleUpdateTaskStatus = (taskId: string, newStatus: TaskStatus) => {
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, status: newStatus } : t));
  };

  const handleToggleSubtask = (taskId: string, subtaskId: string) => {
    setTasks(prev => prev.map(t => {
      if (t.id === taskId) {
        return {
          ...t,
          subtasks: t.subtasks.map(st => st.id === subtaskId ? { ...st, done: !st.done } : st)
        };
      }
      return t;
    }));
  };

  // Product handlers
  const handleAddProduct = (prod: Product) => {
    setProducts(prev => [{ ...prod, projectId: prod.projectId || selectedProjectId }, ...prev]);
    showToast(`Produto "${prod.title.slice(0, 25)}..." adicionado ao catálogo!`);
  };

  const handleUpdateProductPrice = (productId: string, newPrice: number) => {
    setProducts(prev => prev.map(p => {
      if (p.id === productId) {
        return {
          ...p,
          oldPrice: p.price,
          price: newPrice
        };
      }
      return p;
    }));
    showToast(`Preço do produto atualizado para R$ ${newPrice.toFixed(2)} com base no Google Search!`);
  };

  const handleBatchUpdateProducts = (updatedProducts: Product[]) => {
    const updatedById = new Map(updatedProducts.map((product) => [product.id, product]));
    setProducts((previous) => previous.map((product) => updatedById.get(product.id) || product));
    showToast(`Catálogo da vitrine atualizado com sucesso (${updatedProducts.length} itens)!`);
  };

  const handleBroadcastOffer = (product: Product) => {
    const message = `🔥 *OFERTA EXCLUSIVA* 🔥\n\n${product.title}\n💰 Por apenas *R$ ${product.price.toFixed(2)}*\n👉 Compre com segurança: ${product.url}\n\n_Link de afiliado com cupom oficial ativado!_`;
    navigator.clipboard.writeText(message);
    showToast(`Mensagem e link do produto copiados! Pronto para envio em massa no WhatsApp.`);
  };

  // Vizzion Brain: integração isolada com histórico, File API e Function Calling.
  const handleBrainSendMessage = async (text: string, mediaFiles?: any, options?: { skipMirrorUser?: boolean }) => {
    const files = Array.isArray(mediaFiles) ? mediaFiles : [];
    const readBase64 = (file: File) => new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
      reader.onerror = () => reject(reader.error || new Error('Não foi possível ler o arquivo.'));
      reader.readAsDataURL(file);
    });
    const encodedFiles = await Promise.all(files.filter((item: any) => item?.file).map(async (item: any) => ({
      name: item.file.name, mimeType: item.file.type || 'application/octet-stream', data: await readBase64(item.file)
    })));
    const displayMedia = files.map((item: any) => ({ name: item.name, url: item.url, type: item.type }));
    setChatMessages(prev => [...prev, {
      id: 'msg-' + Date.now(), channelId: 'ia', role: text.startsWith('[WhatsApp Admin') ? 'admin_whatsapp' : 'user',
      senderName: text.startsWith('[WhatsApp Admin') ? 'WhatsApp Admin (+55 11)' : 'Raphael Corsini', text,
      timestamp: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }), media: displayMedia
    }]);
    if (!options?.skipMirrorUser) void mirrorToAdminConnections('user', text);

    const executeTool = async (call: any) => {
      const args = call.args || {};
      if (call.name === 'create_task') {
        const task = { id: 'tsk-' + Date.now(), title: args.title, status: 'todo' as const, priority: args.priority || 'medium', assignee: 'Raphael Corsini', projectId: selectedProjectId, tags: ['Criada por IA'], dueDate: 'Hoje', createdAt: new Date().toISOString(), subtasks: [] };
        handleAddTask(task); return { ok: true, summary: `Tarefa criada: ${task.title}`, task };
      }
      if (call.name === 'toggle_bot') { setBotActive(Boolean(args.active)); return { ok: true, active: Boolean(args.active) }; }
      if (call.name === 'query_catalog') {
        const query = String(args.query || '').toLowerCase();
        return { ok: true, products: products.filter((p) => `${p.title} ${p.category} ${p.store}`.toLowerCase().includes(query)).slice(0, 10) };
      }
      if (call.name === 'schedule_post') {
        const requestedProduct = String(args.productId || args.productName || args.title || '').toLowerCase();
        const product = products.find((item) => item.id === args.productId) || products.find((item) => requestedProduct && item.title.toLowerCase().includes(requestedProduct));
        const schedule = { id: 'post-' + Date.now(), projectId: selectedProjectId, networks: args.networks || ['instagram'], text: args.text || '', mediaType: 'image' as const, mediaUrl: args.mediaUrl || product?.image, runAt: args.runAt || 'A preparar', status: 'scheduled' as const };
        setSchedules(prev => [schedule, ...prev]); return { ok: true, summary: 'Publicação adicionada à fila.', schedule };
      }
      if (call.name === 'send_customer_message') { await sendText(String(args.text || ''), args.network, String(args.chat || '')); return { ok: true, summary: 'Mensagem enviada na conversa aberta.' }; }
      return { ok: false, error: `Ferramenta não permitida: ${call.name}` };
    };

    try {
      let data = await supabaseAiRequest('/ai/brain', { message: text, history: brainHistoryRef.current, files: encodedFiles, context: { projectId: selectedProjectId } });
      brainHistoryRef.current = data.history || brainHistoryRef.current;
      while (Array.isArray(data.toolCalls) && data.toolCalls.length) {
        const toolResults = [];
        for (const call of data.toolCalls) toolResults.push({ name: call.name, response: await executeTool(call) });
        data = await supabaseAiRequest('/ai/brain', { history: data.history, toolResults, context: { projectId: selectedProjectId } });
        brainHistoryRef.current = data.history || brainHistoryRef.current;
      }
      setChatMessages(prev => [...prev, { id: 'msg-' + (Date.now() + 1), channelId: 'ia', role: 'assistant', senderName: 'Vizzion Brain', text: data.text || 'Ação concluída.', timestamp: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) }]);
      void mirrorToAdminConnections('assistant', data.text || 'Ação concluída.');
    } catch (error: any) {
      setChatMessages(prev => [...prev, { id: 'msg-' + (Date.now() + 1), channelId: 'ia', role: 'assistant', senderName: 'Vizzion Brain', text: error?.message || 'Não foi possível processar a ordem.', timestamp: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) }]);
      void mirrorToAdminConnections('assistant', error?.message || 'Não foi possível processar a ordem.');
    }
  };

  // AI Agent message handler (compatibilidade com o fluxo anterior)
  const handleSendMessage = async (text: string, mediaFiles?: any) => {
    const userMsg: ChatMessage = {
      id: 'msg-' + Date.now(),
      channelId: 'ia',
      role: text.startsWith('[WhatsApp Admin') ? 'admin_whatsapp' : 'user',
      senderName: text.startsWith('[WhatsApp Admin') ? 'WhatsApp Admin (+55 11)' : 'Raphael Corsini',
      text,
      timestamp: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      media: mediaFiles
    };

    setChatMessages(prev => [...prev, userMsg]);

    try {
      const data = await supabaseAiRequest('/ai/generate', { prompt: text, type: 'operator' });

      const assistantMsg: ChatMessage = {
        id: 'msg-' + (Date.now() + 1),
        channelId: 'ia',
        role: 'assistant',
        senderName: 'Vizzion IA',
        text: data.text || 'Ordem processada com sucesso.',
        timestamp: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
        toolExecution: data.toolExecution
      };

      setChatMessages(prev => [...prev, assistantMsg]);

      // If tool action was returned, automatically execute system side-effect!
      if (data.toolExecution?.toolName === 'create_task' && data.toolExecution.payload) {
        const p = data.toolExecution.payload;
        handleAddTask({
          id: 'tsk-' + Date.now(),
          title: p.title,
          status: p.status || 'todo',
          priority: p.priority || 'medium',
          assignee: p.assignee || 'Raphael Corsini',
          projectId: selectedProjectId,
          tags: ['Criada por IA'],
          dueDate: 'Hoje',
          createdAt: new Date().toISOString(),
          subtasks: []
        });
      } else if (data.toolExecution?.toolName === 'toggle_bot' && data.toolExecution.payload) {
        setBotActive(Boolean(data.toolExecution.payload.active));
      } else if (data.toolExecution?.toolName === 'schedule_post' && data.toolExecution.payload) {
        const p = data.toolExecution.payload;
        setSchedules(prev => [
          {
            id: 'post-' + Date.now(),
            projectId: selectedProjectId,
            networks: p.networks || ['instagram'],
            text: p.text || 'Oferta imperdível!',
            mediaType: 'image',
            runAt: p.runAt || 'Hoje às 18:00',
            status: 'scheduled'
          },
          ...prev
        ]);
      }
    } catch (e) {
      console.error(e);
      setChatMessages(prev => [
        ...prev,
        {
          id: 'msg-' + (Date.now() + 1),
          channelId: 'ia',
          role: 'assistant',
          senderName: 'Vizzion IA',
          text: 'Comando recebido e anotado no registro de operações.',
          timestamp: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
        }
      ]);
    }
  };

  const handleExecuteToolAction = (toolExecution: any) => {
    if (toolExecution.toolName === 'create_task') {
      setActiveTab('kanban');
    } else if (toolExecution.toolName === 'toggle_bot') {
      setActiveTab('atendimento');
    } else if (toolExecution.toolName === 'schedule_post') {
      setActiveTab('publicar');
    } else {
      setActiveTab('ofertas');
    }
  };

  // Backup handlers
  const handleExportJson = () => {
    const fullBackup = {
      version: '2.0.0',
      exportedAt: new Date().toISOString(),
      products,
      tasks,
      members,
      media,
      schedules
    };

    const blob = new Blob([JSON.stringify(fullBackup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vizzion-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    showToast('Backup JSON exportado com sucesso!');
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const data = JSON.parse(event.target?.result as string);
        if (data.products) setProducts(data.products);
        if (data.tasks) setTasks(data.tasks);
        if (data.members) setMembers(data.members);
        if (data.media) setMedia(data.media);
        if (data.schedules) setSchedules(data.schedules);
        showToast('Backup importado com sucesso!');
      } catch (err) {
        alert('Arquivo de backup inválido.');
      }
    };
    reader.readAsText(file);
  };

  const handleSyncPull = async () => {
    const res = await fetch('/api/supabase/proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: '/state', method: 'GET' })
    });
    if (!res.ok) throw new Error('Falha no proxy Supabase');
  };

  const handleSyncPush = async () => {
    const res = await fetch('/api/supabase/proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        endpoint: '/state',
        method: 'PUT',
        body: { tasks, products, updatedAt: Date.now() }
      })
    });
    if (!res.ok) throw new Error('Falha no envio Supabase');
  };

  if (authChecking) {
    return <div className="min-h-screen bg-[#0b1016] flex items-center justify-center text-slate-300 text-sm">Validando sessão Vizzion...</div>;
  }

  if (!authProfile) {
    return (
      <div className="min-h-screen bg-[#0b1016] flex items-center justify-center p-6 text-slate-100">
        <form onSubmit={handleAuthLogin} className="w-full max-w-md rounded-2xl bg-[#121922] border border-[#1f2b3a] p-6 space-y-4 shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-[#1768ff] to-[#13e1d3] flex items-center justify-center"><Bot className="w-5 h-5 text-white" /></div>
            <div><h1 className="text-lg font-bold text-white">Vizzion Centro de Comando</h1><p className="text-xs text-slate-400">Entre com sua conta Supabase</p></div>
          </div>
          <input type="email" required value={authEmail} onChange={(event) => setAuthEmail(event.target.value)} placeholder="E-mail" className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white" />
          <input type="password" required value={authPassword} onChange={(event) => setAuthPassword(event.target.value)} placeholder="Senha" className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white" />
          {authError && <p className="text-xs text-rose-400">{authError}</p>}
          <button type="submit" disabled={authSubmitting} className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#1768ff] to-[#13e1d3] text-white font-semibold text-sm disabled:opacity-50">{authSubmitting ? 'Entrando...' : 'Entrar'}</button>
        </form>
      </div>
    );
  }

  // Nav Items definition
  const navItems = [
    { id: 'hoje', label: 'Hoje', icon: Home, badge: tasks.filter(t => t.status !== 'done').length },
    { id: 'chat', label: 'Chat IA · Operação', icon: Bot, highlight: true },
    { id: 'atendimento', label: 'Atendimento', icon: MessageSquare },
    { id: 'publicar', label: 'Publicar & Copywriter', icon: Send },
    { id: 'criativo', label: 'Criativo', icon: Sparkles },
    { id: 'ofertas', label: 'Ofertas & Catálogo', icon: ShoppingBag, count: products.length },
    { id: 'garimpo', label: 'Garimpo & Atualização', icon: Download },
    { id: 'kanban', label: 'Projetos & Kanban', icon: CheckSquare },
    { id: 'biblioteca', label: 'Biblioteca de Mídias', icon: Layers },
    { id: 'equipe', label: 'Equipe', icon: Users },
    { id: 'config', label: 'Configurações', icon: Settings },
  ];

  return (
    <div className="flex h-screen bg-[#0b1016] text-slate-100 font-sans overflow-hidden">
      {/* Toast Notification Banner */}
      {toastMessage && (
        <div className="fixed top-5 right-5 z-50 px-4 py-3 rounded-xl bg-[#122338] border border-[#13e1d3]/60 text-white shadow-2xl flex items-center gap-2.5 animate-in slide-in-from-top-2">
          <CheckCircle2 className="w-4 h-4 text-[#13e1d3]" />
          <span className="text-xs font-semibold">{toastMessage}</span>
        </div>
      )}

      {/* Left Sidebar */}
      <aside className={`
        fixed inset-y-0 left-0 z-40 w-64 bg-[#0e141c] border-r border-[#1a2533] flex flex-col justify-between transition-transform duration-200
        md:static md:translate-x-0 ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}
      `}>
        <div className="p-5 space-y-6">
          {/* Brand Logo & Lockup */}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-[#1768ff] to-[#13e1d3] flex items-center justify-center p-2 shadow-lg shadow-[#13e1d3]/15">
              <img src="/vizzion-logo.png" alt="Vizzion" className="w-full h-full object-contain brightness-200" onError={(e)=>{ (e.target as HTMLElement).style.display='none'; }} />
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-base font-extrabold tracking-wider text-white">VIZZION</h1>
              <p className="text-[10px] text-slate-400 font-mono tracking-widest uppercase">Centro de Comando</p>
            </div>
          </div>

          {/* Project Switcher */}
          <div className="bg-[#141d28] p-2 rounded-xl border border-[#212f42]">
            <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block mb-1">
              Projeto Ativo:
            </span>
            <select
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="w-full bg-transparent text-xs font-semibold text-white focus:outline-none cursor-pointer"
            >
              {projects.map(proj => (
                <option key={proj.id} value={proj.id} className="bg-[#141d28]">
                  {proj.name}
                </option>
              ))}
            </select>
          </div>

          {/* Navigation Links */}
          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;

              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`
                    w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer group
                    ${active 
                      ? 'bg-gradient-to-r from-[#1768ff] to-[#13e1d3] text-white shadow-md shadow-[#1768ff]/20 font-bold' 
                      : 'text-slate-400 hover:text-white hover:bg-[#15202e]'
                    }
                  `}
                >
                  <div className="flex items-center gap-3">
                    <Icon className={`w-4 h-4 ${active ? 'text-white' : 'text-slate-400 group-hover:text-[#13e1d3]'}`} />
                    <span>{item.label}</span>
                  </div>

                  {item.badge !== undefined && item.badge > 0 && (
                    <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded-full ${
                      active ? 'bg-black/30 text-white' : 'bg-slate-800 text-slate-300'
                    }`}>
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Sidebar Footer: Bot Quick Toggle & User */}
        <div className="p-4 border-t border-[#1a2533] space-y-3">
          <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#141d28] border border-[#212f42] text-xs">
            <div className="flex items-center gap-2">
              <span className={`w-2.5 h-2.5 rounded-full ${botActive ? 'bg-emerald-400 animate-pulse' : 'bg-slate-600'}`} />
              <span className="text-slate-300 font-medium">WhatsApp Bot</span>
            </div>
            <button
              onClick={() => setBotActive(!botActive)}
              className="text-[11px] font-bold text-[#13e1d3] hover:underline cursor-pointer"
            >
              {botActive ? 'Pausar' : 'Ativar'}
            </button>
          </div>

          <div className="flex items-center gap-3 px-2">
            <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-[#1768ff] to-[#13e1d3] flex items-center justify-center font-bold text-white text-xs">
              RC
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-semibold text-white truncate">{authProfile?.name || authProfile?.email}</div>
              <div className="text-[10px] text-emerald-400 truncate">{currentUserRole}</div>
            </div>
            <button onClick={handleAuthLogout} className="text-[10px] text-slate-500 hover:text-white cursor-pointer" title="Encerrar sessão">Sair</button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Navbar */}
        <header className="h-16 px-6 border-b border-[#1a2533] bg-[#0e141c]/90 backdrop-blur-md flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="p-2 rounded-lg bg-slate-800 text-slate-300 md:hidden cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <div className="text-sm font-semibold text-slate-300 hidden sm:block">
              Centro de Comando · <span className="text-white capitalize">{activeTab}</span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => setActiveTab('chat')}
              className="px-3.5 py-1.5 rounded-xl bg-[#142333] border border-[#13e1d3]/40 text-[#13e1d3] text-xs font-bold flex items-center gap-1.5 hover:bg-[#13e1d3]/15 transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Vizzion IA</span>
            </button>

            <a
              href="/download-zip"
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Baixar ZIP do projeto"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">ZIP</span>
            </a>
          </div>
        </header>

        {/* View Container */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          {activeTab === 'hoje' && (
            <HojeView
              products={products}
              tasks={tasks}
              onToggleTask={handleToggleTask}
              onNavigate={setActiveTab}
              botActive={botActive}
              onToggleBot={() => setBotActive(!botActive)}
            />
          )}

          {activeTab === 'chat' && (
            <ChatIAView
              messages={chatMessages}
              onSendMessage={handleBrainSendMessage}
              onExecuteToolAction={handleExecuteToolAction}
              botActive={botActive}
              onToggleBot={() => setBotActive(!botActive)}
              adminConnections={adminConnections}
            />
          )}

          {activeTab === 'atendimento' && (
            <AtendimentoView
              products={products}
              projects={projects}
              selectedProjectId={selectedProjectId}
              onUpdateProject={handleUpdateProject}
              botActive={botActive}
              onToggleBot={() => setBotActive(!botActive)}
            />
          )}

          {activeTab === 'publicar' && (
            <PublicarView
              products={products}
              schedules={schedules}
              onAddSchedule={handleQueueAdd}
              onPostPublished={handlePublishedPost}
              onDeleteSchedule={handleDeleteSchedule}
            />
          )}

          {activeTab === 'criativo' && <CriativoView products={products} projectId={selectedProjectId} />}

          {activeTab === 'ofertas' && (
            <OfertasView
              products={products}
              projectId={selectedProjectId}
              onAddProduct={handleAddProduct}
              onBroadcastOffer={handleBroadcastOffer}
              onUpdateProductPrice={handleUpdateProductPrice}
              onBatchUpdateProducts={handleBatchUpdateProducts}
            />
          )}

          {activeTab === 'garimpo' && (
            <GarimpoView
              products={products}
              projects={projects}
              selectedProjectId={selectedProjectId}
              onImportProducts={(imported, mode) => {
                if (mode === 'replace') {
                  setProducts((previous) => [...previous.filter((item) => item.projectId !== selectedProjectId), ...imported]);
                } else {
                  // Deduplicação contra o catálogo do projeto: o mais recente vence (inclusive o link de afiliado).
                  const incomingByUrl = new Map(imported.map((item) => [item.productUrl || item.url, item]));
                  setProducts((previous) => {
                    const kept = previous.map((existing) => {
                      if (existing.projectId !== selectedProjectId) return existing;
                      const fresh = incomingByUrl.get(existing.productUrl || existing.url);
                      return fresh ? { ...existing, ...fresh, id: existing.id } : existing;
                    });
                    const existingUrls = new Set(previous.filter((item) => item.projectId === selectedProjectId).map((item) => item.productUrl || item.url));
                    const additions = imported.filter((item) => !existingUrls.has(item.productUrl || item.url));
                    return [...additions, ...kept];
                  });
                }
                showToast(`${imported.length} produtos do garimpo sincronizados com o catálogo do projeto ativo.`);
              }}
              onRemoveProductsByUrl={(urls) => {
                const urlSet = new Set(urls.map((url) => String(url || '').replace(/\/+$/, '')));
                setProducts((previous) => previous.filter((item) => !urlSet.has(String(item.productUrl || item.url || '').replace(/\/+$/, ''))));
              }}
            />
          )}

          {activeTab === 'kanban' && (
            <KanbanView
              tasks={tasks}
              projects={projects}
              selectedProjectId={selectedProjectId}
              onSelectProject={setSelectedProjectId}
              onAddProject={handleAddProject}
              onDeleteProject={handleDeleteProject}
              onUpdateProject={handleUpdateProject}
              onAddTask={handleAddTask}
              onDeleteTask={handleDeleteTask}
              onUpdateTaskStatus={handleUpdateTaskStatus}
              onToggleSubtask={handleToggleSubtask}
            />
          )}

          {activeTab === 'biblioteca' && (
            <BibliotecaView
              media={media}
              onAddMedia={(item) => setMedia(prev => [item, ...prev])}
              onDeleteMedia={handleDeleteMedia}
              schedules={schedules}
              onCompleteSchedule={handleCompleteSchedule}
              onDeleteSchedule={handleDeleteSchedule}
            />
          )}

          {activeTab === 'equipe' && (
            <EquipeView
              members={members}
              onAddMember={(m) => setMembers(prev => [...prev, m])}
              currentUserRole={currentUserRole}
              onDeleteMember={handleDeleteMember}
            />
          )}

          {activeTab === 'config' && (
            <ConfigView
              onExportJson={handleExportJson}
              onImportJson={handleImportJson}
              onSyncPull={handleSyncPull}
              onSyncPush={handleSyncPush}
              botActive={botActive}
              onToggleBot={() => setBotActive(!botActive)}
              adminConnections={adminConnections}
              onSetAdminConnections={setAdminConnections}
            />
          )}
        </main>
      </div>
    </div>
  );
}
