import React, { useState, useRef, useEffect } from 'react';
import { 
  Bot, 
  Send, 
  Paperclip, 
  Sparkles, 
  Smartphone, 
  CheckCircle2, 
  AlertCircle, 
  FileSpreadsheet, 
  Image, 
  Video, 
  X,
  Play,
  RotateCcw,
  ShieldCheck,
  Lock,
  ArrowRight
} from 'lucide-react';
import { ChatMessage, Task, Product } from '../types';

interface ChatIAViewProps {
  messages: ChatMessage[];
  onSendMessage: (text: string, media?: any) => Promise<void>;
  onExecuteToolAction: (toolExecution: any) => void;
  botActive: boolean;
  onToggleBot: () => void;
  adminConnections?: any[];
}

export const ChatIAView: React.FC<ChatIAViewProps> = ({
  messages,
  onSendMessage,
  onExecuteToolAction,
  botActive,
  onToggleBot,
  adminConnections = []
}) => {
  const [activeTab, setActiveTab] = useState<'chat' | 'espelhamento'>('chat');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [selectedFile, setSelectedFile] = useState<{ name: string; type: string; url: string; file: File } | null>(null);

  // Espelhamento WhatsApp Admin: números e PINs reais vindos das Configurações.
  const [selectedAdminId, setSelectedAdminId] = useState('');
  const [adminPin, setAdminPin] = useState('');
  const [authError, setAuthError] = useState('');
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState(false);
  const [mirrorInput, setMirrorInput] = useState('');
  const selectedAdmin = adminConnections.find((item) => item.id === selectedAdminId) || null;

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, loading]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!input.trim() && !selectedFile) || loading) return;

    const currentText = input;
    const currentMedia = selectedFile ? [selectedFile] : undefined;
    setInput('');
    setSelectedFile(null);
    setLoading(true);

    try {
      await onSendMessage(currentText, currentMedia);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    let mediaType: 'image' | 'video' | 'sheet' | 'file' = 'file';
    if (file.type.startsWith('image/')) mediaType = 'image';
    else if (file.type.startsWith('video/')) mediaType = 'video';
    else if (file.name.endsWith('.csv') || file.name.endsWith('.xlsx')) mediaType = 'sheet';

    const fakeUrl = URL.createObjectURL(file);
    setSelectedFile({
      name: file.name,
      type: mediaType,
      url: fakeUrl,
      file
    });
  };

  const handleAdminAuth = (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (!selectedAdmin) return setAuthError('Selecione um número admin cadastrado nas Configurações.');
    if (adminPin === String(selectedAdmin.pin)) {
      setIsAdminAuthenticated(true);
    } else {
      setAuthError('PIN incorreto para o número selecionado.');
    }
  };

  const handleSendAdminWhatsApp = async (commandText: string) => {
    if (!commandText.trim()) return;
    setMirrorInput('');
    setLoading(true);

    // Send formatted as admin whatsapp message
    try {
      await onSendMessage(`[WhatsApp Admin ${selectedAdmin?.phone || ''}]: ${commandText}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col h-[calc(100vh-140px)] rounded-2xl bg-[#121922] border border-[#1f2b3a] overflow-hidden shadow-2xl">
      {/* Top Header with Tabs */}
      <div className="px-6 py-4 border-b border-[#1f2b3a] bg-[#0e141b]/80 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-[#1768ff] to-[#13e1d3] flex items-center justify-center text-white shadow-lg shadow-[#13e1d3]/10">
            <Bot className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-white">Vizzion IA · Agente Operacional</h2>
              <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-[#13e1d3]/15 text-[#13e1d3] border border-[#13e1d3]/30">
                Gemini 3.8 Flash + Google Search
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Comande tarefas, posts, ofertas e robô de atendimento por linguagem natural.
            </p>
          </div>
        </div>

        {/* Mode Selector */}
        <div className="flex items-center gap-2 bg-[#0a0f16] p-1 rounded-xl border border-[#1f2b3a]">
          <button
            onClick={() => setActiveTab('chat')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
              activeTab === 'chat'
                ? 'bg-[#17212e] text-white shadow-sm border border-slate-700/60'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Chat IA Integrado
          </button>
          <button
            onClick={() => setActiveTab('espelhamento')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'espelhamento'
                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            Espelhamento WhatsApp Admin
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
          </button>
        </div>
      </div>

      {/* Tab 1: Normal Chat */}
      {activeTab === 'chat' && (
        <>
          {/* Messages Area */}
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            {messages.map((msg) => {
              const isAssistant = msg.role === 'assistant';
              const isAdminWA = msg.text.startsWith('[WhatsApp Admin');

              return (
                <div
                  key={msg.id}
                  className={`flex items-start gap-3 ${isAssistant ? '' : 'flex-row-reverse'}`}
                >
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 text-white text-xs font-bold ${
                      isAssistant
                        ? 'bg-gradient-to-tr from-[#1768ff] to-[#13e1d3]'
                        : isAdminWA
                        ? 'bg-emerald-600'
                        : 'bg-slate-700'
                    }`}
                  >
                    {isAssistant ? <Bot className="w-4 h-4" /> : isAdminWA ? <Smartphone className="w-4 h-4" /> : 'Você'}
                  </div>

                  <div className={`max-w-[75%] space-y-2`}>
                    <div className="flex items-center gap-2 text-[11px] text-slate-400 px-1">
                      <span>{msg.senderName}</span>
                      <span>•</span>
                      <span>{msg.timestamp}</span>
                    </div>

                    <div
                      className={`p-4 rounded-2xl text-sm leading-relaxed ${
                        isAssistant
                          ? 'bg-[#182330] border border-[#24354a] text-slate-100'
                          : isAdminWA
                          ? 'bg-emerald-950/40 border border-emerald-600/40 text-emerald-100'
                          : 'bg-[#1768ff] text-white'
                      }`}
                    >
                      <p className="whitespace-pre-wrap">{msg.text}</p>

                      {/* Attached Media Preview */}
                      {msg.media && msg.media.length > 0 && (
                        <div className="mt-3 pt-2 border-t border-slate-700/50 flex flex-wrap gap-2">
                          {msg.media.map((med, i) => (
                            <div
                              key={i}
                              className="px-2.5 py-1.5 rounded-lg bg-black/40 border border-white/10 text-xs flex items-center gap-2 text-slate-300"
                            >
                              {med.type === 'image' && <Image className="w-3.5 h-3.5 text-cyan-400" />}
                              {med.type === 'video' && <Video className="w-3.5 h-3.5 text-rose-400" />}
                              {med.type === 'sheet' && <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />}
                              <span className="truncate max-w-[150px]">{med.name}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Executed Tool Action Card */}
                    {msg.toolExecution && (
                      <div className="p-3 rounded-xl bg-[#0c1520] border border-[#1e344d] flex items-center justify-between text-xs gap-3">
                        <div className="flex items-center gap-2 text-emerald-400 font-medium">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>{msg.toolExecution.summary}</span>
                        </div>
                        <button
                          onClick={() => onExecuteToolAction(msg.toolExecution)}
                          className="px-2.5 py-1 rounded bg-[#17212e] hover:bg-[#1f3044] text-slate-300 hover:text-white transition-colors cursor-pointer shrink-0 font-medium"
                        >
                          Ver no Sistema →
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {loading && (
              <div className="flex items-center gap-3 text-slate-400 text-xs py-2">
                <div className="w-6 h-6 rounded-lg bg-[#182330] flex items-center justify-center animate-pulse">
                  <Sparkles className="w-3.5 h-3.5 text-[#13e1d3]" />
                </div>
                <span>Agente Vizzion processando sua ordem...</span>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Chat Quick Action Chips */}
          <div className="px-6 py-2 bg-[#0e141b]/60 border-t border-[#1f2b3a] flex items-center gap-2 overflow-x-auto text-xs text-slate-400">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider shrink-0">Sugestões:</span>
            <button
              onClick={() => setInput('Crie uma task urgente para disparar a Cadeira Gamer nos grupos hoje')}
              className="px-3 py-1 rounded-full bg-[#17212e] hover:bg-[#203042] text-slate-300 shrink-0 transition-colors cursor-pointer border border-[#26374d]"
            >
              + Criar task no Kanban
            </button>
            <button
              onClick={() => setInput('Ligue o atendimento automático do WhatsApp')}
              className="px-3 py-1 rounded-full bg-[#17212e] hover:bg-[#203042] text-slate-300 shrink-0 transition-colors cursor-pointer border border-[#26374d]"
            >
              ⚡ Ligar Bot WhatsApp
            </button>
            <button
              onClick={() => setInput('Gere um post com gancho de vídeo para o Fone Bluetooth na Shopee')}
              className="px-3 py-1 rounded-full bg-[#17212e] hover:bg-[#203042] text-slate-300 shrink-0 transition-colors cursor-pointer border border-[#26374d]"
            >
              📝 Gerar Post Social
            </button>
            <button
              onClick={() => setInput('Disparar ofertas com 40% OFF nos grupos')}
              className="px-3 py-1 rounded-full bg-[#17212e] hover:bg-[#203042] text-slate-300 shrink-0 transition-colors cursor-pointer border border-[#26374d]"
            >
              📢 Disparar Ofertas
            </button>
          </div>

          {/* Input Box */}
          <div className="p-4 bg-[#0e141b] border-t border-[#1f2b3a]">
            {selectedFile && (
              <div className="mb-2 px-3 py-1.5 rounded-lg bg-[#182330] border border-[#24354a] inline-flex items-center gap-2 text-xs text-slate-200">
                <Paperclip className="w-3.5 h-3.5 text-[#13e1d3]" />
                <span className="truncate max-w-[200px]">{selectedFile.name}</span>
                <button onClick={() => setSelectedFile(null)} className="text-slate-400 hover:text-white cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <form onSubmit={handleSubmit} className="flex items-center gap-3">
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileUpload}
                accept="image/*,video/*,.csv,.xlsx,.txt"
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="p-2.5 rounded-xl bg-[#17212e] hover:bg-[#203042] text-slate-300 hover:text-white border border-[#26374d] transition-colors cursor-pointer"
                title="Anexar foto do produto, vídeo ou planilha CSV/XLSX"
              >
                <Paperclip className="w-4 h-4" />
              </button>

              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ex: Crie uma task para o post do Mercado Livre ou ligue o bot..."
                className="flex-1 bg-[#17212e] border border-[#26374d] rounded-xl px-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#13e1d3]"
              />

              <button
                type="submit"
                disabled={loading || (!input.trim() && !selectedFile)}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#1768ff] to-[#13e1d3] text-white text-sm font-semibold flex items-center gap-2 disabled:opacity-50 hover:opacity-95 transition-all cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>Enviar</span>
              </button>
            </form>
          </div>
        </>
      )}

      {/* Tab 2: Espelhamento WhatsApp Admin */}
      {activeTab === 'espelhamento' && (
        <div className="flex-1 overflow-y-auto p-6 flex flex-col items-center justify-center max-w-2xl mx-auto w-full text-center">
          {!isAdminAuthenticated ? (
            <div className="rounded-2xl bg-[#17212e] border border-[#25364b] p-8 max-w-md w-full text-left space-y-4 shadow-xl">
              <div className="w-12 h-12 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center mb-2">
                <Lock className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-white">Autenticação do WhatsApp Admin</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Selecione um número admin cadastrado nas <b>Configurações</b> e digite o PIN ativo dele. A sessão espelha os comandos no Vizzion Brain com o número real.
              </p>

              <form onSubmit={handleAdminAuth} className="space-y-4 pt-2">
                <div>
                  <label className="text-xs font-semibold text-slate-300 block mb-1">
                    Número Administrador (Configurações)
                  </label>
                  <select
                    value={selectedAdminId}
                    onChange={(e) => { setSelectedAdminId(e.target.value); setAdminPin(''); setAuthError(''); }}
                    className="w-full bg-[#0d141e] border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
                  >
                    <option value="">Selecione um número...</option>
                    {adminConnections.map((connection) => (
                      <option key={connection.id} value={connection.id}>
                        +{connection.phone}{connection.connected ? ' · conectado' : ''}
                      </option>
                    ))}
                  </select>
                  {adminConnections.length === 0 && (
                    <span className="text-[11px] text-amber-400 mt-1 block">
                      Nenhum número cadastrado. Cadastre em Configurações › WhatsApp Admin Remoto.
                    </span>
                  )}
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-300 block mb-1">
                    PIN do Administrador (4 dígitos)
                  </label>
                  <input
                    type="password"
                    maxLength={4}
                    value={adminPin}
                    onChange={(e) => setAdminPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="PIN ativo do número"
                    className="w-full bg-[#0d141e] border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-center text-white tracking-widest font-mono focus:border-emerald-400 focus:outline-none"
                  />
                  {authError && <span className="text-[11px] text-rose-400 mt-1 block">{authError}</span>}
                </div>

                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm transition-all cursor-pointer"
                >
                  Autenticar e Conectar Espelhamento
                </button>
              </form>
            </div>
          ) : (
            <div className="w-full space-y-6 text-left">
              {/* Connected Banner */}
              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-white">Espelhamento Ativo em Tempo Real</h4>
                    <p className="text-xs text-emerald-400/90">
                      Conectado com +{selectedAdmin?.phone || ''} · PIN validado nas Configurações
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => { setIsAdminAuthenticated(false); setAdminPin(''); }}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer"
                >
                  Encerrar Sessão
                </button>
              </div>

              {/* Remote command buttons */}
              <div className="rounded-xl bg-[#17212e] border border-[#25364b] p-5 space-y-3">
                <h5 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Comandos Rápidos do Administrador via WhatsApp
                </h5>
                <p className="text-xs text-slate-400">
                  Simule o envio de mensagens do WhatsApp do administrador diretamente para o agente de IA:
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
                  <button
                    onClick={() => handleSendAdminWhatsApp('/status')}
                    className="p-3 rounded-lg bg-[#0e1622] hover:bg-[#142030] border border-slate-700 text-left cursor-pointer transition-colors"
                  >
                    <span className="text-xs font-mono font-bold text-emerald-400">/status</span>
                    <p className="text-[11px] text-slate-400 mt-0.5">Consulta métricas de vendas e tarefas de hoje</p>
                  </button>

                  <button
                    onClick={() => handleSendAdminWhatsApp('/tarefas')}
                    className="p-3 rounded-lg bg-[#0e1622] hover:bg-[#142030] border border-slate-700 text-left cursor-pointer transition-colors"
                  >
                    <span className="text-xs font-mono font-bold text-emerald-400">/tarefas</span>
                    <p className="text-[11px] text-slate-400 mt-0.5">Lista pendências na esteira Kanban</p>
                  </button>

                  <button
                    onClick={() => handleSendAdminWhatsApp('/pausa')}
                    className="p-3 rounded-lg bg-[#0e1622] hover:bg-[#142030] border border-slate-700 text-left cursor-pointer transition-colors"
                  >
                    <span className="text-xs font-mono font-bold text-amber-400">/pausa</span>
                    <p className="text-[11px] text-slate-400 mt-0.5">Pausa o bot de WhatsApp em emergências</p>
                  </button>

                  <button
                    onClick={() => handleSendAdminWhatsApp('Poste a Cadeira Gamer com desconto no Instagram agora')}
                    className="p-3 rounded-lg bg-[#0e1622] hover:bg-[#142030] border border-slate-700 text-left cursor-pointer transition-colors"
                  >
                    <span className="text-xs font-bold text-white">Disparo de Postagem</span>
                    <p className="text-[11px] text-slate-400 mt-0.5">Comando de voz/texto para publicar oferta</p>
                  </button>
                </div>

                {/* Custom simulated WhatsApp message */}
                <div className="pt-3">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={mirrorInput}
                      onChange={(e) => setMirrorInput(e.target.value)}
                      placeholder="Escreva como se estivesse no seu WhatsApp..."
                      className="flex-1 bg-[#0d141e] border border-slate-700 rounded-xl px-4 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                    />
                    <button
                      onClick={() => handleSendAdminWhatsApp(mirrorInput)}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>Mandar</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
