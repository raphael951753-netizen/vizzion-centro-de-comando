import React from 'react';
import { 
  MessageSquare, 
  CheckSquare, 
  Flame, 
  Plus, 
  Send, 
  Bot, 
  ExternalLink, 
  Copy, 
  Check, 
  ArrowUpRight,
  Sparkles,
  ShoppingBag
} from 'lucide-react';
import { Product, Task } from '../types';
import { supabaseAiRequest } from '../functions';

const CONVERSATIONS_STORAGE_KEY = 'vizzion_client_conversations';

type ClientConversation = {
  key: string;
  date: string;
  net: 'whatsapp' | 'telegram';
  chat: string;
  startedAt: string;
};

const localDateKey = (date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const readClientConversations = (): ClientConversation[] => {
  try {
    const value = JSON.parse(localStorage.getItem(CONVERSATIONS_STORAGE_KEY) || '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
};

const isTaskForToday = (task: Task) => {
  const dueDate = String(task.dueDate || '').toLowerCase();
  return dueDate.includes('hoje') || dueDate.includes(localDateKey());
};

interface HojeViewProps {
  products: Product[];
  tasks: Task[];
  onToggleTask: (taskId: string) => void;
  onNavigate: (tab: string) => void;
  botActive: boolean;
  onToggleBot: () => void;
}

export const HojeView: React.FC<HojeViewProps> = ({
  products,
  tasks,
  onToggleTask,
  onNavigate,
  botActive,
  onToggleBot
}) => {
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [dailyOffers, setDailyOffers] = React.useState<Product[]>([]);

  const [clientConversations, setClientConversations] = React.useState<ClientConversation[]>(readClientConversations);

  React.useEffect(() => {
    const registerIncomingConversation = (message: any) => {
      if (message?.type !== 'INCOMING' || !['whatsapp', 'telegram'].includes(message.net) || message.group) return;

      const chat = String(message.chat || '').trim();
      if (!chat) return;

      const date = localDateKey();
      const key = `${date}:${message.net}:${chat.toLocaleLowerCase()}`;
      setClientConversations((current) => {
        if (current.some((conversation) => conversation.key === key)) return current;

        const next = [...current, { key, date, net: message.net, chat, startedAt: new Date().toISOString() }];
        localStorage.setItem(CONVERSATIONS_STORAGE_KEY, JSON.stringify(next));
        return next;
      });
    };

    const runtime = (globalThis as any).chrome?.runtime;
    runtime?.onMessage?.addListener(registerIncomingConversation);

    const refreshFromStorage = (event: StorageEvent) => {
      if (event.key === CONVERSATIONS_STORAGE_KEY) setClientConversations(readClientConversations());
    };
    window.addEventListener('storage', refreshFromStorage);

    return () => {
      runtime?.onMessage?.removeListener?.(registerIncomingConversation);
      window.removeEventListener('storage', refreshFromStorage);
    };
  }, []);

  const dailyTasks = tasks.filter(isTaskForToday);
  const pendingTasks = dailyTasks.filter(t => t.status !== 'done');
  const completedTasks = dailyTasks.filter(t => t.status === 'done');
  const todayConversations = clientConversations.filter((conversation) => conversation.date === localDateKey());
  React.useEffect(() => {
    let cancelled = false;
    const chooseOffers = async () => {
      if (!products.length) { setDailyOffers([]); return; }
      // Rotação diária: cada dia parte de um ponto diferente da lista, evitando repetir os mesmos produtos.
      const daySeed = Math.floor(Date.now() / 86400000);
      const pool = [...products].filter((product) => product.inStock !== false);
      const rotated = pool.map((_, index) => pool[(index + daySeed * 3) % pool.length]);
      const candidates = rotated.sort((a, b) => ((b.oldPrice || b.price) - b.price) / (b.oldPrice || b.price) - ((a.oldPrice || a.price) - a.price) / (a.oldPrice || a.price)).slice(0, 8);
      const checked = await Promise.all(candidates.map(async (product) => {
        try {
          const result = await supabaseAiRequest('/ai/check-product', { title: product.title, store: product.store, price: product.price, url: product.productUrl || product.url });
          return { product: { ...product, price: Number(result.detectedPrice || product.price), inStock: result.available !== false }, analysis: result.analysis || '' };
        } catch {
          // Sem rede/IA configurada: o candidato entra com os dados reais do catálogo.
          return { product, analysis: '' };
        }
      }));
      const valid = checked.filter(Boolean) as { product: Product; analysis: string }[];
      if (!valid.length || cancelled) { if (!cancelled) setDailyOffers([]); return; }
      try {
        const selection = await supabaseAiRequest('/ai/generate', { prompt: 'Escolha até 4 ofertas realmente interessantes para compartilhar. Use somente os IDs fornecidos e retorne apenas um array JSON de IDs, sem markdown. Candidatos: ' + JSON.stringify(valid.map((item) => ({ id: item.product.id, title: item.product.title, price: item.product.price, oldPrice: item.product.oldPrice, analysis: item.analysis }))) });
        const ids = JSON.parse(String(selection.text || '').match(/\[[\s\S]*\]/)?.[0] || '[]');
        const chosen = ids.map((id: string) => valid.find((item) => item.product.id === id)?.product).filter(Boolean) as Product[];
        if (!cancelled) setDailyOffers(chosen.length ? chosen.slice(0, 4) : valid.slice(0, 4).map((item) => item.product));
      } catch { if (!cancelled) setDailyOffers(valid.slice(0, 4).map((item) => item.product)); }
    };
    void chooseOffers();
    return () => { cancelled = true; };
  }, [products]);
  const topOffers = dailyOffers;

  const copyLink = (product: Product) => {
    navigator.clipboard.writeText(product.url);
    setCopiedId(product.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#111c29] via-[#142333] to-[#0e1823] border border-[#1f3044] p-6 shadow-xl">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#13e1d3]/10 border border-[#13e1d3]/30 text-[#13e1d3] text-xs font-semibold mb-2">
              <Sparkles className="w-3.5 h-3.5" />
              Painel de Operação Ativo
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-white">
              Bom trabalho, Raphael! 🚀
            </h1>
            <p className="text-slate-400 text-sm mt-1">
              Centro de comando operacional sincronizado. Suas metas diárias e fluxos de afiliados estão prontos.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={() => onNavigate('chat')}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#1768ff] to-[#13e1d3] text-white font-medium text-sm flex items-center gap-2 shadow-lg hover:opacity-95 transition-all cursor-pointer"
            >
              <Bot className="w-4 h-4" />
              Comandar via IA
            </button>
            <button
              onClick={onToggleBot}
              className={`px-4 py-2.5 rounded-xl border text-sm font-medium flex items-center gap-2 transition-all cursor-pointer ${
                botActive
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-400'
                  : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-700'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${botActive ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}`} />
              {botActive ? 'Atendimento automático: Ativo' : 'Atendimento automático: Pausado'}
            </button>
          </div>
        </div>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="rounded-xl bg-[#121922] border border-[#1f2b3a] p-4 flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-emerald-500/15 flex items-center justify-center text-emerald-400">
            <MessageSquare className="w-6 h-6" />
          </div>
          <div>
            <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">Atendimentos Hoje</span>
            <div className="text-2xl font-bold text-white mt-0.5">{todayConversations.length} conversas</div>
            <span className="text-xs text-slate-400">Iniciadas por clientes no WhatsApp ou Telegram</span>
          </div>
        </div>

        <div className="rounded-xl bg-[#121922] border border-[#1f2b3a] p-4 flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-amber-500/15 flex items-center justify-center text-amber-400">
            <CheckSquare className="w-6 h-6" />
          </div>
          <div>
            <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">Tarefas de Hoje</span>
            <div className="text-2xl font-bold text-white mt-0.5">{dailyTasks.length} tarefas</div>
            <span className="text-xs text-slate-400">{completedTasks.length} concluídas hoje</span>
          </div>
        </div>

        <div className="rounded-xl bg-[#121922] border border-[#1f2b3a] p-4 flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-[#ff718b]/15 flex items-center justify-center text-[#ff718b]">
            <Flame className="w-6 h-6" />
          </div>
          <div>
            <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">Ofertas Rastreadas</span>
            <div className="text-2xl font-bold text-white mt-0.5">{products.length} ativas</div>
            <span className="text-xs text-rose-400 font-medium">Dados reais do catálogo</span>
          </div>
        </div>
      </div>

      {/* Main Grid: Tasks & Deals */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Tasks */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckSquare className="w-5 h-5 text-[#13e1d3]" />
              <h2 className="text-lg font-bold text-white">Tarefas Operacionais de Hoje</h2>
            </div>
            <button
              onClick={() => onNavigate('kanban')}
              className="text-xs text-[#13e1d3] hover:underline flex items-center gap-1 cursor-pointer"
            >
              Ver Kanban Completo
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="rounded-xl bg-[#121922] border border-[#1f2b3a] divide-y divide-[#1f2b3a] overflow-hidden">
            {dailyTasks.slice(0, 5).map((task) => {
              const isDone = task.status === 'done';
              return (
                <div
                  key={task.id}
                  className={`p-3.5 flex items-start gap-3 transition-colors hover:bg-[#17212e] ${
                    isDone ? 'opacity-60 bg-[#0d131a]/40' : ''
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isDone}
                    onChange={() => onToggleTask(task.id)}
                    className="mt-1 w-4 h-4 rounded border-slate-700 bg-slate-900 text-[#13e1d3] focus:ring-0 cursor-pointer"
                  />
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm font-medium ${isDone ? 'line-through text-slate-400' : 'text-slate-200'}`}>
                      {task.title}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs text-slate-400">
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                        {task.assignee}
                      </span>
                      {task.dueDate && (
                        <span className="text-amber-400 font-mono">
                          ⏰ {task.dueDate}
                        </span>
                      )}
                      {task.tags.map((tag, i) => (
                        <span key={i} className="text-slate-500">#{tag}</span>
                      ))}
                    </div>
                  </div>
                  <span
                    className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded ${
                      task.priority === 'urgent'
                        ? 'bg-rose-500/20 text-rose-400'
                        : task.priority === 'high'
                        ? 'bg-amber-500/20 text-amber-400'
                        : 'bg-blue-500/20 text-blue-400'
                    }`}
                  >
                    {task.priority}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Column: Featured Deals & Quick Actions */}
        <div className="lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Flame className="w-5 h-5 text-rose-500" />
              <h2 className="text-lg font-bold text-white">Super Ofertas do Dia</h2>
            </div>
            <button
              onClick={() => onNavigate('ofertas')}
              className="text-xs text-[#13e1d3] hover:underline flex items-center gap-1 cursor-pointer"
            >
              Catálogo Geral
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="rounded-xl bg-[#121922] border border-[#1f2b3a] divide-y divide-[#1f2b3a] overflow-hidden">
            {topOffers.map((product) => {
              const discount = product.oldPrice
                ? Math.round(((product.oldPrice - product.price) / product.oldPrice) * 100)
                : 0;

              return (
                <div key={product.id} className="p-3.5 flex items-center gap-3 hover:bg-[#17212e] transition-colors">
                  <div className="w-12 h-12 rounded-lg bg-slate-800 overflow-hidden shrink-0 border border-slate-700/60">
                    {product.image ? (
                      <img src={product.image} alt={product.title} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-slate-600">
                        <ShoppingBag className="w-5 h-5" />
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium text-slate-200 truncate" title={product.title}>
                      {product.title}
                    </p>
                    <div className="flex items-baseline gap-2 mt-0.5">
                      <span className="text-sm font-bold text-emerald-400">
                        {product.price.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                      </span>
                      {product.oldPrice && (
                        <span className="text-xs text-slate-500 line-through">
                          {product.oldPrice.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                        </span>
                      )}
                      {discount > 0 && (
                        <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-rose-500/20 text-rose-400">
                          {discount}% OFF
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-400">{product.store}</span>
                  </div>
                  <button
                    onClick={() => copyLink(product)}
                    className="p-2 rounded-lg bg-slate-800 hover:bg-[#1768ff] hover:text-white text-slate-300 transition-colors cursor-pointer shrink-0"
                    title="Copiar Link com Afiliado"
                  >
                    {copiedId === product.id ? (
                      <Check className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Fast Shortcuts */}
          <div className="grid grid-cols-2 gap-3 pt-2">
            <button
              onClick={() => onNavigate('publicar')}
              className="p-3 rounded-xl bg-[#121922] border border-[#1f2b3a] hover:border-[#13e1d3]/50 text-left transition-all cursor-pointer group"
            >
              <Send className="w-4 h-4 text-[#13e1d3] mb-1 group-hover:scale-110 transition-transform" />
              <div className="text-xs font-semibold text-white">Criar Publicação</div>
              <div className="text-[11px] text-slate-400">Gerar copy para redes</div>
            </button>

            <button
              onClick={() => onNavigate('atendimento')}
              className="p-3 rounded-xl bg-[#121922] border border-[#1f2b3a] hover:border-[#1768ff]/50 text-left transition-all cursor-pointer group"
            >
              <MessageSquare className="w-4 h-4 text-[#1768ff] mb-1 group-hover:scale-110 transition-transform" />
              <div className="text-xs font-semibold text-white">Simulador WhatsApp</div>
              <div className="text-[11px] text-slate-400">Testar respostas do bot</div>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
