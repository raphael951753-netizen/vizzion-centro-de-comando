(() => {
  if (window.__CC_WA_VIDEO_CAPTURE) return;

  const viewerSelector = '[data-testid="media-viewer-modal"]';
  const normalize = (value) => String(value || '').toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const visible = (element) => {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };
  const waitFor = async (probe, timeout, interval = 150) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const result = probe();
      if (result !== null && result !== undefined && result !== false) return result;
      const sleep = window.__CC?.sleep;
      if (typeof sleep !== 'function') throw new Error('O relógio compartilhado da extensão não foi carregado.');
      await sleep(interval);
    }
    return null;
  };
  const actionLabel = (element) => normalize([
    element.getAttribute('aria-label'),
    element.getAttribute('title'),
    element.getAttribute('data-testid'),
    element.getAttribute('data-icon'),
    element.innerText,
    element.textContent,
  ].join(' '));
  const actions = (root = document) => [...new Set([...root.querySelectorAll(
    'button, [role="button"], [role="menuitem"], [aria-label], [title], [data-icon]',
  )].map((element) => element.closest('button, [role="button"], [role="menuitem"]') || element))]
    .filter(visible)
    .map((element) => ({ element, label: actionLabel(element), rect: element.getBoundingClientRect() }));
  const findSelectionCount = () => {
    const elements = [...(document.querySelector('#main')?.querySelectorAll('span, div') || [])];
    const matches = elements
      .filter(visible)
      .map((element) => ({
        element,
        text: normalize(element.textContent),
        rect: element.getBoundingClientRect(),
      }))
      .filter(({ text }) => /^\d+\s+selecionad[oa]s?$/.test(text))
      .sort((left, right) =>
        left.rect.width * left.rect.height - right.rect.width * right.rect.height);
    if (!matches.length) return null;
    return Number(matches[0].text.match(/^\d+/)?.[0]);
  };
  const send = (type, payload = {}) => new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type, papel: 'atendimento', ...payload }, (response) => {
      const runtimeError = chrome.runtime.lastError;
      if (runtimeError) reject(new Error(runtimeError.message));
      else if (!response?.ok) reject(new Error(response?.error ||
        `O serviço da extensão não respondeu ao comando ${type}. Recarregue a extensão e a aba do WhatsApp.`));
      else resolve(response);
    });
  });
  const clickControl = (element) => {
    if (!element?.isConnected || !visible(element)) throw new Error('O controle solicitado não está visível.');
    if (typeof window.__CC?.clickDeep !== 'function') {
      throw new Error('O mecanismo de clique do WhatsApp não foi carregado. Recarregue a extensão e o WhatsApp Web.');
    }
    window.__CC.clickDeep(element);
  };
  const clickDownloadButton = async (element) => {
    if (!element?.isConnected || !visible(element)) throw new Error('O botão Baixar não está mais visível.');
    try {
      clickControl(element);
      window.__CC?.diagnostic?.('video_viewer_download_dom_click');
    } catch (domError) {
      window.__CC?.diagnostic?.('video_viewer_download_dom_click_failed', {
        reason: domError?.message || String(domError),
      }, 'warn');
      const rect = element.getBoundingClientRect();
      await send('WA_VIDEO_CLICK', {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        button: 'left',
      });
      window.__CC?.diagnostic?.('video_viewer_download_debugger_click');
    }
  };
  const visibleMenuRoots = () => [...document.querySelectorAll(
    '[role="menu"], [role="listbox"], [data-testid*="menu"], [data-testid*="context"]',
  )].filter(visible);
  const findContextDownloadButton = () => {
    const roots = visibleMenuRoots();
    const candidates = roots.flatMap((root) => actions(root))
      .filter(({ label }) => label === 'baixar' || label === 'download');
    if (candidates.length) return candidates[0].element;
    return actions(document).find(({ label, element }) =>
      (label === 'baixar' || label === 'download') && !element.closest(viewerSelector))?.element || null;
  };
  const dispatchContextMenu = (element) => {
    if (!element?.isConnected || !visible(element)) throw new Error('A mensagem do vídeo não está visível.');
    const rect = element.getBoundingClientRect();
    const point = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      button: 2,
      buttons: 2,
      clientX: rect.left + rect.width / 2,
      clientY: rect.top + rect.height / 2,
    };
    ['pointerdown', 'mousedown', 'contextmenu'].forEach((type) => {
      const EventType = type.startsWith('pointer') && window.PointerEvent ? PointerEvent : MouseEvent;
      element.dispatchEvent(new EventType(type, point));
    });
  };
  const closeContextMenuDom = async () => {
    if (!visibleMenuRoots().length) return;
    document.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      keyCode: 27,
      which: 27,
      bubbles: true,
      cancelable: true,
    }));
    await waitFor(() => visibleMenuRoots().length ? null : true, 1000);
  };
  const openContextMenu = async (element) => {
    window.__CC?.diagnostic?.('video_context_menu_open_started', { method: 'dom' });
    await closeContextMenuDom();
    element.scrollIntoView({ block: 'center', inline: 'center' });
    dispatchContextMenu(element);
    let downloadButton = await waitFor(findContextDownloadButton, 2500);
    if (downloadButton) {
      window.__CC?.diagnostic?.('video_context_menu_opened', { method: 'dom' });
      return downloadButton;
    }
    window.__CC?.diagnostic?.('video_context_menu_dom_failed', {}, 'warn');
    const rect = element.getBoundingClientRect();
    await send('WA_VIDEO_CLICK', {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      button: 'right',
    });
    downloadButton = await waitFor(findContextDownloadButton, 5000);
    if (!downloadButton) throw new Error('O menu da mensagem abriu, mas não encontrei o item Baixar.');
    window.__CC?.diagnostic?.('video_context_menu_opened', { method: 'debugger' });
    return downloadButton;
  };
  const waitForDownload = async (startedAfter, timeout = 120000) => {
    const deadline = Date.now() + timeout;
    let lastSearchError = null;
    while (Date.now() < deadline) {
      let result;
      try {
        result = await send('WA_MEDIA_DOWNLOAD_FIND', { startedAfter });
      } catch (error) {
        lastSearchError = error instanceof Error ? error : new Error(String(error));
        await window.__CC.sleep(1000);
        continue;
      }
      lastSearchError = null;
      const download = result.download;
      if (download?.state === 'complete') {
        if (!download.filename) throw new Error('O Chrome concluiu o download, mas não retornou o caminho do arquivo.');
        return { filename: download.filename, downloadId: download.id };
      }
      if (download?.state === 'interrupted') {
        throw new Error(`O download do WhatsApp foi interrompido${download.error ? `: ${download.error}` : '.'}`);
      }
      await window.__CC.sleep(1000);
    }
    if (lastSearchError) throw new Error(`Não consegui consultar os downloads do Chrome: ${lastSearchError.message}`);
    throw new Error('O download do vídeo não terminou no Chrome dentro do prazo.');
  };
  const captureFromContextMenu = async (message, card) => {
    const target = card?.isConnected ? card : message;
    const downloadButton = await openContextMenu(target);
    const startedAfter = new Date().toISOString();
    clickControl(downloadButton);
    window.__CC?.diagnostic?.('video_context_menu_download_clicked');
    const captured = await waitForDownload(startedAfter, 30000);
    window.__CC?.diagnostic?.('video_context_menu_download_completed', { downloadId: captured.downloadId });
    return captured;
  };
  const openViewer = async (target) => {
    window.__CC?.diagnostic?.('video_viewer_open_started', { method: 'capture' });
    target.scrollIntoView({ block: 'center', inline: 'center' });
    clickControl(target);
    let viewer = await waitFor(() => document.querySelector(viewerSelector), 5000);
    if (viewer) {
      window.__CC?.diagnostic?.('video_viewer_opened', { method: 'capture-dom' });
      return viewer;
    }
    window.__CC?.diagnostic?.('video_viewer_dom_click_failed', { method: 'capture' }, 'warn');
    const rect = target.getBoundingClientRect();
    await send('WA_VIDEO_CLICK', {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      button: 'left',
    });
    viewer = await waitFor(() => document.querySelector(viewerSelector), 7500);
    if (viewer) {
      window.__CC?.diagnostic?.('video_viewer_opened', { method: 'debugger' });
      return viewer;
    }
    throw new Error('A visualização do vídeo não abriu após os cliques DOM e do navegador.');
  };
  const cancelCurrentSelection = async () => {
    if (findSelectionCount() === null) return;
    const cancelButton = actions(document.querySelector('#main')).find(({ label }) =>
      label.includes('cancelar selecao') || label.includes('cancel selection'))?.element;
    if (!cancelButton) throw new Error('O WhatsApp já está selecionando mensagens, mas não encontrei “Cancelar seleção”.');
    clickControl(cancelButton);
    if (!await waitFor(() => findSelectionCount() === null ? true : null, 3000)) {
      throw new Error('O WhatsApp não encerrou a seleção anterior.');
    }
  };

  const capture = async ({ message, card }) => {
    if (!message?.isConnected || !card?.isConnected) throw new Error('A mensagem ou o cartão de vídeo não está mais na conversa.');
    const panel = document.querySelector('[data-testid="conversation-panel-messages"]');
    if (!panel || !panel.contains(message)) throw new Error('A mensagem do vídeo não está mais na conversa aberta.');
    const target = card.matches('[data-testid="video-content"]')
      ? card
      : card.querySelector('[data-testid="video-content"]') || card;

    let downloadObserved = false;
    let captureSucceeded = false;

    const finish = async () => {
      if ((downloadObserved || captureSucceeded) && document.querySelector(viewerSelector)) {
        try {
          await closeMediaViewer();
        } catch (error) {
          console.warn('[Vizzion/WA] Não consegui fechar a visualização do vídeo:', error);
        }
      } else if (document.querySelector(viewerSelector)) {
        console.warn('[Vizzion/WA] Mantive a visualização aberta porque a captura do vídeo não foi concluída.');
      }
    };

    try {
      await closeMediaViewer();
      await cancelCurrentSelection();

      try {
        const captured = await captureFromContextMenu(message, target);
        captureSucceeded = true;
        return captured;
      } catch (error) {
        window.__CC?.diagnostic?.('video_context_menu_failed', {
          reason: error?.message || String(error),
        }, 'warn');
        await closeContextMenuDom();
      }

      const viewer = await openViewer(target);

      const downloadButton = await waitFor(() => {
        const currentViewer = document.querySelector(viewerSelector);
        if (!currentViewer) return null;
        const candidates = actions(currentViewer)
          .filter(({ element, label }) =>
            (label.includes('baixar') || label.includes('download')) &&
            !element.matches(':disabled') &&
            element.getAttribute('aria-disabled') !== 'true')
          .sort((left, right) =>
            left.rect.width * left.rect.height - right.rect.width * right.rect.height);
        return candidates[0]?.element || null;
      }, 5000);
      if (!downloadButton) throw new Error('A visualização abriu, mas não encontrei um botão Baixar habilitado.');
      window.__CC?.diagnostic?.('video_viewer_download_button_found');

      const startedAfter = new Date().toISOString();
      let clickError = null;
      try {
        await clickDownloadButton(downloadButton);
      } catch (error) {
        clickError = error instanceof Error ? error : new Error(String(error));
        console.warn('[Vizzion/WA] O clique não foi confirmado pelo service worker; vou verificar se o Chrome iniciou o download:', clickError);
      }
      const deadline = Date.now() + 120000;
      let downloadSearchError = null;
      while (Date.now() < deadline) {
        let result;
        try {
          result = await send('WA_MEDIA_DOWNLOAD_FIND', { startedAfter });
        } catch (error) {
          downloadSearchError = error instanceof Error ? error : new Error(String(error));
          await window.__CC.sleep(1000);
          continue;
        }
        downloadSearchError = null;
        const download = result.download;
        if (download && !downloadObserved) {
          downloadObserved = true;
          if (document.querySelector(viewerSelector)) {
            try {
              await closeMediaViewer();
            } catch (error) {
              console.warn('[Vizzion/WA] O download apareceu, mas não consegui fechar a visualização:', error);
            }
          }
        }
        if (download?.state === 'complete') {
          if (!download.filename) throw new Error('O Chrome concluiu o download, mas não retornou o caminho do arquivo.');
          captureSucceeded = true;
          window.__CC?.diagnostic?.('video_download_completed', { downloadId: download.id });
          return { filename: download.filename, downloadId: download.id };
        }
        if (download?.state === 'interrupted') {
          throw new Error(`O download do WhatsApp foi interrompido${download.error ? `: ${download.error}` : '.'}`);
        }
        await window.__CC.sleep(1000);
      }
      if (downloadSearchError) {
        throw new Error(`Não consegui consultar os downloads do Chrome: ${downloadSearchError.message}`);
      }
      if (clickError) {
        throw new Error(`O Chrome não confirmou o início do download após o clique: ${clickError.message}`);
      }
      throw new Error('O download do vídeo não terminou no Chrome dentro de 2 minutos.');
    } finally {
      await finish();
    }
  };

  const closeMediaViewer = async () => {
    const viewer = document.querySelector(viewerSelector);
    if (!viewer) return;
    const closeButton = actions(viewer).find(({ label }) =>
      label.includes('fechar') || label.includes('close'))?.element;
    if (closeButton) {
      clickControl(closeButton);
      if (await waitFor(() => document.querySelector(viewerSelector) ? null : true, 1000)) return;
    }
    window.__CC?.diagnostic?.('video_viewer_close_dom_escape_started');
    document.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      keyCode: 27,
      which: 27,
      bubbles: true,
      cancelable: true,
    }));
    if (await waitFor(() => document.querySelector(viewerSelector) ? null : true, 1000)) {
      window.__CC?.diagnostic?.('video_viewer_closed_dom_escape');
      return;
    }
    window.__CC?.diagnostic?.('video_viewer_close_debugger_fallback', {}, 'warn');
    await send('WA_VIDEO_ESCAPE').catch((error) =>
      console.warn('[Vizzion/WA] O WhatsApp não confirmou Escape ao fechar a visualização:', error));
    if (!await waitFor(() => document.querySelector(viewerSelector) ? null : true, 3000)) {
      throw new Error('A visualização do vídeo permaneceu aberta após tentar Fechar e Escape.');
    }
  };

  window.__CC_WA_VIDEO_CAPTURE = { capture };
})();
