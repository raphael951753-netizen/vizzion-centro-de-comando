import React, { useEffect, useState } from 'react';
import type { WhatsAppDownloadsDirectoryStatus } from '../whatsappDownloads';
import { 
  Settings, 
  Database, 
  Download, 
  Upload, 
  Smartphone, 
  Bot, 
  Check, 
  RefreshCw, 
  ShieldCheck, 
  FileCode,
  Sparkles,
  Lock
} from 'lucide-react';

interface ConfigViewProps {
  projectId: string;
  canManageShopeeCredentials: boolean;
  onExportJson: () => void;
  onImportJson: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSyncPull: () => Promise<void>;
  onSyncPush: () => Promise<void>;
  botActive: boolean;
  onToggleBot: () => void;
  whatsappDownloadsDirectory: WhatsAppDownloadsDirectoryStatus;
  onChooseWhatsAppDownloadsDirectory: () => Promise<WhatsAppDownloadsDirectoryStatus>;
  onAuthorizeWhatsAppDownloadsDirectory: () => Promise<WhatsAppDownloadsDirectoryStatus>;
}

export const ConfigView: React.FC<ConfigViewProps> = ({
  projectId,
  canManageShopeeCredentials,
  onExportJson,
  onImportJson,
  onSyncPull,
  onSyncPush,
  botActive,
  onToggleBot,
  whatsappDownloadsDirectory,
  onChooseWhatsAppDownloadsDirectory,
  onAuthorizeWhatsAppDownloadsDirectory,
}) => {
  const [supabaseToken, setSupabaseToken] = useState<string>(() => localStorage.getItem('vizzion_supabase_access_token') || '');
  const [supabaseUrl, setSupabaseUrl] = useState('https://ewzexxgdvkjiepmpkkxg.supabase.co/functions/v1/vizzion-api');
  const [supabaseEmail, setSupabaseEmail] = useState('');
  const [supabasePassword, setSupabasePassword] = useState('');
  const [greeting, setGreeting] = useState('Olá! Sou o assistente de ofertas e achadinhos da Vizzion. O que você gostaria de encontrar hoje?');

  const [syncing, setSyncing] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [geminiKey, setGeminiKey] = useState('');
  const [generalGeminiKey, setGeneralGeminiKey] = useState('');
  const [searchGeminiKey, setSearchGeminiKey] = useState('');
  const [generalGeminiModel, setGeneralGeminiModel] = useState('gemini-3.5-flash');
  const [searchGeminiModel, setSearchGeminiModel] = useState('gemini-3.8');
  const [geminiStatus, setGeminiStatus] = useState('');
  const [savingGemini, setSavingGemini] = useState(false);
  const [downloadsFolderStatus, setDownloadsFolderStatus] = useState('');
  const [shopeeAppId, setShopeeAppId] = useState('');
  const [shopeeAppSecret, setShopeeAppSecret] = useState('');
  const [shopeeAffiliateId, setShopeeAffiliateId] = useState('');
  const [shopeeAppIdHint, setShopeeAppIdHint] = useState('');
  const [shopeeAppSecretHint, setShopeeAppSecretHint] = useState('');
  const [shopeeAffiliateIdHint, setShopeeAffiliateIdHint] = useState('');
  const [shopeeStatus, setShopeeStatus] = useState('');
  const [shopeeConfigured, setShopeeConfigured] = useState(false);
  const [savingShopee, setSavingShopee] = useState(false);

  useEffect(() => {
    if (!supabaseToken) return;
    // Preenche o e-mail com o da sessão ativa; a senha fica sempre vazia (nunca é armazenada nem ecoada).
    fetch(`${supabaseUrl}/auth/me`, { headers: { Authorization: `Bearer ${supabaseToken}` } })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => {
        if (data?.profile?.email) setSupabaseEmail((current) => current || String(data.profile.email));
      })
      .catch(() => undefined);
    fetch(`${supabaseUrl}/ai-settings`, { headers: { Authorization: `Bearer ${supabaseToken}` } }).then((response) => response.json()).then((data) => {
      if (data?.configured) setGeminiStatus(`Chaves gravadas: geral ${data.maskedKey} · pesquisa ${data.searchMaskedKey || data.maskedKey}`);
      if (data?.generalModel) setGeneralGeminiModel(data.generalModel);
      if (data?.searchModel) setSearchGeminiModel(data.searchModel);
    }).catch(() => undefined);
  }, [supabaseToken, supabaseUrl]);

  useEffect(() => {
    let active = true;
    setShopeeAppId('');
    setShopeeAppSecret('');
    setShopeeAffiliateId('');
    setShopeeAppIdHint('');
    setShopeeAppSecretHint('');
    setShopeeAffiliateIdHint('');
    setShopeeConfigured(false);
    setShopeeStatus('');
    if (!canManageShopeeCredentials || !projectId || !supabaseToken) return () => { active = false; };

    fetch(`${supabaseUrl}/projects/${encodeURIComponent(projectId)}/shopee-credentials`, {
      headers: { Authorization: `Bearer ${supabaseToken}` },
    })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data?.error || 'Não foi possível consultar as credenciais Shopee.');
        return data;
      })
      .then((data) => {
        if (!active) return;
        setShopeeConfigured(data?.configured === true);
        setShopeeAppIdHint(String(data?.appIdHint || ''));
        setShopeeAppSecretHint(String(data?.appSecretHint || ''));
        setShopeeAffiliateIdHint(String(data?.affiliateIdHint || ''));
      })
      .catch((error) => {
        if (active) setShopeeStatus(error instanceof Error ? error.message : 'Não foi possível consultar as credenciais Shopee.');
      });

    return () => { active = false; };
  }, [canManageShopeeCredentials, projectId, supabaseToken, supabaseUrl]);

  const loginSupabase = async () => {
    try {
      if (!supabaseEmail.trim() || !supabasePassword) throw new Error('Preencha o e-mail e a senha para iniciar a sessão.');
      const response = await fetch(`${supabaseUrl}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: supabaseEmail, password: supabasePassword }) });
      const data = await response.json();
      if (!response.ok || !data?.session?.access_token) throw new Error(data?.error || 'Não foi possível iniciar a sessão Supabase.');
      localStorage.setItem('vizzion_supabase_access_token', data.session.access_token);
      if (data.session.refresh_token) localStorage.setItem('vizzion_supabase_refresh_token', data.session.refresh_token);
      (globalThis as any).chrome?.runtime?.sendMessage?.({
        type: 'SERVICE_SET_SESSION',
        token: data.session.access_token,
        refreshToken: data.session.refresh_token || localStorage.getItem('vizzion_supabase_refresh_token') || '',
      });
      setSupabaseToken(data.session.access_token);
      setStatusMsg(`Sessão iniciada como ${data.profile?.name || 'usuário Vizzion'}.`);
    } catch (error: any) { setStatusMsg(error?.message || 'Falha no login Supabase.'); }
  };

  const saveGeminiKey = async () => {
    const commonKey = geminiKey.trim();
    const generalKey = generalGeminiKey.trim() || commonKey;
    const searchKey = searchGeminiKey.trim() || commonKey || generalKey;
    if (!generalKey) return setGeminiStatus('Informe uma chave Gemini comum ou uma chave específica.');
    setSavingGemini(true);
    try {
      if (!supabaseToken) throw new Error('Faça login no Supabase antes de salvar a configuração Gemini.');
      const response = await fetch(`${supabaseUrl}/ai-settings`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${supabaseToken}` }, body: JSON.stringify({ apiKey: commonKey, generalKey, searchKey, generalModel: generalGeminiModel, searchModel: searchGeminiModel }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error || 'Não foi possível salvar a chave.');
      setGeminiKey('');
      setGeneralGeminiKey('');
      setSearchGeminiKey('');
      setGeminiStatus(`Chaves gravadas: geral ${data.maskedKey} · pesquisa ${data.searchMaskedKey}`);
    } catch (error: any) {
      setGeminiStatus(error?.message || 'Erro ao salvar a chave Gemini.');
    } finally { setSavingGemini(false); }
  };

  const saveShopeeCredentials = async () => {
    const appId = shopeeAppId.trim();
    const appSecret = shopeeAppSecret.trim();
    const affiliateId = shopeeAffiliateId.trim();
    if (!appId || !appSecret || !affiliateId) {
      setShopeeStatus('Informe o App ID, o App Secret e o Affiliate ID para salvar.');
      return;
    }
    setSavingShopee(true);
    setShopeeStatus('');
    try {
      if (!supabaseToken) throw new Error('Faça login no Supabase antes de salvar as credenciais Shopee.');
      const response = await fetch(`${supabaseUrl}/projects/${encodeURIComponent(projectId)}/shopee-credentials`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${supabaseToken}` },
        body: JSON.stringify({ appId, appSecret, affiliateId }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error || 'Não foi possível salvar as credenciais Shopee.');
      setShopeeConfigured(true);
      setShopeeAppIdHint(String(data?.appIdHint || ''));
      setShopeeAppSecretHint(String(data?.appSecretHint || ''));
      setShopeeAffiliateIdHint(String(data?.affiliateIdHint || ''));
      setShopeeAppId('');
      setShopeeAppSecret('');
      setShopeeAffiliateId('');
      setShopeeStatus('Credenciais salvas e criptografadas no backend.');
    } catch (error) {
      setShopeeStatus(error instanceof Error ? error.message : 'Não foi possível salvar as credenciais Shopee.');
    } finally {
      setSavingShopee(false);
    }
  };

  const removeShopeeCredentials = async () => {
    if (!window.confirm('Remover as credenciais Shopee criptografadas deste projeto?')) return;
    setSavingShopee(true);
    setShopeeStatus('');
    try {
      if (!supabaseToken) throw new Error('Faça login no Supabase antes de remover as credenciais.');
      const response = await fetch(`${supabaseUrl}/projects/${encodeURIComponent(projectId)}/shopee-credentials`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${supabaseToken}` },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error || 'Não foi possível remover as credenciais Shopee.');
      setShopeeConfigured(false);
      setShopeeAppIdHint('');
      setShopeeAppSecretHint('');
      setShopeeAffiliateIdHint('');
      setShopeeAppId('');
      setShopeeAppSecret('');
      setShopeeAffiliateId('');
      setShopeeStatus('Credenciais Shopee removidas.');
    } catch (error) {
      setShopeeStatus(error instanceof Error ? error.message : 'Não foi possível remover as credenciais Shopee.');
    } finally {
      setSavingShopee(false);
    }
  };

  const handlePull = async () => {
    setSyncing(true);
    setStatusMsg('Baixando dados e catálogo do Supabase...');
    try {
      await onSyncPull();
      setStatusMsg('✓ Dados da equipe e catálogo baixados com sucesso!');
    } catch (e: any) {
      setStatusMsg('Erro na sincronização: ' + (e.message || e));
    } finally {
      setSyncing(false);
      setTimeout(() => setStatusMsg(''), 4000);
    }
  };

  const handlePush = async () => {
    setSyncing(true);
    setStatusMsg('Enviando dados e catálogo para o Supabase...');
    try {
      await onSyncPush();
      setStatusMsg('✓ Estado compartilhado enviado para a equipe!');
    } catch (e: any) {
      setStatusMsg('Erro no envio: ' + (e.message || e));
    } finally {
      setSyncing(false);
      setTimeout(() => setStatusMsg(''), 4000);
    }
  };

  const handleDownloadZip = () => {
    window.location.href = '/download-zip';
  };

  const handleChooseWhatsAppDownloadsDirectory = async () => {
    setDownloadsFolderStatus('');
    try {
      const status = await onChooseWhatsAppDownloadsDirectory();
      setDownloadsFolderStatus(status.permission === 'granted'
        ? `Pasta “${status.name}” salva e acesso autorizado.`
        : `Pasta “${status.name}” salva. Autorize o acesso de leitura para usá-la.${status.permissionError ? ` ${status.permissionError}` : ''}`);
    } catch (error: any) {
      if (error?.name !== 'AbortError') {
        setDownloadsFolderStatus(error?.message || 'Não foi possível autorizar a pasta.');
      }
    }
  };

  const handleAuthorizeWhatsAppDownloadsDirectory = async () => {
    setDownloadsFolderStatus('');
    try {
      const status = await onAuthorizeWhatsAppDownloadsDirectory();
      setDownloadsFolderStatus(status.permission === 'granted'
        ? `Acesso de leitura autorizado para “${status.name}”.`
        : `A pasta “${status.name}” continua salva, mas o Chrome não autorizou a leitura.${status.permissionError ? ` ${status.permissionError}` : ''}`);
    } catch (error: any) {
      setDownloadsFolderStatus(error?.message || 'Não foi possível autorizar o acesso à pasta salva.');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Top Banner */}
      <div className="p-5 rounded-2xl bg-[#121922] border border-[#1f2b3a] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Settings className="w-5 h-5 text-[#13e1d3]" />
            <h1 className="text-xl font-bold text-white">Configurações do Centro de Comando</h1>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Parâmetros do bot de WhatsApp, sincronização em nuvem Supabase, servidor MCP e backup do sistema.
          </p>
        </div>

        <button
          onClick={handleDownloadZip}
          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 text-white font-semibold text-xs flex items-center gap-2 hover:opacity-95 transition-all cursor-pointer shadow-lg"
          title="Baixar código-fonte completo deste applet em formato ZIP"
        >
          <FileCode className="w-4 h-4" />
          Baixar Código ZIP
        </button>
      </div>

      {statusMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 text-xs font-medium flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Grid of Settings Sections */}
      <div className="space-y-6">
        <div className="rounded-2xl bg-[#121922] border border-[#1f2b3a] p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Download className="w-4 h-4 text-emerald-400" />
            <h3 className="text-sm font-bold text-white uppercase tracking-wider">Vídeos baixados do WhatsApp</h3>
          </div>
          <p className="text-xs text-slate-400">
            Selecione a mesma pasta configurada no Chrome para downloads. A escolha fica salva localmente até você trocá-la; se o Chrome pedir autorização de leitura novamente ao reabrir o painel, a pasta continuará selecionada e basta clicar em “Autorizar acesso”.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs text-slate-300">
              {whatsappDownloadsDirectory.name
                ? `Pasta salva: ${whatsappDownloadsDirectory.name} · ${
                  whatsappDownloadsDirectory.permission === 'granted' ? 'acesso autorizado' : 'autorização necessária'
                }`
                : 'Nenhuma pasta de downloads salva'}
            </span>
            {whatsappDownloadsDirectory.name && whatsappDownloadsDirectory.permission !== 'granted' && (
              <button
                onClick={() => void handleAuthorizeWhatsAppDownloadsDirectory()}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs cursor-pointer"
              >
                Autorizar acesso
              </button>
            )}
            <button
              onClick={() => void handleChooseWhatsAppDownloadsDirectory()}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs cursor-pointer"
            >
              {whatsappDownloadsDirectory.name ? 'Trocar pasta' : 'Selecionar pasta Downloads'}
            </button>
          </div>
          {downloadsFolderStatus && <p className="text-xs text-slate-300">{downloadsFolderStatus}</p>}
        </div>

        {/* Supabase Cloud Sync */}
        <div className="rounded-2xl bg-[#121922] border border-[#1f2b3a] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Database className="w-4 h-4 text-[#1768ff]" />
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                Sincronização em Nuvem (Supabase vizzion-api)
              </h3>
            </div>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400">
              Conexão Proxy Ativa
            </span>
          </div>

          <p className="text-xs text-slate-400">
            Sincronize o estado compartilhado e o catálogo. O envio preserva campos e projetos que já existem no servidor, incluindo projetos remotos que não estejam nesta instalação.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
            <div>
              <label className="text-xs text-slate-400 block mb-1">URL da API Supabase (vizzion-api)</label>
              <input
                type="text"
                value={supabaseUrl}
                onChange={(e) => setSupabaseUrl(e.target.value)}
                className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">E-mail de Login</label>
              <input
                type="email"
                value={supabaseEmail}
                onChange={(e) => setSupabaseEmail(e.target.value)}
                placeholder="Seu e-mail do Supabase"
                className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder:text-slate-600"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Senha Supabase</label>
              <input type="password" value={supabasePassword} onChange={(e) => setSupabasePassword(e.target.value)} placeholder="Só preencha ao (re)logar" className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder:text-slate-600" />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              onClick={handlePull}
              disabled={syncing}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold text-xs flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              Baixar da Equipe (Pull)
            </button>

            <button
              onClick={handlePush}
              disabled={syncing}
              className="px-4 py-2 rounded-xl bg-[#1768ff] hover:bg-blue-600 text-white font-semibold text-xs flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              Enviar para a Equipe (Push)
            </button>
            <button onClick={loginSupabase} className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs cursor-pointer">
              {supabaseToken ? 'Sessão Supabase ativa' : 'Entrar no Supabase'}
            </button>
          </div>
        </div>

        {canManageShopeeCredentials && (
          <div className="rounded-2xl bg-[#121922] border border-[#1f2b3a] p-5 space-y-4">
            <div className="flex items-center gap-2.5">
              <Lock className="w-4 h-4 text-amber-300" />
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">Credenciais da Shopee Affiliate API</h3>
            </div>
            <p className="text-xs text-slate-400">
              App ID e App Secret do projeto {projectId || 'selecionado'} são criptografados com AES-GCM na Edge Function; os valores originais nunca são devolvidos. Informe também seu Affiliate ID. Os links usam o redirecionamento offline Shopee com `sub_id=----`, sem chamada de geração de link por produto.
            </p>
            {shopeeConfigured && (
              <p className="text-xs text-emerald-300">
                Configuradas · App ID {shopeeAppIdHint} · App Secret {shopeeAppSecretHint} · Affiliate ID {shopeeAffiliateIdHint}
              </p>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-slate-400 block mb-1">App ID</label>
                <input
                  type="password"
                  autoComplete="off"
                  value={shopeeAppId}
                  onChange={(event) => setShopeeAppId(event.target.value)}
                  placeholder={shopeeConfigured ? 'Preencha para substituir' : 'App ID da Shopee'}
                  className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder:text-slate-600"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">App Secret (Senha)</label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={shopeeAppSecret}
                  onChange={(event) => setShopeeAppSecret(event.target.value)}
                  placeholder={shopeeConfigured ? 'Preencha para substituir' : 'App Secret da Shopee'}
                  className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder:text-slate-600"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">Affiliate ID</label>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={shopeeAffiliateId}
                  onChange={(event) => setShopeeAffiliateId(event.target.value)}
                  placeholder={shopeeConfigured ? 'Preencha para substituir' : 'ID do afiliado no link Shopee'}
                  className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder:text-slate-600"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void saveShopeeCredentials()}
                disabled={savingShopee || !projectId || !supabaseToken}
                className="px-4 py-2 rounded-xl bg-[#1768ff] hover:bg-blue-600 text-white font-semibold text-xs disabled:opacity-50"
              >
                {savingShopee ? 'Salvando...' : 'Salvar credenciais Shopee'}
              </button>
              {shopeeConfigured && (
                <button
                  type="button"
                  onClick={() => void removeShopeeCredentials()}
                  disabled={savingShopee}
                  className="px-4 py-2 rounded-xl bg-rose-600/80 hover:bg-rose-500 text-white font-semibold text-xs disabled:opacity-50"
                >
                  Remover credenciais
                </button>
              )}
              {shopeeStatus && <span className="text-[11px] text-slate-300">{shopeeStatus}</span>}
            </div>
          </div>
        )}

        {/* Gemini Configuration */}
        <div className="rounded-2xl bg-[#121922] border border-[#1f2b3a] p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-4 h-4 text-[#13e1d3]" />
            <h3 className="text-sm font-bold text-white uppercase tracking-wider">Chave Gemini do Vizzion Brain</h3>
          </div>
          <p className="text-xs text-slate-400">Defina os modelos e use uma chave comum ou chaves separadas. Tudo é salvo no servidor em arquivo local ignorado pelo Git.</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div><label className="text-xs text-slate-400 block mb-1">Modelo geral (Brain, copy e tarefas)</label><input value={generalGeminiModel} onChange={(e) => setGeneralGeminiModel(e.target.value)} className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white" /></div>
            <div><label className="text-xs text-slate-400 block mb-1">Modelo de pesquisa Google</label><input value={searchGeminiModel} onChange={(e) => setSearchGeminiModel(e.target.value)} className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white" /></div>
            <div><label className="text-xs text-slate-400 block mb-1">Chave comum para todos (opcional)</label><input type="password" value={geminiKey} onChange={(e) => setGeminiKey(e.target.value)} placeholder="Use uma única chave" className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white" /></div>
            <div><label className="text-xs text-slate-400 block mb-1">Chave específica do modelo geral (opcional)</label><input type="password" value={generalGeminiKey} onChange={(e) => setGeneralGeminiKey(e.target.value)} placeholder="Substitui a chave comum" className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white" /></div>
            <div><label className="text-xs text-slate-400 block mb-1">Chave específica de pesquisa (opcional)</label><input type="password" value={searchGeminiKey} onChange={(e) => setSearchGeminiKey(e.target.value)} placeholder="Substitui a chave comum" className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white" /></div>
          </div>
          <button onClick={saveGeminiKey} disabled={savingGemini} className="px-4 py-2 rounded-xl bg-[#1768ff] hover:bg-blue-600 text-white font-semibold text-xs disabled:opacity-50">{savingGemini ? 'Salvando...' : 'Salvar configuração Gemini'}</button>
          {geminiStatus && <span className="text-[11px] text-emerald-400 block">{geminiStatus}</span>}
        </div>

        {/* Atendimento automático multicanal + operação remota por conta */}
        <div className="rounded-2xl bg-[#121922] border border-[#1f2b3a] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Smartphone className="w-4 h-4 text-emerald-400" />
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                Atendimento Automático Multicanal & Operação Remota
              </h3>
            </div>
            <button
              onClick={onToggleBot}
              className={`px-3 py-1 rounded-lg text-xs font-bold uppercase transition-all cursor-pointer ${
                botActive
                  ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-400'
                  : 'bg-rose-500/15 border border-rose-500/40 text-rose-400'
              }`}
            >
              {botActive ? 'Robô Ativo' : 'Robô Pausado'}
            </button>
          </div>

          <p className="text-xs text-slate-400">
            A operação remota não usa cadastro/PIN nesta tela. Vincule o <strong className="text-slate-200">número WhatsApp oficial</strong> da conta em <strong className="text-slate-200">Equipe</strong> (conta admin/master admin). No WhatsApp, o contato é atendido como cliente comum até enviar <span className="font-mono text-emerald-400">Vizzion connect as admin</span> — o bot reconhece o número vinculado à conta e libera os comandos remotos. Requer extensão/painel recarregados, aba do WhatsApp atualizada (F5) e painel logado.
          </p>

          <div>
            <label className="text-xs text-slate-400 block mb-1">Mensagem de Saudação Automática</label>
            <textarea
              rows={2}
              value={greeting}
              onChange={(e) => setGreeting(e.target.value)}
              className="w-full bg-[#18222e] border border-slate-700 rounded-xl p-3 text-xs text-white"
            />
          </div>
        </div>

        {/* Backup */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="hidden rounded-2xl bg-[#121922] border border-[#1f2b3a] p-5 space-y-3">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">Servidor Local MCP</h3>
            </div>
            <p className="text-xs text-slate-400">
              Conexão com contexto local e ferramentas Claude/Gemini rodando na porta 8787.
            </p>
            <input
              type="text"
              value=""
              className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
            />
            <span className="text-[11px] text-emerald-400 block">✓ Endpoint configurado</span>
          </div>

          <div className="rounded-2xl bg-[#121922] border border-[#1f2b3a] p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Download className="w-4 h-4 text-purple-400" />
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">Backup & Restauração JSON</h3>
            </div>
            <p className="text-xs text-slate-400">
              Exporte todos os produtos, tarefas e configurações em um único arquivo de segurança.
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={onExportJson}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Exportar JSON
              </button>

              <label className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Importar JSON
                <input
                  type="file"
                  accept=".json"
                  onChange={onImportJson}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
