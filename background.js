// Service worker: Vizzion Centro de Comando
// - Abre/foca o painel ao clicar no ícone.
// - Relógios CC_SLEEP / CC_ALARM para content scripts.
// - Conexão admin remota (ADMIN_CONNECT).
// - Orquestração do coletor MELI (paginação + raspagem de produtos).
chrome.action.onClicked.addListener(async (tab) => {
  const url = chrome.runtime.getURL('dist/index.html');
  const existing = (await chrome.tabs.query({ url })).find((t) => t.windowId === tab.windowId);
  if (existing) {
    await chrome.tabs.update(existing.id, { active: true });
  } else {
    await chrome.tabs.create({ url, windowId: tab.windowId });
  }
});

// Relógio para content scripts em abas ocultas (ver CC.sleep em common.js).
chrome.runtime.onMessage.addListener((m, _sender, send) => {
  if (m && m.type === 'CC_SLEEP') {
    setTimeout(() => send({ ok: true }), Math.min(Number(m.ms) || 0, 20000));
    return true;
  }
  // Relógio sem throttle para content scripts em abas de segundo plano.
  if (m && m.type === 'CC_ALARM') {
    const ms = Math.min(Number(m.ms) || 0, 60000);
    setTimeout(() => send({ ok: true, remaining: 0 }), ms);
    return true;
  }
  return false;
});

// Conexão admin remota: repassa ao painel e confirma ao content script do WhatsApp.
chrome.runtime.onMessage.addListener((m, _sender, send) => {
  if (!m || m.type !== 'ADMIN_CONNECT') return;
  let done = false;
  const relay = (pageTabs) => {
    const target = pageTabs.find((t) => t.id != null);
    if (!target) return send({ ok: false, error: 'Painel Vizzion não está aberto.' });
    chrome.tabs.sendMessage(target.id, { type: 'ADMIN_CONNECT', email: m.email, pin: m.pin, phone: m.phone, chat: m.chat }, (response) => {
      if (done) return;
      done = true;
      send(response || { ok: false, error: 'O painel não respondeu à conexão admin.' });
    });
  };
  chrome.tabs.query({ url: chrome.runtime.getURL('dist/index.html') }, (tabs) => {
    if (tabs && tabs.length) return relay(tabs);
    chrome.tabs.query({ url: chrome.runtime.getURL('app.html') }, (oldTabs) => relay(oldTabs || []));
  });
  setTimeout(() => { if (!done) { done = true; send({ ok: false, error: 'Painel Vizzion não respondeu. Abra o painel e tente novamente.' }); } }, 8000);
  return true;
});

// --------------------------------------------------------------------------
// Injeção automática do coletor MELI em toda navegação de Mercado Livre.
// --------------------------------------------------------------------------
const MELI_HOSTS = ['mercadolivre.com.br', 'mercadolibre.com'];
function isMeliTab(url) {
  try {
    return MELI_HOSTS.some((h) => url.includes(h));
  } catch (_) { return false; }
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete' || !tab?.url) return;
  if (!isMeliTab(tab.url)) return;
  if (tab.url.includes('/afiliados/linkbuilder')) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['meli/coletor.js'],
    });
  } catch (_) {}
});

// --------------------------------------------------------------------------
// STATE DE CONTROLE DA COLETA MELI (armazenado em memória do SW)
// --------------------------------------------------------------------------
let meliState = {
  active: false,
  stopRequested: false,
  couponsTabId: null,
  linkbuilderTabId: null,
  couponQueue: [],        // { url, couponName }
  couponIndex: 0,
  pageNum: 1,
  maxPagesPerCoupon: 5,
  allProducts: [],        // { ...product, couponName, projectId }
  pendingConversion: [],
  totalCollected: 0,
  totalConverted: 0,
  notEligible: 0,
  status: 'idle',         // idle | collecting | converting | done | error
  error: null,
};

function saveState() {
  // Persiste no storage para o painel ler
  chrome.storage.local.set({ meliCollectorState: meliState });
}

function setStatus(status, error) {
  meliState.status = status;
  meliState.error = error || null;
  saveState();
}

// --------------------------------------------------------------------------
// HELPER: aguardar content script responder na aba
// --------------------------------------------------------------------------
async function waitForContentScript(tabId, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await new Promise((resolve) => {
        chrome.tabs.sendMessage(tabId, { action: 'MELI_PING' }, (r) => resolve(r));
      });
      if (res && res.ok) return true;
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

// --------------------------------------------------------------------------
// HELPER: navegar aba para URL e aguardar content script
// --------------------------------------------------------------------------
async function navigateAndWait(tabId, url, timeoutMs = 15000) {
  await new Promise((resolve, reject) => {
    chrome.tabs.update(tabId, { url }, (t) => {
      if (chrome.runtime.lastError || !t) reject(chrome.runtime.lastError || new Error('tabs.update falhou'));
      else resolve(t);
    });
  });
  await new Promise((r) => setTimeout(r, 2500));
  return await waitForContentScript(tabId, timeoutMs);
}

// --------------------------------------------------------------------------
// ORQUESTRADOR PRINCIPAL DA COLETA MELI
// --------------------------------------------------------------------------
async function runMeliCollection(msg) {
  if (meliState.active) {
    sendResponse({ ok: false, error: 'Coleta já em andamento.' });
    return;
  }

  const {
    couponsTabId,
    linkbuilderTabId,
    couponQueue,
    projectId,
    maxPagesPerCoupon = 5,
  } = msg;

  meliState = {
    active: true,
    stopRequested: false,
    couponsTabId,
    linkbuilderTabId,
    couponQueue,
    couponIndex: 0,
    pageNum: 1,
    maxPagesPerCoupon,
    allProducts: [],
    pendingConversion: [],
    totalCollected: 0,
    totalConverted: 0,
    notEligible: 0,
    status: 'collecting',
    error: null,
  };
  saveState();

  try {
    // Garante que o content script esteja injetado na aba de cupons
    await waitForContentScript(couponsTabId, 15000);

    for (let ci = meliState.couponIndex; ci < meliState.couponQueue.length; ci++) {
      if (meliState.stopRequested) break;

      const target = meliState.couponQueue[ci];
      meliState.couponIndex = ci;
      meliState.pageNum = 1;
      saveState();

      setStatus(`coletando cupom ${ci + 1}/${meliState.couponQueue.length}: "${target.couponName}"`);

      // Navega a aba de cupons para a URL do cupom
      const ok = await navigateAndWait(couponsTabId, target.url, 15000);
      if (!ok) {
        setStatus(`erro`, `Não foi possível injetar coletor na aba de cupons (${target.url})`);
        break;
      }

      // Percorre a paginação completa de produtos deste cupom
      while (!meliState.stopRequested && meliState.pageNum <= meliState.maxPagesPerCoupon) {
        // Raspagem da página atual
        const scrapeRes = await new Promise((resolve) => {
          chrome.tabs.sendMessage(
            couponsTabId,
            { action: 'MELI_SCRAPE_PRODUCTS', couponName: target.couponName },
            (r) => resolve(r)
          );
        });

        if (scrapeRes && scrapeRes.ok && Array.isArray(scrapeRes.products)) {
          const newProducts = scrapeRes.products.map((p) => ({
            ...p,
            projectId,
            couponName: target.couponName,
            conversionStatus: 'Pendente',
          }));
          meliState.allProducts = [...meliState.allProducts, ...newProducts];
          meliState.pendingConversion = [...meliState.pendingConversion, ...newProducts];
          meliState.totalCollected = meliState.allProducts.length;
          saveState();

          // Conversão contínua em lotes de 30
          while (meliState.pendingConversion.length >= 30 && !meliState.stopRequested) {
            const batch = meliState.pendingConversion.splice(0, 30);
            const convertedBatch = await executeConversionBatch(linkbuilderTabId, batch);
            meliState.allConverted = [...(meliState.allConverted || []), ...convertedBatch];
            meliState.totalConverted = (meliState.allConverted || []).filter((i) => i.conversionStatus === 'OK').length;
            meliState.notEligible = (meliState.allConverted || []).filter((i) => i.conversionStatus === 'Não elegível').length;
            saveState();
          }
        }

        // Paginação: buscar próxima URL
        const nextPageRes = await new Promise((resolve) => {
          chrome.tabs.sendMessage(
            couponsTabId,
            { action: 'MELI_GET_NEXT_PAGE_URL' },
            (r) => resolve(r)
          );
        });

        if (nextPageRes && nextPageRes.ok && nextPageRes.nextPageUrl) {
          meliState.pageNum++;
          saveState();
          const navigated = await navigateAndWait(couponsTabId, nextPageRes.nextPageUrl, 15000);
          if (!navigated) {
            setStatus(`erro`, `Não foi possível navegar para próxima página do cupom "${target.couponName}"`);
            break;
          }
        } else {
          break; // Fim da paginação deste cupom
        }
      }
    }

    // Converte produtos restantes
    setStatus('convertendo produtos restantes...');
    while (meliState.pendingConversion.length > 0 && !meliState.stopRequested) {
      const batch = meliState.pendingConversion.splice(0, 30);
      const convertedBatch = await executeConversionBatch(linkbuilderTabId, batch);
      meliState.allConverted = [...(meliState.allConverted || []), ...convertedBatch];
      meliState.totalConverted = (meliState.allConverted || []).filter((i) => i.conversionStatus === 'OK').length;
      meliState.notEligible = (meliState.allConverted || []).filter((i) => i.conversionStatus === 'Não elegível').length;
      saveState();
    }

    setStatus('done');
  } catch (err) {
    setStatus('error', String(err?.message || err));
  } finally {
    meliState.active = false;
    saveState();
  }
}

// --------------------------------------------------------------------------
// EXECUÇÃO DE CONVERSÃO via linkbuilder
// --------------------------------------------------------------------------
async function executeConversionBatch(tabId, batch) {
  const results = [];
  for (const item of batch) {
    try {
      const convRes = await new Promise((resolve) => {
        chrome.tabs.sendMessage(
          tabId,
          { action: 'MELI_CONVERT', productUrl: item.url, couponName: item.couponName },
          (r) => resolve(r)
        );
      });
      if (convRes && convRes.ok) {
        results.push({ ...item, conversionStatus: 'OK', affiliateLink: convRes.affiliateLink || convRes.url });
      } else {
        results.push({ ...item, conversionStatus: 'Não elegível' });
      }
    } catch (_) {
      results.push({ ...item, conversionStatus: 'Erro' });
    }
  }
  return results;
}

// --------------------------------------------------------------------------
// LISTENER PRINCIPAL DO BACKGROUND (MELI_*)
// --------------------------------------------------------------------------
chrome.runtime.onMessage.addListener((m, sender, sendResponse) => {
  if (!m || !m.type || !m.type.startsWith('MELI_')) return false;

  // 1. Abre a Janela de Trabalho dedicada com as duas abas
  if (m.type === 'MELI_OPEN_WORK_WINDOW') {
    (async () => {
      try {
        const couponsUrl = m.couponsUrl || 'https://www.mercadolivre.com.br/cupons/filter?most_used=true&source_page=int_coupons_shortcut';
        const lbUrl = 'https://www.mercadolivre.com.br/afiliados/linkbuilder';

        const win = await chrome.windows.create({
          url: [couponsUrl, lbUrl],
          type: 'normal',
          focused: true,
          width: 1200,
          height: 800,
        });

        await new Promise((r) => setTimeout(r, 1500));
        const tabs = await chrome.tabs.query({ windowId: win.id });
        const couponsTab = tabs.find((t) => (t.url || '').includes('/cupons')) || tabs[0];
        const lbTab = tabs.find((t) => (t.url || '').includes('/afiliados/linkbuilder')) || tabs[1];

        sendResponse({
          ok: true,
          windowId: win.id,
          couponsTabId: couponsTab?.id,
          linkbuilderTabId: lbTab?.id,
        });
      } catch (err) {
        sendResponse({ ok: false, error: String(err?.message || err) });
      }
    })();
    return true;
  }

  // 2. Inicia a coleta completa (orquestrada pelo background)
  if (m.type === 'MELI_START_COLLECTION') {
    runMeliCollection(m);
    sendResponse({ ok: true, message: 'Coleta iniciada pelo background.' });
    return true;
  }

  // 3. Para a coleta
  if (m.type === 'MELI_STOP_COLLECTION') {
    meliState.stopRequested = true;
    sendResponse({ ok: true, message: 'Parada solicitada.' });
    return true;
  }

  // 4. Obter status atual
  if (m.type === 'MELI_GET_STATUS') {
    sendResponse({ ok: true, state: meliState });
    return true;
  }

  // 5. Download seguro de CSV
  if (m.type === 'MELI_DOWNLOAD_CSV') {
    (async () => {
      try {
        const dataUrl = 'data:text/csv;charset=utf-8,' + encodeURIComponent(m.csv || '');
        const filename = m.filename || `Coletor_mercadolivre_${Date.now()}.csv`;
        const downloadId = await chrome.downloads.download({
          url: dataUrl,
          filename,
          saveAs: false,
          conflictAction: 'uniquify',
        });
        sendResponse({ ok: true, downloadId });
      } catch (err) {
        sendResponse({ ok: false, error: String(err?.message || err) });
      }
    })();
    return true;
  }

  // 6. Foca uma aba ou janela específica
  if (m.type === 'MELI_ACTIVATE_TAB') {
    if (m.tabId) {
      chrome.tabs.update(m.tabId, { active: true }, () => sendResponse({ ok: true }));
      return true;
    }
  }

  return false;
});
