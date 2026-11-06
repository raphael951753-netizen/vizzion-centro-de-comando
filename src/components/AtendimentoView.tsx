import React, { useEffect, useState } from 'react';
import { 
  MessageSquare, 
  Send, 
  Bot, 
  CheckCheck,
  Sparkles, 
  Search, 
  ShieldCheck, 
  Power,
  RotateCcw,
  ShoppingBag,
  ExternalLink,
  Lock
} from 'lucide-react';
import { Product, Project, ProjectContact } from '../types';
import { generateGeminiAtendimentoReply, sendText, getNetTab, sendToTab } from '../functions';

interface AtendimentoViewProps {
  products: Product[];
  projects: Project[];
  selectedProjectId: string;
  onUpdateProject: (project: Project) => void;
  botActive: boolean;
  onToggleBot: () => void;
}

interface SimulatorMessage {
  id: string;
  sender: 'client' | 'admin' | 'bot';
  text: string;
  time: string;
  productCard?: Product;
  chat?: string;
  messageId?: string;
}

export const AtendimentoView: React.FC<AtendimentoViewProps> = ({
  products,
  projects,
  selectedProjectId,
  onUpdateProject,
  botActive,
  onToggleBot
}) => {
  const [section, setSection] = useState<'messages' | 'contacts'>('messages');
  const [platforms, setPlatforms] = useState<{ whatsapp: boolean; telegram: boolean }>({ whatsapp: true, telegram: true });
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [activeChat, setActiveChat] = useState('');
  const [activeChatPlatform, setActiveChatPlatform] = useState<'whatsapp' | 'telegram'>('whatsapp');
  const [connectionStatus, setConnectionStatus] = useState('Aguardando mensagens das abas abertas');
  const [contactNetwork, setContactNetwork] = useState<ProjectContact['network']>('whatsapp');
  const [contactLabel, setContactLabel] = useState('');
  const [contactValue, setContactValue] = useState('');

  const selectedProject = projects.find((project) => project.id === selectedProjectId);
  const scopedProducts = selectedProjectId === 'proj-vizzion'
    ? products
    : products.filter((product) => product.projectId === selectedProjectId);
  const contacts = selectedProjectId === 'proj-vizzion'
    ? projects.flatMap((project) => project.contacts || [])
    : (selectedProject?.contacts || []);

  useEffect(() => {
    const runtime = (globalThis as any).chrome?.runtime;
    if (!runtime?.onMessage) return;
    const handleIncoming = async (message: any) => {
      if (message?.type !== 'INCOMING' || !['whatsapp', 'telegram'].includes(message.net) || !message.text) return;
      if (!platforms[message.net as 'whatsapp' | 'telegram']) return;
      const chat = String(message.chat || '');
      setActiveChat(chat);
      setActiveChatPlatform(message.net);
      setConnectionStatus(`Conectado: ${message.net} · ${message.chat || 'conversa aberta'}`);
      setChatMessages((previous) => {
        if (message.messageId && previous.some((item) => item.messageId === message.messageId)) return previous;
        return [...previous, {
          id: `incoming-${message.messageId || Date.now()}`,
          messageId: message.messageId,
          chat: message.chat,
          sender: 'client',
          text: String(message.text),
          time: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
        }];
      });
      if (!botActive || !chat) return;
      setIsTyping(true);
      try {
        const reply = await generateGeminiAtendimentoReply({
          message: String(message.text),
          products: scopedProducts,
          projectName: selectedProject?.name,
          projectPrompt: selectedProject?.aiPrompt,
        });
        await sendText(reply, message.net, chat);
        setChatMessages((previous) => [...previous, {
          id: `bot-${Date.now()}`,
          chat,
          sender: 'bot',
          text: reply,
          time: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
        }]);
      } catch (error: any) {
        setConnectionStatus(error?.message || 'Gemini não respondeu; nenhuma mensagem automática foi enviada.');
      } finally {
        setIsTyping(false);
      }
    };
    runtime.onMessage.addListener(handleIncoming);
    return () => runtime.onMessage.removeListener(handleIncoming);
  }, [platforms, botActive, selectedProjectId, selectedProject, scopedProducts]);

  // O content script só começa a observar mensagens depois deste comando explícito.
  // Mantemos os seletores e o processamento dentro dos scripts das redes.
  useEffect(() => {
    let cancelled = false;
    const setWatch = async (on: boolean) => {
      for (const net of ['whatsapp', 'telegram'] as const) {
        try {
          const tab = await getNetTab(net, { open: false });
          if (tab?.id != null) await sendToTab(tab.id, net, { type: 'CHAT_WATCH', on });
          if (!cancelled && on && net === 'whatsapp' && tab?.id != null) {
            setConnectionStatus('Monitorando mensagens novas do WhatsApp Web.');
          }
        } catch (error: any) {
          if (!cancelled && on && net === 'whatsapp') {
            setConnectionStatus(error?.message || 'Abra o WhatsApp Web para iniciar o monitoramento.');
          }
        }
      }
    };
    void setWatch(botActive);
    return () => {
      cancelled = true;
      void setWatch(false);
    };
  }, [botActive]);

  useEffect(() => {
    setChatMessages([]);
  }, []);

  const [chatMessages, setChatMessages] = useState<SimulatorMessage[]>([] /* mensagens reais recebidas */);
  /*
    {
      id: '1',
      sender: 'bot',
      text: 'Olá! Sou o assistente de ofertas e achadinhos da Vizzion. O que você gostaria de encontrar hoje? Posso te mandar os menores preços com cupons!',
      time: '14:20'
    }
  ]); */

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const userText = input.trim();
    if (!userText) return;
    if (!activeChat) {
      setConnectionStatus('Aguarde uma mensagem real de cliente para responder na conversa correta.');
      return;
    }
    setInput('');
    setIsTyping(true);
    try {
      await sendText(userText, activeChatPlatform, activeChat);
      setChatMessages((previous) => [...previous, {
        id: `outgoing-${Date.now()}`,
        chat: activeChat,
        sender: 'admin',
        text: userText,
        time: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
      }]);
    } catch (error: any) {
      setConnectionStatus(error?.message || 'Nao foi possivel enviar para a aba aberta.');
    } finally {
      setIsTyping(false);
    }
  };

  const handleResetChat = () => setChatMessages([]);

  const addContact = () => {
    if (selectedProjectId === 'proj-vizzion' || !selectedProject || !contactLabel.trim() || !contactValue.trim()) return;
    onUpdateProject({
      ...selectedProject,
      contacts: [...(selectedProject.contacts || []), { id: `contact-${Date.now()}`, network: contactNetwork, label: contactLabel.trim(), value: contactValue.trim() }]
    });
    setContactLabel('');
    setContactValue('');
  };

  const removeContact = (contactId: string) => {
    if (!selectedProject || selectedProjectId === 'proj-vizzion') return;
    onUpdateProject({ ...selectedProject, contacts: (selectedProject.contacts || []).filter((contact) => contact.id !== contactId) });
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-2xl bg-[#121922] border border-[#1f2b3a]">
        <div>
          <div className="flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-[#13e1d3]" />
            <h1 className="text-xl font-bold text-white">Central de Atendimento Multicanal</h1>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Monitora as mensagens novas das abas abertas do WhatsApp Web e Telegram simultaneamente, interpreta com IA e responde com base no catálogo do projeto.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={onToggleBot}
            className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
              botActive
                ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-400'
                : 'bg-rose-500/15 border border-rose-500/40 text-rose-400'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            {botActive ? 'Robô: LIGADO' : 'Robô: PAUSADO'}
          </button>

          <button
            onClick={handleResetChat}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer"
            title="Reiniciar Simulação"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2 border-b border-[#1f2b3a] pb-2">
        <button type="button" onClick={() => setSection('messages')} className={`px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${section === 'messages' ? 'bg-[#1768ff] border-[#1768ff] text-white' : 'bg-slate-800 border-slate-700 text-slate-400'}`}>
          Atendimento em tempo real
        </button>
        <button type="button" onClick={() => setSection('contacts')} className={`px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${section === 'contacts' ? 'bg-[#13e1d3] border-[#13e1d3] text-[#071118]' : 'bg-slate-800 border-slate-700 text-slate-400'}`}>
          Contatos do projeto
        </button>
      </div>

      {section === 'contacts' && (
        <div className="rounded-2xl bg-[#121922] border border-[#1f2b3a] p-5 space-y-4">
          <div>
            <h2 className="text-sm font-bold text-white">Contatos WhatsApp e Telegram</h2>
            <p className="text-xs text-slate-400 mt-1">Projeto ativo: {selectedProject?.name || 'Projeto Vizzion'}. No Projeto Vizzion, a lista reúne contatos dos subprojetos.</p>
          </div>
          {selectedProjectId !== 'proj-vizzion' && (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
              <select value={contactNetwork} onChange={(event) => setContactNetwork(event.target.value as ProjectContact['network'])} className="bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white">
                <option value="whatsapp">WhatsApp</option>
                <option value="telegram">Telegram</option>
              </select>
              <input value={contactLabel} onChange={(event) => setContactLabel(event.target.value)} placeholder="Nome do grupo ou contato" className="bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white" />
              <input value={contactValue} onChange={(event) => setContactValue(event.target.value)} placeholder="Link de convite ou número" className="bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white" />
              <button type="button" onClick={addContact} className="rounded-xl bg-[#1768ff] text-white text-xs font-bold cursor-pointer">Adicionar contato</button>
            </div>
          )}
          <div className="divide-y divide-[#1f2b3a] rounded-xl border border-[#1f2b3a] overflow-hidden">
            {contacts.length === 0 ? <div className="p-6 text-xs text-slate-500 text-center">Nenhum contato cadastrado.</div> : contacts.map((contact) => (
              <div key={`${contact.id}-${contact.value}`} className="p-3 flex items-center justify-between gap-3 text-xs">
                <div><span className="font-semibold text-white">{contact.label}</span><span className="text-slate-400 ml-2">{contact.network}: {contact.value}</span></div>
                {selectedProjectId !== 'proj-vizzion' && <button type="button" onClick={() => removeContact(contact.id)} className="text-rose-300 hover:text-rose-200 cursor-pointer">Remover</button>}
              </div>
            ))}
          </div>
        </div>
      )}

      {section === 'messages' && (
      <div className="rounded-2xl bg-[#121922] border border-[#1f2b3a] overflow-hidden flex flex-col h-[640px]">
        {/* Header */}
        <div className="px-5 py-4 bg-[#0e141c] border-b border-[#1f2b3a] flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-white">Conversas recebidas (tempo real)</h3>
            <p className="text-[11px] text-slate-400 mt-0.5">WhatsApp Web e Telegram em segundo plano · projeto ativo: {selectedProject?.name || 'Projeto Vizzion'}</p>
          </div>
          <div className="flex items-center gap-3">
            <span className={`text-[11px] font-bold px-2.5 py-1 rounded-lg ${botActive ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'}`}>
              {botActive ? 'Bot LIGADO' : 'Bot PAUSADO'}
            </span>
            <button
              onClick={handleResetChat}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer"
              title="Limpar conversas recebidas"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Status bar */}
        <div className="px-5 py-2 bg-[#0c1219] border-b border-[#1f2b3a] text-[11px] text-slate-400">
          {connectionStatus}{isTyping ? ' · IA processando...' : ''}
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {chatMessages.length === 0 && (
            <div className="h-full flex flex-col items-center justify-center text-center text-slate-500 gap-2">
              <MessageSquare className="w-8 h-8 text-slate-700" />
              <p className="text-xs max-w-sm">Nenhuma mensagem recebida ainda. Abra o WhatsApp Web ou Telegram no mesmo navegador — as mensagens novas aparecem aqui automaticamente, mesmo com as abas em segundo plano.</p>
            </div>
          )}
          {chatMessages.map((msg) => (
            <div key={msg.id} className={`flex flex-col ${msg.sender === 'client' ? 'items-start' : 'items-end'}`}>
              <div className={`max-w-[75%] rounded-2xl px-4 py-2.5 text-xs leading-relaxed shadow-sm ${
                msg.sender === 'client'
                  ? 'bg-[#005c4b] text-white rounded-tr-none'
                  : msg.sender === 'bot'
                  ? 'bg-[#202c33] text-slate-100 rounded-tl-none border border-slate-700/50'
                  : 'bg-emerald-900 border border-emerald-500/40 text-emerald-100 rounded-tr-none'
              }`}>
                <span className="text-[10px] text-slate-300/70 font-bold block mb-0.5">
                  {msg.sender === 'client' ? `${msg.chat || 'Cliente'}` : msg.sender === 'bot' ? 'Vizzion IA' : 'Você (painel)'} · {msg.time}
                </span>
                <p className="whitespace-pre-wrap">{msg.text}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Resposta manual do painel: vai para a conversa ativa na rede de origem */}
        <form onSubmit={handleSend} className="p-4 bg-[#0e141c] border-t border-[#1f2b3a] flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={activeChat ? `Responder em "${activeChat}" via ${activeChatPlatform === 'whatsapp' ? 'WhatsApp' : 'Telegram'}...` : 'Aguarde uma mensagem real para responder...'}
            className="flex-1 bg-[#18222e] border border-slate-700 text-xs text-white placeholder:text-slate-500 px-3.5 py-2.5 rounded-xl focus:outline-none focus:border-[#13e1d3]"
          />
          <button
            type="submit"
            className="p-2.5 rounded-xl bg-[#1768ff] hover:bg-blue-500 text-white transition-all cursor-pointer"
            title="Enviar na conversa ativa"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
      )}
    </div>
  );
};
