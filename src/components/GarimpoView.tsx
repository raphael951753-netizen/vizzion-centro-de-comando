import React, { useState, useEffect, useRef } from 'react';
import { Compass, RefreshCw, Check, ShieldCheck, ExternalLink, Play, Square, Pause, Download, Layers, AlertTriangle, Window } from 'lucide-react';
import { Product, Project, MeliCsvRow, meliCsvRowToProduct } from '../types';

interface GarimpoViewProps {
  products: Product[];
  projects: Project[];
  selectedProjectId: string;
  onImportProducts: (products: Product[], mode: 'append' | 'replace') => void;
  onRemoveProductsByUrl?: (urls: string[]) => void;
}

interface MeliProductItem extends Product {
  couponName?: string;
  conversionStatus?: 'OK' | 'Não elegível' | 'Pendente' | 'Erro';
  conversionError?: string;
  retryCount?: number;
}

export const GarimpoView: React.FC<GarimpoViewProps> = ({
  products,
  projects,
  selectedProjectId,
  onImportProducts,
}) => {
  const chromeApi = (globalThis as any).chrome;

  // Credenciais Shopee
  const [credentials, setCredentials] = useState<{ shopeeAppId: string; shopeeSecret: string }>(() => {
    try {
      return JSON.parse(localStorage.getItem('vizzion_garimpo_credentials') || '{"shopeeAppId":"","shopeeSecret":""}');
    } catch {
      return { shopeeAppId: '', shopeeSecret: '' };
    }
  });

  const [status, setStatus] = useState('');
  const [running, setRunning] = useState<string | null>(null); // 'shopee' | 'meli' | null
  const [isPaused, setIsPaused] = useState(false);
  const isPausedRef = useRef(false);
  const stopRequestedRef = useRef(false);

  // Parâmetros Meli
  const [meliProjectId, setMeliProjectId] = useState(selectedProjectId);
  const [maxCouponPages, setMaxCouponPages] = useState(1);
  const [maxPagesPerCoupon, setMaxPagesPerCoupon] = useState(5);
  const [aiKey, setAiKey] = useState(localStorage.getItem('vizzion_garimpo_ai_key') || '');
  const [couponsCollectedCount, setCouponsCollectedCount] = useState(0);
  const [meliManualText, setMeliManualText] = useState('');
  const [meliLogs, setMeliLogs] = useState<string[]>([]);
  const [showLogs, setShowLogs] = useState(false);

  // Importação de planilha do coletor antigo (CSV 12 colunas)
  const [oldCsvFile, setOldCsvFile] = useState<File | null>(null);
  const [oldCsvImported, setOldCsvImported] = useState<Product[]>([]);

  const parseOldCsv = async (file: File): Promise<Product[]> => {
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter(Boolean);
    if (lines.length < 2) return [];
    const header = lines[0].split(';').map(h => h.trim().replace(/^\uFEFF/, ''));
    const idx = (name: string) => header.indexOf(name);
    const iMarketplace = idx('marketplace');
    const iCupom = idx('cupom');
    const iId = idx('id');
    const iNome = idx('nome');
    const iPreco = idx('preco');
    const iPrecoAnterior = idx('preco_anterior');
    const iPrecoDesconto = idx('preco_com_desconto');
    const iCategoria = idx('categoria');
    const iImagem = idx('imagem url');
    const iUrl = idx('url');
    const iLinkAfiliado = idx('link_afiliado');
    const iStatus = idx('status_conversao');

    const products: Product[] = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(';');
      if (cols.length < header.length) continue;
      const row: MeliCsvRow = {
        marketplace: cols[iMarketplace] || '',
        cupom: cols[iCupom] || '',
        id: cols[iId] || '',
        nome: cols[iNome] || '',
        preco: cols[iPreco] || '',
        preco_anterior: cols[iPrecoAnterior] || '',
        preco_com_desconto: cols[iPrecoDesconto] || '',
        categoria: cols[iCategoria] || '',
        imagem_url: cols[iImagem] || '',
        url: cols[iUrl] || '',
        link_afiliado: cols[iLinkAfiliado] || '',
        status_conversao: cols[iStatus] || '',
      };
      products.push(meliCsvRowToProduct(row, meliProjectId));
    }
    return products;
  };

  const handleOldCsvImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setOldCsvFile(file);
    try {
      const products = await parseOldCsv(file);
      setOldCsvImported(products);
      onImportProducts(products, 'append');
      registerResult('CSV antigo (Coletor MELI)', products.length);
      setStatus(`${products.length} produtos importados da planilha do coletor antigo.`);
    } catch (err: any) {
      setStatus(`Erro ao importar CSV antigo: ${err?.message || err}`);
    }
  };

  // Janela e abas de trabalho
  const [workWindow, setWorkWindow] = useState<{ windowId: number; couponsTabId: number; linkbuilderTabId: number } | null>(null);

  // Filas e Estatísticas da Sessão Atual
  const [collectedQueue, setCollectedQueue] = useState<MeliProductItem[]>([]);
  const [convertedItems, setConvertedItems] = useState<MeliProductItem[]>([]);
  const [stats, setStats] = useState({
    totalCollected: 0,
    totalConverted: 0,
    pendingConversion: 0,
    notEligible: 0,
  });

  // Histórico de resultados
  const [lastResults, setLastResults] = useState<{ source: string; count: number; at: string }[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('vizzion_garimpo_results') || '[]');
    } catch {
      return [];
    }
  });

  const saveCredentials = (next: typeof credentials) => {
    setCredentials(next);
    localStorage.setItem('vizzion_garimpo_credentials', JSON.stringify(next));
  };

  const registerResult = (source: string, count: number) => {
    const next = [{ source, count, at: new Date().toLocaleString('pt-BR') }, ...lastResults].slice(0, 10);
    setLastResults(next);
    localStorage.setItem('vizzion_garimpo_results', JSON.stringify(next));
  };

  // Logs do coletor MELI enviados pelo content script
  useEffect(() => {
    if (!chromeApi?.runtime) return;
    const listener = (m: any) => {
      if (m && m.action === 'MELI_LOG') {
        setMeliLogs((prev) => {
          const entry = `[${new Date().toLocaleTimeString('pt-BR')}] ${m.message} (${m.url})`;
          return [entry, ...prev].slice(0, 200);
        });
      }
    };
    chromeApi.runtime.onMessage.addListener(listener);
    return () => chromeApi.runtime.onMessage.removeListener(listener);
  }, []);

  // Salva a chave de IA no localStorage quando muda
  useEffect(() => {
    try {
      localStorage.setItem('vizzion_garimpo_ai_key', aiKey || '');
    } catch (_) {}
  }, [aiKey]);

  // Log local do painel para eventos do garimpo MELI
  const vlogMeli = (msg: string) => {
    setMeliLogs((prev) => {
      const entry = `[${new Date().toLocaleTimeString('pt-BR')}] [Painel] ${msg}`;
      return [entry, ...prev].slice(0, 200);
    });
  };

  // --------------------------------------------------------------------------
  // PARSER DE MENSAGENS COMPLEXAS (Texto com links encurtados + cupons)
  // --------------------------------------------------------------------------
  const parseComplexOffers = (text: string): { url: string; couponName: string }[] => {
    const linkRegex = /https?:\/\/[^\s"'<>)]+/gi;
    const couponRegex = /(?:🎟️|cupom|c[oó]digo|cod|c[oó]d)\s*[:：=\-–]?\s*\(?([A-Z0-9_-]{4,25})\)?/gi;

    const lines = String(text || '').split(/\r?\n/);
    const results: { url: string; couponName: string }[] = [];

    // Mapeia posições de todos os links e cupons no texto
    type Token = { type: 'link' | 'coupon'; value: string; pos: number };
    const tokens: Token[] = [];

    const linkMatches = [...String(text || '').matchAll(linkRegex)];
    for (const m of linkMatches) {
      let url = m[0].replace(/[),.;\]]+$/, '');
      tokens.push({ type: 'link', value: url, pos: m.index || 0 });
    }

    const couponMatches = [...String(text || '').matchAll(couponRegex)];
    for (const m of couponMatches) {
      tokens.push({ type: 'coupon', value: m[1].toUpperCase(), pos: m.index || 0 });
    }

    tokens.sort((a, b) => a.pos - b.pos);

    // Para cada link, associa o cupom mais próximo no mesmo contexto
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].type !== 'link') continue;
      const url = tokens[i].value;
      const foundCoupons: string[] = [];

      // Procura cupons logo acima do link
      for (let j = i - 1; j >= 0 && tokens[j].type === 'coupon'; j--) {
        foundCoupons.unshift(tokens[j].value);
      }
      // Procura cupons logo abaixo do link
      for (let j = i + 1; j < tokens.length && tokens[j].type === 'coupon'; j++) {
        foundCoupons.push(tokens[j].value);
      }

      const couponName = foundCoupons.length ? foundCoupons.join(' / ') : 'Link adicional';
      results.push({ url, couponName });
    }

    return results;
  };

  // --------------------------------------------------------------------------
  // INICIALIZAÇÃO DA JANELA DE TRABALHO DEDICADA
  // --------------------------------------------------------------------------
  const openWorkWindow = async () => {
    if (!chromeApi?.runtime) throw new Error('Execute dentro da extensão Vizzion no Chrome.');

    setStatus('Abrindo janela dedicada de trabalho com Cupons e Linkbuilder...');
    const res = await new Promise<any>((resolve) => {
      chromeApi.runtime.sendMessage({
        type: 'MELI_OPEN_WORK_WINDOW',
        couponsUrl: 'https://www.mercadolivre.com.br/cupons/filter?most_used=true&source_page=int_coupons_shortcut',
      }, (r: any) => resolve(r));
    });

    if (!res || !res.ok) throw new Error(res?.error || 'Falha ao abrir a janela de trabalho.');

    const winData = {
      windowId: res.windowId,
      couponsTabId: res.couponsTabId,
      linkbuilderTabId: res.linkbuilderTabId,
    };
    setWorkWindow(winData);
    return winData;
  };

  // Helper para enviar mensagens com retry, injeção garantida e espera por resposta
  const sendToTab = async (tabId: number, message: any, scriptFile?: string): Promise<any> => {
    // Aguarda a aba estar completa antes de tentar comunicar
    for (let wait = 0; wait < 40; wait++) {
      try {
        const t = await new Promise<any>((resolve) => {
          chromeApi.tabs.get(tabId, (t: any) => resolve(t));
        });
        if (t && t.status === 'complete') break;
      } catch (_) {}
      await new Promise((r) => setTimeout(r, 500));
    }

    vlogMeli(`sendToTab aba #${tabId}: aguardando injeção do content script...`);

    let lastError: any = null;
    for (let attempt = 1; attempt <= 6; attempt++) {
      try {
        vlogMeli(`sendToTab aba #${tabId}: tentativa ${attempt}/6 de comunicacao`);
        return await chromeApi.tabs.sendMessage(tabId, message);
      } catch (e: any) {
        lastError = e;
        vlogMeli(`sendToTab aba #${tabId}: tentativa ${attempt}/6 falhou: ${e?.message || e}`);
        // Tenta injetar o content script se ainda não estiver carregado
        if (scriptFile) {
          try {
            vlogMeli(`sendToTab aba #${tabId}: injetando ${scriptFile}...`);
            await chromeApi.scripting.executeScript({ target: { tabId }, files: [scriptFile] });
            // Aguarda mais tempo apos injetar para o content script inicializar
            await new Promise((r) => setTimeout(r, 2000));
          } catch (_) {}
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
    throw new Error(`Erro ao conectar com aba #${tabId}: ${lastError?.message || lastError}`);
  };

  const waitTabLoaded = (tabId: number, timeout = 15000) => {
    return new Promise<void>((resolve) => {
      const start = Date.now();
      const check = () => {
        chromeApi.tabs.get(tabId, (t: any) => {
          if (chromeApi.runtime.lastError || !t || t.status === 'complete' || Date.now() - start > timeout) {
            resolve();
          } else {
            setTimeout(check, 400);
          }
        });
      };
      check();
    });
  };

  // --------------------------------------------------------------------------
  // Abrir popup antigo do Coletor MELI (janela flutuante sobre a aba do ML)
  // --------------------------------------------------------------------------
  const openOldPopup = async () => {
    try {
      const popupUrl = chromeApi.runtime.getURL('modules/meli/popup.html');

      // Encontra a janela do Mercado Livre para posicionar o popup próximo a ela
      const mlTabs = await chromeApi.tabs.query({});
      const mlTab = mlTabs.find(
        (t: any) =>
          t.url &&
          !t.url.startsWith(chromeApi.runtime.getURL('')) &&
          /mercadoli(vre\.com\.br|bre\.com)/.test(t.url) &&
          !t.url.includes('/afiliados/linkbuilder')
      );

      let createData: any = {
        url: popupUrl,
        type: 'popup',
        focused: true,
        width: 420,
        height: 700,
      };

      if (mlTab?.windowId !== undefined) {
        const win = await chromeApi.windows.get(mlTab.windowId);
        if (win && typeof win.left === 'number' && typeof win.top === 'number') {
          // Posiciona o popup um pouco à direita da janela do ML
          createData.left = win.left + 50;
          createData.top = win.top + 50;
        }
      }

      await chromeApi.windows.create(createData);
      setStatus('Popup antigo do Coletor MELI aberto próximo à janela do Mercado Livre.');
    } catch (err: any) {
      setStatus(`Erro ao abrir popup antigo: ${err?.message || err}`);
    }
  };

  // --------------------------------------------------------------------------
  // FLUXO PRINCIPAL: INICIAR COLETA + CONVERSÃO (tudo no background)
  // --------------------------------------------------------------------------
  const startMeliFlow = async () => {
    setRunning('meli');
    setIsPaused(false);
    isPausedRef.current = false;
    stopRequestedRef.current = false;

    try {
      const win = await openWorkWindow();

      // Aguarda as duas abas estabilizarem
      setStatus('Aguardando carregamento da janela de trabalho...');
      await waitTabLoaded(win.couponsTabId);
      await waitTabLoaded(win.linkbuilderTabId);

      // Injeta conversor na aba do linkbuilder
      await sendToTab(win.linkbuilderTabId, { action: 'MELI_CHECK_LB_STATUS' }, 'meli/conversor.js').catch(() => {});

      // 1. Vasculha mensagens de texto complexo (se houver) - esses vão para a fila como produtos diretos
      const manualOffers = parseComplexOffers(meliManualText);

      // 2. Inicia TUDO no background: coleta de cupons + raspagem de produtos + paginação + conversão
      setStatus('Iniciando coleta completa via background...');
      const startRes = await new Promise<any>((resolve) => {
        chromeApi.runtime.sendMessage({
          type: 'MELI_START_COLLECTION',
          couponsTabId: win.couponsTabId,
          linkbuilderTabId: win.linkbuilderTabId,
          maxCouponPages,
          maxPagesPerCoupon,
          projectId: meliProjectId,
        }, (r) => resolve(r));
      });

      if (!startRes || !startRes.ok) {
        setStatus(`Erro ao iniciar coleta: ${startRes?.error || 'desconhecido'}`);
        setRunning(null);
        return;
      }

      // Poll de status a cada 2 segundos
      const pollInterval = setInterval(async () => {
        const statusRes = await new Promise<any>((resolve) => {
          chromeApi.runtime.sendMessage({ type: 'MELI_GET_STATUS' }, (r) => resolve(r));
        });

        if (statusRes && statusRes.ok && statusRes.state) {
          const s = statusRes.state;
          setStatus(s.status || 'processando...');
          setStats((prev) => ({
            ...prev,
            totalCollected: s.totalCollected || 0,
            totalConverted: s.totalConverted || 0,
            pendingConversion: s.pendingConversion || 0,
            notEligible: s.notEligible || 0,
          }));
          setCouponsCollectedCount(s.couponIndex || 0);

          if (s.status === 'done' || s.status === 'error' || s.status === 'idle') {
            clearInterval(pollInterval);
            setRunning(null);
            if (s.status === 'error') {
              setStatus(`Erro na coleta: ${s.error || 'desconhecido'}`);
            } else {
              setStatus('✓ Coleta concluída!');
            }
          }
        }
      }, 2000);

    } catch (err: any) {
      setStatus(`Erro no fluxo: ${err?.message || err}`);
    } finally {
      setRunning(null);
    }
  };

  // Executa um lote de 30 no Linkbuilder com tratamento de erros
  const executeConversionBatch = async (linkbuilderTabId: number, batch: MeliProductItem[]): Promise<MeliProductItem[]> => {
    setStatus(`Convertendo lote de ${batch.length} produtos no Linkbuilder...`);
    const urls = batch.map((p) => p.productUrl || p.url);

    try {
      const convRes = await sendToTab(linkbuilderTabId, { action: 'MELI_CONVERT_BATCH', urls }, 'meli/conversor.js');

      if (!convRes || !convRes.ok) {
        // Falha no lote: se foi captcha, pausa
        if (convRes?.captcha) {
          setIsPaused(true);
          isPausedRef.current = true;
          setStatus(convRes.error || 'CAPTCHA detectado no Linkbuilder. Resolva e clique em Retomar.');
        }
        return batch.map((p) => ({ ...p, conversionStatus: 'Erro', conversionError: convRes?.error || 'Falha de comunicação' }));
      }

      const results = Array.isArray(convRes.results) ? convRes.results : [];

      return batch.map((prod, idx) => {
        const res = results[idx];
        if (res && res.status === 'OK' && res.affiliateUrl) {
          return {
            ...prod,
            url: res.affiliateUrl, // Link de afiliado substitui a URL principal
            conversionStatus: 'OK',
            conversionError: undefined,
          };
        } else if (res && res.status === 'Não elegível') {
          return {
            ...prod,
            conversionStatus: 'Não elegível',
            conversionError: res.error || 'Produto não elegível para afiliados',
          };
        } else {
          return {
            ...prod,
            conversionStatus: 'Pendente',
            conversionError: res?.error || 'Erro temporário de conversão',
          };
        }
      });
    } catch (err: any) {
      return batch.map((p) => ({ ...p, conversionStatus: 'Erro', conversionError: String(err?.message || err) }));
    }
  };

  // Pausar / Retomar / Parar
  const handlePause = () => {
    setIsPaused(true);
    isPausedRef.current = true;
    setStatus('Pausado. Clique em Retomar para continuar.');
  };

  const handleResume = () => {
    setIsPaused(false);
    isPausedRef.current = false;
    setStatus('Retomando fluxo...');
  };

  const handleStop = () => {
    stopRequestedRef.current = true;
    setStatus('Parada solicitada. Finalizando etapas em execução...');
  };

  // Exportar CSV
  const handleExportCsv = async () => {
    const list = convertedItems.length ? convertedItems : collectedQueue;
    if (!list.length) throw new Error('Nenhum item na sessão atual para exportar.');

    const headers = [
      'marketplace', 'cupom', 'id', 'nome', 'preco', 'preco_anterior',
      'preco_com_desconto', 'categoria', 'imagem url', 'url', 'link_afiliado', 'status_conversao'
    ];
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;

    const rows = list.map((item) => [
      'Mercado Livre',
      item.couponName || '',
      item.id || '',
      item.title || '',
      item.price ? `R$ ${item.price.toFixed(2).replace('.', ',')}` : '',
      item.oldPrice ? `R$ ${item.oldPrice.toFixed(2).replace('.', ',')}` : '',
      item.discountedPrice ? `R$ ${item.discountedPrice.toFixed(2).replace('.', ',')}` : '',
      item.category || '',
      item.image || '',
      item.productUrl || item.url || '',
      item.conversionStatus === 'OK' ? item.url : '',
      item.conversionStatus || 'Pendente',
    ].map(esc).join(';'));

    const csvContent = '\uFEFF' + [headers.map(esc).join(';'), ...rows].join('\r\n');
    chromeApi.runtime.sendMessage({
      type: 'MELI_DOWNLOAD_CSV',
      csv: csvContent,
      filename: `Coletor_mercadolivre_${new Date().toISOString().slice(0, 10)}.csv`,
    });
    setStatus('✓ Planilha CSV gerada e enviada para download.');
  };

  // Adicionar à vitrine do projeto
  const handleImportToProject = () => {
    const ready = convertedItems.filter((i) => i.conversionStatus === 'OK');
    if (!ready.length) throw new Error('Nenhum produto com link de afiliado convertido pronto.');
    onImportProducts(ready, 'append');
    registerResult('Mercado Livre', ready.length);
    setStatus(`✓ ${ready.length} produtos adicionados com sucesso ao catálogo do projeto!`);
  };

  // Garimpo via Shopee API
  const runShopee = async () => {
    if (!credentials.shopeeAppId || !credentials.shopeeSecret) {
      setStatus('Preencha o App ID e o Secret da Shopee antes de garimpar.');
      return;
    }
    setRunning('shopee');
    setStatus('Consultando a Open API da Shopee...');
    try {
      const token = localStorage.getItem('vizzion_supabase_access_token') || '';
      const response = await fetch('https://ttytmrjqjkdqeksyoxts.supabase.co/functions/v1/vizzion-api/garimpo/shopee', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ appId: credentials.shopeeAppId, secret: credentials.shopeeSecret, projectId: selectedProjectId }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error || `A Shopee recusou a consulta (HTTP ${response.status}).`);
      const items = Array.isArray(data?.products) ? data.products : [];
      onImportProducts(items, 'append');
      registerResult('Shopee Open API', items.length);
      setStatus(`✓ ${items.length} produtos garimpados da Shopee adicionados ao catálogo.`);
    } catch (error: any) {
      setStatus(error?.message || 'Falha no garimpo da Shopee.');
    } finally {
      setRunning(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="p-5 rounded-2xl bg-[#121922] border border-[#1f2b3a] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Compass className="w-5 h-5 text-[#13e1d3]" />
            <h1 className="text-xl font-bold text-white">Garimpo & Atualização</h1>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Motor de coleta em janela dedicada, conversão paralela em lotes de 30 e sincronização de 500 itens.
          </p>
        </div>
        <span className="px-3 py-1.5 rounded-xl bg-[#13e1d3]/10 border border-[#13e1d3]/30 text-[#13e1d3] text-xs font-bold w-fit">
          Projeto ativo: {selectedProjectId === 'proj-vizzion' ? 'Projeto Vizzion' : selectedProjectId}
        </span>
      </div>

      {status && (
        <div className="p-3.5 rounded-xl bg-[#142333] border border-[#13e1d3]/40 text-[#7ee8dd] text-xs font-medium flex items-center justify-between">
          <span>{status}</span>
          {isPaused && (
            <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold uppercase text-[10px]">
              Pausado
            </span>
          )}
        </div>
      )}

      {/* Cards Principais */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Card Mercado Livre */}
        <div className="rounded-2xl bg-[#121922] border border-[#1f2b3a] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <ExternalLink className="w-4 h-4 text-yellow-400" />
              <h3 className="text-sm font-bold text-white">Mercado Livre (Janela Dedicada)</h3>
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-yellow-400/10 border border-yellow-400/30 text-yellow-300 uppercase">
              Motor 2.0
            </span>
          </div>

          {/* Painel de Contadores */}
          <div className="p-2.5 rounded-xl bg-[#0c1219] border border-slate-800 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-slate-300 text-xs font-medium">
              <Compass className="w-3 h-3 text-[#13e1d3]" />
              Cupons coletados na página
            </span>
            <div className="text-lg font-bold text-blue-400">{couponsCollectedCount}</div>
          </div>
          <div className="grid grid-cols-4 gap-2 text-center">
            <div className="p-2.5 rounded-xl bg-[#0c1219] border border-slate-800">
              <div className="text-lg font-bold text-white">{stats.totalCollected}</div>
              <div className="text-[10px] text-slate-400">coletados</div>
            </div>
            <div className="p-2.5 rounded-xl bg-[#0c1219] border border-slate-800">
              <div className="text-lg font-bold text-emerald-400">{stats.totalConverted}</div>
              <div className="text-[10px] text-slate-400">com link</div>
            </div>
            <div className="p-2.5 rounded-xl bg-[#0c1219] border border-slate-800">
              <div className="text-lg font-bold text-amber-400">{stats.pendingConversion}</div>
              <div className="text-[10px] text-slate-400">na fila (30)</div>
            </div>
            <div className="p-2.5 rounded-xl bg-[#0c1219] border border-slate-800">
              <div className="text-lg font-bold text-rose-400">{stats.notEligible}</div>
              <div className="text-[10px] text-slate-400">não elegíveis</div>
            </div>
          </div>

          {/* Status da Janela */}
          {workWindow && (
            <div className="p-2.5 rounded-xl bg-[#0c1219] border border-slate-800 text-xs flex items-center justify-between text-slate-300">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                Janela de trabalho ativa (ID: {workWindow.windowId})
              </span>
              <span className="text-[10px] text-slate-500">Abas #{workWindow.couponsTabId} / #{workWindow.linkbuilderTabId}</span>
            </div>
          )}

          {/* Configurações de Entrada */}
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Projeto de destino</label>
                <select
                  value={meliProjectId}
                  onChange={(e) => setMeliProjectId(e.target.value)}
                  className="w-full bg-[#18222e] border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white"
                >
                  {projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.parentId ? '↳ ' : ''}{project.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Páginas de cupons:</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={maxCouponPages}
                  onChange={(e) => setMaxCouponPages(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
                  className="w-full bg-[#18222e] border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white"
                />
              </div>

              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Máx. páginas por cupom:</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={maxPagesPerCoupon}
                  onChange={(e) => setMaxPagesPerCoupon(Math.max(1, Math.min(100, Number(e.target.value) || 5)))}
                  className="w-full bg-[#18222e] border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white"
                />
              </div>

              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Chave Gemini (self-healing seletores):</label>
                <input
                  type="password"
                  value={aiKey}
                  onChange={(e) => setAiKey(e.target.value)}
                  placeholder="Chave do Gemini para gerar seletores alternativos"
                  className="w-full bg-[#18222e] border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white"
                />
              </div>

              {/* Importação de planilha do coletor antigo */}
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Importar planilha do coletor antigo (CSV 12 colunas):</label>
                <input
                  type="file"
                  accept=".csv"
                  onChange={handleOldCsvImport}
                  className="w-full bg-[#18222e] border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white"
                />
                {oldCsvFile && (
                  <div className="mt-1 p-2 rounded bg-[#1f2b3a] border border-slate-700 text-xs text-[#13e1d3]">
                    {oldCsvFile.name} — {oldCsvImported.length} produtos importados
                  </div>
                )}
              </div>

              {/* Popup antigo (janela flutuante sobre a aba do ML) */}
              <div>
                <button
                  type="button"
                  onClick={openOldPopup}
                  className="w-full bg-[#1f2b3a] border border-slate-600 rounded-lg px-2 py-2 text-xs text-white hover:bg-[#2a3a4a] flex items-center justify-center gap-2"
                >
                  <ExternalLink className="w-3 h-3" /> Abrir popup antigo do Coletor MELI
                </button>
                <p className="text-[10px] text-slate-600 mt-1">
                  Abre a janela flutuante antiga sobre a aba do Mercado Livre. Deixe a lista de cupons e o Linkbuilder abertos na mesma janela.
                </p>
              </div>
            </div>

            <div>
              <label className="text-[11px] text-slate-400 block mb-1">
                Texto complexo de ofertas (WhatsApp / Telegram)
              </label>
              <textarea
                value={meliManualText}
                onChange={(e) => setMeliManualText(e.target.value)}
                placeholder="Cole aqui textos com links encurtados e cupons. O sistema extrai e associa automaticamente..."
                rows={4}
                className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder:text-slate-600 resize-y"
              />
            </div>

            {/* Ações de Controle */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={startMeliFlow}
                disabled={running === 'meli'}
                className="py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
              >
                <Play className="w-3.5 h-3.5" /> Iniciar
              </button>

              {isPaused ? (
                <button
                  type="button"
                  onClick={handleResume}
                  className="py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Retomar
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handlePause}
                  disabled={running !== 'meli'}
                  className="py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Pause className="w-3.5 h-3.5" /> Pausar
                </button>
              )}

              <button
                type="button"
                onClick={handleStop}
                disabled={running !== 'meli'}
                className="py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" /> Parar
              </button>
            </div>

            {/* Ações de Entrega */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={handleImportToProject}
                className="py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:opacity-90 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
              >
                <Layers className="w-3.5 h-3.5" /> Adicionar à Vitrine ({stats.totalConverted})
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="py-2.5 rounded-xl bg-gradient-to-r from-[#1768ff] to-[#13e1d3] hover:opacity-90 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
              >
                <Download className="w-3.5 h-3.5" /> Baixar Planilha CSV
              </button>
            </div>
          </div>
        </div>

        {/* Card Shopee */}
        <div className="rounded-2xl bg-[#121922] border border-[#1f2b3a] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-4 h-4 text-orange-400" />
              <h3 className="text-sm font-bold text-white">API de Afiliados Shopee</h3>
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-300 uppercase">
              Ferramenta fixa
            </span>
          </div>

          <p className="text-xs text-slate-400">
            Busca produtos em oferta via Open API Shopee (app_id + secret configurados abaixo).
          </p>

          <div className="space-y-3">
            <div>
              <label className="text-xs text-slate-400 block mb-1">Shopee App ID (Partner)</label>
              <input
                type="password"
                value={credentials.shopeeAppId || ''}
                onChange={(e) => saveCredentials({ ...credentials, shopeeAppId: e.target.value })}
                placeholder="Fica salvo apenas neste navegador"
                className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder:text-slate-600"
              />
            </div>

            <div>
              <label className="text-xs text-slate-400 block mb-1">Shopee Secret (Partner)</label>
              <input
                type="password"
                value={credentials.shopeeSecret || ''}
                onChange={(e) => saveCredentials({ ...credentials, shopeeSecret: e.target.value })}
                placeholder="Fica salvo apenas neste navegador"
                className="w-full bg-[#18222e] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder:text-slate-600"
              />
            </div>

            <button
              type="button"
              onClick={runShopee}
              disabled={running === 'shopee'}
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#1768ff] to-[#13e1d3] text-white text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer shadow-sm"
            >
              <RefreshCw className={`w-4 h-4 ${running === 'shopee' ? 'animate-spin' : ''}`} />
              {running === 'shopee' ? 'Garimpando...' : 'Garimpar agora (Shopee)'}
            </button>
          </div>
        </div>
      </div>

      {/* Logs do coletor MELI */}
      <div className="rounded-2xl bg-[#121922] border border-[#1f2b3a] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-white uppercase tracking-wider">Logs do coletor MELI</h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMeliLogs([])}
              className="px-2 py-1 rounded bg-[#1f2b3a] border border-slate-700 text-xs text-slate-400 hover:text-white"
            >
              Limpar
            </button>
            <button
              type="button"
              onClick={() => setShowLogs(!showLogs)}
              className="px-2 py-1 rounded bg-[#1f2b3a] border border-slate-700 text-xs text-slate-400 hover:text-white"
            >
              {showLogs ? 'Ocultar' : 'Exibir logs'}
            </button>
          </div>
        </div>
        {showLogs && meliLogs.length > 0 ? (
          <div className="rounded-xl bg-[#0c1219] border border-slate-800 overflow-hidden">
            <div className="overflow-y-auto max-h-64 p-2 text-xs font-mono text-[#a5f3fc] space-y-1">
              {meliLogs.map((log, i) => (
                <div key={i} className="break-all whitespace-pre-wrap">{log}</div>
              ))}
            </div>
          </div>
        ) : (
          meliLogs.length === 0 && (
            <div className="p-4 text-xs text-slate-500 text-center">Sem logs do coletor ainda. Inicie o garimpo para ver os eventos.</div>
          )
        )}
      </div>

      {/* Histórico de Garimpos */}
      <div className="rounded-2xl bg-[#121922] border border-[#1f2b3a] p-5 space-y-3">
        <h3 className="text-sm font-bold text-white uppercase tracking-wider">Histórico de garimpos</h3>
        <div className="divide-y divide-[#1f2b3a] rounded-xl border border-[#1f2b3a] overflow-hidden">
          {lastResults.length === 0 ? (
            <div className="p-4 text-xs text-slate-500 text-center">Nenhum garimpo executado ainda.</div>
          ) : (
            lastResults.map((item, index) => (
              <div key={index} className="p-3 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-white font-semibold">{item.source}</span>
                </div>
                <div className="text-slate-400">{item.count} itens · {item.at}</div>
              </div>
            ))
          )}
        </div>
        <p className="text-[11px] text-slate-500">Catálogo atual: {products.length} produtos no painel.</p>
      </div>
    </div>
  );
};
