import React, { useEffect, useState } from 'react';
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
  onExportJson: () => void;
  onImportJson: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSyncPull: () => Promise<void>;
  onSyncPush: () => Promise<void>;
  botActive: boolean;
  onToggleBot: () => void;
  adminConnections?: any[];
  onSetAdminConnections?: (connections: any[]) => void;
}

export const ConfigView: React.FC<ConfigViewProps> = ({
  onExportJson,
  onImportJson,
  onSyncPull,
  onSyncPush,
  botActive,
  onToggleBot,
  adminConnections = [],
  onSetAdminConnections
}) => {
  const [supabaseToken, setSupabaseToken] = useState(() => localStorage.getItem('vizzion_supabase_access_token') || '');
  const [supabaseUrl, setSupabaseUrl] = useState('https://ttytmrjqjkdqeksyoxts.supabase.co/functions/v1/vizzion-api');
  const [supabaseEmail, setSupabaseEmail] = useState('');
  const [supabasePassword, setSupabasePassword] = useState('');
  const [greeting, setGreeting] = useState('Olá! Sou o assistente de ofertas e achadinhos da Vizzion. O que você gostaria de encontrar hoje?');
  const [newAdminPhone, setNewAdminPhone] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminPin, setNewAdminPin] = useState(() => String(Math.floor(1000 + Math.random() * 9000)));

  const [syncing, setSyncing] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [geminiKey, setGeminiKey] = useState('');
  const [generalGeminiKey, setGeneralGeminiKey] = useState('');
  const [searchGeminiKey, setSearchGeminiKey] = useState('');
  const [generalGeminiModel, setGeneralGeminiModel] = useState('gemini-3.5-flash');
  const [searchGeminiModel, setSearchGeminiModel] = useState('gemini-3.8');
  const [geminiStatus, setGeminiStatus] = useState('');
  const [savingGemini, setSavingGemini] = useState(false);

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

  const loginSupabase = async () => {
    try {
      if (!supabaseEmail.trim() || !supabasePassword) throw new Error('Preencha o e-mail e a senha para iniciar a sessão.');
      const response = await fetch(`${supabaseUrl}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: supabaseEmail, password: supabasePassword }) });
      const data = await response.json();
      if (!response.ok || !data?.session?.access_token) throw new Error(data?.error || 'Não foi possível iniciar a sessão Supabase.');
      localStorage.setItem('vizzion_supabase_access_token', data.session.access_token);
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
            Conecte o painel ao backend Supabase para sincronizar o estado compartilhado da equipe, catálogo e auditoria de ações sem bloqueios de CORS.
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

        {/* WhatsApp Bot Configuration */}
        <div className="rounded-2xl bg-[#121922] border border-[#1f2b3a] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Smartphone className="w-4 h-4 text-emerald-400" />
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                Configurações do WhatsApp Bot & Admin Remoto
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

          <div className="space-y-3 pt-2">
            <p className="text-xs text-slate-400">
              Cada número autorizado se conecta enviando no WhatsApp da Vizzion: <span className="font-mono text-emerald-400">Vizzion connect as admin</span> seguido do e-mail e do PIN ativo, em linhas separadas da mesma mensagem. Conectado, o número passa a falar diretamente com o Vizzion Brain: tudo digitado ali é executado como se fosse digitado no chat "Chat IA · Operação".
            </p>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
              <div>
                <label className="text-xs text-slate-400 block mb-1">Novo número autorizado (com DDI)</label>
                <input
                  type="text"
                  value={newAdminPhone}
                  onChange={(e) => setNewAdminPhone(e.target.value)}
                  placeholder="Deixe vazio até preencher. Ex: 5511999999999"
                  className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder:text-slate-600"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">E-mail de login (credencial)</label>
                <input
                  type="email"
                  value={newAdminEmail}
                  onChange={(e) => setNewAdminEmail(e.target.value)}
                  placeholder="E-mail salvo para validação"
                  className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder:text-slate-600"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">PIN de conexão (4 dígitos)</label>
                <input
                  type="text"
                  maxLength={4}
                  value={newAdminPin}
                  onChange={(e) => setNewAdminPin(e.target.value.replace(/\D/g, ''))}
                  className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white tracking-widest font-mono"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => {
                    const digits = newAdminPhone.replace(/\D/g, '');
                    if (digits.length < 10 || newAdminPin.length !== 4) return setStatusMsg('Informe um número válido com DDI e um PIN de 4 dígitos.');
                    if (adminConnections.some((item) => item.phone === digits)) return setStatusMsg('Este número já está cadastrado.');
                    onSetAdminConnections?.([...adminConnections, { id: `admin-${Date.now()}`, phone: digits, email: newAdminEmail.trim(), pin: newAdminPin, connected: false, pending: false }]);
                    setNewAdminPhone('');
                    setNewAdminEmail('');
                    setNewAdminPin(String(Math.floor(1000 + Math.random() * 9000)));
                    setStatusMsg('Número autorizado cadastrado. Ele precisa enviar a frase de conexão com este PIN pelo WhatsApp.');
                    setTimeout(() => setStatusMsg(''), 6000);
                  }}
                  className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                >
                  Adicionar número
                </button>
              </div>
            </div>

            <div className="divide-y divide-[#1f2b3a] rounded-xl border border-[#1f2b3a] overflow-hidden">
              {adminConnections.length === 0 ? (
                <div className="p-4 text-xs text-slate-500 text-center">Nenhum número autorizado. O campo acima fica vazio até você cadastrar.</div>
              ) : adminConnections.map((connection) => (
                <div key={connection.id} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-semibold text-white font-mono">+{connection.phone}</span>
                    <span className="text-slate-400 ml-2">E-mail: {connection.email || '—'} · PIN: <span className="font-mono text-emerald-400">{connection.pin}</span></span>
                    <span className={`ml-2 px-2 py-0.5 rounded text-[10px] font-bold ${connection.connected ? 'bg-emerald-500/15 text-emerald-400' : 'bg-slate-800 text-slate-400'}`}>
                      {connection.connected ? 'Conectado ao Brain' : 'Aguardando conexão'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSetAdminConnections?.(adminConnections.map((item) => item.id === connection.id ? { ...item, pin: String(Math.floor(1000 + Math.random() * 9000)), connected: false } : item))}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                      title="Gera um novo PIN e desconecta o número"
                    >
                      Novo PIN
                    </button>
                    <button
                      type="button"
                      onClick={() => { onSetAdminConnections?.(adminConnections.filter((item) => item.id !== connection.id)); setStatusMsg('Número removido da lista autorizada.'); setTimeout(() => setStatusMsg(''), 4000); }}
                      className="px-2.5 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/25 text-rose-300 cursor-pointer"
                    >
                      Remover
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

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
