// Service worker: Vizzion Centro de Comando
// - Abre/foca o painel ao clicar no ícone.
// - Relógios CC_SLEEP / CC_ALARM para content scripts.
// - Conexão admin remota (ADMIN_CONNECT).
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
// Garante que o content script esteja disponível mesmo após tabs.update
// (navegação de paginação), onde o script injetado via matches é descarregado.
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
  if (tab.url.includes('/afiliados/linkbuilder')) return; // usa conversor.js, não coletor
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['meli/coletor.js'],
    });
  } catch (_) {
    // Injeção pode falhar se a aba não permitir (ex: about:blank, extensões internas)
  }
});

// ==========================================================================
// SERVIÇOS DO COLETOR + CONVERSOR MELI (Janela de Trabalho e Downloads)
// ==========================================================================
chrome.runtime.onMessage.addListener((m, _sender, send) => {
  if (!m || !m.type || !m.type.startsWith('MELI_')) return false;

  // 1. Abre a Janela de Trabalho dedicada com as duas abas
  if (m.type === 'MELI_OPEN_WORK_WINDOW') {
    (async () => {
      try {
        const couponsUrl = m.couponsUrl || 'https://www.mercadolivre.com.br/cupons/filter?most_used=true&source_page=int_coupons_shortcut';
        const lbUrl = 'https://www.mercadolivre.com.br/afiliados/linkbuilder';

        // Cria janela independente
        const win = await chrome.windows.create({
          url: [couponsUrl, lbUrl],
          type: 'normal',
          focused: true,
          width: 1200,
          height: 800,
        });

        // Aguarda estabilizar tabs
        await new Promise((r) => setTimeout(r, 1500));
        const tabs = await chrome.tabs.query({ windowId: win.id });
        const couponsTab = tabs.find((t) => (t.url || '').includes('/cupons')) || tabs[0];
        const lbTab = tabs.find((t) => (t.url || '').includes('/afiliados/linkbuilder')) || tabs[1];

        send({
          ok: true,
          windowId: win.id,
          couponsTabId: couponsTab?.id,
          linkbuilderTabId: lbTab?.id,
        });
      } catch (err) {
        send({ ok: false, error: String(err?.message || err) });
      }
    })();
    return true;
  }

  // 2. Download seguro de CSV (sem offscreen document)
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
        send({ ok: true, downloadId });
      } catch (err) {
        send({ ok: false, error: String(err?.message || err) });
      }
    })();
    return true;
  }

  // 3. Foca uma aba ou janela específica
  if (m.type === 'MELI_ACTIVATE_TAB') {
    if (m.tabId) {
      chrome.tabs.update(m.tabId, { active: true }, () => send({ ok: true }));
      return true;
    }
  }

  return false;
});
