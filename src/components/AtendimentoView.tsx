import React, { useState } from 'react';
import { MessageSquare, Paperclip, Plus, Power, RotateCcw, Send, Trash2 } from 'lucide-react';
import { Project, ProjectContact } from '../types';

export type ChatNetwork = 'whatsapp' | 'telegram' | 'instagram' | 'facebook' | 'tiktok';
type DispatchNetwork = 'whatsapp' | 'telegram';

interface SimulatorMessage {
  id: string;
  sender: 'client' | 'admin' | 'bot';
  text: string;
  time: string;
  chat: string;
  network: ChatNetwork;
  messageId?: string;
  hasMedia?: boolean;
  tabId?: number;
  frameId?: number;
}

export interface Conversation {
  key: string;
  chat: string;
  network: ChatNetwork;
  title: string;
  lastText: string;
  lastTime: string;
  unread: number;
  messages: SimulatorMessage[];
  tabId?: number;
  frameId?: number;
  status?: string;
}

export type { SimulatorMessage };

export interface AtendimentoViewProps {
  projects: Project[];
  selectedProjectId: string;
  onUpdateProject: (project: Project) => void;
  botActive: boolean;
  onToggleBot: () => void;
  whatsappMonitorStatus: string;
  dedicatedMode?: boolean;
  activeNetwork?: ChatNetwork | null;
  networkStatus?: string;
  attendanceLockOwned?: boolean;
  onSelectNetwork?: (network: ChatNetwork) => void;
  onOpenDedicatedWindow?: () => void;
  onDispatchMessage?: (text: string, network: DispatchNetwork, recipient: string) => Promise<void>;
  conversations?: Conversation[];
  onConversationsChange?: React.Dispatch<React.SetStateAction<Conversation[]>>;
  onResetConversation?: (key: string) => void;
  onUseWhatsAppAttachment?: (message: SimulatorMessage) => Promise<void>;
  onSendMessage?: (
    text: string,
    network: ChatNetwork,
    chat: string,
    target?: { tabId?: number; frameId?: number },
  ) => Promise<void>;
}

export const AtendimentoView: React.FC<AtendimentoViewProps> = ({
  projects,
  selectedProjectId,
  onUpdateProject,
  botActive,
  onToggleBot,
  whatsappMonitorStatus,
  dedicatedMode = false,
  activeNetwork,
  networkStatus,
  attendanceLockOwned = true,
  onSelectNetwork,
  onOpenDedicatedWindow,
  onDispatchMessage,
  conversations: controlledConversations,
  onConversationsChange,
  onResetConversation,
  onUseWhatsAppAttachment,
  onSendMessage,
}) => {
  const [localNetwork, setLocalNetwork] = useState<ChatNetwork>('whatsapp');
  const [localConversations, setLocalConversations] = useState<Conversation[]>([]);
  const conversations = controlledConversations ?? localConversations;
  const setConversations = onConversationsChange ?? setLocalConversations;
  const [selectedKey, setSelectedKey] = useState('');
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [loadingAttachmentId, setLoadingAttachmentId] = useState('');
  const [attachmentError, setAttachmentError] = useState<{ id: string; text: string } | null>(null);
  const [dispatchNetwork, setDispatchNetwork] = useState<DispatchNetwork>('whatsapp');
  const [dispatchRecipient, setDispatchRecipient] = useState('');
  const [dispatchText, setDispatchText] = useState('');
  const [dispatchStatus, setDispatchStatus] = useState('');
  const [dispatching, setDispatching] = useState(false);
  const [contactNetwork, setContactNetwork] = useState<DispatchNetwork>('whatsapp');
  const [contactLabel, setContactLabel] = useState('');
  const [contactValue, setContactValue] = useState('');

  const selectedProject = projects.find((project) => project.id === selectedProjectId);
  const contacts = selectedProjectId === 'proj-vizzion'
    ? projects.flatMap((project) => project.contacts || [])
    : (selectedProject?.contacts || []);
  const dispatchContacts = contacts.filter(
    (contact) => contact.network === 'whatsapp' || contact.network === 'telegram',
  );
  const selectedNetwork = dedicatedMode ? activeNetwork : activeNetwork || localNetwork;
  const visibleConversations = dedicatedMode && selectedNetwork
    ? conversations.filter((conversation) => conversation.network === selectedNetwork)
    : [];
  const activeConversation = visibleConversations.find((conversation) => conversation.key === selectedKey)
    || visibleConversations[0]
    || null;
  const activeMessages = activeConversation?.messages || [];
  const displayedNetworkStatus = networkStatus || 'Aguardando status da caixa de entrada.';

  const addContact = () => {
    if (selectedProjectId === 'proj-vizzion' || !selectedProject || !contactLabel.trim() || !contactValue.trim()) return;
    onUpdateProject({
      ...selectedProject,
      contacts: [...(selectedProject.contacts || []), {
        id: `contact-${Date.now()}`,
        network: contactNetwork,
        label: contactLabel.trim(),
        value: contactValue.trim(),
      }],
    });
    setContactLabel('');
    setContactValue('');
  };

  const removeContact = (contactId: string) => {
    if (!selectedProject || selectedProjectId === 'proj-vizzion') return;
    onUpdateProject({
      ...selectedProject,
      contacts: (selectedProject.contacts || []).filter((contact) => contact.id !== contactId),
    });
  };

  const handleDispatch = async (event: React.FormEvent) => {
    event.preventDefault();
    const recipient = dispatchRecipient.trim();
    const text = dispatchText.trim();
    if (!recipient || !text || !onDispatchMessage || dispatching) return;

    setDispatching(true);
    setDispatchStatus(`Enviando para ${recipient} pelo ${dispatchNetwork}...`);
    try {
      await onDispatchMessage(text, dispatchNetwork, recipient);
      setDispatchStatus(`Mensagem enviada para ${recipient} pelo ${dispatchNetwork}.`);
      setDispatchText('');
    } catch (error) {
      setDispatchStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setDispatching(false);
    }
  };

  const handleSend = async (event: React.FormEvent) => {
    event.preventDefault();
    const text = input.trim();
    if (!text || !activeConversation || isTyping) return;
    if (!onSendMessage) {
      setConversations((previous) => previous.map((conversation) => conversation.key === activeConversation.key
        ? { ...conversation, status: 'Envio manual indisponível nesta janela.' }
        : conversation));
      return;
    }

    setInput('');
    setIsTyping(true);
    const time = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const outgoing: SimulatorMessage = {
      id: `outgoing-${Date.now()}`,
      chat: activeConversation.chat,
      network: activeConversation.network,
      sender: 'admin',
      text,
      time,
    };
    setConversations((previous) => previous.map((conversation) => conversation.key === activeConversation.key
      ? { ...conversation, status: 'Enviando resposta manual...', lastText: text, lastTime: time, messages: [...conversation.messages, outgoing] }
      : conversation));
    try {
      await onSendMessage(text, activeConversation.network, activeConversation.chat, {
        tabId: activeConversation.tabId,
        frameId: activeConversation.frameId,
      });
      setConversations((previous) => previous.map((conversation) => conversation.key === activeConversation.key
        ? { ...conversation, status: 'Resposta manual enviada.' }
        : conversation));
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      setConversations((previous) => previous.map((conversation) => conversation.key === activeConversation.key
        ? { ...conversation, status: `Falha no envio manual: ${detail}` }
        : conversation));
    } finally {
      setIsTyping(false);
    }
  };

  const handleResetChat = () => {
    if (!activeConversation) return;
    onResetConversation?.(activeConversation.key);
    setConversations((previous) => previous.map((conversation) => conversation.key === activeConversation.key
      ? { ...conversation, unread: 0, messages: [] }
      : conversation));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-2xl bg-[#121922] border border-[#1f2b3a]">
        <div>
          <div className="flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-[#13e1d3]" />
            <h1 className="text-xl font-bold text-white">Central de Atendimento Multicanal</h1>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            {dedicatedMode
              ? 'Abra as caixas de entrada que deseja acompanhar nesta janela. Ao ligar o robô, todas as redes abertas serão monitoradas ao mesmo tempo; trocar a aba aqui só muda a visualização.'
              : 'Atendimento automático em janela própria; o WhatsApp Admin permanece separado.'}
          </p>
        </div>

        <div className="flex items-center gap-3">
          {!dedicatedMode && onOpenDedicatedWindow && (
            <button
              type="button"
              onClick={onOpenDedicatedWindow}
              className="px-3 py-2 rounded-xl bg-[#142333] border border-[#13e1d3]/40 text-[#13e1d3] text-xs font-semibold cursor-pointer"
            >
              Abrir janela de atendimento
            </button>
          )}
          <button
            type="button"
            onClick={onToggleBot}
            disabled={dedicatedMode && !attendanceLockOwned}
            className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
              botActive
                ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-400'
                : 'bg-rose-500/15 border border-rose-500/40 text-rose-400'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            {botActive ? 'Robô: LIGADO' : 'Robô: PAUSADO'}
          </button>
        </div>
      </div>

      {dedicatedMode ? (
        <>
        {!attendanceLockOwned && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
            <span>Atendimento inativo: outra janela é a responsável. A posse será assumida automaticamente quando expirar.</span>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 border-b border-[#1f2b3a] pb-3">
          {([
            ['whatsapp', 'WhatsApp'],
            ['telegram', 'Telegram'],
            ['instagram', 'Instagram'],
            ['facebook', 'Facebook'],
            ['tiktok', 'TikTok'],
          ] as [ChatNetwork, string][]).map(([network, label]) => (
            <button
              key={network}
              type="button"
              onClick={() => {
                setLocalNetwork(network);
                onSelectNetwork?.(network);
              }}
              disabled={!attendanceLockOwned}
              className={`px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                selectedNetwork === network
                  ? 'bg-[#1768ff] border-[#1768ff] text-white'
                  : 'bg-slate-800 border-slate-700 text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
          <span className="ml-auto text-[11px] text-slate-400">
            {selectedNetwork
              ? `Visualizando ${selectedNetwork} · ${networkStatus || 'Aguardando status dos monitores.'}`
              : `Todas as redes abertas são monitoradas · ${networkStatus || 'Aguardando status dos monitores.'}`}
          </span>
        </div>
        </>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <section className="rounded-2xl bg-[#121922] border border-[#1f2b3a] p-5 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-white">Enviar mensagem</h2>
              <p className="text-xs text-slate-400 mt-1">
                Use telefone, nome de contato ou nome de grupo. O envio abre uma aba própria, sem usar a aba do WhatsApp Admin.
              </p>
            </div>
            <form onSubmit={handleDispatch} className="space-y-3">
              <select
                value={dispatchNetwork}
                disabled={dispatching}
                onChange={(event) => setDispatchNetwork(event.target.value as DispatchNetwork)}
                className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-white"
              >
                <option value="whatsapp">WhatsApp</option>
                <option value="telegram">Telegram</option>
              </select>
              <input
                value={dispatchRecipient}
                disabled={dispatching}
                onChange={(event) => setDispatchRecipient(event.target.value)}
                placeholder="Telefone, nome do contato ou grupo"
                required
                className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-white placeholder:text-slate-500"
              />
              <textarea
                value={dispatchText}
                disabled={dispatching}
                onChange={(event) => setDispatchText(event.target.value)}
                placeholder="Mensagem"
                required
                rows={4}
                className="w-full resize-y bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-white placeholder:text-slate-500"
              />
              <button
                type="submit"
                disabled={dispatching || !dispatchRecipient.trim() || !dispatchText.trim()}
                className="px-4 py-2.5 rounded-xl bg-[#1768ff] text-white text-xs font-bold disabled:opacity-50 cursor-pointer inline-flex items-center gap-2"
              >
                <Send className="w-3.5 h-3.5" />
                {dispatching ? 'Enviando...' : 'Enviar mensagem'}
              </button>
              {dispatchStatus && <p role="status" className="text-xs text-slate-300">{dispatchStatus}</p>}
            </form>

            <div className="border-t border-[#1f2b3a] pt-4">
              <h3 className="text-xs font-bold text-white mb-2">Contatos salvos para disparo</h3>
              {dispatchContacts.length === 0 ? (
                <p className="text-xs text-slate-500">Nenhum contato de WhatsApp ou Telegram cadastrado neste projeto.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {dispatchContacts.map((contact) => (
                    <button
                      key={`${contact.id}-${contact.value}`}
                      type="button"
                      disabled={dispatching}
                      onClick={() => {
                        setDispatchNetwork(contact.network as DispatchNetwork);
                        setDispatchRecipient(contact.value);
                      }}
                      className="px-3 py-2 rounded-xl bg-[#18222e] border border-slate-700 text-left hover:border-[#13e1d3]/50 cursor-pointer"
                    >
                      <span className="block text-xs font-semibold text-white">{contact.label}</span>
                      <span className="block text-[10px] text-slate-400">{contact.network}: {contact.value}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>

          <section className="rounded-2xl bg-[#121922] border border-[#1f2b3a] p-5 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-white">Gerenciar contatos de disparo</h2>
              <p className="text-xs text-slate-400 mt-1">
                Projeto ativo: {selectedProject?.name || 'Projeto Vizzion'}.
                {selectedProjectId === 'proj-vizzion' ? ' Selecione um subprojeto para cadastrar contatos.' : ''}
              </p>
            </div>
            {selectedProjectId !== 'proj-vizzion' && selectedProject && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                <select
                  value={contactNetwork}
                  disabled={dispatching}
                  onChange={(event) => setContactNetwork(event.target.value as DispatchNetwork)}
                  className="bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                >
                  <option value="whatsapp">WhatsApp</option>
                  <option value="telegram">Telegram</option>
                </select>
                <input
                  value={contactLabel}
                  disabled={dispatching}
                  onChange={(event) => setContactLabel(event.target.value)}
                  placeholder="Nome do contato ou grupo"
                  className="bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                />
                <input
                  value={contactValue}
                  disabled={dispatching}
                  onChange={(event) => setContactValue(event.target.value)}
                  placeholder="Telefone, nome ou identificador"
                  className="bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={addContact}
                  disabled={dispatching || !contactLabel.trim() || !contactValue.trim()}
                  className="rounded-xl bg-[#1768ff] text-white text-xs font-bold disabled:opacity-50 cursor-pointer inline-flex items-center justify-center gap-2"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Adicionar contato
                </button>
              </div>
            )}
            <div className="divide-y divide-[#1f2b3a] rounded-xl border border-[#1f2b3a] overflow-hidden">
              {contacts.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 text-center">Nenhum contato cadastrado.</div>
              ) : contacts.map((contact: ProjectContact) => (
                <div key={`${contact.id}-${contact.value}`} className="p-3 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <span className="font-semibold text-white">{contact.label}</span>
                    <span className="text-slate-400 ml-2">{contact.network}: {contact.value}</span>
                  </div>
                  {selectedProjectId !== 'proj-vizzion' && (
                    <button
                      type="button"
                      onClick={() => removeContact(contact.id)}
                      title="Remover contato"
                      className="text-rose-300 hover:text-rose-200 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>

          <div className="xl:col-span-2 rounded-xl bg-[#121922] border border-[#1f2b3a] px-4 py-3 text-xs text-slate-400">
            {whatsappMonitorStatus}
          </div>
        </div>
      )}

      {dedicatedMode && (
        <div className="rounded-2xl bg-[#121922] border border-[#1f2b3a] overflow-hidden flex h-[640px]">
          <div className="w-72 shrink-0 border-r border-[#1f2b3a] flex flex-col bg-[#0e141c]">
            <div className="px-4 py-3 border-b border-[#1f2b3a]">
              <h3 className="text-sm font-bold text-white">Conversas</h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {visibleConversations.length} chat(s) · {selectedNetwork}
              </p>
            </div>
            <div className="flex-1 overflow-y-auto">
              {visibleConversations.length === 0 ? (
                <div className="p-4 text-xs text-slate-500 text-center">
                  Nenhuma mensagem detectada nesta rede. O status acima indica se o monitor e a sessão foram iniciados.
                </div>
              ) : visibleConversations.map((conversation) => (
                <button
                  key={conversation.key}
                  type="button"
                  onClick={() => {
                    setSelectedKey(conversation.key);
                    setConversations((previous) => previous.map((item) => item.key === conversation.key
                      ? { ...item, unread: 0 }
                      : item));
                  }}
                  className={`w-full text-left px-4 py-3 border-b border-[#1f2b3a] hover:bg-[#17212e] cursor-pointer ${
                    activeConversation?.key === conversation.key ? 'bg-[#17212e]' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white truncate">{conversation.title}</span>
                    <span className="text-[10px] text-slate-500 shrink-0">{conversation.lastTime}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-1">
                    <span className="text-[11px] text-slate-400 truncate">{conversation.lastText}</span>
                    {conversation.unread > 0 && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400">
                        {conversation.unread}
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 flex flex-col min-w-0">
            <div className="px-5 py-4 bg-[#0e141c] border-b border-[#1f2b3a] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-white truncate">
                  {activeConversation?.title || 'Aguardando uma conversa'}
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                  {activeConversation?.status || 'As mensagens recebidas aparecerão aqui.'}
                </p>
              </div>
              {activeConversation && (
                <button
                  type="button"
                  onClick={handleResetChat}
                  className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer"
                  title="Limpar histórico visual desta conversa"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
            </div>
            <div className="px-5 py-2 bg-[#0c1219] border-b border-[#1f2b3a] text-[11px] text-slate-400">
              {displayedNetworkStatus}{isTyping ? ' · Enviando resposta...' : ''}
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {!activeConversation ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-slate-500 gap-2">
                  <MessageSquare className="w-8 h-8 text-slate-700" />
                  <p className="text-xs max-w-sm">Selecione uma rede e aguarde o monitor identificar uma mensagem.</p>
                </div>
              ) : activeMessages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-slate-500 gap-2">
                  <MessageSquare className="w-8 h-8 text-slate-700" />
                  <p className="text-xs max-w-sm">O histórico visual está limpo. Mensagens novas continuarão sendo monitoradas.</p>
                </div>
              ) : activeMessages.map((message) => (
                <div key={message.id} className={`flex flex-col ${message.sender === 'client' ? 'items-start' : 'items-end'}`}>
                  <div className={`max-w-[75%] rounded-2xl px-4 py-2.5 text-xs leading-relaxed shadow-sm ${
                    message.sender === 'client'
                      ? 'bg-[#005c4b] text-white rounded-tr-none'
                      : message.sender === 'bot'
                        ? 'bg-[#202c33] text-slate-100 rounded-tl-none border border-slate-700/50'
                        : 'bg-emerald-900 border border-emerald-500/40 text-emerald-100 rounded-tr-none'
                  }`}>
                    <span className="text-[10px] text-slate-300/70 font-bold block mb-0.5">
                      {message.sender === 'client' ? message.chat : message.sender === 'bot' ? 'Vizzion IA' : 'Você'} · {message.time}
                    </span>
                    <p className="whitespace-pre-wrap">{message.text}</p>
                  </div>
                  {message.sender === 'client' && message.network === 'whatsapp' && message.hasMedia && message.messageId && onUseWhatsAppAttachment && (
                    <button
                      type="button"
                      disabled={Boolean(loadingAttachmentId)}
                      onClick={async () => {
                        setLoadingAttachmentId(message.id);
                        setAttachmentError(null);
                        try {
                          await onUseWhatsAppAttachment(message);
                        } catch (error) {
                          setAttachmentError({
                            id: message.id,
                            text: error instanceof Error ? error.message : 'Não foi possível carregar o anexo.',
                          });
                        } finally {
                          setLoadingAttachmentId('');
                        }
                      }}
                      className="mt-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-cyan-300 disabled:opacity-50 cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Paperclip className="w-3 h-3" />
                      {loadingAttachmentId === message.id ? 'Carregando anexo...' : 'Anexar no Chat IA'}
                    </button>
                  )}
                  {attachmentError?.id === message.id && (
                    <p className="mt-1 text-[11px] text-rose-300">{attachmentError.text}</p>
                  )}
                </div>
              ))}
            </div>
            <form onSubmit={handleSend} className="p-4 bg-[#0e141c] border-t border-[#1f2b3a] flex items-center gap-2">
              <input
                type="text"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                disabled={!activeConversation || isTyping}
                placeholder={activeConversation ? `Responder em "${activeConversation.title}"...` : 'Aguardando conversa...'}
                className="flex-1 bg-[#18222e] border border-slate-700 text-xs text-white placeholder:text-slate-500 px-3.5 py-2.5 rounded-xl focus:outline-none focus:border-[#13e1d3] disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={!activeConversation || isTyping || !input.trim()}
                className="p-2.5 rounded-xl bg-[#1768ff] hover:bg-blue-500 text-white transition-all disabled:opacity-50 cursor-pointer"
                title="Enviar na conversa ativa"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
