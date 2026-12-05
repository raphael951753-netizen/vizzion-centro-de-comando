import React, { useState, useEffect, useRef, useCallback } from 'react';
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
  CheckCircle2,
  ExternalLink,
  LayoutDashboard,
  Tag,
} from 'lucide-react';

import { Product, Task, Project, Member, MediaAsset, ChatMessage, PostSchedule, TaskStatus } from './types';
import { 
  INITIAL_PROJECTS, 
} from './data/mockData';

import { HojeView } from './components/HojeView';
import { ChatIAView, type ChatIAAttachment } from './components/ChatIAView';
import { AtendimentoView, type ChatNetwork, type Conversation, type SimulatorMessage } from './components/AtendimentoView';
import { PublicarView } from './components/PublicarView';
import { OfertasView } from './components/OfertasView';
import { KanbanView } from './components/KanbanView';
import { BibliotecaView } from './components/BibliotecaView';
import { EquipeView } from './components/EquipeView';
import { ConfigView } from './components/ConfigView';
import { CriativoView } from './components/CriativoView';
import { IAsApoioView } from './components/IAsApoioView';
import { GarimpoCuponsView, type ShopeeCouponImport } from './components/GarimpoCuponsView';
import { catalogRowsAsText, parseCatalogRows, readCatalogRows } from './catalogFile';
import { asksForMediaCopy } from './mediaIntent';
import { chunkShopeeProducts } from './shopeeProducts';
import {
  authorizeWhatsAppDownloadsDirectory,
  chooseWhatsAppDownloadsDirectory,
  getWhatsAppDownloadsDirectoryStatus,
  readDownloadedWhatsAppVideo,
  type WhatsAppDownloadsDirectoryStatus,
} from './whatsappDownloads';
import {
  getDailyPostTasks,
  sendText,
  supabaseAiRequest,
  generateGeminiAtendimentoReply,
  getLocalDiagnostics,
  recordLocalDiagnostics,
  getBackgroundWhatsAppTab,
  getWhatsAppTabById,
  sendWhatsAppTextInTab,
  enqueueWhatsAppTabOperation,
  getOpenChatTabsInVizzionWindow,
  getChatTab,
  getNetTab,
  sendToTab,
  processQueueNetworkBatch,
  parseNetworkCopyPayload,
  getNetworkCopyText,
  serializeNetworkCopyPayload,
  downloadDiagnosticReport,
} from './functions';

const MOCK_PRODUCT_IDS = new Set(['MLB-101', 'SHP-202', 'AMZ-303', 'MGL-404', 'MLB-105', 'SHP-206']);
const MOCK_PROJECT_IDS = new Set(['proj-meli', 'proj-shopee', 'proj-geral']);
const MOCK_MEMBER_IDS = new Set(['usr-1', 'usr-2', 'usr-3']);
const MOCK_MEDIA_IDS = new Set(['med-1', 'med-2', 'med-3']);
const removeKnownFixtures = <T extends { id?: string }>(items: T[] | null | undefined, ids: Set<string>) => (Array.isArray(items) ? items : []).filter((item) => !ids.has(String(item.id || '')));

const splitSocialReply = (text: string, maxLength = 650) => {
  const normalized = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  if (normalized.length <= maxLength) return [normalized];
  const chunks: string[] = [];
  let remaining = normalized;
  while (remaining.length > maxLength) {
    let cut = remaining.lastIndexOf('\n\n', maxLength);
    if (cut < maxLength * 0.45) cut = remaining.lastIndexOf('\n', maxLength);
    if (cut < maxLength * 0.45) cut = remaining.lastIndexOf('. ', maxLength);
    if (cut < maxLength * 0.45) cut = remaining.lastIndexOf(' ', maxLength);
    if (cut < 1) cut = maxLength;
    const chunk = remaining.slice(0, cut).trim();
    if (chunk) chunks.push(chunk);
    remaining = remaining.slice(cut).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
};

export default function App() {
  const supabaseApiUrl = 'https://ewzexxgdvkjiepmpkkxg.supabase.co/functions/v1/vizzion-api';
  const attendanceSearch = new URLSearchParams(window.location.search);
  const isDedicatedAttendanceWindow = attendanceSearch.get('view') === 'attendance';
  const initialWhatsAppTabIdValue = attendanceSearch.has('whatsappTabId')
    ? Number(attendanceSearch.get('whatsappTabId'))
    : Number.NaN;
  const initialWhatsAppTabId = !isDedicatedAttendanceWindow &&
    Number.isInteger(initialWhatsAppTabIdValue) && initialWhatsAppTabIdValue >= 0
    ? initialWhatsAppTabIdValue
    : null;
  const [authProfile, setAuthProfile] = useState<any>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [queuedChatAttachments, setQueuedChatAttachments] = useState<{ id: string; files: ChatIAAttachment[] } | null>(null);
  const [atendimentoConversations, setAtendimentoConversations] = useState<Conversation[]>(() => {
    if (!isDedicatedAttendanceWindow) return [];
    try {
      const saved = localStorage.getItem('vizzion_atendimento_conversations');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const atendimentoHistoryRef = useRef<Map<string, string[]> | null>(null);
  if (!atendimentoHistoryRef.current) {
    atendimentoHistoryRef.current = new Map(atendimentoConversations.map((conversation) => [
      conversation.key,
      (Array.isArray(conversation.messages) ? conversation.messages : [])
        .slice(-8)
        .map((message) => `${message.sender === 'client' ? 'Cliente' : 'Atendente'}: ${message.text}`),
    ]));
  }
  const rememberAttendanceMessage = (key: string, speaker: string, text: string) => {
    const history = atendimentoHistoryRef.current?.get(key) || [];
    const next = [...history, `${speaker}: ${text}`].slice(-8);
    atendimentoHistoryRef.current?.set(key, next);
    return next;
  };
  const [whatsappDownloadsDirectory, setWhatsAppDownloadsDirectory] = useState<WhatsAppDownloadsDirectoryStatus>({
    name: '',
    permission: 'prompt',
  });
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [localDiagnostics, setLocalDiagnostics] = useState<any[]>(() => getLocalDiagnostics());
  const refreshLocalDiagnostics = useCallback(() => setLocalDiagnostics(getLocalDiagnostics()), []);
  const latestLocalDiagnostic = localDiagnostics[localDiagnostics.length - 1];

  const persistAuthSession = (session: any) => {
    const accessToken = String(session?.access_token || '');
    const refreshToken = String(session?.refresh_token || '');
    if (!accessToken) throw new Error('A renovaÃ§Ã£o nÃ£o retornou um token de acesso.');
    localStorage.setItem('vizzion_supabase_access_token', accessToken);
    if (refreshToken) localStorage.setItem('vizzion_supabase_refresh_token', refreshToken);
    (globalThis as any).chrome?.runtime?.sendMessage?.({
      type: 'SERVICE_SET_SESSION',
      token: accessToken,
      refreshToken: refreshToken || localStorage.getItem('vizzion_supabase_refresh_token') || '',
    });
  };

  const refreshVizzionSession = async () => {
    const refreshToken = localStorage.getItem('vizzion_supabase_refresh_token') || '';
    if (!refreshToken) return false;
    const response = await fetch(`${supabaseApiUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data?.session?.access_token) return false;
    persistAuthSession(data.session);
    setAuthProfile(data.profile);
    return true;
  };

  useEffect(() => {
    const token = localStorage.getItem('vizzion_supabase_access_token');
    if (!token) { setAuthChecking(false); return; }
    fetch(`${supabaseApiUrl}/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (response) => {
        if (!response.ok) {
          if (await refreshVizzionSession()) return;
          throw new Error('SessÃ£o expirada.');
        }
        const data = await response.json();
        setAuthProfile(data.profile);
      })
      .catch(() => {
        localStorage.removeItem('vizzion_supabase_access_token');
        localStorage.removeItem('vizzion_supabase_refresh_token');
      })
      .finally(() => setAuthChecking(false));
  }, []);

  useEffect(() => {
    if (!authProfile) return;
    const refreshTimer = window.setInterval(() => {
      void refreshVizzionSession().catch((error) =>
        console.error('[Vizzion] NÃ£o foi possÃ­vel renovar a sessÃ£o automaticamente:', error));
    }, 4 * 60 * 1000);
    return () => window.clearInterval(refreshTimer);
  }, [authProfile]);

  useEffect(() => {
    let active = true;
    void getWhatsAppDownloadsDirectoryStatus().then((status) => {
      if (active) setWhatsAppDownloadsDirectory(status);
    }).catch((error) => {
      console.error('[Vizzion] NÃ£o foi possÃ­vel recuperar a pasta de downloads do WhatsApp:', error);
    });
    return () => { active = false; };
  }, []);

  const handleChooseWhatsAppDownloadsDirectory = async () => {
    const status = await chooseWhatsAppDownloadsDirectory();
    setWhatsAppDownloadsDirectory(status);
    return status;
  };

  const handleAuthorizeWhatsAppDownloadsDirectory = async () => {
    const status = await authorizeWhatsAppDownloadsDirectory();
    setWhatsAppDownloadsDirectory(status);
    return status;
  };

  const handleAuthLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    setAuthSubmitting(true);
    setAuthError('');
    try {
      const response = await fetch(`${supabaseApiUrl}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: authEmail.trim(), password: authPassword }) });
      const data = await response.json();
      if (!response.ok || !data?.session?.access_token) throw new Error(data?.error || 'E-mail ou senha incorretos.');
      persistAuthSession(data.session);
      setAuthProfile(data.profile);
      setAuthPassword('');
    } catch (error: any) {
      const message = error?.message || 'NÃ£o foi possÃ­vel iniciar a sessÃ£o.';
      setAuthError(message);
      recordLocalDiagnostics('auth_login_failed', { email: authEmail.trim(), reason: message }, 'error');
      refreshLocalDiagnostics();
    }
    finally { setAuthSubmitting(false); }
  };

  const handleAuthLogout = () => {
    localStorage.removeItem('vizzion_supabase_access_token');
    localStorage.removeItem('vizzion_supabase_refresh_token');
    (globalThis as any).chrome?.runtime?.sendMessage?.({ type: 'SERVICE_SET_SESSION', token: '' });
    connectedRemoteAdminPhonesRef.current.clear();
    remoteAdminCommandQueueRef.current = [];
    setAuthProfile(null);
  };

  const [activeTab, setActiveTab] = useState(() => {
    try {
      return sessionStorage.getItem('vizzion_resume_shopee_enrichment') === 'true'
        ? 'garimpo-cupons'
        : 'hoje';
    } catch (error) {
      console.warn('[Vizzion] Não foi possível recuperar a aba do enriquecimento Shopee:', error);
      return 'hoje';
    }
  });
  useEffect(() => {
    try {
      if (activeTab === 'garimpo-cupons') {
        sessionStorage.setItem('vizzion_resume_shopee_enrichment', 'true');
      } else {
        sessionStorage.removeItem('vizzion_resume_shopee_enrichment');
      }
    } catch (error) {
      console.warn('[Vizzion] Não foi possível salvar a aba atual do enriquecimento Shopee:', error);
    }
  }, [activeTab]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [botActive, setBotActive] = useState(false);
  const botActiveRef = useRef(botActive);
  botActiveRef.current = botActive;
  const [whatsappMonitorStatus, setWhatsappMonitorStatus] = useState(isDedicatedAttendanceWindow
    ? 'WhatsApp Admin e atendimento ao cliente usam a aba dedicada.'
    : 'Aguardando verificaÃ§Ã£o da aba WhatsApp Web.');
  const [attendanceLockOwned, setAttendanceLockOwned] = useState(true);
  const attendanceLockOwnedRef = useRef(attendanceLockOwned);
  attendanceLockOwnedRef.current = attendanceLockOwned;
  const attendanceOwnerRef = useRef({
    sessionId: globalThis.crypto?.randomUUID?.() || `attendance-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    windowId: null as number | null,
    tabId: null as number | null,
  });
  const [selectedAttendanceNetwork, setSelectedAttendanceNetwork] = useState<ChatNetwork | null>('whatsapp');
  const [attendanceNetworkStatus, setAttendanceNetworkStatus] = useState('Abra as redes que deseja acompanhar e ligue o robÃ´.');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const whatsappMonitorTabIdRef = useRef<number | null>(initialWhatsAppTabId);
  const attendanceNetworkTabIdsRef = useRef(new Map<number, ChatNetwork>());
  const refreshAttendanceMonitorsRef = useRef<(() => void) | null>(null);
  const attendanceMonitorGenerationRef = useRef(0);
  const attendanceDispatchTabIdsRef = useRef<Partial<Record<'whatsapp' | 'telegram', number>>>({});

  useEffect(() => {
    if (!isDedicatedAttendanceWindow) return;
    attendanceLockOwnedRef.current = true;
    setAttendanceLockOwned(true);
    setAttendanceNetworkStatus('Atendimento pronto: esta janela controla as redes selecionadas.');
  }, [isDedicatedAttendanceWindow]);

  const automationRequest = async (path: string, method = 'GET', body?: unknown) => {
    const token = localStorage.getItem('vizzion_supabase_access_token') || '';
    const response = await fetch(`${supabaseApiUrl}${path}`, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const base = data?.error || `A automaÃ§Ã£o nÃ£o respondeu (${response.status}).`;
      if ([404, 500, 501, 502, 503].includes(response.status) && /post-schedules|automation-settings|remote-admins/i.test(path)) {
        throw new Error(`${base} Verifique se a Edge Function vizzion-api estÃ¡ implantada com essas rotas e se a migraÃ§Ã£o autorizada foi aplicada.`);
      }

      recordLocalDiagnostics('automation_api_error', { path, method, status: response.status, message: base }, 'warn');
      refreshLocalDiagnostics();
      throw new Error(base);
    }
    return data;
  };

  const openDedicatedAttendanceWindow = async () => new Promise<void>((resolve, reject) => {
    const runtime = (globalThis as any).chrome?.runtime;
    if (!runtime?.sendMessage) {
      reject(new Error('NÃ£o foi possÃ­vel abrir a janela de atendimento: extensÃ£o indisponÃ­vel.'));
      return;
    }
    runtime.sendMessage({ type: 'OPEN_ATTENDANCE_WINDOW' }, (response: any) => {
      const runtimeError = runtime.lastError;
      if (runtimeError) reject(new Error(runtimeError.message || 'O Chrome recusou a abertura da janela de atendimento.'));
      else if (!response?.ok) reject(new Error(response?.error || 'A extensÃ£o nÃ£o confirmou a abertura da janela de atendimento.'));
      else resolve();
    });
  });

  const updateBotActive = async (next: boolean) => {
    if (isDedicatedAttendanceWindow && !attendanceLockOwnedRef.current) {
      showToast('Atendimento inativo: outra janela Ã© a responsÃ¡vel.');
      return;
    }
    const previous = botActive;
    setBotActive(next);
    let settingPersisted = false;
    try {
      await automationRequest('/automation-settings', 'PUT', { botEnabled: next });
      settingPersisted = true;
      (globalThis as any).chrome?.runtime?.sendMessage?.({ type: 'BOT_ACTIVE_CHANGED', active: next });
      if (next && !isDedicatedAttendanceWindow) await openDedicatedAttendanceWindow();
    }
    catch (error: any) {
      let detail = error?.message || 'NÃ£o foi possÃ­vel atualizar o bot.';
      if (next && settingPersisted) {
        try {
          await automationRequest('/automation-settings', 'PUT', { botEnabled: false });
          (globalThis as any).chrome?.runtime?.sendMessage?.({ type: 'BOT_ACTIVE_CHANGED', active: false });
        } catch (rollbackError) {
          const rollbackReason = rollbackError instanceof Error ? rollbackError.message : String(rollbackError);
          detail = `${detail} TambÃ©m nÃ£o consegui pausar a configuraÃ§Ã£o compartilhada: ${rollbackReason}`;
        }
      }
      setBotActive(previous);
      (globalThis as any).chrome?.runtime?.sendMessage?.({ type: 'BOT_ACTIVE_CHANGED', active: previous });
      showToast(detail);
    }
  };

  const handleOpenDedicatedAttendanceWindow = async () => {
    try {
      await openDedicatedAttendanceWindow();
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'NÃ£o foi possÃ­vel abrir a janela de atendimento.');
    }
  };

  const handleSelectAttendanceNetwork = async (network: ChatNetwork) => {
    if (isDedicatedAttendanceWindow && !attendanceLockOwnedRef.current) {
      setAttendanceNetworkStatus('Atendimento inativo: outra janela Ã© a responsÃ¡vel.');
      return;
    }
    setSelectedAttendanceNetwork(network);
    try {
      const tab = await getChatTab(network, { open: true, activate: false });
      if (tab?.id == null) throw new Error(`NÃ£o foi possÃ­vel abrir as mensagens do ${network}.`);
      if (botActiveRef.current) refreshAttendanceMonitorsRef.current?.();
      if (!botActiveRef.current) {
        setAttendanceNetworkStatus(`Caixa de entrada do ${network} disponÃ­vel na aba ${tab.id}; ao ligar o robÃ´, as redes abertas serÃ£o monitoradas juntas.`);
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      setAttendanceNetworkStatus(`Falha ao abrir a caixa de entrada do ${network}: ${detail}`);
      console.warn(`[Vizzion] NÃ£o foi possÃ­vel selecionar a caixa de entrada de ${network}:`, error);
    }
  };

  const handleSendAttendanceMessage = async (
    text: string,
    network: ChatNetwork,
    chat: string,
    target?: { tabId?: number; frameId?: number; conversationId?: string },
  ) => {
    if (!isDedicatedAttendanceWindow) throw new Error('Respostas de conversas sÃ³ podem ser enviadas na janela dedicada.');
    if (!attendanceLockOwnedRef.current) throw new Error('Atendimento inativo: outra janela Ã© a responsÃ¡vel.');
    const fallbackTabId = [...attendanceNetworkTabIdsRef.current.entries()]
      .find(([, tabNetwork]) => tabNetwork === network)?.[0];
    const tabId = Number.isInteger(target?.tabId) ? Number(target?.tabId) : fallbackTabId;
    if (tabId == null || attendanceNetworkTabIdsRef.current.get(tabId) !== network) {
      throw new Error(`A conversa nÃ£o pertence a uma aba monitorada do ${network}.`);
    }
    if (network === 'whatsapp') {
      await sendWhatsAppTextInTab(text, chat, tabId);
      rememberAttendanceMessage(`${network}::${chat.toLowerCase()}`, 'Atendente', text);
      return;
    }
    const response = await sendToTab(tabId, network, {
      type: 'CHAT_FILL',
      text,
      send: true,
      expectedChat: chat,
      expectedConversationId: target?.conversationId,
    }, target?.frameId);
    if (!response?.ok) throw new Error(response?.error || `O ${network} nÃ£o confirmou o envio.`);
    rememberAttendanceMessage(`${network}::${chat.toLowerCase()}`, 'Atendente', text);
  };

  const updateAttendanceConversationStatus = (key: string, status: string) => {
    setAtendimentoConversations((previous) => previous.map((conversation) =>
      conversation.key === key ? { ...conversation, status } : conversation));
  };

  const handleDispatchAttendanceMessage = async (
    text: string,
    network: ChatNetwork,
    recipient: string,
  ) => {
    if (isDedicatedAttendanceWindow) throw new Error('Use a central de atendimento do painel para enviar mensagens.');
    if (network !== 'whatsapp' && network !== 'telegram') {
      throw new Error('O disparo manual estÃ¡ disponÃ­vel somente para WhatsApp e Telegram.');
    }

    const chromeApi = (globalThis as any).chrome;
    if (!chromeApi?.tabs) throw new Error('A API de abas do Chrome nÃ£o estÃ¡ disponÃ­vel.');
    const expectedHost = network === 'whatsapp' ? 'web.whatsapp.com' : 'web.telegram.org';
    let tab: any = null;
    const cachedTabId = attendanceDispatchTabIdsRef.current[network];
    if (cachedTabId != null) {
      try {
        const cachedTab = await chromeApi.tabs.get(cachedTabId);
        if (new URL(String(cachedTab.url || '')).hostname === expectedHost) tab = cachedTab;
      } catch {
        attendanceDispatchTabIdsRef.current[network] = undefined;
      }
    }

    if (!tab) {
      tab = await getChatTab(network, { open: true, activate: true, newTab: true });
      if (tab?.id == null) throw new Error(`NÃ£o foi possÃ­vel abrir uma aba prÃ³pria do ${network}.`);
      attendanceDispatchTabIdsRef.current[network] = tab.id;
    } else if (!tab.active) {
      tab = await chromeApi.tabs.update(tab.id, { active: true });
    }

    if (network === 'whatsapp') {
      await sendWhatsAppTextInTab(text, recipient, tab.id);
      return;
    }

    const opened = await sendToTab(tab.id, 'telegram', {
      type: 'CHAT_OPEN',
      name: recipient,
      allowGroup: true,
    });
    if (!opened?.ok) throw new Error(opened?.error || `NÃ£o foi possÃ­vel abrir "${recipient}" no Telegram.`);
    const response = await sendToTab(tab.id, 'telegram', {
      type: 'CHAT_FILL',
      text,
      send: true,
      expectedChat: opened.chat || recipient,
      allowGroup: true,
    });
    if (!response?.ok) throw new Error(response?.error || 'O Telegram nÃ£o confirmou o envio.');
  };

  useEffect(() => {
    if (!authProfile) return;
    const token = localStorage.getItem('vizzion_supabase_access_token') || '';
    (globalThis as any).chrome?.runtime?.sendMessage?.({ type: 'SERVICE_SET_SESSION', token });
    if (isDedicatedAttendanceWindow) {
      setAttendanceNetworkStatus('Atendimento pronto: abra manualmente as redes e ligue o robÃ´ quando desejar.');
      return;
    }
  }, [authProfile]);

  useEffect(() => {
    const runtime = (globalThis as any).chrome?.runtime;
    if (!runtime?.onMessage) return;
    const syncBotState = (message: any) => {
      if (message?.type === 'BOT_ACTIVE_CHANGED') setBotActive(message.active === true);
      if (message?.type === 'WA_DIAGNOSTIC_EVENT') {
        recordLocalDiagnostics(
          String(message.event || 'content_script_event'),
          message.details && typeof message.details === 'object' ? message.details : {},
          message.severity || 'info',
        );
        refreshLocalDiagnostics();
      }
    };
    runtime.onMessage.addListener(syncBotState);
    return () => runtime.onMessage.removeListener(syncBotState);
  }, []);

  // A aba WhatsApp do atendimento dedicado recebe clientes e comandos Admin.
  // O painel principal nÃ£o mantÃ©m um monitor WhatsApp paralelo.
  useEffect(() => {
    if (!isDedicatedAttendanceWindow) {
      let cancelled = false;
      const stopPanelWhatsAppMonitors = async () => {
        const chromeApi = (globalThis as any).chrome;
        if (!chromeApi?.tabs?.query) return;
        try {
          const tabs = await chromeApi.tabs.query({ url: ['https://web.whatsapp.com/*'] });
          const appUrl = chromeApi.runtime.getURL('dist/index.html');
          const appTabs = await chromeApi.tabs.query({});
          const attendanceWindowIds = new Set(appTabs
            .filter((candidate: any) => {
              if (!String(candidate.url || '').startsWith(appUrl)) return false;
              try { return new URL(candidate.url).searchParams.get('view') === 'attendance'; }
              catch { return false; }
            })
            .map((candidate: any) => candidate.windowId)
            .filter((windowId: unknown) => Number.isInteger(windowId)));
          if (cancelled) return;
          await Promise.all(tabs
            .filter((tab: any) => tab.id != null && !attendanceWindowIds.has(tab.windowId))
            .map((tab: any) => chromeApi.tabs.sendMessage(tab.id, { type: 'CHAT_WATCH', on: false }).catch(() => undefined)));
        } catch (error) {
          console.warn('[Vizzion] NÃ£o foi possÃ­vel desativar o monitor do WhatsApp no painel principal:', error);
        }
      };
      void stopPanelWhatsAppMonitors();
      return () => { cancelled = true; };
    }
    let cancelled = false;
    let updating = false;
    let isolatedTabId: number | null = null;
    const setRealWatch = async () => {
      if (updating) return;
      updating = true;
      try {
        let tab = null;
        const pinnedTabId = whatsappMonitorTabIdRef.current;
        if (pinnedTabId != null) {
          try {
            const current = await (globalThis as any).chrome.tabs.get(pinnedTabId);
            const windowCandidate = await getNetTab('whatsapp', { open: false });
            if (String(current.url || '').startsWith('https://web.whatsapp.com/') &&
              current.windowId === windowCandidate?.windowId) tab = current;
          } catch {
            whatsappMonitorTabIdRef.current = null;
          }
        }

        if (!tab) {
          tab = await getNetTab('whatsapp', { open: false });
          if (tab?.id == null) {
            whatsappMonitorTabIdRef.current = null;
            isolatedTabId = null;
            if (!cancelled) setWhatsappMonitorStatus('WhatsApp Web nÃ£o estÃ¡ aberto nesta sessÃ£o do Chrome.');
            return;
          }
          whatsappMonitorTabIdRef.current = tab.id;
        }

        if (isolatedTabId !== tab.id) {
          const chromeApi = (globalThis as any).chrome;
          if (chromeApi?.tabs?.query) {
            const whatsappTabs = await chromeApi.tabs.query({ url: ['https://web.whatsapp.com/*'] });
            const appUrl = chromeApi.runtime.getURL('dist/index.html');
            const appTabs = await chromeApi.tabs.query({});
            const attendanceWindowIds = new Set(appTabs
              .filter((candidate: any) => {
                if (!String(candidate.url || '').startsWith(appUrl)) return false;
                try { return new URL(candidate.url).searchParams.get('view') === 'attendance'; }
                catch { return false; }
              })
              .map((candidate: any) => candidate.windowId)
              .filter((windowId: unknown) => Number.isInteger(windowId)));
            await Promise.all(whatsappTabs
              .filter((candidate: any) => candidate.id != null &&
                candidate.id !== tab.id &&
                !attendanceWindowIds.has(candidate.windowId))
              .map(async (candidate: any) => {
                try {
                  await chromeApi.tabs.sendMessage(candidate.id, { type: 'CHAT_WATCH', on: false });
                } catch (error) {
                  console.warn(`[Vizzion] NÃ£o foi possÃ­vel parar um monitor duplicado na aba WhatsApp ${candidate.id}:`, error);
                }
              }));
          }
          isolatedTabId = tab.id;
        }

        const response = await sendToTab(tab.id, 'whatsapp', { type: 'CHAT_WATCH', on: true });
        if (!response?.ok || response.monitoring !== true) {
          throw new Error(response?.error || 'A aba nÃ£o confirmou o estado do monitor.');
        }
        if (!cancelled) setWhatsappMonitorStatus(`WhatsApp Web conectado; monitor fixado na aba ${tab.id}.`);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        if (!cancelled) setWhatsappMonitorStatus(`Falha no monitor do WhatsApp: ${detail}`);
        console.warn('[Vizzion] WhatsApp Web nÃ£o estÃ¡ disponÃ­vel para o monitor:', error);
      } finally {
        updating = false;
      }
    };
    void setRealWatch();
    const timer = window.setInterval(() => {
      if (!cancelled) void setRealWatch();
    }, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      const tabId = whatsappMonitorTabIdRef.current;
      whatsappMonitorTabIdRef.current = null;
      if (tabId != null) {
        void sendToTab(tabId, 'whatsapp', { type: 'CHAT_WATCH', on: false }).catch((error) =>
          console.warn('[Vizzion] NÃ£o foi possÃ­vel parar o monitor do WhatsApp ao fechar o painel:', error));
      }
    };
  }, []);

  useEffect(() => {
    if (!isDedicatedAttendanceWindow) return;
    if (!attendanceLockOwned) {
      setAttendanceNetworkStatus('Atendimento inativo: outra janela Ã© a responsÃ¡vel.');
      return;
    }
    const chromeApi = (globalThis as any).chrome;
    if (!chromeApi?.tabs?.onUpdated || !chromeApi?.tabs?.onRemoved) return;
    const generation = ++attendanceMonitorGenerationRef.current;
    let cancelled = false;
    let attendanceWindowId: number | null = null;
    let refreshing = false;
    let refreshRequested = false;
    const monitoredTabs = new Map<number, ChatNetwork>();
    const startingTabs = new Set<number>();
    const failedTabs = new Map<number, string>();
    const networkLabels: Record<ChatNetwork, string> = {
      whatsapp: 'WhatsApp',
      telegram: 'Telegram',
      instagram: 'Instagram',
      facebook: 'Facebook',
      tiktok: 'TikTok',
    };
    const networkHosts: Record<ChatNetwork, string> = {
      whatsapp: 'web.whatsapp.com',
      telegram: 'web.telegram.org',
      instagram: 'www.instagram.com',
      facebook: 'www.facebook.com',
      tiktok: 'www.tiktok.com',
    };
    const isSameNetworkHost = (url: string, network: ChatNetwork) => {
      try { return new URL(url).hostname === networkHosts[network]; } catch { return false; }
    };

    const updateMonitorStatus = () => {
      if (cancelled) return;
      if (!botActive) {
        setAttendanceNetworkStatus('Monitoramento pausado.');
        return;
      }
      const active = [...monitoredTabs.entries()]
        .map(([tabId, network]) => `${networkLabels[network]} (aba ${tabId})`);
      const failures = [...failedTabs.entries()]
        .map(([tabId, reason]) => `aba ${tabId}: ${reason}`);
      const activeText = active.length
        ? `Monitorando simultaneamente: ${active.join(', ')}.`
        : 'Nenhuma aba de mensagens compatÃ­vel foi encontrada nesta janela.';
      setAttendanceNetworkStatus([activeText, ...failures].join(' '));
    };

    const stopMonitor = async (tabId: number, stopGeneration = generation) => {
      if (stopGeneration !== attendanceMonitorGenerationRef.current) return;
      const network = monitoredTabs.get(tabId) || attendanceNetworkTabIdsRef.current.get(tabId);
      monitoredTabs.delete(tabId);
      attendanceNetworkTabIdsRef.current.delete(tabId);
      startingTabs.delete(tabId);
      failedTabs.delete(tabId);
      if (!network) return;
      try {
        const tab = await chromeApi.tabs.get(tabId);
        if (stopGeneration !== attendanceMonitorGenerationRef.current) return;
        if (!isSameNetworkHost(String(tab.url || ''), network)) return;
        await sendToTab(tabId, network, { type: 'CHAT_WATCH', on: false });
      } catch (error) {
        console.warn(`[Vizzion] NÃ£o foi possÃ­vel parar o monitor de ${network} na aba ${tabId}:`, error);
      }
    };

    const startMonitor = async (tab: any) => {
      if (cancelled || generation !== attendanceMonitorGenerationRef.current || !botActive || !Number.isInteger(tab?.id)) return;
      const tabId = Number(tab.id);
      const network = tab.network as ChatNetwork;
      if (!['whatsapp', 'telegram', 'instagram', 'facebook', 'tiktok'].includes(network)) return;
      const currentNetwork = attendanceNetworkTabIdsRef.current.get(tabId);
      if (currentNetwork === network && monitoredTabs.has(tabId)) return;
      if (startingTabs.has(tabId)) return;
      if (currentNetwork && currentNetwork !== network) {
        monitoredTabs.delete(tabId);
        attendanceNetworkTabIdsRef.current.delete(tabId);
        failedTabs.delete(tabId);
      }

      startingTabs.add(tabId);
      attendanceNetworkTabIdsRef.current.set(tabId, network);
      try {
        const response = await sendToTab(tabId, network, { type: 'CHAT_WATCH', on: true });
        if (!response?.ok || response.monitoring !== true) {
          throw new Error(response?.error || `${networkLabels[network]} nÃ£o confirmou o inÃ­cio do monitor.`);
        }
        if (cancelled || generation !== attendanceMonitorGenerationRef.current) {
          if (!botActiveRef.current) {
            await sendToTab(tabId, network, { type: 'CHAT_WATCH', on: false });
            if (attendanceNetworkTabIdsRef.current.get(tabId) === network) {
              attendanceNetworkTabIdsRef.current.delete(tabId);
            }
          }
          return;
        }
        monitoredTabs.set(tabId, network);
        failedTabs.delete(tabId);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        if (!cancelled && generation === attendanceMonitorGenerationRef.current) {
          attendanceNetworkTabIdsRef.current.delete(tabId);
          failedTabs.set(tabId, detail);
          console.warn(`[Vizzion] NÃ£o foi possÃ­vel monitorar ${networkLabels[network]} na aba ${tabId}:`, error);
        }
      } finally {
        startingTabs.delete(tabId);
        updateMonitorStatus();
      }
    };

    const refreshOpenChatTabs = async () => {
      if (cancelled || generation !== attendanceMonitorGenerationRef.current) return;
      if (refreshing) {
        refreshRequested = true;
        return;
      }
      refreshing = true;
      do {
        refreshRequested = false;
        try {
          const result = await getOpenChatTabsInVizzionWindow();
          if (cancelled || generation !== attendanceMonitorGenerationRef.current) break;
          attendanceWindowId = result.windowId;
          const openTabIds = new Set<number>(result.tabs.map((tab: any) => Number(tab.id)));
          const allWindowTabs = new Map<number, any>(result.windowTabs
            .filter((tab: any) => Number.isInteger(tab.id))
            .map((tab: any) => [Number(tab.id), tab]));
          for (const tabId of monitoredTabs.keys()) {
            if (!openTabIds.has(tabId)) {
              const tab = allWindowTabs.get(tabId);
              const network = monitoredTabs.get(tabId);
              if (!tab || !network || !isSameNetworkHost(String(tab.url || ''), network)) {
                monitoredTabs.delete(tabId);
                attendanceNetworkTabIdsRef.current.delete(tabId);
              } else {
                await stopMonitor(tabId);
              }
            }
          }
          for (const tabId of failedTabs.keys()) {
            if (!openTabIds.has(tabId)) failedTabs.delete(tabId);
          }
          if (botActive) await Promise.all(result.tabs.map(startMonitor));
          updateMonitorStatus();
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error);
          if (!cancelled) setAttendanceNetworkStatus(`Falha ao localizar as abas abertas: ${detail}`);
          console.warn('[Vizzion] NÃ£o foi possÃ­vel listar as abas de atendimento abertas:', error);
        }
      } while (refreshRequested && !cancelled && generation === attendanceMonitorGenerationRef.current);
      refreshing = false;
    };
    const onTabUpdated = (tabId: number, changeInfo: any, tab: any) => {
      if (attendanceWindowId != null && tab.windowId !== attendanceWindowId) return;
      if (changeInfo.url || changeInfo.status === 'complete') void refreshOpenChatTabs();
    };
    const onTabRemoved = (tabId: number, removeInfo: any) => {
      if (attendanceWindowId != null && removeInfo.windowId !== attendanceWindowId) return;
      monitoredTabs.delete(tabId);
      startingTabs.delete(tabId);
      failedTabs.delete(tabId);
      attendanceNetworkTabIdsRef.current.delete(tabId);
      updateMonitorStatus();
    };

    if (!botActive) {
      updateMonitorStatus();
      return;
    }

    refreshAttendanceMonitorsRef.current = () => { void refreshOpenChatTabs(); };
    chromeApi.tabs.onUpdated.addListener(onTabUpdated);
    chromeApi.tabs.onRemoved.addListener(onTabRemoved);
    void refreshOpenChatTabs();
    const refreshTimer = window.setInterval(() => void refreshOpenChatTabs(), 5000);
    return () => {
      cancelled = true;
      const cleanupGeneration = ++attendanceMonitorGenerationRef.current;
      window.clearInterval(refreshTimer);
      refreshAttendanceMonitorsRef.current = null;
      chromeApi.tabs.onUpdated.removeListener(onTabUpdated);
      chromeApi.tabs.onRemoved.removeListener(onTabRemoved);
      for (const tabId of new Set([...monitoredTabs.keys(), ...startingTabs])) {
        void stopMonitor(tabId, cleanupGeneration);
      }
    };
  }, [isDedicatedAttendanceWindow, attendanceLockOwned, botActive]);

  // Administradores remotos sÃ£o carregados do backend; PINs nunca voltam ao painel.


  const [adminConnections, setAdminConnections] = useState<any[]>([]);

  const loadRemoteAdmins = async () => {
    const data = await automationRequest('/remote-admins');
    const admins = Array.isArray(data?.admins) ? data.admins : [];
    setAdminConnections(admins);
    const now = Date.now();
    connectedRemoteAdminPhonesRef.current = new Set(admins
      .filter((admin: any) => admin.active === true &&
        (!admin.lockedUntil || Date.parse(admin.lockedUntil) <= now))
      .map((admin: any) => String(admin.phone || '').replace(/\D/g, ''))
      .filter(Boolean));
  };
  const createRemoteAdmin = async (input: { phone: string; label: string; pin?: string }) => {
    await automationRequest('/remote-admins', 'POST', input); await loadRemoteAdmins();
  };
  const deleteRemoteAdmin = async (id: string) => {
    await automationRequest(`/remote-admins/${encodeURIComponent(id)}`, 'DELETE'); await loadRemoteAdmins();
  };
  useEffect(() => { if (authProfile?.role === 'masteradmin' || authProfile?.role === 'admin') void loadRemoteAdmins(); }, [authProfile]);



  const mirrorToAdminConnections = async (role: 'user' | 'assistant', text: string, whatsappTabId?: number, targetPhone?: string) => {
    if (role !== 'assistant') return;
    const failures: string[] = [];
    const targetDigits = String(targetPhone || '').replace(/\D/g, '');
    const connections = adminConnections.filter((item) => item.active &&
      (!targetDigits || String(item.phone || '').replace(/\D/g, '') === targetDigits));
    for (const connection of connections) {
      try {
        const tab = whatsappTabId == null
          ? await getBackgroundWhatsAppTab()
          : await getWhatsAppTabById(whatsappTabId);
        if (tab?.id == null) throw new Error('A aba do WhatsApp nÃ£o estÃ¡ aberta na janela do Vizzion.');
        const response = await enqueueWhatsAppTabOperation(tab.id, () =>
          sendToTab(tab.id, 'whatsapp', { type: 'ADMIN_MIRROR', to: connection.phone, phone: connection.phone, role, text }));
        if (!response?.ok) throw new Error(response?.error || 'O WhatsApp nÃ£o confirmou o envio da resposta espelhada.');
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        const phoneSuffix = String(connection.phone || '').replace(/\D/g, '').slice(-4);
        recordLocalDiagnostics('remote_admin_mirror_send_failed', { phoneSuffix, reason }, 'error');
        failures.push(`${phoneSuffix ? `...${phoneSuffix}: ` : ''}${reason}`);
        console.error('[Vizzion] Falha ao espelhar resposta para o administrador remoto:', reason);
      }
    }
    if (failures.length) {
      refreshLocalDiagnostics();
      showToast(`Falha no espelhamento admin: ${failures.join(' | ')}`);
    }
  };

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

  const dailyTasks = getDailyPostTasks(projects, tasks);
  const pendingTasks = dailyTasks.filter((t: any) => t.status !== 'done').length;

  const adminConnectHandledRef = useRef<Set<string>>(new Set());
  const remoteAdminCommandQueueRef = useRef<Array<{ phone: string; chat: string; text: string; requestedAt: number; chatMessageId: string; whatsappTabId?: number; whatsappMessageId?: string; hasMedia: boolean; hasVideoAttachment: boolean }>>([]);
  const remoteAdminQueueRunningRef = useRef(false);
  const atendimentoReplyQueueRef = useRef<Array<{ network: ChatNetwork; chat: string; text: string; key: string; tabId: number; frameId?: number; conversationId?: string; messageId?: string; awaitReply?: boolean }>>([]);
  const atendimentoReplyQueueRunningRef = useRef(false);
  const connectedRemoteAdminPhonesRef = useRef<Set<string>>(new Set());
  const pendingRemoteActionRef = useRef<Map<string, { expiresAt: number; commit: () => Promise<string> }>>(new Map());
  const claimRemoteAdminMessage = (key: string) => new Promise<boolean>((resolve) => {
    const runtime = (globalThis as any).chrome?.runtime;
    if (!runtime?.sendMessage) {
      resolve(true);
      return;
    }
    runtime.sendMessage({ type: 'CLAIM_REMOTE_ADMIN_MESSAGE', key }, (response: any) => {
      if (runtime.lastError) {
        resolve(true);
        return;
      }
      resolve(response?.claimed !== false);
    });
  });
  const whatsappMediaCacheRef = useRef(new Map<string, { promise: Promise<ChatIAAttachment[]>; expiresAt: number }>());
  const brainMessageHandlerRef = useRef<((text: string, mediaFiles?: any, options?: { skipMirrorUser?: boolean; source?: 'whatsapp_admin'; phone?: string; threadId?: string; requestedAt?: number; chatMessageId?: string; whatsappTabId?: number; whatsappMessageId?: string; whatsappChat?: string; hasVideoAttachment?: boolean }) => Promise<void>) | null>(null);
  const addPendingRemoteAction = (phone: string, commit: () => Promise<string>) => {
    const current = pendingRemoteActionRef.current.get(phone);
    if (current && current.expiresAt > Date.now()) {
      throw new Error('JÃ¡ existe uma aÃ§Ã£o aguardando confirmaÃ§Ã£o deste administrador. Responda CONFIRMAR ou CANCELAR antes de enviar outro pedido.');
    }
    pendingRemoteActionRef.current.set(phone, {
      expiresAt: Date.now() + 10 * 60 * 1000,
      commit,
    });
  };

  const readWhatsAppMedia = async (
    messageId: string,
    chatName = '',
    whatsappTabId?: number,
    downloadVideoToDisk = false,
  ) => {
    if (!messageId) throw new Error('O WhatsApp nÃ£o informou o identificador da mensagem com anexo.');
    const cache = whatsappMediaCacheRef.current;
    const now = Date.now();
    for (const [cachedId, entry] of cache) {
      if (entry.expiresAt <= now) cache.delete(cachedId);
    }
    const cached = cache.get(messageId);
    if (cached) return cached.promise;

    const promise = (async () => {
      const tab = whatsappTabId == null
        ? await getBackgroundWhatsAppTab()
        : await getWhatsAppTabById(whatsappTabId);
      if (tab?.id == null) throw new Error('A aba do WhatsApp Web nÃ£o estÃ¡ disponÃ­vel.');
      if (downloadVideoToDisk) {
        const directory = await getWhatsAppDownloadsDirectoryStatus();
        if (!directory.name) {
          throw new Error('Selecione a pasta de downloads do Chrome em ConfiguraÃ§Ãµes antes de receber vÃ­deos.');
        }
        if (directory.permission !== 'granted') {
          throw new Error('A pasta de downloads estÃ¡ salva, mas precisa de autorizaÃ§Ã£o. Clique em â€œAutorizar acessoâ€ nas ConfiguraÃ§Ãµes da Vizzion.');
        }
      }
      const metadata = await sendToTab(tab.id, 'whatsapp', {
        type: 'CHAT_MEDIA',
        messageId,
        offset: 0,
        chatName,
        downloadToDisk: true,
      });
      if (!metadata?.ok) throw new Error(metadata?.error || 'NÃ£o foi possÃ­vel ler o anexo do WhatsApp.');
      if (metadata.downloadPath) {
        const file = await readDownloadedWhatsAppVideo(String(metadata.downloadPath));
        return [{
          name: file.name,
          type: 'video' as const,
          url: URL.createObjectURL(file),
          file,
        }];
      }
      if (!Number.isFinite(metadata.chunkSize) || metadata.chunkSize <= 0 || metadata.chunkSize > 1024 * 1024) {
        throw new Error('O WhatsApp retornou um tamanho de bloco invÃ¡lido para o anexo.');
      }
      const allowedMimeTypes = new Set([
        'image/jpeg', 'image/png', 'image/webp', 'video/mp4',
        'text/csv', 'text/tab-separated-values', 'text/plain', 'application/pdf',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ]);
      if (!allowedMimeTypes.has(String(metadata.mimeType).toLowerCase())) {
        throw new Error(`O formato ${metadata.mimeType || 'desconhecido'} ainda nÃ£o Ã© aceito pelo Brain.`);
      }
      if (!Number.isFinite(metadata.size) || metadata.size <= 0 || metadata.size > 50 * 1024 * 1024) {
        throw new Error('O anexo estÃ¡ vazio ou excede o limite de 50 MB.');
      }
      const chunks: Uint8Array[] = [];
      for (let offset = 0; offset < metadata.size; offset += metadata.chunkSize) {
        const part = await sendToTab(tab.id, 'whatsapp', { type: 'CHAT_MEDIA', messageId, offset });
        if (!part?.ok || typeof part.data !== 'string') throw new Error(part?.error || 'Falha ao transferir uma parte do anexo.');
        const binary = atob(part.data);
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
        chunks.push(bytes);
      }
      const buffer = new ArrayBuffer(metadata.size);
      const assembled = new Uint8Array(buffer);
      let writeOffset = 0;
      for (const chunk of chunks) {
        assembled.set(chunk, writeOffset);
        writeOffset += chunk.byteLength;
      }
      const file = new File([buffer], String(metadata.name || 'whatsapp-anexo'), { type: String(metadata.mimeType) });
      if (file.size !== metadata.size) throw new Error('A transferÃªncia do anexo terminou incompleta.');
      const extension = file.name.split('.').pop()?.toLowerCase() || '';
      const type: ChatIAAttachment['type'] = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' :
        ['csv', 'tsv', 'xlsx'].includes(extension) ? 'sheet' : 'file';
      return [{ name: file.name, type, url: URL.createObjectURL(file), file }];
    })();
    const entry = { promise, expiresAt: Number.POSITIVE_INFINITY };
    cache.set(messageId, entry);
    void promise.then(() => {
      entry.expiresAt = Date.now() + 10 * 60 * 1000;
      while (cache.size > 5) {
        const oldestReady = [...cache].find(([cachedId, item]) =>
          cachedId !== messageId && Number.isFinite(item.expiresAt));
        if (!oldestReady) break;
        cache.delete(oldestReady[0]);
      }
    }, () => {
      if (cache.get(messageId) === entry) cache.delete(messageId);
    });
    return promise;
  };

  const readWhatsAppAdminMedia = async (
    messageId: string,
    phone: string,
    chatName: string,
    whatsappTabId?: number,
    hasVideo = false,
  ) => {
    if (!phone || !connectedRemoteAdminPhonesRef.current.has(phone)) throw new Error('Remetente nÃ£o estÃ¡ conectado como administrador.');
    return readWhatsAppMedia(messageId, chatName, whatsappTabId, hasVideo);
  };

  const handleUseWhatsAppAttachment = async (message: SimulatorMessage) => {
    if (message.network !== 'whatsapp' || !message.hasMedia || !message.messageId) {
      throw new Error('NÃ£o foi possÃ­vel identificar o anexo desta mensagem do WhatsApp.');
    }
    const files = await readWhatsAppMedia(message.messageId, message.chat, message.tabId);
    setQueuedChatAttachments({ id: `${message.messageId}:${Date.now()}`, files });
    setActiveTab('chat');
  };

  // Um Ãºnico fluxo INCOMING reconhece conexÃ£o admin e atendimento automÃ¡tico.
  const atendimentoHandledRef = useRef<Set<string>>(new Set());
  const sendRemoteAdminText = (text: string, chat: string, whatsappTabId?: number) => whatsappTabId == null
    ? sendText(text, 'whatsapp', chat, { background: true })
    : sendWhatsAppTextInTab(text, chat, whatsappTabId);
  const setRemoteAttachmentError = (chatMessageId: string, reason: string) => {
    setChatMessages((previous) => previous.map((item) => item.id === chatMessageId
      ? { ...item, attachmentStatus: 'error', attachmentStatusMessage: reason }
      : item));
  };
  const queueRemoteAdminCommand = () => {
    if (isDedicatedAttendanceWindow && !attendanceLockOwnedRef.current) return;
    if (remoteAdminQueueRunningRef.current) return;
    remoteAdminQueueRunningRef.current = true;
    void (async () => {
      try {
        while (remoteAdminCommandQueueRef.current.length) {
          const command = remoteAdminCommandQueueRef.current.shift();
          if (!command) continue;
          try {
            const remoteCommand = command.text.trim().toUpperCase();
            let pending = pendingRemoteActionRef.current.get(command.phone);
            if (pending && pending.expiresAt <= Date.now()) {
              pendingRemoteActionRef.current.delete(command.phone);
              pending = undefined;
            }

            if (pending && ['CONFIRMAR', 'CANCELAR'].includes(remoteCommand)) {
              pendingRemoteActionRef.current.delete(command.phone);
              let response = 'AÃ§Ã£o cancelada. Nenhuma publicaÃ§Ã£o ou importaÃ§Ã£o foi realizada.';
              if (remoteCommand === 'CONFIRMAR') {
                try {
                  response = await pending.commit();
                } catch (error) {
                  response = `A aÃ§Ã£o nÃ£o foi concluÃ­da: ${error instanceof Error ? error.message : 'erro desconhecido'}`;
                }
              }
              await sendRemoteAdminText(response, command.chat, command.whatsappTabId);
              continue;
            }
            if (['CONFIRMAR', 'CANCELAR'].includes(remoteCommand)) {
              await sendRemoteAdminText('NÃ£o hÃ¡ uma aÃ§Ã£o pendente para confirmar ou cancelar.', command.chat, command.whatsappTabId);
              continue;
            }
            if (pending) {
              const reason = 'JÃ¡ existe uma aÃ§Ã£o aguardando confirmaÃ§Ã£o. Responda CONFIRMAR ou CANCELAR e reenvie este pedido depois.';
              if (command.hasMedia) setRemoteAttachmentError(command.chatMessageId, reason);
              await sendRemoteAdminText(reason, command.chat, command.whatsappTabId);
              continue;
            }

            let mediaFiles: ChatIAAttachment[] | undefined;
            if (command.hasMedia) {
              try {
                mediaFiles = await readWhatsAppAdminMedia(
                  command.whatsappMessageId || '',
                  command.phone,
                  command.chat,
                  command.whatsappTabId,
                  command.hasVideoAttachment,
                );
              } catch (error) {
                const reason = error instanceof Error ? error.message : 'formato ou mÃ­dia indisponÃ­vel.';
                setRemoteAttachmentError(command.chatMessageId, reason);
                recordLocalDiagnostics('remote_admin_media_read_failed', { phoneSuffix: command.phone.slice(-4), reason }, 'warn');
                refreshLocalDiagnostics();
                await sendRemoteAdminText(`NÃ£o consegui processar o anexo: ${reason}`, command.chat, command.whatsappTabId);
                continue;
              }
            }
            if (!brainMessageHandlerRef.current) throw new Error('O Vizzion Brain ainda nÃ£o estÃ¡ pronto.');
            await brainMessageHandlerRef.current(`[WhatsApp Admin ${command.phone}] ${command.text}`, mediaFiles, { skipMirrorUser: true, source: 'whatsapp_admin', phone: command.phone, threadId: `whatsapp-admin:${command.phone}`, requestedAt: command.requestedAt, chatMessageId: command.chatMessageId, whatsappTabId: command.whatsappTabId, whatsappMessageId: command.whatsappMessageId, whatsappChat: command.chat, hasVideoAttachment: command.hasVideoAttachment });
          } catch (error) {
            recordLocalDiagnostics('remote_admin_command_failed', { phoneSuffix: command.phone.slice(-4), reason: String(error) }, 'error');
            refreshLocalDiagnostics();
            console.error('[Vizzion] Comando do admin remoto nÃ£o foi processado:', error);
            try {
              await sendRemoteAdminText(`NÃ£o consegui processar essa solicitaÃ§Ã£o: ${error instanceof Error ? error.message : 'erro desconhecido'}`, command.chat, command.whatsappTabId);
            } catch (replyError) {
              console.error('[Vizzion] NÃ£o foi possÃ­vel informar a falha ao admin remoto:', replyError);
            }
          }
        }
      } finally {
        remoteAdminQueueRunningRef.current = false;
        if (remoteAdminCommandQueueRef.current.length) queueRemoteAdminCommand();
      }
    })();
  };
  useEffect(() => {
    const runtime = (globalThis as any).chrome?.runtime;
    if (!runtime?.onMessage) return;
    const finishSocialReply = async (
      item: { network: ChatNetwork; tabId: number; messageId?: string; awaitReply?: boolean },
      result: { success: boolean; error?: string },
    ) => {
      if (!['instagram', 'facebook'].includes(item.network) || !item.awaitReply || !item.messageId ||
        !Number.isInteger(item.tabId) || item.tabId < 0) return;
      try {
        const chromeApi = (globalThis as any).chrome;
        await chromeApi.tabs.sendMessage(item.tabId, {
          type: 'SOCIAL_REPLY_RESULT',
          messageId: item.messageId,
          success: result.success,
          error: result.error || '',
        });
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        console.warn(`[Vizzion] Falha ao liberar a fila social de ${item.network}:`, detail);
        setAttendanceNetworkStatus(`Falha ao confirmar a resposta de ${item.network}; a fila aguardará o timeout.`);
      }
    };
    const processReplyQueue = async () => {
      if (isDedicatedAttendanceWindow && !attendanceLockOwnedRef.current) return;
      if (atendimentoReplyQueueRunningRef.current) return;
      atendimentoReplyQueueRunningRef.current = true;
      try {
        while (atendimentoReplyQueueRef.current.length) {
          const item = atendimentoReplyQueueRef.current.shift();
          if (!item) continue;
          if (!botActiveRef.current) {
            updateAttendanceConversationStatus(item.key, 'RobÃ´ pausado antes do processamento; resposta cancelada.');
            setAttendanceNetworkStatus(`Resposta de ${item.chat} cancelada porque o robÃ´ foi pausado.`);
            await finishSocialReply(item, { success: false, error: 'O robÃ´ foi pausado antes do processamento.' });
            continue;
          }
          try {
            const history = rememberAttendanceMessage(item.key, 'Cliente', item.text);
            updateAttendanceConversationStatus(item.key, 'IA analisando a mensagem recebida...');
            setAttendanceNetworkStatus(`Mensagem de ${item.chat} recebida; IA analisando pelo ${item.network}.`);
            const selectedProject = projects.find((project) => project.id === selectedProjectId);
            if (!selectedProject) throw new Error('Selecione um projeto autorizado antes de atender mensagens.');
            const scopedProducts = selectedProjectId === 'proj-vizzion' ? products : products.filter((product) => product.projectId === selectedProjectId);
            const reply = await generateGeminiAtendimentoReply({
              message: item.text,
              network: item.network,
              projectId: selectedProject.id,
              products: scopedProducts,
              projectName: selectedProject?.name,
              projectPrompt: selectedProject?.aiPrompt,
              botConfig: selectedProject?.botConfig,
              history: history.join('\n'),
            });
            if (!botActiveRef.current) {
              updateAttendanceConversationStatus(item.key, 'RobÃ´ pausado antes do envio; resposta cancelada.');
              setAttendanceNetworkStatus(`Resposta de ${item.chat} cancelada porque o robÃ´ foi pausado.`);
              await finishSocialReply(item, {
                success: item.network === 'instagram',
                error: 'O robÃ´ foi pausado antes do envio.',
              });
              continue;
            }
            updateAttendanceConversationStatus(item.key, 'IA respondeu; enviando para a conversa...');
            setAttendanceNetworkStatus(`Resposta gerada pela IA; enviando para ${item.chat} pelo ${item.network}.`);
            if (item.network === 'whatsapp') {
              if (!Number.isInteger(item.tabId)) throw new Error('A aba WhatsApp da janela de atendimento nÃ£o estÃ¡ disponÃ­vel.');
              await sendWhatsAppTextInTab(reply, item.chat, item.tabId);
            } else {
              const replyChunks = item.network === 'instagram'
                ? splitSocialReply(reply)
                : [reply];
              let response: any = null;
              for (const [chunkIndex, chunk] of replyChunks.entries()) {
                response = await sendToTab(item.tabId, item.network, {
                  type: 'CHAT_FILL',
                  text: chunk,
                  send: true,
                  expectedChat: item.chat,
                  expectedConversationId: item.conversationId,
                  requestId: `${item.messageId}:${chunkIndex + 1}`,
                }, item.frameId);
                if (!response?.ok && response?.blocked && item.network === 'instagram') {
                  const reopened = await sendToTab(item.tabId, item.network, {
                    type: 'CHAT_REOPEN',
                    expectedChat: item.chat,
                    expectedConversationId: item.conversationId,
                  });
                  if (!reopened?.ok) {
                    throw new Error(reopened?.error || `Não foi possível retomar a conversa ${item.chat}.`);
                  }
                  response = await sendToTab(item.tabId, item.network, {
                    type: 'CHAT_FILL',
                    text: chunk,
                    send: true,
                    expectedChat: item.chat,
                    expectedConversationId: item.conversationId,
                    requestId: `${item.messageId}:${chunkIndex + 1}`,
                  }, item.frameId);
                }
                if (!response?.ok) break;
              }
              if (!response?.ok) {
                if (item.network === 'instagram') {
                  recordLocalDiagnostics('instagram_chat_fill_rejected', {
                    tabId: item.tabId,
                    frameId: item.frameId ?? null,
                    responseReceived: response !== undefined && response !== null,
                    responseKeys: response && typeof response === 'object' ? Object.keys(response) : [],
                    reason: String(response?.error || ''),
                  }, 'error');
                  refreshLocalDiagnostics();
                }
                throw new Error(response?.error || `O ${item.network} nÃ£o confirmou o envio.`);
              }
            }
            rememberAttendanceMessage(item.key, 'Atendente', reply);
            const time = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
            setAtendimentoConversations((previous) => {
              const index = previous.findIndex((conversation) => conversation.key === item.key);
              if (index < 0) return previous;
              const next = [...previous];
              const botMessage: SimulatorMessage = {
                id: `bot-${Date.now()}`,
                sender: 'bot',
                text: reply,
                time,
                chat: item.chat,
                network: item.network,
              };
              next[index] = {
                ...next[index],
                lastText: reply,
                lastTime: time,
                status: 'Resposta da IA enviada.',
                messages: [...next[index].messages, botMessage].slice(-200),
              };
              return [next[index], ...next.filter((_, nextIndex) => nextIndex !== index)];
            });
            setAttendanceNetworkStatus(`Resposta da IA enviada e confirmada para ${item.chat} pelo ${item.network}.`);
            await finishSocialReply(item, { success: true });
          } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            updateAttendanceConversationStatus(item.key, `Falha na resposta: ${detail}`);
            setAttendanceNetworkStatus(`Falha ao processar/responder ${item.chat} pelo ${item.network}: ${detail}`);
            console.warn(`[Vizzion] Resposta automÃ¡tica falhou em ${item.network}:`, error);
            showToast(`Resposta automÃ¡tica nÃ£o enviada em ${item.network}: ${detail}`);
            if (item.network === 'instagram') {
              const queued = atendimentoReplyQueueRef.current;
              const blockedItems = queued.filter((pending) =>
                pending.network === 'instagram' && pending.key === item.key,
              );
              atendimentoReplyQueueRef.current = queued.filter((pending) =>
                pending.network !== 'instagram' || pending.key !== item.key,
              );
              for (const blocked of blockedItems) {
                updateAttendanceConversationStatus(blocked.key, 'Resposta pausada apÃ³s falha anterior; aguardando nova mensagem do cliente.');
                await finishSocialReply(blocked, {
                  success: false,
                  error: 'Resposta pausada apÃ³s falha anterior nesta conversa.',
                });
              }
              if (blockedItems.length) {
                recordLocalDiagnostics('instagram_reply_queue_paused', {
                  chat: item.chat,
                  skippedPendingReplies: blockedItems.length,
                }, 'warn');
                refreshLocalDiagnostics();
              }
            }
            await finishSocialReply(item, { success: false, error: detail });
          }
        }
      } finally {
        atendimentoReplyQueueRunningRef.current = false;
        if (atendimentoReplyQueueRef.current.length && botActiveRef.current) void processReplyQueue();
      }
    };
    const handleIncoming = async (message: any, sender: any) => {
      if (isDedicatedAttendanceWindow && !attendanceLockOwnedRef.current) {
        if (['instagram', 'facebook'].includes(message?.net) && Number.isInteger(sender?.tab?.id)) {
          await finishSocialReply({
            network: message.net as ChatNetwork,
            tabId: Number(sender.tab.id),
            messageId: String(message.messageId || ''),
            awaitReply: message.awaitReply === true,
          }, { success: false, error: 'Esta janela nÃ£o Ã© responsÃ¡vel pelo atendimento.' });
        }
        return;
      }
      if (message?.type !== 'INCOMING' ||
        !['whatsapp', 'telegram', 'instagram', 'facebook', 'tiktok'].includes(message.net) ||
        (!message.text && !message.hasMedia)) return;
      const network = message.net as ChatNetwork;
      if (message.papel !== (isDedicatedAttendanceWindow ? 'atendimento' : 'painel')) return;
      if (network === 'telegram' && message.group === true) return;
      const senderTabId = Number.isInteger(sender?.tab?.id) ? Number(sender.tab.id) : null;
      if (isDedicatedAttendanceWindow) {
        if (senderTabId == null || attendanceNetworkTabIdsRef.current.get(senderTabId) !== network) return;
        if (network === 'tiktok' && (!Number.isInteger(sender?.frameId) || sender.frameId === 0)) return;
        const expectedHosts: Record<ChatNetwork, string> = {
          whatsapp: 'web.whatsapp.com',
          telegram: 'web.telegram.org',
          instagram: 'www.instagram.com',
          facebook: 'www.facebook.com',
          tiktok: 'www.tiktok.com',
        };
        try {
          if (new URL(String(sender?.tab?.url || '')).hostname !== expectedHosts[network]) return;
        } catch { return; }
      } else {
        if (network !== 'whatsapp' || senderTabId !== whatsappMonitorTabIdRef.current) return;
      }
      const sourceWhatsAppTabId = network === 'whatsapp' ? senderTabId ?? undefined : undefined;
      const acknowledgeIncoming = async () => {
        if (sourceWhatsAppTabId == null || !message.messageId) return;
        try {
          await (globalThis as any).chrome.tabs.sendMessage(sourceWhatsAppTabId, {
            type: 'VIZZION_INCOMING_ACK',
            messageId: String(message.messageId),
            handled: true,
          });
        } catch (error) {
          console.warn('[Vizzion] NÃ£o foi possÃ­vel confirmar o recebimento da mensagem do WhatsApp:', error);
        }
      };
      const chat = String(message.chat || '').trim();
      if (!chat) {
        if (network === 'whatsapp') {
          if (isDedicatedAttendanceWindow) {
            setAttendanceNetworkStatus('Mensagem recebida sem identificaÃ§Ã£o do chat; nÃ£o foi enfileirada.');
          }
          await acknowledgeIncoming();
        }
        await finishSocialReply({
          network,
          tabId: senderTabId ?? -1,
          messageId: String(message.messageId || ''),
          awaitReply: message.awaitReply === true,
        }, { success: false, error: 'A conversa nÃ£o foi identificada.' });
        return;
      }
      const rawText = String(message.text || '');
      const firstLine = rawText.split('\n').map((l: string) => l.trim()).filter(Boolean)[0] || '';
      const key = `${network}::${chat.toLowerCase()}`;
      const unique = `${network}:${String(message.messageId || `${key}:${rawText.slice(0, 120)}`)}:${message.hasMedia ? 'media' : 'text'}`;

      if (isDedicatedAttendanceWindow && network === 'instagram' && message.messageId) {
        let claim: any = null;
        try {
          claim = await (globalThis as any).chrome.runtime.sendMessage({
            type: 'SOCIAL_INCOMING_CLAIM',
            papel: 'atendimento',
            network,
            tabId: senderTabId,
            messageId: String(message.claimId || message.messageId),
          });
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          recordLocalDiagnostics('social_incoming_global_claim_failed', { network, messageId: String(message.messageId), reason }, 'error');
          refreshLocalDiagnostics();
          await finishSocialReply({
            network,
            tabId: senderTabId ?? -1,
            messageId: String(message.messageId),
            awaitReply: message.awaitReply === true,
          }, { success: false, error: reason });
          return;
        }
        if (!claim?.claimed) {
          recordLocalDiagnostics('social_incoming_global_duplicate_suppressed', {
            network,
            messageId: String(message.messageId),
            reason: String(claim?.reason || 'claim-not-granted'),
          }, 'warn');
          refreshLocalDiagnostics();
          await finishSocialReply({
            network,
            tabId: senderTabId ?? -1,
            messageId: String(message.messageId),
            awaitReply: message.awaitReply === true,
          }, { success: true, error: 'A mesma mensagem já está sendo processada em outra aba.' });
          return;
        }
      }

      if (isDedicatedAttendanceWindow && network === 'whatsapp' && /^(?:enter as admin|vizzion connect as admin)$/i.test(firstLine)) {
        if (!await claimRemoteAdminMessage(unique)) {
          await acknowledgeIncoming();
          return;
        }
        if (adminConnectHandledRef.current.has(unique)) {
          await acknowledgeIncoming();
          return;
        }
        adminConnectHandledRef.current.add(unique);
        if (adminConnectHandledRef.current.size > 2000) adminConnectHandledRef.current = new Set([...adminConnectHandledRef.current].slice(-1000));

        const phone = String(message.senderPhone || '').replace(/\D/g, '');
        const phoneSuffix = phone.slice(-4);
        try {
          if (!phone) throw new Error('NÃ£o consegui identificar o nÃºmero do remetente nesta conversa.');
          const result = await automationRequest('/remote-admins/verify', 'POST', { phone });
          connectedRemoteAdminPhonesRef.current.add(phone);
          setAdminConnections((current) => {
            const existing = current.find((item) => String(item.phone || '').replace(/\D/g, '') === phone);
            if (existing) return current.map((item) => item === existing ? { ...item, active: true } : item);
            return [...current, {
              id: result?.admin?.id || `remote-${phone}`,
              phone,
              label: result?.admin?.label || 'Admin remoto',
              active: true,
            }];
          });
          try {
            await sendRemoteAdminText('Chat AI Vizzion Operator Connected', chat, sourceWhatsAppTabId);
          } catch (error: any) {
            const detail = error?.message || 'NÃ£o foi possÃ­vel enviar a confirmaÃ§Ã£o pelo WhatsApp.';
            recordLocalDiagnostics('remote_admin_confirm_send_failed', { phoneSuffix, reason: detail }, 'error');
            refreshLocalDiagnostics();
            showToast(`Admin autorizado, mas a confirmaÃ§Ã£o nÃ£o foi enviada: ${detail}`);
          }
        } catch (error: any) {
          const detail = error?.message || 'Falha ao validar a conexÃ£o admin.';
          recordLocalDiagnostics('remote_admin_connect_rejected', { phoneSuffix, reason: detail }, 'warn');
          refreshLocalDiagnostics();
          try {
            await sendRemoteAdminText(`ConexÃ£o recusada: ${detail}`, chat, sourceWhatsAppTabId);
          } catch (replyError: any) {
            console.error('[Vizzion] NÃ£o foi possÃ­vel informar a recusa da conexÃ£o admin:', replyError);
            showToast(`ConexÃ£o admin recusada: ${detail}`);
          }
        }
        await acknowledgeIncoming();
        return;
      }

      const senderPhone = String(message.senderPhone || '').replace(/\D/g, '');
      if (isDedicatedAttendanceWindow && network === 'whatsapp' && senderPhone && connectedRemoteAdminPhonesRef.current.has(senderPhone)) {
        if (!await claimRemoteAdminMessage(unique)) {
          await acknowledgeIncoming();
          return;
        }
        if (atendimentoHandledRef.current.has(unique)) {
          await acknowledgeIncoming();
          return;
        }
        atendimentoHandledRef.current.add(unique);
        const chatMessageId = `whatsapp-admin-${String(message.messageId || unique)}`;
        const mirroredMessage: ChatMessage = {
          id: chatMessageId,
          channelId: 'ia',
          role: 'admin_whatsapp',
          threadId: `whatsapp-admin:${senderPhone}`,
          senderName: `WhatsApp Admin (+${senderPhone})`,
          text: `[WhatsApp Admin ${senderPhone}] ${rawText}`,
          timestamp: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
          media: [],
          ...(message.hasMedia ? {
            attachmentStatus: 'loading' as const,
            attachmentStatusMessage: message.hasVideo
            ? 'Baixando o vÃ­deo para a pasta Downloads.'
              : 'Localizando o arquivo original no WhatsApp Web.',
          } : {}),
        };
        setChatMessages((previous) => {
          const index = previous.findIndex((item) => item.id === chatMessageId);
          if (index < 0) return [...previous, mirroredMessage];
          return previous.map((item, itemIndex) => itemIndex === index
            ? { ...item, ...mirroredMessage }
            : item);
        });
        const requestedAt = Date.now();
        remoteAdminCommandQueueRef.current.push({
          phone: senderPhone,
          chat,
          text: rawText,
          requestedAt,
          chatMessageId,
          whatsappTabId: sourceWhatsAppTabId,
          whatsappMessageId: String(message.messageId || ''),
          hasMedia: Boolean(message.hasMedia),
          hasVideoAttachment: Boolean(message.hasVideo),
        });
        queueRemoteAdminCommand();
        await acknowledgeIncoming();
        return;
      }

      if (!isDedicatedAttendanceWindow) {
        await acknowledgeIncoming();
        await finishSocialReply({
          network,
          tabId: senderTabId ?? -1,
          messageId: String(message.messageId || ''),
          awaitReply: message.awaitReply === true,
        }, { success: false, error: 'O atendimento dedicado nÃ£o estÃ¡ ativo.' });
        return;
      }
      if (message.hasMedia && (!rawText.trim() || rawText.trim() === '[Anexo recebido]')) {
        updateAttendanceConversationStatus(key, 'Anexo detectado, mas nÃ£o enviado Ã  IA porque nÃ£o hÃ¡ texto na mensagem.');
        setAttendanceNetworkStatus(`Anexo recebido de ${chat}; aguardando solicitaÃ§Ã£o de copy ou texto.`);
        await acknowledgeIncoming();
        await finishSocialReply({
          network,
          tabId: senderTabId ?? -1,
          messageId: String(message.messageId || ''),
          awaitReply: message.awaitReply === true,
        }, { success: true, error: 'A mensagem nÃ£o contÃ©m texto para responder.' });
        return;
      }
      if (!botActive) {
        updateAttendanceConversationStatus(key, 'Mensagem detectada com o robÃ´ pausado; nenhuma resposta foi gerada.');
        setAttendanceNetworkStatus(`Mensagem de ${chat} detectada, mas o robÃ´ estÃ¡ pausado.`);
        await acknowledgeIncoming();
        await finishSocialReply({
          network,
          tabId: senderTabId ?? -1,
          messageId: String(message.messageId || ''),
          awaitReply: message.awaitReply === true,
        }, { success: true, error: 'O robÃ´ estÃ¡ pausado.' });
        return;
      }
      if (atendimentoHandledRef.current.has(unique)) {
        updateAttendanceConversationStatus(key, 'Mensagem duplicada ignorada pelo controle de repetiÃ§Ã£o.');
        await acknowledgeIncoming();
        await finishSocialReply({
          network,
          tabId: senderTabId ?? -1,
          messageId: String(message.messageId || ''),
          awaitReply: message.awaitReply === true,
        }, { success: true, error: 'A mensagem jÃ¡ foi processada anteriormente.' });
        return;
      }
      atendimentoHandledRef.current.add(unique);
      if (atendimentoHandledRef.current.size > 2000) atendimentoHandledRef.current = new Set([...atendimentoHandledRef.current].slice(-1000));
      atendimentoReplyQueueRef.current.push({
        network,
        chat,
        text: rawText,
        key,
        tabId: Number(sender?.tab?.id),
        frameId: Number.isInteger(sender?.frameId) ? sender.frameId : undefined,
        conversationId: String(message.conversationId || ''),
        messageId: String(message.messageId || ''),
        awaitReply: message.awaitReply === true,
      });
      updateAttendanceConversationStatus(key, 'Mensagem recebida; aguardando processamento da IA.');
      setAttendanceNetworkStatus(`Mensagem de ${chat} recebida do monitor; adicionada Ã  fila de respostas.`);
      await acknowledgeIncoming();
      void processReplyQueue();
    };
    const incomingMessageListener = (message: any, sender: any) => {
      if (message?.type !== 'INCOMING') return false;
      void handleIncoming(message, sender).catch((error) => {
        const reason = error instanceof Error ? error.message : String(error);
        recordLocalDiagnostics('incoming_handler_failed', {
          network: String(message?.net || ''),
          messageId: String(message?.messageId || ''),
          reason,
        }, 'error');
        refreshLocalDiagnostics();
      });
      // This is a fire-and-forget event listener. Returning the async handler's
      // Promise would answer unrelated runtime.sendMessage calls with undefined
      // and race the background response for INSTAGRAM_PAGE_ACTION.
      return false;
    };
    runtime.onMessage.addListener(incomingMessageListener);
    return () => runtime.onMessage.removeListener(incomingMessageListener);
  }, [botActive, projects, selectedProjectId, products, isDedicatedAttendanceWindow, attendanceLockOwned]);

  useEffect(() => {
    if (!isDedicatedAttendanceWindow) return;
    const runtime = (globalThis as any).chrome?.runtime;
    if (!runtime?.onMessage) return;
    const pushIncomingConversation = (message: any, sender: any) => {
      if (!attendanceLockOwnedRef.current) return;
      if (message?.type !== 'INCOMING' ||
        message.papel !== 'atendimento' ||
        !['whatsapp', 'telegram', 'instagram', 'facebook', 'tiktok'].includes(message.net) ||
        (!message.text && !message.hasMedia) ||
        (message.net === 'telegram' && message.group === true) ||
        !Number.isInteger(sender?.tab?.id) ||
        attendanceNetworkTabIdsRef.current.get(Number(sender.tab.id)) !== message.net) return;

      const network = message.net as ChatNetwork;
      if (network === 'tiktok' && (!Number.isInteger(sender?.frameId) || sender.frameId === 0)) return;
      const expectedHosts: Record<ChatNetwork, string> = {
        whatsapp: 'web.whatsapp.com',
        telegram: 'web.telegram.org',
        instagram: 'www.instagram.com',
        facebook: 'www.facebook.com',
        tiktok: 'www.tiktok.com',
      };
      try {
        if (new URL(String(sender?.tab?.url || '')).hostname !== expectedHosts[network]) return;
      } catch {
        return;
      }

      const chat = String(message.chat || 'Contato').trim() || 'Contato';
      const key = `${network}::${chat.toLowerCase()}`;
      const time = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      const text = String(message.text || '[Anexo recebido]');
      const incoming: SimulatorMessage = {
        id: String(message.messageId || `in-${Date.now()}`),
        sender: 'client',
        text,
        time,
        chat,
        network,
        messageId: message.messageId,
        hasMedia: Boolean(message.hasMedia),
        tabId: Number(sender.tab.id),
        frameId: Number.isInteger(sender?.frameId) ? sender.frameId : undefined,
      };
      const target = {
        tabId: Number(sender.tab.id),
        frameId: Number.isInteger(sender?.frameId) ? sender.frameId : undefined,
        conversationId: String(message.conversationId || ''),
      };
      const status = message.hasMedia && (!String(message.text || '').trim() || text === '[Anexo recebido]')
        ? 'Anexo detectado; a IA precisa de uma solicitaÃ§Ã£o de copy para analisar a mÃ­dia.'
        : botActive
          ? 'Mensagem detectada pelo monitor; aguardando processamento da IA.'
          : 'Mensagem detectada com o robÃ´ pausado.';

      setAtendimentoConversations((previous) => {
        const index = previous.findIndex((conversation) => conversation.key === key);
        if (index >= 0) {
          const current = previous[index];
          const existingMessageIndex = message.messageId
            ? current.messages.findIndex((item) => item.messageId === message.messageId)
            : -1;
          if (existingMessageIndex >= 0) {
            if (!message.hasMedia || current.messages[existingMessageIndex].hasMedia) return previous;
            const updatedMessages = [...current.messages];
            updatedMessages[existingMessageIndex] = { ...updatedMessages[existingMessageIndex], hasMedia: true };
            const next = [...previous];
            next[index] = { ...current, ...target, messages: updatedMessages };
            return next;
          }
          const next = [...previous];
          next[index] = {
            ...current,
            ...target,
            lastText: incoming.text,
            lastTime: time,
            unread: current.unread + 1,
            status,
            messages: [...current.messages, incoming].slice(-200),
          };
          return [next[index], ...next.filter((_, currentIndex) => currentIndex !== index)];
        }
        return [{
          key,
          chat,
          network,
          title: chat,
          lastText: incoming.text,
          lastTime: time,
          unread: 1,
          messages: [incoming],
          status,
          ...target,
        }, ...previous].slice(0, 200);
      });
    };
    runtime.onMessage.addListener(pushIncomingConversation);
    return () => runtime.onMessage.removeListener(pushIncomingConversation);
  }, [botActive, isDedicatedAttendanceWindow, attendanceLockOwned]);

  const [members, setMembers] = useState<Member[]>(() => {
    const saved = localStorage.getItem('vizzion_members');
    return removeKnownFixtures(saved ? JSON.parse(saved) : [], MOCK_MEMBER_IDS);
  });

  const loadTeam = useCallback(async () => {
    const token = localStorage.getItem('vizzion_supabase_access_token');
    if (!authProfile || !token) return;
    const res = await fetch(`${supabaseApiUrl}/team`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error('team_fetch_failed');
    const data = await res.json();
    const users = Array.isArray(data?.users) ? data.users : [];
    setMembers(users.map((user: any) => ({
      id: String(user.id), name: String(user.name || user.email || 'Integrante'), email: String(user.email || ''),
      role: user.role === 'masteradmin' ? 'Master Admin' : user.role === 'admin' ? 'Operador' : 'Afiliado',
      active: true, officialPhone: user.officialPhone ? String(user.officialPhone) : undefined,
    })) as Member[]);
  }, [authProfile, supabaseApiUrl]);

  useEffect(() => {
    loadTeam().catch(() => undefined);
  }, [loadTeam]);

  const [media, setMedia] = useState<MediaAsset[]>(() => {
    const saved = localStorage.getItem('vizzion_media');
    return removeKnownFixtures(saved ? JSON.parse(saved) : [], MOCK_MEDIA_IDS);
  });

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() => {
    const saved = localStorage.getItem('vizzion_chat_messages');
    return saved ? JSON.parse(saved) : [];
  });
  const brainHistoriesRef = useRef(new Map<string, any[]>());

  const [schedules, setSchedules] = useState<PostSchedule[]>(() => {
    const saved = localStorage.getItem('vizzion_schedules');
    if (!saved) return [];
    const savedSchedules = removeKnownFixtures(JSON.parse(saved), new Set(['post-1'])) as PostSchedule[];
    return savedSchedules.filter((schedule) => String((schedule as { status?: string }).status) !== 'cancelled');
  });
  const schedulesRef = useRef(schedules);

  useEffect(() => {
    schedulesRef.current = schedules;
  }, [schedules]);
  const queueProcessRunningRef = useRef(false);
  useEffect(() => {
    if (!authProfile) return;
    automationRequest('/post-schedules').then(async (data) => {
      const remote = (Array.isArray(data?.schedules) ? data.schedules : [])
        .filter((schedule: any) => schedule?.status !== 'cancelled');
      try {
        await sendServiceCommand('SERVICE_SCHEDULES_RECONCILE', { schedules: remote });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        recordLocalDiagnostics('schedule_service_sync_failed', { reason }, 'error');
        refreshLocalDiagnostics();
        console.error('[Vizzion] Não foi possível reconciliar a fila local com o servidor:', error);
        showToast(`A fila foi carregada, mas os alarmes locais não foram sincronizados: ${reason}`);
      }
      const visibleRemote = remote.filter((schedule: any) => !isExpiredUnprocessedSchedule(schedule));
      const loadedSchedules: PostSchedule[] = visibleRemote.map((item: any) => ({
        id: item.id, projectId: item.projectId, networks: item.networks || [],
        ...parseNetworkCopyPayload(item.text || ''),
        mediaType: item.mediaType || 'image', mediaUrl: item.mediaUrl, mediaPath: item.mediaPath,
        mediaMimeType: item.mediaMimeType, mediaName: item.mediaName, scheduledFor: item.scheduledFor,
        networkStatus: item.networkStatus || {},
        createdAt: item.createdAt,
        runAt: item.scheduledFor ? new Date(item.scheduledFor).toLocaleString('pt-BR') : '',
        status: item.status, hookTitle: item.lastError || undefined,
      }));
      const previewFailures: string[] = [];
      const schedulesWithPreviews = await Promise.all(loadedSchedules.map(async (schedule) => {
        if (!schedule.mediaPath && !schedule.mediaUrl) return schedule;
        try {
          const preview = await automationRequest(`/post-schedules/${encodeURIComponent(schedule.id)}/media`);
          return { ...schedule, previewUrl: String(preview?.mediaUrl || '') || undefined };
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          previewFailures.push(`${schedule.id}: ${reason}`);
          console.error(`[Vizzion] NÃ£o foi possÃ­vel carregar a miniatura do agendamento ${schedule.id}:`, error);
          return schedule;
        }
      }));
      setSchedules(schedulesWithPreviews);
      const publishedAssets: MediaAsset[] = schedulesWithPreviews
        .filter((schedule) => schedule.status === 'published')
        .map((schedule) => ({
          id: `media-${schedule.id}`,
          name: schedule.mediaName || schedule.text.split('\n')[0]?.slice(0, 80) || 'PublicaÃ§Ã£o concluÃ­da',
          type: schedule.mediaType,
          url: schedule.previewUrl || schedule.mediaUrl || '',
          category: 'PublicaÃ§Ã£o em redes sociais',
          date: schedule.createdAt ? new Date(schedule.createdAt).toLocaleDateString('pt-BR') : new Date().toLocaleDateString('pt-BR'),
          source: 'scheduled',
          networks: schedule.networks,
          status: 'published',
          text: schedule.text,
          scheduleId: schedule.id,
        }));
      if (publishedAssets.length) {
        const publishedIds = new Set(publishedAssets.map((asset) => asset.scheduleId));
        setMedia((previous) => [
          ...publishedAssets,
          ...previous.filter((asset) => !asset.scheduleId || !publishedIds.has(asset.scheduleId)),
        ]);
      }
      if (previewFailures.length) {
        recordLocalDiagnostics('schedule_media_preview_failed', { schedules: previewFailures }, 'warn');
        refreshLocalDiagnostics();
      }
    }).catch((error) => {
      recordLocalDiagnostics('schedule_list_load_failed', { reason: error instanceof Error ? error.message : String(error) }, 'error');
      refreshLocalDiagnostics();
      console.error('[Vizzion] NÃ£o foi possÃ­vel carregar a fila de publicaÃ§Ãµes:', error);
    });
  }, [authProfile]);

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
    if (!isDedicatedAttendanceWindow) return;
    localStorage.setItem('vizzion_atendimento_conversations', JSON.stringify(atendimentoConversations));
  }, [atendimentoConversations, isDedicatedAttendanceWindow]);

  useEffect(() => {
    localStorage.setItem('vizzion_schedules', JSON.stringify(schedules));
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

  const handleExportDiagnostics = () => {
    const scenario = window.prompt('O que vocÃª estÃ¡ testando?', activeTab);
    if (scenario === null) return;
    const expected = window.prompt('Qual resultado vocÃª esperava? (opcional)', '');
    if (expected === null) return;
    downloadDiagnosticReport({
      scenario,
      expected,
      activeView: activeTab,
      projectId: selectedProjectId,
      botActive,
      stateSummary: {
        products: products.length,
        tasks: tasks.length,
        schedules: schedules.length,
        conversations: atendimentoConversations.length,
        localDiagnosticEvents: localDiagnostics.length,
      },
    });
    refreshLocalDiagnostics();
    showToast('RelatÃ³rio de diagnÃ³stico baixado.');
  };

  // TemporÃ¡rio atÃ© o Supabase Auth fornecer o papel real da sessÃ£o atual.
  const currentUserRole: Member['role'] = authProfile?.role === 'masteradmin'
    ? 'Master Admin'
    : authProfile?.role === 'admin' ? 'Operador' : 'Afiliado';

  const handleCreateTeamMember = async (input: { name: string; email: string; password: string; role: Member['role']; officialPhone?: string }) => {
    if (input.role === 'Master Admin') throw new Error('CriaÃ§Ã£o de MASTERADMIN nÃ£o Ã© suportada por esta tela.');
    const apiRole = input.role === 'Afiliado' ? 'member' : 'admin';
    await automationRequest('/team', 'POST', { name: input.name, email: input.email, password: input.password, role: apiRole, officialPhone: input.officialPhone || undefined });
    await loadTeam();
    showToast('Conta criada. Entregue a senha inicial por um canal privado.');
  };

  const handleLinkOfficialPhone = async (id: string, phone: string | null) => {
    await automationRequest('/team/phone', 'POST', { id, officialPhone: phone, clear: !phone });
    await loadTeam();
    showToast(phone ? 'NÃºmero oficial vinculado Ã  conta.' : 'NÃºmero oficial removido.');
  };

  const handleDeleteMember = async (memberId: string) => {
    if (currentUserRole !== 'Master Admin') return;
    try {
      await automationRequest('/team/delete', 'POST', { id: memberId });
      setMembers((previous) => previous.filter((member) => member.id !== memberId));
      showToast('Integrante excluÃ­do.');
      await loadTeam();
    } catch (e: any) {
      showToast(e?.message || 'NÃ£o foi possÃ­vel excluir o integrante.');
    }
  };

  const handlePublishedPost = (post: PostSchedule) => {
    const asset: MediaAsset = {
      id: `media-${post.id}`,
      name: post.text.split('\n')[0]?.slice(0, 80) || 'PublicaÃ§Ã£o concluÃ­da',
      type: post.mediaType,
      url: post.previewUrl || post.mediaUrl || '',
      category: 'PublicaÃ§Ã£o em redes sociais',
      date: new Date().toLocaleDateString('pt-BR'),
      source: 'upload',
      networks: post.networks,
      status: 'published',
      text: post.text,
      scheduleId: post.id
    };
    setMedia((previous) => [asset, ...previous.filter((item) => item.scheduleId !== post.id)]);
  };

  const refreshScheduleMediaPreview = async (scheduleId: string) => {
    const response = await automationRequest(`/post-schedules/${encodeURIComponent(scheduleId)}/media`);
    const previewUrl = String(response?.mediaUrl || '');
    if (!previewUrl) throw new Error('A API nÃ£o retornou uma URL temporÃ¡ria para a mÃ­dia.');
    setSchedules((previous) => previous.map((schedule) =>
      schedule.id === scheduleId ? { ...schedule, previewUrl } : schedule
    ));
    setMedia((previous) => previous.map((asset) =>
      asset.scheduleId === scheduleId ? { ...asset, url: previewUrl } : asset
    ));
    return previewUrl;
  };

  const handleCompleteSchedule = (post: PostSchedule) => {
    const published = { ...post, status: 'published' as const };
    setSchedules((previous) => previous.map((item) => item.id === post.id ? published : item));
    handlePublishedPost(published);
  };

  const handleDeleteMedia = (mediaId: string) => {
    setMedia((previous) => previous.filter((item) => item.id !== mediaId));
  };

  const uploadPostMedia = async (file: File, projectId: string) => {
    const extension = file.name.split('.').pop()?.toLowerCase();
    const mimeType = file.type || ({
      jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp4: 'video/mp4',
      csv: 'text/csv', txt: 'text/plain', pdf: 'application/pdf',
      xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    } as Record<string, string>)[extension || ''] || '';
    const upload = await automationRequest('/post-media/upload-url', 'POST', {
      projectId, name: file.name, mimeType, size: file.size,
    });
    const token = localStorage.getItem('vizzion_supabase_access_token') || '';
    const response = await fetch(upload.signedUrl, {
      method: 'PUT',
      headers: { apikey: upload.apiKey, Authorization: `Bearer ${token}`, 'Content-Type': mimeType, 'x-upsert': 'false' },
      body: file,
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error?.message || `Falha ao enviar mÃ­dia para o armazenamento (${response.status}).`);
    }
    return { path: String(upload.path), mimeType, name: file.name };
  };

  const sendServiceCommand = async (
    type: 'SERVICE_SCHEDULE_UPSERT' | 'SERVICE_SCHEDULE_REMOVE' | 'SERVICE_SCHEDULES_RECONCILE',
    payload: Record<string, unknown>,
  ) => {
    let lastError: Error | null = null;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        await new Promise<void>((resolve, reject) => {
          const runtime = (globalThis as any).chrome?.runtime;
          if (!runtime?.sendMessage) {
            reject(new Error('ServiÃ§o local da extensÃ£o indisponÃ­vel. Recarregue a extensÃ£o e o painel.'));
            return;
          }
          runtime.sendMessage({ type, ...payload }, (response: any) => {
            const runtimeError = runtime.lastError;
            if (runtimeError) reject(new Error(runtimeError.message || 'A extensÃ£o nÃ£o recebeu o comando de fila.'));
            else if (!response?.ok) reject(new Error(response?.error || 'A extensÃ£o nÃ£o confirmou a atualizaÃ§Ã£o da fila.'));
            else resolve();
          });
        });
        return;
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        if (attempt < 3) await new Promise((resolve) => window.setTimeout(resolve, 500 * attempt));
      }
    }
    throw lastError || new Error('A extensÃ£o nÃ£o confirmou a atualizaÃ§Ã£o da fila.');
  };

  const syncScheduledQueueFromServer = async () => {
    const data = await automationRequest('/post-schedules');
    const remoteSchedules = (Array.isArray(data?.schedules) ? data.schedules : [])
      .filter((schedule: any) => schedule?.status !== 'cancelled');
    const visibleSchedules = remoteSchedules.filter((schedule: any) => !isExpiredUnprocessedSchedule(schedule));
    setSchedules((previous) => {
      const previousById = new Map(previous.map((schedule) => [schedule.id, schedule]));
      return visibleSchedules.map((item: any) => {
        const previousSchedule = previousById.get(String(item.id));
        return {
          id: String(item.id),
          projectId: String(item.projectId || ''),
          networks: Array.isArray(item.networks) ? item.networks : [],
          ...parseNetworkCopyPayload(item.text || ''),
          mediaType: item.mediaType || 'image',
          mediaUrl: item.mediaUrl,
          mediaPath: item.mediaPath,
          mediaMimeType: item.mediaMimeType,
          mediaName: item.mediaName,
          scheduledFor: item.scheduledFor,
          networkStatus: item.networkStatus || {},
          createdAt: item.createdAt,
          runAt: item.scheduledFor ? new Date(item.scheduledFor).toLocaleString('pt-BR') : '',
          status: item.status,
          hookTitle: item.lastError || undefined,
          previewUrl: previousSchedule?.previewUrl,
        };
      });
    });
    await sendServiceCommand('SERVICE_SCHEDULES_RECONCILE', { schedules: remoteSchedules });
  };

  const isExpiredUnprocessedSchedule = (schedule: any) => {
    if (!['scheduled', 'processing'].includes(String(schedule?.status)) ||
      Object.values(schedule?.networkStatus || {}).includes('processed')) return false;
    const dueAt = Date.parse(String(schedule?.scheduledFor || schedule?.runAt || ''));
    return Number.isFinite(dueAt) && dueAt <= Date.now();
  };

  useEffect(() => {
    if (!authProfile) return;
    let cancelled = false;
    let running = false;
    let lastAttemptAt = Date.now();
    const sync = async () => {
      if (cancelled || running) return;
      running = true;
      lastAttemptAt = Date.now();
      try {
        await syncScheduledQueueFromServer();
      } catch (error) {
        if (!cancelled) {
          console.warn('[Vizzion] NÃ£o foi possÃ­vel sincronizar automaticamente a fila de publicaÃ§Ãµes:', error);
        }
      } finally {
        running = false;
      }
    };
    const syncWhenVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastAttemptAt >= 15_000) {
        void sync();
      }
    };
    window.addEventListener('focus', syncWhenVisible);
    document.addEventListener('visibilitychange', syncWhenVisible);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', syncWhenVisible);
      document.removeEventListener('visibilitychange', syncWhenVisible);
    };
  }, [authProfile]);

  const handleQueueAdd = async (post: PostSchedule) => {
    const match = String(post.runAt || '').match(/(\d{4})-(\d{2})-(\d{2}).*?(\d{1,2}):(\d{2})/);
    const scheduledFor = post.scheduledFor || (match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5])).toISOString() : new Date().toISOString());
    const { mediaFile, previewUrl, textByNetwork, ...postData } = post;
    const serializedText = serializeNetworkCopyPayload(textByNetwork, post.text);
    let uploadedMedia: { path: string; mimeType: string; name: string } | null = null;
    let persistedSchedule = false;
    try {
      if (mediaFile) uploadedMedia = await uploadPostMedia(mediaFile, post.projectId);
      const created = await automationRequest('/post-schedules', 'POST', {
        ...postData,
        text: serializedText,
        mediaUrl: uploadedMedia ? undefined : post.mediaUrl,
        mediaPath: uploadedMedia?.path || post.mediaPath,
        mediaMimeType: uploadedMedia?.mimeType || post.mediaMimeType,
        mediaName: uploadedMedia?.name || post.mediaName,
        scheduledFor,
      });
      const schedule = {
        ...postData,
        ...created.schedule,
        text: post.text,
        textByNetwork,
        previewUrl: previewUrl || (mediaFile ? URL.createObjectURL(mediaFile) : undefined),
        scheduledFor,
        runAt: new Date(scheduledFor).toLocaleString('pt-BR'),
        status: 'scheduled' as const,
      };
      persistedSchedule = true;
      setSchedules((previous) => [schedule, ...previous.filter((item) => item.id !== schedule.id)]);
      await sendServiceCommand('SERVICE_SCHEDULE_UPSERT', {
        schedule: { ...schedule, text: serializedText, previewUrl: undefined },
      });
      showToast('PublicaÃ§Ã£o adicionada Ã  fila persistente da extensÃ£o.');
    } catch (error) {
      if (uploadedMedia?.path && !persistedSchedule) {
        try {
          await automationRequest(`/post-media/${encodeURIComponent(uploadedMedia.path)}`, 'DELETE');
        } catch (cleanupError) {
          const message = error instanceof Error ? error.message : 'Falha ao criar o agendamento.';
          const cleanupMessage = cleanupError instanceof Error ? cleanupError.message : 'Falha ao remover a mÃ­dia temporÃ¡ria.';
          throw new Error(`${message} A limpeza do arquivo temporÃ¡rio tambÃ©m falhou: ${cleanupMessage}`);
        }
      }
      if (persistedSchedule) {
        const reason = error instanceof Error ? error.message : 'erro desconhecido';
        showToast(`Agendamento salvo no servidor. A fila serÃ¡ sincronizada automaticamente. Detalhe: ${reason}`);
        return;
      }
      throw error;
    }
  };

  const handleDeleteSchedule = async (postId: string) => {
    await automationRequest(`/post-schedules/${encodeURIComponent(postId)}`, 'DELETE');
    setSchedules((previous) => previous.filter((post) => post.id !== postId));
    await sendServiceCommand('SERVICE_SCHEDULE_REMOVE', { id: postId });
    showToast('PublicaÃ§Ã£o removida da fila.');
  };

  const handleProcessQueue = async () => {
    const run = async () => {
    if (queueProcessRunningRef.current) return 'O processamento da fila jÃ¡ estÃ¡ em andamento.';
    queueProcessRunningRef.current = true;
    let processedCount = 0;
    let failedCount = 0;
    let expiredCount = 0;
    const expiredIds = new Set<string>();
    try {
      const data = await automationRequest('/post-schedules');
      const remote = Array.isArray(data?.schedules) ? data.schedules : [];
      const candidates = remote.filter((item: any) => ['scheduled', 'processing'].includes(item.status));
      const runnable: any[] = [];
      for (const item of candidates) {
        const networkStatus = item.networkStatus && typeof item.networkStatus === 'object' ? item.networkStatus : {};
        const hasProcessedNetwork = Object.values(networkStatus).includes('processed');
        const due = Date.parse(String(item.scheduledFor || ''));
        if (Number.isFinite(due) && due <= Date.now() && !hasProcessedNetwork) {
          await automationRequest(`/post-schedules/${encodeURIComponent(item.id)}`, 'DELETE');
          await sendServiceCommand('SERVICE_SCHEDULE_REMOVE', { id: String(item.id) }).catch(() => {});
          expiredCount += 1;
          expiredIds.add(String(item.id));
          continue;
        }
        runnable.push({ ...item, networkStatus });
      }
      await sendServiceCommand('SERVICE_SCHEDULES_RECONCILE', {
        schedules: remote.filter((item: any) => !expiredIds.has(String(item.id))),
      });
      const networkOrder = ['facebook_feed', 'facebook', 'instagram', 'tiktok', 'youtube'];
      const taskMap = new Map<string, { network: string; mediaType: 'image' | 'video'; entries: any[] }>();
      for (const item of runnable) {
        if (!Array.isArray(item.networks) || !item.networks.length) continue;
        for (const network of [...item.networks].sort((a: string, b: string) =>
          (networkOrder.indexOf(a) < 0 ? 99 : networkOrder.indexOf(a)) -
          (networkOrder.indexOf(b) < 0 ? 99 : networkOrder.indexOf(b)))) {
          if (item.networkStatus?.[network] === 'processed') continue;
          const mediaType = item.mediaType === 'video' ? 'video' : 'image';
          const normalized = network === 'facebook_feed' ? 'facebook' : network;
          const individualPost = normalized === 'instagram' || (normalized === 'facebook' && mediaType === 'image') || (normalized === 'tiktok' && mediaType === 'image');
          const key = `${normalized}:${mediaType}${individualPost ? `:${item.id}:${network}` : ''}`;
          const task = taskMap.get(key) || { network: normalized, mediaType, entries: [] };
          task.entries.push({ item, network });
          taskMap.set(key, task);
        }
      }
      const tasks = [...taskMap.values()].sort((a, b) => {
        const ai = networkOrder.indexOf(a.network === 'facebook' ? 'facebook_feed' : a.network);
        const bi = networkOrder.indexOf(b.network === 'facebook' ? 'facebook_feed' : b.network);
        return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi) || (a.mediaType === 'image' ? -1 : 1);
      });
      if (!tasks.length) {
        setSchedules((previous) => previous.filter((item) => !expiredIds.has(String(item.id))));
        return expiredCount ? `${expiredCount} item(ns) expiraram e foram removidos. NÃ£o hÃ¡ publicaÃ§Ãµes vÃ¡lidas para processar.` : 'NÃ£o hÃ¡ publicaÃ§Ãµes vÃ¡lidas na fila.';
      }

      const progress = new Map<string, Record<string, 'pending' | 'processing' | 'processed' | 'failed'>>();
      for (const item of runnable) progress.set(String(item.id), { ...(item.networkStatus || {}) });
      for (const task of tasks) {
        const prepared: any[] = [];
        try {
          if (task.network === 'facebook_marketplace') {
            throw new Error('Facebook Marketplace não é compatível com o processamento gerenciado da fila.');
          }
          for (const { item, network } of task.entries) {
            const id = String(item.id);
            const currentStatus = progress.get(id) || {};
            currentStatus[network] = 'processing';
            progress.set(id, currentStatus);
            await automationRequest(`/post-schedules/${encodeURIComponent(id)}`, 'PATCH', {
              status: 'processing', networkStatus: { [network]: 'processing' },
            });
            const media = await automationRequest(`/post-schedules/${encodeURIComponent(id)}/media`);
            if (!media?.mediaUrl) throw new Error(`A mÃ­dia do item ${id} nÃ£o estÃ¡ disponÃ­vel.`);
            const mediaResponse = await fetch(media.mediaUrl);
            if (!mediaResponse.ok) throw new Error(`NÃ£o foi possÃ­vel baixar a mÃ­dia do item ${id}.`);
            const blob = await mediaResponse.blob();
            if (!blob.size) throw new Error(`A mÃ­dia do item ${id} estÃ¡ vazia.`);
            const parsedCopy = parseNetworkCopyPayload(item.text || '');
            const networkCopy = getNetworkCopyText(parsedCopy.text, parsedCopy.textByNetwork, network);
            if (!networkCopy.trim()) throw new Error(`A copy para ${network} estÃ¡ vazia no item ${id}.`);
            const filename = String(item.mediaName || `${id}.${task.mediaType === 'video' ? 'mp4' : 'jpg'}`);
            const mime = String(item.mediaMimeType || blob.type || (task.mediaType === 'video' ? 'video/mp4' : 'image/jpeg'));
            const file = new File([blob], filename, { type: mime });
            prepared.push({
              id,
              file,
              text: networkCopy,
              title: networkCopy.split('\n')[0]?.slice(0, 100) || filename,
              scheduledFor: item.scheduledFor,
              sourceNetwork: network,
            });
          }
          const results = await processQueueNetworkBatch(task.network, task.mediaType, prepared);
          const resultById = new Map(results.map((result: any) => [String(result.id), result]));
          for (const { item, network } of task.entries) {
            const id = String(item.id);
            const result: any = resultById.get(id);
            const networkState = progress.get(id) || {};
            networkState[network] = result?.success ? 'processed' : 'failed';
            progress.set(id, networkState);
            const allDone = item.networks.every((name: string) => networkState[name] === 'processed');
            await automationRequest(`/post-schedules/${encodeURIComponent(id)}`, 'PATCH', {
              status: allDone ? 'published' : 'processing',
              networkStatus: { [network]: networkState[network] },
              ...(result?.success ? {} : { lastError: String(result?.error || 'A rede nÃ£o confirmou o processamento.') }),
            });
            if (result?.success) processedCount += 1;
            else failedCount += 1;
            if (allDone) await sendServiceCommand('SERVICE_SCHEDULE_REMOVE', { id }).catch(() => {});
            else await sendServiceCommand('SERVICE_SCHEDULE_UPSERT', {
              schedule: { ...item, status: 'processing', networkStatus: networkState },
            }).catch((syncError) => console.error(`[Vizzion] Não foi possível atualizar o agendamento local ${id}:`, syncError));
          }
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          for (const { item, network } of task.entries) {
            const id = String(item.id);
            const networkState = progress.get(id) || {};
            networkState[network] = 'failed';
            progress.set(id, networkState);
            failedCount += 1;
            await automationRequest(`/post-schedules/${encodeURIComponent(id)}`, 'PATCH', {
              status: 'processing', networkStatus: { [network]: 'failed' }, lastError: reason,
            }).catch(() => {});
            await sendServiceCommand('SERVICE_SCHEDULE_UPSERT', {
              schedule: { ...item, status: 'processing', networkStatus: networkState },
            }).catch((syncError) => console.error(`[Vizzion] Não foi possível atualizar o agendamento local ${id}:`, syncError));
          }
        }
        setSchedules((previous) => previous
          .filter((schedule) => !expiredIds.has(String(schedule.id)))
          .map((schedule) => {
          const networkStatus = progress.get(schedule.id);
          if (!networkStatus) return schedule;
          const allDone = schedule.networks.every((network) => networkStatus[network] === 'processed');
          return { ...schedule, networkStatus, status: allDone ? 'published' : 'processing' };
        }));
      }
      const pieces = [`${processedCount} rede(s) processada(s)`];
      if (failedCount) pieces.push(`${failedCount} falha(s); os itens permanecem para retomada`);
      if (expiredCount) pieces.push(`${expiredCount} item(ns) vencido(s) removido(s)`);
      return `${pieces.join('. ')}.`;
    } finally {
      queueProcessRunningRef.current = false;
    }
    };
    const locks = (navigator as any).locks;
    if (locks?.request) {
      return locks.request('vizzion-post-queue', { ifAvailable: true }, (lock: any) =>
        lock ? run() : Promise.resolve('Queue processing is already running in another panel window.'));
    }
    return run();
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
    showToast('Task excluÃ­da.');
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
    showToast('Subprojeto excluÃ­do. Tasks, produtos e publicaÃ§Ãµes foram preservados no Projeto Vizzion.');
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
    showToast(`Produto "${prod.title.slice(0, 25)}..." adicionado ao catÃ¡logo!`);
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
    showToast(`PreÃ§o do produto atualizado para R$ ${newPrice.toFixed(2)} com base no Google Search!`);
  };

  const handleBatchUpdateProducts = (updatedProducts: Product[]) => {
    const updatedById = new Map(updatedProducts.map((product) => [product.id, product]));
    setProducts((previous) => previous.map((product) => updatedById.get(product.id) || product));
    showToast(`CatÃ¡logo da vitrine atualizado com sucesso (${updatedProducts.length} itens)!`);
  };

  const handleShopeeCatalogImport = async (projectId: string, coupons: ShopeeCouponImport[], importedProducts: Product[]) => {
    const batches = chunkShopeeProducts(importedProducts, 500, 200);
    const activeCoupons = coupons.filter((coupon) => {
      const status = String(coupon.status || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      return !/\b(esgotado|esgotada|expirado|expirada)\b/.test(status);
    });
    const importId = globalThis.crypto?.randomUUID?.() || `coupon-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    await automationRequest('/catalog/source-import', 'POST', {
      action: 'start', projectId, importId, source: 'coupon_scrape', expectedProducts: importedProducts.length,
    });
    for (let offset = 0; offset < activeCoupons.length; offset += 200) {
      await automationRequest('/catalog/source-import', 'POST', {
        action: 'stage', projectId, importId, products: [], coupons: activeCoupons.slice(offset, offset + 200),
      });
    }
    for (const batch of batches) {
      const batchCouponNames = new Set(batch.flatMap((product) => product.couponNames || []));
      const batchCoupons = activeCoupons.filter((coupon) => batchCouponNames.has(coupon.name));
      await automationRequest('/catalog/source-import', 'POST', {
        action: 'stage', projectId, importId, products: batch, coupons: batchCoupons,
      });
    }
    const result = await automationRequest('/catalog/source-import', 'POST', { action: 'finalize', projectId, importId });
    if (!Array.isArray(result?.products)) throw new Error('A API nÃ£o confirmou a substituiÃ§Ã£o dos cupons no catÃ¡logo.');
    const deleted = new Set(Array.isArray(result.deletedProductIds) ? result.deletedProductIds.map(String) : []);
    setProducts((previous) => [
      ...previous.filter((product) => product.projectId !== projectId),
      ...previous.filter((product) => product.projectId === projectId && !deleted.has(String(product.id)) &&
        !result.products.some((next: Product) => next.id === product.id)),
      ...result.products,
    ]);
    return result.products as Product[];
  };
  const handleUnlinkShopeeCoupons = async (projectId: string) => {
    const result = await automationRequest('/garimpo/shopee/coupon/unlink-all', 'POST', { projectId });
    if (!Array.isArray(result?.products)) throw new Error('Os cupons foram desvinculados, mas a API nÃ£o retornou o catÃ¡logo atualizado.');
    setProducts(result.products);
    return Number(result?.productCount || 0);
  };
  const handleClearCatalog = async (projectId: string) => {
    const result = await automationRequest('/products', 'DELETE', { projectId });
    setProducts((previous) => projectId === 'proj-vizzion' ? [] : previous.filter((product) => product.projectId !== projectId));
    return Number(result?.deletedCount || 0);
  };

  const handleRefreshStoreProducts = async (projectId: string) => {
    const candidates = products.filter((product) => product.projectId === projectId &&
      (product.catalogSources?.includes('store_scrape') || product.catalogSources?.includes('coupon_scrape')) && product.productUrl);
    if (!candidates.length) throw new Error('NÃ£o hÃ¡ produtos de origem Shopee para rechecagem neste projeto.');
    const refreshed: Product[] = [];
    const errors: Array<{ url: string; message: string }> = [];
    const feedBatches = chunkShopeeProducts(candidates.map((product) => ({
      url: product.productUrl!, couponNames: product.couponNames || [],
      ...(product.affiliateLinkMode === 'provided' && product.shopeeOffer?.offerLink
        ? { offerLink: product.shopeeOffer.offerLink } : {}),
    })), 2000);
    for (const batch of feedBatches) {
      const matched = await automationRequest('/garimpo/shopee', 'POST', { projectId, products: batch, mode: 'feed_lookup' });
      refreshed.push(...(Array.isArray(matched?.products) ? matched.products : []));
      errors.push(...(Array.isArray(matched?.errors) ? matched.errors : []));
      const unmatched = Array.isArray(matched?.unmatched) ? matched.unmatched : [];
      for (const fallbackBatch of chunkShopeeProducts(unmatched, 10)) {
        const fallback = await automationRequest('/garimpo/shopee', 'POST', { projectId, products: fallbackBatch });
        refreshed.push(...(Array.isArray(fallback?.products) ? fallback.products : []));
        for (const item of (Array.isArray(fallback?.errors) ? fallback.errors : [])) {
          const normalizedMessage = String(item?.message || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
          if (!normalizedMessage.includes('produto nao foi encontrado na lista de ofertas da shopee')) errors.push(item);
        }
      }
    }
    if (errors.length) throw new Error(`A atualizaÃ§Ã£o foi interrompida sem alterar o catÃ¡logo: ${errors.length} produto(s) tiveram falhas de consulta/enriquecimento.`);
    const batches = chunkShopeeProducts(refreshed, 500, 200);
    const importId = globalThis.crypto?.randomUUID?.() || `refresh-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    await automationRequest('/catalog/source-import', 'POST', {
      action: 'start', projectId, importId, source: 'store_scrape', expectedProducts: refreshed.length,
    });
    for (const batch of batches) {
      await automationRequest('/catalog/source-import', 'POST', { action: 'stage', projectId, importId, products: batch });
    }
    const result = await automationRequest('/catalog/source-import', 'POST', { action: 'finalize', projectId, importId });
    if (!Array.isArray(result?.products)) throw new Error('A API nÃ£o confirmou a atualizaÃ§Ã£o geral do catÃ¡logo.');
    const deleted = new Set(Array.isArray(result.deletedProductIds) ? result.deletedProductIds.map(String) : []);
    setProducts((previous) => [
      ...previous.filter((product) => !(product.projectId === projectId && deleted.has(String(product.id)))),
      ...previous.filter((product) => !(product.projectId === projectId && result.products.some((next: Product) => next.id === product.id))),
      ...result.products,
    ]);
    return refreshed.length;
  };

  const handleBroadcastOffer = (product: Product) => {
    const message = `ðŸ”¥ *OFERTA EXCLUSIVA* ðŸ”¥\n\n${product.title}\nðŸ’° Por apenas *R$ ${product.price.toFixed(2)}*\nðŸ‘‰ Compre com seguranÃ§a: ${product.url}\n\n_Link de afiliado com cupom oficial ativado!_`;
    navigator.clipboard.writeText(message);
    showToast(`Mensagem e link do produto copiados! Pronto para envio em massa no WhatsApp.`);
  };

  // Vizzion Brain: integraÃ§Ã£o isolada com histÃ³rico, File API e Function Calling.
  const handleBrainSendMessage = async (text: string, mediaFiles?: any, options?: { skipMirrorUser?: boolean; source?: 'whatsapp_admin'; phone?: string; threadId?: string; requestedAt?: number; chatMessageId?: string; whatsappTabId?: number; whatsappMessageId?: string; whatsappChat?: string; hasVideoAttachment?: boolean }) => {
    const requestedAt = options?.requestedAt ?? Date.now();
    const adminPhone = String(options?.phone || '').replace(/\D/g, '');
    const threadId = options?.source === 'whatsapp_admin' && adminPhone
      ? `whatsapp-admin:${adminPhone}`
      : 'internal';
    const brainHistory = brainHistoriesRef.current.get(threadId) || [];
    const files = Array.isArray(mediaFiles) ? mediaFiles : [];
    const visualAnalysisRequested = asksForMediaCopy(text);
    const visualAttachmentCount = files.filter((item: any) =>
      item?.file?.type?.startsWith('image/') || item?.file?.type?.startsWith('video/') ||
      ['image', 'video'].includes(String(item?.type || '').toLowerCase())).length;
    if (visualAttachmentCount) {
      recordLocalDiagnostics(
        visualAnalysisRequested ? 'brain_visual_media_requested' : 'brain_visual_media_skipped',
        { count: visualAttachmentCount, source: options?.source || 'internal' },
        visualAnalysisRequested ? 'info' : 'info',
      );
    }
    let displayMedia = files.map((item: any) => ({ name: item.name, url: item.url, type: item.type }));
    const userMessage: ChatMessage = {
      id: options?.chatMessageId || `msg-${Date.now()}`,
      channelId: 'ia',
      role: options?.source === 'whatsapp_admin' || text.startsWith('[WhatsApp Admin') ? 'admin_whatsapp' : 'user',
      threadId,
      senderName: options?.phone ? `WhatsApp Admin (+${options.phone})` : text.startsWith('[WhatsApp Admin') ? 'WhatsApp Admin' : 'Raphael Corsini',
      text,
      timestamp: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      media: displayMedia,
      ...(files.length || options?.hasVideoAttachment ? {
        attachmentStatus: 'loading' as const,
        attachmentStatusMessage: options?.hasVideoAttachment
          ? 'Preparando o vÃ­deo recebido.'
          : 'Preparando o anexo.',
      } : {}),
    };
    const upsertChatMessage = (message: ChatMessage) => {
      setChatMessages((previous) => {
        const existing = previous.some((item) => item.id === message.id);
        return existing
          ? previous.map((item) => item.id === message.id ? message : item)
          : [...previous, message];
      });
    };
    upsertChatMessage(userMessage);
    const catalogAttachments: Array<{ name: string; rows: string[][] }> = [];
    const fileContext: string[] = [];
    const readBase64 = (file: File) => new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
      reader.onerror = () => reject(reader.error || new Error('NÃ£o foi possÃ­vel ler o arquivo.'));
      reader.readAsDataURL(file);
    });
    const encodedFiles: Array<{ name: string; mimeType: string; data: string }> = [];
    let remainingInlineBytes = 8 * 1024 * 1024;
    try {
      for (const item of files) {
        const file = item?.file as File | undefined;
        if (!file) continue;
        if (/\.(csv|tsv|xlsx)$/i.test(file.name)) {
          const rows = await readCatalogRows(file);
          catalogAttachments.push({ name: file.name, rows });
          fileContext.push(`ConteÃºdo da planilha "${file.name}" (atÃ© 250 linhas):\n${catalogRowsAsText(rows)}`);
          continue;
        }
        if (/\.txt$/i.test(file.name) || file.type === 'text/plain') {
          fileContext.push(`ConteÃºdo do arquivo "${file.name}":\n${(await file.text()).slice(0, 100000)}`);
          continue;
        }
        const isVisualMedia = file.type.startsWith('image/') || file.type.startsWith('video/') ||
          ['image', 'video'].includes(String(item.type || '').toLowerCase());
        if (isVisualMedia && !visualAnalysisRequested) {
          fileContext.push(`O anexo de mÃ­dia "${file.name}" (${Math.ceil(file.size / (1024 * 1024))} MB) estÃ¡ disponÃ­vel para publicaÃ§Ã£o, mas nÃ£o foi enviado para anÃ¡lise visual. NÃ£o descreva nem infira o conteÃºdo da mÃ­dia.`);
          continue;
        }
        if (file.size <= remainingInlineBytes) {
          encodedFiles.push({ name: file.name, mimeType: file.type || 'application/octet-stream', data: await readBase64(file) });
          remainingInlineBytes -= file.size;
        } else {
          fileContext.push(`O anexo "${file.name}" (${Math.ceil(file.size / (1024 * 1024))} MB) nÃ£o foi enviado para anÃ¡lise da IA porque excede o limite de 8 MB por mensagem. Ele ainda pode ser usado como mÃ­dia de publicaÃ§Ã£o apÃ³s confirmaÃ§Ã£o.`);
        }
      }
    } catch (error) {
      if (files.length) {
        upsertChatMessage({
          ...userMessage,
          attachmentStatus: 'error',
          attachmentStatusMessage: error instanceof Error ? error.message : 'NÃ£o foi possÃ­vel preparar o anexo.',
        });
      }
      throw error;
    }
    const brainMessage = [
      text,
      ...fileContext,
    ].filter(Boolean).join('\n\n');
    const hasVisualMedia = files.some((item: any) =>
      item?.file?.type?.startsWith('image/') || item?.file?.type?.startsWith('video/') ||
      ['image', 'video'].includes(String(item?.type || '').toLowerCase()));
    const visualMediaSent = encodedFiles.some((file) => /^(image|video)\//i.test(file.mimeType));
    if (files.length) {
      const attachmentStatusMessage = hasVisualMedia && !visualAnalysisRequested
        ? 'MÃ­dia pronta para publicaÃ§Ã£o; conteÃºdo visual nÃ£o enviado ao Brain.'
        : hasVisualMedia && visualAnalysisRequested && !visualMediaSent
          ? 'MÃ­dia pronta, mas excede o limite de anÃ¡lise visual inline.'
          : visualMediaSent
            ? 'MÃ­dia enviada ao Brain para anÃ¡lise visual.'
            : 'Anexo carregado e pronto para processamento.';
      upsertChatMessage({ ...userMessage, attachmentStatus: 'ready', attachmentStatusMessage });
    }
    if (!options?.skipMirrorUser) void mirrorToAdminConnections('user', text);

    const executeTool = async (call: any) => {
      const args = call.args || {};
      if (call.name === 'create_task') {
        const task = { id: 'tsk-' + Date.now(), title: args.title, status: 'todo' as const, priority: args.priority || 'medium', assignee: 'Raphael Corsini', projectId: selectedProjectId, tags: ['Criada por IA'], dueDate: 'Hoje', createdAt: new Date().toISOString(), subtasks: [] };
        handleAddTask(task); return { ok: true, summary: `Tarefa criada: ${task.title}`, task };
      }
      if (call.name === 'toggle_bot') { await updateBotActive(Boolean(args.active)); return { ok: true, active: Boolean(args.active) }; }
      if (call.name === 'query_catalog') {
        const query = String(args.query || '').toLowerCase();
        return { ok: true, products: products.filter((p) => `${p.title} ${p.category} ${p.store}`.toLowerCase().includes(query)).slice(0, 10) };
      }
      if (call.name === 'search_shopee_products') {
        const selectedProject = projects.find((project) => project.id === selectedProjectId);
        if (!selectedProject) return { ok: false, error: 'Selecione um projeto antes de pesquisar produtos na Shopee.' };
        const keywords = Array.isArray(args.keywords)
          ? [...new Set(args.keywords.filter((keyword: unknown) => typeof keyword === 'string')
            .map((keyword: string) => keyword.trim().slice(0, 50)).filter(Boolean))].slice(0, 8)
          : [];
        if (!keywords.length) return { ok: false, error: 'A busca Shopee precisa de pelo menos uma palavra-chave.' };
        const filters: Record<string, number> = {};
        for (const key of ['minPrice', 'maxPrice', 'minRating']) {
          if (args[key] == null) continue;
          if (typeof args[key] !== 'number' || !Number.isFinite(args[key])) {
            return { ok: false, error: `O filtro ${key} precisa ser numérico.` };
          }
          filters[key] = args[key];
        }
        try {
          const result = await supabaseAiRequest(
            `/projects/${encodeURIComponent(selectedProject.id)}/shopee-search`,
            { keywords, ...filters },
          );
          return { ok: true, project: selectedProject.name, ...result };
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : String(error) };
        }
      }
      if (call.name === 'import_catalog') {
        if (!catalogAttachments.length) return { ok: false, error: 'Anexe um arquivo CSV, TSV ou XLSX para importar.' };
        const remoteState = await automationRequest('/state');
        const authorizedProjects = Array.isArray(remoteState?.projects) ? remoteState.projects : [];
        const selectedProject = projects.find((item) => item.id === selectedProjectId);
        const normalizeProjectName = (name: string) => name.trim().toLocaleLowerCase('pt-BR').replace(/^projeto\s+/, '');
        const project = authorizedProjects.find((item: Project) => item.id === selectedProjectId)
          || authorizedProjects.find((item: Project) =>
            selectedProject && normalizeProjectName(item.name) === normalizeProjectName(selectedProject.name));
        if (!project) return { ok: false, error: 'O projeto selecionado nÃ£o estÃ¡ entre os projetos autorizados. Nenhum produto foi importado.' };

        const importedProducts = catalogAttachments
          .flatMap((attachment) => parseCatalogRows(attachment.rows, project.id, 'Vizzion'))
          .map((product) => {
            const existing = products.find((current) => current.id === product.id && current.projectId === product.projectId);
            return existing?.couponIds?.length
              ? { ...product, couponIds: existing.couponIds, couponNames: existing.couponNames || [] }
              : product;
          });
        if (!importedProducts.length) return { ok: false, error: 'A planilha nÃ£o contÃ©m produtos vÃ¡lidos.' };
        if (importedProducts.length > 50000) return { ok: false, error: 'A planilha excede o limite de 50.000 produtos por importaÃ§Ã£o.' };
        const ids = importedProducts.map((product) => String(product.id));
        if (new Set(ids).size !== ids.length) return { ok: false, error: 'A planilha contÃ©m IDs duplicados. Corrija os IDs antes de importar.' };

        const sample = importedProducts.slice(0, 5).map((product) => `â€¢ ${product.title}`).join('\n');
        const commitImport = async () => {
          for (let offset = 0; offset < importedProducts.length; offset += 500) {
            await automationRequest('/products/import', 'POST', {
              projectId: project.id,
              products: importedProducts.slice(offset, offset + 500),
              finalize: false,
            });
          }
          const updatedStateProducts = [
            ...(Array.isArray(remoteState?.products) ? remoteState.products : []).filter((product: Product) =>
              !importedProducts.some((next) => next.id === product.id && next.projectId === product.projectId)),
            ...importedProducts,
          ];
          await automationRequest('/state', 'PUT', { ...remoteState, products: updatedStateProducts, updatedAt: Date.now() });
          setProducts((previous) => [
            ...previous.filter((product) => !importedProducts.some((next) => next.id === product.id && next.projectId === product.projectId)),
            ...importedProducts,
          ]);
          return `ImportaÃ§Ã£o concluÃ­da: ${importedProducts.length} produto(s) adicionados ou atualizados em ${project.name}; nenhum produto existente foi removido.`;
        };
        const preview = `PrÃ©via da importaÃ§Ã£o: ${importedProducts.length} produto(s) para ${project.name} (${catalogAttachments.map((file) => file.name).join(', ')}).\n${sample}\nA importaÃ§Ã£o nÃ£o remove produtos existentes.`;
        if (options?.source === 'whatsapp_admin' && options.phone) {
          addPendingRemoteAction(options.phone, commitImport);
          return { ok: true, summary: `${preview}\nResponda CONFIRMAR para importar ou CANCELAR. A confirmaÃ§Ã£o expira em 10 minutos.` };
        }
        if (!window.confirm(`${preview}\n\nConfirma a importaÃ§Ã£o?`)) {
          return { ok: false, cancelled: true, error: 'ImportaÃ§Ã£o cancelada. Nenhum produto foi alterado.' };
        }
        return { ok: true, imported: importedProducts.length, removed: 0, project: project.name, summary: await commitImport() };
      }
      if (call.name === 'schedule_post') {
        try {
          const attachedMedia = files.find((item: any) => item?.file && ['image', 'video'].includes(item.type));
          const mediaFile = attachedMedia?.file as File | undefined;
          if (!mediaFile) {
            return {
              ok: false,
              error: 'NÃ£o recebi uma foto ou vÃ­deo anexado nesta mensagem. Link de produto nÃ£o fornece a mÃ­dia para publicaÃ§Ã£o; envie o arquivo junto com o pedido. Nenhum agendamento foi criado.',
            };
          }
          const networks: string[] = Array.isArray(args.networks)
            ? [...new Set<string>(args.networks
              .map((network: unknown) => String(network).trim().toLowerCase())
              .filter((network: string) => network.length > 0))]
            : ['instagram'];
          const allowedNetworks = new Set(['instagram', 'facebook', 'facebook_feed', 'tiktok', 'youtube']);
          const unsupportedNetworks = networks.filter((network) => !allowedNetworks.has(network));
          if (!networks.length || unsupportedNetworks.length) {
            return {
              ok: false,
              error: `Rede(s) nÃ£o suportada(s) para o WhatsApp Admin: ${unsupportedNetworks.join(', ') || 'nenhuma selecionada'}. Redes aceitas: Instagram, Facebook Feed, TikTok e YouTube.`,
            };
          }
          if (mediaFile.type.startsWith('image/') && networks.includes('youtube')) {
            return { ok: false, error: 'O YouTube nÃ£o aceita foto neste fluxo. Nenhum agendamento foi criado.' };
          }
          const remoteState = await automationRequest('/state');
          const authorizedProjects = Array.isArray(remoteState?.projects) ? remoteState.projects : [];
          const normalizeProjectName = (name: string) => name.trim().toLocaleLowerCase('pt-BR').replace(/^projeto\s+/, '');
          const selectedProject = projects.find((item) => item.id === selectedProjectId);
          const requestedProjectName = String(args.projectName || '').trim();
          const requestedProject = requestedProjectName
            ? authorizedProjects.find((item: Project) => normalizeProjectName(String(item.name || '')) === normalizeProjectName(requestedProjectName))
            : null;
          const selectedAuthorizedProject = authorizedProjects.find((item: Project) => item.id === selectedProjectId)
            || authorizedProjects.find((item: Project) =>
              selectedProject && normalizeProjectName(String(item.name || '')) === normalizeProjectName(selectedProject.name));
          const project = requestedProject || selectedAuthorizedProject ||
            (!requestedProjectName && authorizedProjects.length === 1 ? authorizedProjects[0] : null);
          if (!project) {
            const availableNames = authorizedProjects.map((item: Project) => String(item.name || item.id)).filter(Boolean);
            if (requestedProjectName) {
              return {
                ok: false,
                error: availableNames.length
                  ? `O projeto "${requestedProjectName}" nÃ£o estÃ¡ autorizado para esta conta. Projetos disponÃ­veis: ${availableNames.join(', ')}. Nenhum agendamento foi criado.`
                  : `NÃ£o hÃ¡ projetos autorizados para esta conta. "${requestedProjectName}" nÃ£o pode receber o agendamento. Nenhum agendamento foi criado. Solicite ao administrador que revise o vÃ­nculo do usuÃ¡rio ao projeto na Equipe.`,
              };
            }
            return {
              ok: false,
              error: availableNames.length > 1
                ? `NÃ£o consigo escolher o projeto com seguranÃ§a. Projetos autorizados: ${availableNames.join(', ')}. Selecione o projeto correto no painel ou informe o nome na mensagem. Nenhum agendamento foi criado.`
                : 'NÃ£o hÃ¡ projetos autorizados para esta conta. Nenhum agendamento foi criado. Solicite ao administrador que revise o projeto e o vÃ­nculo do usuÃ¡rio na Equipe.',
            };
          }

          const explicitScheduledFor = args.scheduledFor == null || args.scheduledFor === '' ? null : Date.parse(String(args.scheduledFor));
          if (args.scheduledFor && !Number.isFinite(explicitScheduledFor)) {
            return { ok: false, error: 'O horÃ¡rio solicitado nÃ£o pÃ´de ser interpretado. Nenhum agendamento foi criado.' };
          }
          const scheduledFor = new Date(explicitScheduledFor ?? requestedAt + 30 * 60 * 1000).toISOString();
          const scheduledAtLabel = new Date(scheduledFor).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
          const queuedForThirtyMinutes = explicitScheduledFor === null;
          const schedule = {
            id: `post-${requestedAt}-${Math.random().toString(36).slice(2, 8)}`, projectId: project.id, networks,
            text: args.text || '', mediaType: mediaFile.type.startsWith('video/') ? 'video' as const : 'image' as const,
            mediaFile, mediaName: mediaFile.name, runAt: scheduledAtLabel, scheduledFor, status: 'scheduled' as const,
          };
          if (options?.source === 'whatsapp_admin' && options.phone) {
            addPendingRemoteAction(options.phone, async () => {
              await handleQueueAdd(schedule as any);
              return `PublicaÃ§Ã£o confirmada e salva para ${scheduledAtLabel}${queuedForThirtyMinutes ? ' (trinta minutos apÃ³s a mensagem)' : ''}. A fila serÃ¡ sincronizada automaticamente.`;
            });
            return { ok: true, summary: `PrÃ©via da publicaÃ§Ã£o para ${project.name}: redes ${networks.join(', ')}, arquivo ${mediaFile.name}. FicarÃ¡ agendada para ${scheduledAtLabel}${queuedForThirtyMinutes ? ' (trinta minutos apÃ³s esta mensagem)' : ''} na fila, que executa uma publicaÃ§Ã£o por vez. Responda CONFIRMAR para agendar ou CANCELAR. A confirmaÃ§Ã£o expira em 10 minutos.` };
          }
          if (!window.confirm(`Confirmar agendamento para ${project.name}?\n\nRedes: ${networks.join(', ')}\nArquivo: ${mediaFile.name}\nHorÃ¡rio: ${scheduledAtLabel}${queuedForThirtyMinutes ? ' (trinta minutos apÃ³s sua mensagem)' : ''}\n\nAs publicaÃ§Ãµes serÃ£o executadas uma por vez na fila.`)) {
            return { ok: false, cancelled: true, error: 'Agendamento cancelado. Nenhuma publicaÃ§Ã£o foi criada.' };
          }
          await handleQueueAdd(schedule as any);
          return {
            ok: true,
            summary: `PublicaÃ§Ã£o agendada para ${scheduledAtLabel}${queuedForThirtyMinutes ? ' (daqui a trinta minutos)' : ''} na fila. SerÃ¡ executada uma por vez; se outra publicaÃ§Ã£o ainda estiver em andamento, esta aguardarÃ¡ sua vez.`,
            schedule,
          };
        }
        catch (error: any) { return { ok: false, error: error?.message || 'NÃ£o foi possÃ­vel agendar a publicaÃ§Ã£o.' }; }
      }
      if (call.name === 'process_post_queue') {
        try {
          const summary = await handleProcessQueue();
          return { ok: true, summary };
        } catch (error: any) {
          return { ok: false, error: error?.message || 'NÃ£o foi possÃ­vel processar a fila.' };
        }
      }
      if (call.name === 'send_customer_message') {
        if (options?.source === 'whatsapp_admin') {
          return { ok: false, error: 'NÃ£o use envio direto nesta conversa: a resposta do Brain serÃ¡ encaminhada automaticamente ao WhatsApp Admin conectado.' };
        }
        await sendText(String(args.text || ''), args.network, String(args.chat || ''));
        return { ok: true, summary: 'Mensagem enviada na conversa aberta.' };
      }
      return { ok: false, error: `Ferramenta nÃ£o permitida: ${call.name}` };
    };

    const historyForBrain = visualAnalysisRequested
      ? brainHistory
      : brainHistory
        .map((entry: any) => {
          if (!Array.isArray(entry?.parts)) return entry;
          return {
            ...entry,
            parts: entry.parts.filter((part: any) => {
              const mimeType = String(part?.inlineData?.mimeType || part?.inline_data?.mime_type || '');
              return !/^(image|video)\//i.test(mimeType);
            }),
          };
        })
        .filter((entry: any) => !Array.isArray(entry?.parts) || entry.parts.length > 0);
    if (!visualAnalysisRequested) brainHistoriesRef.current.set(threadId, historyForBrain);

    try {
      const brainContext = {
        projectId: selectedProjectId,
        requestedAt: new Date(requestedAt).toISOString(),
        ...(options?.source ? { source: options.source } : {}),
      };
      let data = await supabaseAiRequest('/ai/brain', { message: brainMessage, history: historyForBrain, files: encodedFiles, context: brainContext });
      brainHistoriesRef.current.set(threadId, data.history || brainHistoriesRef.current.get(threadId) || []);
      while (Array.isArray(data.toolCalls) && data.toolCalls.length) {
        const toolResults = [];
        for (const call of data.toolCalls) {
          const response = await executeTool(call);
          toolResults.push({ name: call.name, response });
        }
        data = await supabaseAiRequest('/ai/brain', {
          history: data.history,
          toolResults,
          context: brainContext,
        });
        brainHistoriesRef.current.set(threadId, data.history || brainHistoriesRef.current.get(threadId) || []);
      }
      setChatMessages(prev => [...prev, { id: 'msg-' + (Date.now() + 1), channelId: 'ia', role: 'assistant', senderName: 'Vizzion Brain', text: data.text || 'AÃ§Ã£o concluÃ­da.', threadId, timestamp: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) }]);
      void mirrorToAdminConnections('assistant', data.text || 'AÃ§Ã£o concluÃ­da.', options?.whatsappTabId, threadId === 'internal' ? undefined : adminPhone);
    } catch (error: any) {
      if (options?.hasVideoAttachment && !files.some((item: any) => item?.type === 'video' && item?.file)) {
        upsertChatMessage({
          ...userMessage,
          attachmentStatus: 'error',
          attachmentStatusMessage: error?.message || 'O vÃ­deo nÃ£o foi disponibilizado para processamento.',
        });
      }
      setChatMessages(prev => [...prev, { id: 'msg-' + (Date.now() + 1), channelId: 'ia', role: 'assistant', senderName: 'Vizzion Brain', text: error?.message || 'NÃ£o foi possÃ­vel processar a ordem.', threadId, timestamp: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) }]);
      void mirrorToAdminConnections('assistant', error?.message || 'NÃ£o foi possÃ­vel processar a ordem.', options?.whatsappTabId, threadId === 'internal' ? undefined : adminPhone);
    }
  };
  brainMessageHandlerRef.current = handleBrainSendMessage;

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
        alert('Arquivo de backup invÃ¡lido.');
      }
    };
    reader.readAsText(file);
  };

  const handleSyncPull = async () => {
    const state = await automationRequest('/state');
    if (Array.isArray(state?.tasks)) setTasks(state.tasks);
    if (Array.isArray(state?.products)) setProducts(state.products);
    if (Array.isArray(state?.projects)) {
      setProjects(state.projects);
      setSelectedProjectId((current) => state.projects.some((project: Project) => project.id === current)
        ? current
        : String(state.projects[0]?.id || ''));
    }
    showToast('Estado sincronizado do banco de dados.');
  };

  const handleSyncPush = async () => {
    const remoteState = await automationRequest('/state');
    const projectsById = new Map<string, Project & { memberIds?: string[] }>();
    for (const project of Array.isArray(remoteState?.projects) ? remoteState.projects : []) {
      if (project?.id) projectsById.set(String(project.id), project);
    }
    for (const project of projects) {
      if (!project?.id) continue;
      const remoteProject = projectsById.get(project.id);
      projectsById.set(project.id, {
        ...remoteProject,
        ...project,
        ...(Array.isArray(remoteProject?.memberIds) ? { memberIds: remoteProject.memberIds } : {}),
      });
    }
    const projectsToSync = [...projectsById.values()];
    await automationRequest('/state', 'PUT', {
      ...remoteState,
      tasks,
      products,
      projects: projectsToSync,
      updatedAt: Math.max(Date.now(), Number(remoteState?.updatedAt || 0) + 1),
    });
    showToast('Estado enviado para o banco de dados.');
  };

  if (authChecking) {
    return <div className="min-h-screen bg-[#0b1016] flex items-center justify-center text-slate-300 text-sm">Validando sessÃ£o Vizzion...</div>;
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

  if (isDedicatedAttendanceWindow) {
    return (
      <div className="min-h-screen bg-[#0b1016] p-4 sm:p-6 text-slate-100">
        {toastMessage && (
          <div className="fixed top-5 right-5 z-50 px-4 py-3 rounded-xl bg-[#122338] border border-[#13e1d3]/60 text-white shadow-2xl flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-[#13e1d3]" />
            <span className="text-xs font-semibold">{toastMessage}</span>
          </div>
        )}
        <AtendimentoView
          projects={projects}
          selectedProjectId={selectedProjectId}
          onUpdateProject={handleUpdateProject}
          botActive={botActive}
          whatsappMonitorStatus={whatsappMonitorStatus}
          onToggleBot={() => void updateBotActive(!botActive)}
          conversations={atendimentoConversations}
          onConversationsChange={setAtendimentoConversations}
          onResetConversation={(key) => atendimentoHistoryRef.current?.delete(key)}
          onUseWhatsAppAttachment={handleUseWhatsAppAttachment}
          onSendMessage={handleSendAttendanceMessage}
          dedicatedMode
          activeNetwork={selectedAttendanceNetwork}
          networkStatus={attendanceNetworkStatus}
          attendanceLockOwned={attendanceLockOwned}
          onSelectNetwork={handleSelectAttendanceNetwork}
        />
      </div>
    );
  }

  // Nav Items definition
  const navItems = [
    { id: 'hoje', label: 'InÃ­cio', icon: LayoutDashboard, count: pendingTasks },
    { id: 'chat', label: 'Chat IA', icon: Bot },
    { id: 'atendimento', label: 'Atendimento', icon: MessageSquare },
    { id: 'publicar', label: 'Publicar & Copywriter', icon: Send },
    { id: 'criativo', label: 'Criativo', icon: Sparkles },
    { id: 'ofertas', label: 'Ofertas & CatÃ¡logo', icon: ShoppingBag, count: products.length },
    { id: 'garimpo-cupons', label: 'Garimpo e Cupons', icon: Tag },
    { id: 'kanban', label: 'Projetos & Kanban', icon: CheckSquare },
    { id: 'biblioteca', label: 'Biblioteca de MÃ­dias', icon: Layers },
    { id: 'ias-apoio', label: 'IAs de Apoio', icon: ExternalLink },
    { id: 'equipe', label: 'Equipe', icon: Users },
    { id: 'config', label: 'ConfiguraÃ§Ãµes', icon: Settings },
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

                  {(item.count ?? 0) > 0 && (
                    <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded-full ${
                      active ? 'bg-black/30 text-white' : 'bg-slate-800 text-slate-300'
                    }`}>
                      {item.count}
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
              <span className="text-slate-300 font-medium">Atendimento automÃ¡tico</span>
            </div>
            <button
              onClick={() => void updateBotActive(!botActive)}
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
            <button onClick={handleAuthLogout} className="text-[10px] text-slate-500 hover:text-white cursor-pointer" title="Encerrar sessÃ£o">Sair</button>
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
              Centro de Comando Â· <span className="text-white capitalize">{activeTab}</span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-slate-700 bg-[#121d29] px-2.5 py-1 text-[10px] font-medium text-slate-300">
              <span className={`w-2 h-2 rounded-full ${latestLocalDiagnostic?.severity === 'error' ? 'bg-rose-400' : latestLocalDiagnostic?.severity === 'warn' ? 'bg-amber-400' : 'bg-emerald-400'}`} />
              <span>{localDiagnostics.length ? `${localDiagnostics.length} evento${localDiagnostics.length > 1 ? 's' : ''} local${localDiagnostics.length > 1 ? 's' : ''}` : 'Sem diagn?sticos locais'}</span>
            </div>
            <button
              onClick={handleExportDiagnostics}
              className="px-3 py-1.5 rounded-xl bg-[#142333] hover:bg-[#1b3448] border border-[#1768ff]/50 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Baixar relatÃ³rio do teste atual"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">DiagnÃ³stico</span>
            </button>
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
              onToggleBot={() => void updateBotActive(!botActive)}
            />
          )}

          {activeTab === 'chat' && (
            <ChatIAView
              messages={chatMessages}
              onSendMessage={(text, mediaFiles, threadId) => {
                const prefix = 'whatsapp-admin:';
                const phone = threadId?.startsWith(prefix) ? threadId.slice(prefix.length) : '';
                return handleBrainSendMessage(text, mediaFiles, phone
                  ? { source: 'whatsapp_admin', phone, threadId }
                  : { threadId });
              }}
              onExecuteToolAction={handleExecuteToolAction}
              botActive={botActive}
              onToggleBot={() => void updateBotActive(!botActive)}
              adminConnections={adminConnections}
              queuedAttachments={queuedChatAttachments}
              onQueuedAttachmentsConsumed={(id) => setQueuedChatAttachments((current) => current?.id === id ? null : current)}
            />
          )}

          {activeTab === 'atendimento' && (
            <AtendimentoView
              projects={projects}
              selectedProjectId={selectedProjectId}
              onUpdateProject={handleUpdateProject}
              botActive={botActive}
              whatsappMonitorStatus={whatsappMonitorStatus}
              onToggleBot={() => void updateBotActive(!botActive)}
              networkStatus={attendanceNetworkStatus}
              attendanceLockOwned={attendanceLockOwned}
              onOpenDedicatedWindow={() => void handleOpenDedicatedAttendanceWindow()}
              onDispatchMessage={handleDispatchAttendanceMessage}
            />
          )}

          {activeTab === 'publicar' && (
            <PublicarView
              products={products}
              schedules={schedules}
              onAddSchedule={handleQueueAdd}
              onPostPublished={handlePublishedPost}
              onDeleteSchedule={handleDeleteSchedule}
              onRefreshScheduleMedia={refreshScheduleMediaPreview}
              onProcessQueue={handleProcessQueue}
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
              onUnlinkCoupons={authProfile?.role === 'masteradmin' ? handleUnlinkShopeeCoupons : undefined}
              onClearCatalog={authProfile?.role === 'masteradmin' ? handleClearCatalog : undefined}
              onRefreshStoreProducts={authProfile?.role === 'masteradmin' ? handleRefreshStoreProducts : undefined}
            />
          )}

          {activeTab === 'garimpo-cupons' && (
            <GarimpoCuponsView
              key={selectedProjectId}
              projectId={selectedProjectId}
              canUseAffiliateApi={authProfile?.role === 'masteradmin'}
              onMatchFeed={async (projectId, products) => automationRequest('/garimpo/shopee', 'POST', { projectId, products, mode: 'feed_lookup' })}
              onEnrich={async (projectId, links) => automationRequest('/garimpo/shopee', 'POST', { projectId, products: links })}
              onImport={handleShopeeCatalogImport}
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
              onRefreshScheduleMedia={refreshScheduleMediaPreview}
            />
          )}

          {activeTab === 'equipe' && (
            <EquipeView
              members={members}
              onAddMember={(m) => setMembers(prev => [...prev, m])}
              onCreateMember={handleCreateTeamMember}
              onLinkOfficialPhone={handleLinkOfficialPhone}
              currentUserRole={currentUserRole}
              onDeleteMember={handleDeleteMember}
            />
          )}

          {activeTab === 'config' && (
            <ConfigView
              projectId={selectedProjectId}
              canManageShopeeCredentials={authProfile?.role === 'masteradmin'}
              onExportJson={handleExportJson}
              onImportJson={handleImportJson}
              onSyncPull={handleSyncPull}
              onSyncPush={handleSyncPush}
              botActive={botActive}
              onToggleBot={() => void updateBotActive(!botActive)}
              whatsappDownloadsDirectory={whatsappDownloadsDirectory}
              onChooseWhatsAppDownloadsDirectory={handleChooseWhatsAppDownloadsDirectory}
              onAuthorizeWhatsAppDownloadsDirectory={handleAuthorizeWhatsAppDownloadsDirectory}
            />
          )}

          {activeTab === 'ias-apoio' && <IAsApoioView />}
        </main>
      </div>
    </div>
  );
}
