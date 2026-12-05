import React, { useState, useRef, useEffect, useMemo } from 'react';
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

export interface ChatIAAttachment {
  name: string;
  type: 'image' | 'video' | 'sheet' | 'file';
  url: string;
  file: File;
}

interface ChatIAViewProps {
  messages: ChatMessage[];
  onSendMessage: (text: string, media?: any, threadId?: string) => Promise<void>;
  onExecuteToolAction: (toolExecution: any) => void;
  botActive: boolean;
  onToggleBot: () => void;
  adminConnections?: any[];
  queuedAttachments?: { id: string; files: ChatIAAttachment[] } | null;
  onQueuedAttachmentsConsumed?: (id: string) => void;
}

export const ChatIAView: React.FC<ChatIAViewProps> = ({
  messages,
  onSendMessage,
  onExecuteToolAction,
  botActive,
  onToggleBot,
  adminConnections = [],
  queuedAttachments,
  onQueuedAttachmentsConsumed,
}) => {
  const [activeTab, setActiveTab] = useState<'chat' | 'espelhamento'>('chat');
  const [activeThreadId, setActiveThreadId] = useState('internal');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<ChatIAAttachment[]>([]);

  // Espelhamento Admin: conexão via comando no WhatsApp; painel só exibe status.
  const [mirrorInput, setMirrorInput] = useState('');

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const processedQueuedAttachmentRef = useRef('');
  const adminThreads = useMemo(() => {
    const threads = new Map<string, string>();
    for (const message of messages) {
      const threadId = message.threadId;
      if (!threadId?.startsWith('whatsapp-admin:') || threads.has(threadId)) continue;
      const phone = threadId.slice('whatsapp-admin:'.length);
      const connection = adminConnections.find((item) => String(item.phone || '').replace(/\D/g, '') === phone);
      const label = connection?.label
        ? `${connection.label} · +${phone}`
        : message.senderName || `WhatsApp +${phone}`;
      threads.set(threadId, label);
    }
    return Array.from(threads, ([id, label]) => ({ id, label }));
  }, [messages, adminConnections]);
  const visibleMessages = useMemo(() => messages.filter((message) =>
    (message.threadId || 'internal') === activeThreadId), [messages, activeThreadId]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [visibleMessages, loading]);

  useEffect(() => {
    if (!queuedAttachments || processedQueuedAttachmentRef.current === queuedAttachments.id) return;
    processedQueuedAttachmentRef.current = queuedAttachments.id;
    const availableSlots = Math.max(0, 5 - selectedFiles.length);
    setSelectedFiles((previous) => [...previous, ...queuedAttachments.files.slice(0, availableSlots)].slice(0, 5));
    if (queuedAttachments.files.length > availableSlots) {
      alert('O chat aceita até 5 anexos por mensagem. Alguns arquivos não foram adicionados.');
    }
    setActiveTab('chat');
    onQueuedAttachmentsConsumed?.(queuedAttachments.id);
  }, [queuedAttachments, selectedFiles.length, onQueuedAttachmentsConsumed]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!input.trim() && !selectedFiles.length) || loading) return;

    const currentText = input;
    const currentMedia = selectedFiles.length ? selectedFiles : undefined;
    setInput('');
    setSelectedFiles([]);
    setLoading(true);

    try {
      await onSendMessage(currentText, currentMedia, activeThreadId);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    const accepted = files.flatMap((file) => {
      const extension = file.name.split('.').pop()?.toLowerCase();
      let mediaType: 'image' | 'video' | 'sheet' | 'file' | '' = '';
      if (['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) mediaType = 'image';
      else if (file.type === 'video/mp4') mediaType = 'video';
      else if (['csv', 'tsv', 'xlsx'].includes(extension || '')) mediaType = 'sheet';
      else if (['pdf', 'txt'].includes(extension || '') || ['application/pdf', 'text/plain'].includes(file.type)) mediaType = 'file';
      if (!mediaType) return [];
      if (!file.size || file.size > 50 * 1024 * 1024) return [];
      return [{ name: file.name, type: mediaType, url: URL.createObjectURL(file), file }];
    });
    if (accepted.length !== files.length) {
      alert('Alguns arquivos foram ignorados. Aceitos: JPG, PNG, WebP, MP4, CSV, TSV, XLSX, PDF e TXT até 50 MB cada.');
    }
    const availableSlots = Math.max(0, 5 - selectedFiles.length);
    setSelectedFiles((previous) => [...previous, ...accepted.slice(0, availableSlots)].slice(0, 5));
    if (accepted.length > availableSlots) alert('O chat aceita até 5 anexos por mensagem. Alguns arquivos não foram adicionados.');
    e.target.value = '';
  };

  const handleSendAdminWhatsApp = async (commandText: string) => {
    if (!commandText.trim()) return;
    setMirrorInput('');
    setLoading(true);
    try { await onSendMessage(`[WhatsApp Admin]: ${commandText}`); } finally { setLoading(false); }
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
          <div className="px-6 py-2 bg-[#0c1219] border-b border-[#1f2b3a] flex items-center gap-2 overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveThreadId('internal')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap border cursor-pointer ${
                activeThreadId === 'internal'
                  ? 'bg-[#1768ff] border-[#1768ff] text-white'
                  : 'bg-[#17212e] border-slate-700 text-slate-400'
              }`}
            >
              Chat interno
            </button>
            {adminThreads.map((thread) => (
              <button
                key={thread.id}
                type="button"
                onClick={() => setActiveThreadId(thread.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap border cursor-pointer ${
                  activeThreadId === thread.id
                    ? 'bg-emerald-600 border-emerald-500 text-white'
                    : 'bg-[#17212e] border-slate-700 text-slate-400'
                }`}
              >
                {thread.label}
              </button>
            ))}
          </div>
          {/* Messages Area */}
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            {visibleMessages.map((msg) => {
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
                      {msg.attachmentStatus && (
                        <div className={`mt-2 flex items-center gap-1.5 text-xs ${
                          msg.attachmentStatus === 'error'
                            ? 'text-rose-300'
                            : msg.attachmentStatus === 'ready'
                            ? 'text-emerald-300'
                            : 'text-amber-300'
                        }`}>
                          {msg.attachmentStatus === 'error'
                            ? <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            : msg.attachmentStatus === 'ready'
                            ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            : <Sparkles className="w-3.5 h-3.5 shrink-0 animate-pulse" />}
                          <span>{msg.attachmentStatusMessage || (
                            msg.attachmentStatus === 'loading'
                              ? 'Carregando anexo...'
                              : msg.attachmentStatus === 'ready'
                              ? 'Anexo pronto.'
                              : 'Falha ao carregar o anexo.'
                          )}</span>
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
              onClick={() => setInput('Ligue o atendimento automático multicanal')}
              className="px-3 py-1 rounded-full bg-[#17212e] hover:bg-[#203042] text-slate-300 shrink-0 transition-colors cursor-pointer border border-[#26374d]"
            >
              ⚡ Ligar atendimento automático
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
            {selectedFiles.length > 0 && (
              <div className="mb-2">
                <div className="flex flex-wrap gap-2">
                  {selectedFiles.map((file, index) => <div key={`${file.name}-${index}`} className="px-3 py-1.5 rounded-lg bg-[#182330] border border-[#24354a] inline-flex items-center gap-2 text-xs text-slate-200">
                    <Paperclip className="w-3.5 h-3.5 text-[#13e1d3]" />
                    <span className="truncate max-w-[200px]">{file.name}</span>
                    <button type="button" onClick={() => setSelectedFiles((previous) => previous.filter((_, fileIndex) => fileIndex !== index))} className="text-slate-400 hover:text-white cursor-pointer">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>)}
                </div>
                <p className="mt-1 px-1 text-[11px] text-slate-400">Anexo selecionado. Escreva o que deseja fazer e clique em Enviar para a IA processá-lo.</p>
              </div>
            )}

            <form onSubmit={handleSubmit} className="flex items-center gap-3">
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileUpload}
                accept="image/jpeg,image/png,image/webp,video/mp4,.csv,.tsv,.xlsx,.pdf,.txt"
                multiple
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="p-2.5 rounded-xl bg-[#17212e] hover:bg-[#203042] text-slate-300 hover:text-white border border-[#26374d] transition-colors cursor-pointer"
                title="Anexar fotos, vídeos MP4, planilhas, PDFs ou TXT"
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
                disabled={loading || (!input.trim() && !selectedFiles.length)}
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
        <div className="flex-1 overflow-y-auto p-6 max-w-2xl mx-auto w-full">
          <div className="rounded-2xl bg-[#17212e] border border-[#25364b] p-6 space-y-4 text-left">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-white">Espelhamento Admin (WhatsApp)</h4>
                <p className="text-xs text-slate-400">Não é preciso ativar no painel. Conecte direto no WhatsApp.</p>
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[#0d141e] border border-slate-700 text-xs text-slate-300 space-y-1">
              <p className="font-semibold text-white">Como conectar</p>
              <p>1. Abra o WhatsApp Web logado na conta da Vizzion e deixe o painel aberto.</p>
              <p>2. Na conversa do número admin, envie em linhas separadas:</p>
              <pre className="mt-1 p-2 rounded bg-black/30 text-emerald-300 whitespace-pre-wrap">Vizzion connect as admin
55DDDNÚMERO
PIN</pre>
              <p>3. Se o número/PIN estiverem cadastrados e ativos nas Configurações, a IA responde com a conexão confirmada.</p>
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-300 mb-2">Números cadastrados (Configurações)</p>
              {adminConnections.length === 0 ? (
                <p className="text-xs text-amber-400">Nenhum número cadastrado. Cadastre em Configurações › WhatsApp Admin Remoto.</p>
              ) : (
                <div className="space-y-2">
                  {adminConnections.map((c) => (
                    <div key={c.id} className="px-3 py-2 rounded-xl bg-[#0d141e] border border-slate-700 text-xs flex items-center justify-between">
                      <span className="text-white">+{c.phone}{c.label ? ` · ${c.label}` : ''}</span>
                      <span className={c.connected ? 'text-emerald-400' : c.active ? 'text-slate-400' : 'text-rose-400'}>{c.connected ? 'conectado' : c.active ? 'ativo/cadastrado' : 'inativo'}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
