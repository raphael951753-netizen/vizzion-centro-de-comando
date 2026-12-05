import React, { useState } from 'react';
import { ExternalLink, Bot, RefreshCw, AppWindow } from 'lucide-react';

type AITool = {
  id: string;
  name: string;
  url: string;
  description: string;
  domain: string;
  color: string;
};

const AI_TOOLS: AITool[] = [
  { id: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com', description: 'Conversa, análise e geração com OpenAI.', domain: 'chatgpt.com', color: '#10a37f' },
  { id: 'grok', name: 'Grok', url: 'https://grok.com/', description: 'Assistente da xAI.', domain: 'grok.com', color: '#111827' },
  { id: 'gemini', name: 'Gemini', url: 'https://gemini.google.com/', description: 'IA do Google para texto, análise e tarefas.', domain: 'gemini.google.com', color: '#4285f4' },
  { id: 'flow', name: 'Google Flow', url: 'https://flow.google.com/', description: 'Ferramenta criativa do Google.', domain: 'flow.google.com', color: '#0f9d58' },
  { id: 'claude', name: 'Claude', url: 'https://claude.ai/new', description: 'Assistente da Anthropic.', domain: 'claude.ai', color: '#d97757' },
  { id: 'dreamina', name: 'Dreamina', url: 'https://dreamina.capcut.com/', description: 'Criação visual da CapCut.', domain: 'dreamina.capcut.com', color: '#00c4cc' },
];

const getChrome = () => (globalThis as any).chrome;

const openInManagedTab = async (tool: AITool): Promise<{ ok: boolean; message: string }> => {
  const chrome = getChrome();
  try {
    if (chrome?.tabs?.query && chrome?.tabs?.update && chrome?.tabs?.create) {
      const currentWindow = chrome.windows?.getCurrent ? await chrome.windows.getCurrent() : null;
      const query: any = { url: [`*://${tool.domain}/*`] };
      if (currentWindow?.id != null) query.windowId = currentWindow.id;
      const existing = await chrome.tabs.query(query);
      const tab = Array.isArray(existing) ? existing[0] : null;
      if (tab?.id != null) {
        await chrome.tabs.update(tab.id, { active: true, url: tool.url });
        if (currentWindow?.id != null && chrome.windows?.update) {
          try { await chrome.windows.update(currentWindow.id, { focused: true }); } catch {}
        }
        return { ok: true, message: `${tool.name}: aba existente ativada na mesma janela.` };
      }
      const created = await chrome.tabs.create({
        url: tool.url,
        active: true,
        ...(currentWindow?.id != null ? { windowId: currentWindow.id } : {}),
      });
      if (created?.id != null) return { ok: true, message: `${tool.name}: aberta em nova aba (id ${created.id}).` };
      return { ok: true, message: `${tool.name}: aba solicitada.` };
    }
    window.open(tool.url, '_blank', 'noopener,noreferrer');
    return { ok: true, message: `${tool.name}: aberta em modo web (fallback).` };
  } catch (error: any) {
    return { ok: false, message: error?.message || `Falha ao abrir ${tool.name}.` };
  }
};

export const IAsApoioView: React.FC = () => {
  const [status, setStatus] = useState('Clique em uma IA para abrir/ativar na mesma janela. As abas ficam acessíveis por chrome.tabs na extensão.');
  const [busyId, setBusyId] = useState<string | null>(null);

  const openTool = async (tool: AITool) => {
    setBusyId(tool.id);
    const result = await openInManagedTab(tool);
    setStatus(result.message);
    setBusyId(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-2xl bg-[#121922] border border-[#1f2b3a]">
        <div>
          <div className="flex items-center gap-2">
            <Bot className="w-5 h-5 text-[#13e1d3]" />
            <h1 className="text-xl font-bold text-white">IAs de Apoio</h1>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Acesso rápido às ferramentas externas. Na extensão, cada IA abre/ativa em aba da mesma janela e pode ser localizada por <code className="text-slate-300">chrome.tabs.query</code>.
          </p>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-slate-400">
          <AppWindow className="w-4 h-4" />
          <span>chrome.tabs.create/update/query/get · chrome.windows · chrome.scripting (futuro)</span>
        </div>
      </div>

      <div className="rounded-xl border border-[#1f2b3a] bg-[#0e141c] px-4 py-3 text-xs text-slate-300">
        {busyId ? <span className="inline-flex items-center gap-2"><RefreshCw className="w-3.5 h-3.5 animate-spin" /> Abrindo...</span> : status}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {AI_TOOLS.map((tool) => (
          <button
            key={tool.id}
            type="button"
            onClick={() => void openTool(tool)}
            disabled={busyId === tool.id}
            className="text-left rounded-2xl bg-[#121922] border border-[#1f2b3a] hover:border-[#13e1d3]/50 p-4 transition-all cursor-pointer disabled:opacity-60"
          >
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border border-white/10 overflow-hidden bg-[#0e141c]" style={{ boxShadow: `0 0 0 1px ${tool.color}22` }}>
                <img
                  src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(tool.domain)}&sz=64`}
                  alt=""
                  className="w-6 h-6"
                  onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                />
                <span className="absolute text-[10px] font-bold text-white/70" aria-hidden>{tool.name.slice(0, 2).toUpperCase()}</span>
              </div>
              <div className="min-w-0 flex-1 relative">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-white truncate">{tool.name}</h3>
                  <ExternalLink className="w-4 h-4 text-slate-400 shrink-0" />
                </div>
                <p className="text-[11px] text-slate-400 mt-1">{tool.description}</p>
                <p className="text-[10px] text-slate-500 mt-2 truncate">{tool.url}</p>
              </div>
            </div>
          </button>
        ))}
      </div>

      <div className="rounded-2xl bg-[#121922] border border-[#1f2b3a] p-4 text-xs text-slate-400 space-y-1">
        <p><strong className="text-slate-200">APIs Chrome previstas:</strong> <code>chrome.tabs.create()</code> abrir; <code>chrome.tabs.update()</code> ativar/navegar; <code>chrome.tabs.get()</code> consultar; <code>chrome.tabs.query()</code> localizar abas; <code>chrome.windows.create()/update()</code> janela; <code>chrome.scripting.executeScript()</code> interações autorizadas (futuro, exige permissões/host adequados).</p>
        <p><strong className="text-slate-200">Segurança:</strong> este painel apenas abre/ativa abas. Leitura/comando dentro das páginas de IA exige implementação separada, permissões explícitas e revisão.</p>
      </div>
    </div>
  );
};
