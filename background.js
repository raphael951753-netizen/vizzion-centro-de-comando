// Service worker: Vizzion Centro de Comando
// - Abre/foca o painel ao clicar no ícone.
// - Relógios CC_SLEEP / CC_ALARM para content scripts.
// - Conexão admin remota (ADMIN_CONNECT).
// - Orquestração do coletor MELI com aba dedicada por cupom.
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
// STATE DE CONTROLE DA COLETA MELI (memória do SW + storage para o painel)
// --------------------------------------------------------------------------
let meliState = {
  active: false,
  stopRequested: false,
  linkbuilderTabId: null,
  couponQueue: [],        // { url, couponName }
  couponIndex: 0,
  maxPagesPerCoupon: 5,
  allConverted: [],       // { ...product, conversionStatus, affiliateLink }
  totalCollected: 0,
  totalConverted: 0,
  pendingConversion: 0,
  notEligible: 0,
  status: 'idle',         // idle | collecting | converting | done | error
  error: null,
  currentCoupon: '',
};

function saveState() {
  chrome.storage.local.set({ meliCollectorState: meliState });
}

function setStatus(status, error) {
  meliState.status = status;
  meliState.error = error || null;
  saveState();
}

// --------------------------------------------------------------------------
// HELPER: injetar coletor explicitamente em uma aba do Mercado Livre
// --------------------------------------------------------------------------
async function injectCollector(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['meli/coletor.js'],
    });
    return true;
  } catch (e) {
    return false;
  }
}

// --------------------------------------------------------------------------
// HELPER: coletar cupons da aba de cupons
// --------------------------------------------------------------------------
async function collectCouponsFromTab(tabId, maxPages) {
  const allCoupons = [];
  const seenUrls = new Set();

  for (let page = 1; page <= maxPages; page++) {
    // Aguarda content script
    const ready = await waitForContentScript(tabId, 15000);
    if (!ready) break;

    // Chama MELI_GET_COUPONS
    const res = await new Promise((resolve) => {
      chrome.tabs.sendMessage(tabId, { action: 'MELI_GET_COUPONS' }, (r) => resolve(r));
    });

    if (res && res.ok && Array.isArray(res.coupons)) {
      for (const c of res.coupons) {
        if (c.targetUrl && !seenUrls.has(c.targetUrl)) {
          seenUrls.add(c.targetUrl);
          allCoupons.push({ url: c.targetUrl, couponName: c.couponName });
        }
      }
    }

    // Se não é a última página, navega para próxima página de cupons
    if (page < maxPages) {
      const nextRes = await new Promise((resolve) => {
        chrome.tabs.sendMessage(tabId, { action: 'MELI_CLICK_NEXT_PAGE' }, (r) => resolve(r));
      });
      if (!nextRes || !nextRes.ok) break;
      await new Promise((r) => setTimeout(r, 3500));
    }
  }

  return allCoupons;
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
// EXECUÇÃO DE CONVERSÃO via linkbuilder (lote de 30)
// --------------------------------------------------------------------------
async function executeConversionBatch(tabId, batch) {
  const urls = batch.map((p) => p.productUrl || p.url);
  const convRes = await new Promise((resolve) => {
    chrome.tabs.sendMessage(
      tabId,
      { action: 'MELI_CONVERT_BATCH', urls },
      (r) => resolve(r)
    );
  });

  const results = [];
  if (convRes && convRes.ok && Array.isArray(convRes.results)) {
    batch.forEach((prod, idx) => {
      const res = convRes.results[idx];
      if (res && res.status === 'OK' && res.affiliateUrl) {
        results.push({ ...prod, conversionStatus: 'OK', affiliateLink: res.affiliateUrl });
      } else if (res && res.status === 'Não elegível') {
        results.push({ ...prod, conversionStatus: 'Não elegível', conversionError: res.error || 'Produto não elegível para afiliados' });
      } else {
        results.push({ ...prod, conversionStatus: 'Pendente', conversionError: res?.error || 'Erro temporário de conversão' });
      }
    });
  } else {
    // Falha geral no lote
    batch.forEach((prod) => {
      results.push({ ...prod, conversionStatus: 'Erro', conversionError: convRes?.error || 'Falha de comunicação com linkbuilder' });
    });
  }
  return results;
}

// --------------------------------------------------------------------------
// PROCESSAMENTO DE UM CUPOM (aba dedicada)
// --------------------------------------------------------------------------
async function processOneCoupon(tabId, target, projectId, maxPagesPerCoupon) {
  const allProducts = [];
  let pageNum = 1;

  // Navega para a URL do cupom
  const ok = await navigateAndWait(tabId, target.url, 15000);
  if (!ok) {
    throw new Error(`Não foi possível carregar a página do cupom "${target.couponName}"`);
  }

  while (pageNum <= maxPagesPerCoupon) {
    // Raspagem da página atual
    const scrapeRes = await new Promise((resolve) => {
      chrome.tabs.sendMessage(
        tabId,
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
      allProducts.push(...newProducts);

      // Atualiza estatísticas
      meliState.totalCollected = allProducts.length;
      meliState.pendingConversion = allProducts.filter((p) => p.conversionStatus === 'Pendente').length;
      saveState();
    }

    // Buscar próxima URL de paginação
    const nextPageRes = await new Promise((resolve) => {
      chrome.tabs.sendMessage(
        tabId,
        { action: 'MELI_GET_NEXT_PAGE_URL' },
        (r) => resolve(r)
      );
    });

    if (nextPageRes && nextPageRes.ok && nextPageRes.nextPageUrl) {
      pageNum++;
      const navigated = await navigateAndWait(tabId, nextPageRes.nextPageUrl, 15000);
      if (!navigated) break;
    } else {
      break; // Fim da paginação deste cupom
    }
  }

  return allProducts;
}

// --------------------------------------------------------------------------
// ORQUESTRADOR PRINCIPAL: abre uma aba por cupom
// --------------------------------------------------------------------------
async function runMeliCollection(msg) {
  if (meliState.active) {
    chrome.runtime.lastError = 'Coleta já em andamento.';
    return;
  }

  const {
    couponsTabId,
    linkbuilderTabId,
    maxCouponPages,
    projectId,
    maxPagesPerCoupon = 5,
  } = msg;

  meliState = {
    active: true,
    stopRequested: false,
    linkbuilderTabId,
    couponQueue: [],
    couponIndex: 0,
    maxPagesPerCoupon,
    allConverted: [],
    totalCollected: 0,
    totalConverted: 0,
    pendingConversion: 0,
    notEligible: 0,
    status: 'collecting',
    error: null,
    currentCoupon: '',
  };
  saveState();

  try {
    // Fase 1: coletar cupons na aba de cupons
    setStatus('coletando cupons na página de cupons...');
    await injectCollector(couponsTabId);
    const coupons = await collectCouponsFromTab(couponsTabId, maxCouponPages || 1);
    meliState.couponQueue = coupons;
    saveState();

    if (coupons.length === 0) {
      setStatus('done');
      return;
    }

    setStatus(`encontrados ${coupons.length} cupons. Iniciando coleta de produtos...`);

    // Fase 2: para cada cupom, abrir aba dedicada, raspar produtos, converter
    for (let ci = meliState.couponIndex; ci < meliState.couponQueue.length; ci++) {
      if (meliState.stopRequested) break;

      const target = meliState.couponQueue[ci];
      meliState.couponIndex = ci;
      meliState.currentCoupon = target.couponName;
      setStatus(`coletando cupom ${ci + 1}/${meliState.couponQueue.length}: "${target.couponName}"`);

      // Abre aba dedicada para este cupom
      let tab;
      try {
        tab = await chrome.tabs.create({
          url: target.url,
          active: false,
        });
      } catch (e) {
        throw new Error(`Não foi possível abrir aba para o cupom "${target.couponName}": ${e?.message || e}`);
      }

      // Aguarda o content script injetar automaticamente (via matches do manifest)
      const scriptReady = await waitForContentScript(tab.id, 15000);
      if (!scriptReady) {
        // Tenta injetar explicitamente
        const injected = await injectCollector(tab.id);
        if (!injected) {
          try { await chrome.tabs.remove(tab.id); } catch (_) {}
          throw new Error(`Content script não injetado na aba do cupom "${target.couponName}"`);
        }
      }

      // Processa a paginação completa deste cupom
      const products = await processOneCoupon(tab.id, target, projectId, maxPagesPerCoupon);

      // Fecha a aba deste cupom
      try { await chrome.tabs.remove(tab.id); } catch (_) {}

      // Converte produtos deste cupom em lotes de 30
      let pending = [...products];
      while (pending.length > 0 && !meliState.stopRequested) {
        const batch = pending.splice(0, 30);
        const convertedBatch = await executeConversionBatch(meliState.linkbuilderTabId, batch);
        meliState.allConverted = [...meliState.allConverted, ...convertedBatch];
        meliState.totalConverted = meliState.allConverted.filter((i) => i.conversionStatus === 'OK').length;
        meliState.notEligible = meliState.allConverted.filter((i) => i.conversionStatus === 'Não elegível').length;
        meliState.pendingConversion = pending.length;
        saveState();
      }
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

  // 2. Inicia a coleta completa (orquestrada pelo background, uma aba por cupom)
  if (m.type === 'MELI_START_COLLECTION') {
    runMeliCollection(m);
    sendResponse({ ok: true, message: 'Coleta iniciada pelo background (uma aba por cupom).' });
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
