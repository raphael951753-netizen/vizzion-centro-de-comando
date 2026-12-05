// WhatsApp Web - v1.4.0. Seletores validados contra o HTML real do WhatsApp Web (out/2026).
// Se o layout mudar, ajuste so o bloco SEL e as funcoes msgInfo / rowInfo.
(() => {
  const CC = window.__CC;
  if (window.__CC_wa && CC?.handlers?.CHAT_WATCH) return;
  if (!CC?.handlers) {
    console.error('[Vizzion/WA] common.js não inicializou os handlers compartilhados.');
    return;
  }
  try {
  const log = (...a) => console.debug('[Vizzion/WA]', ...a);

  const SEL = {
    compose: '#main footer [data-testid="conversation-compose-box-input"], #main footer div[contenteditable="true"]',
    sendButton: '#main footer button[aria-label="Enviar"], #main footer button[aria-label="Send"], #main footer [data-testid="send"], #main footer [data-testid="compose-btn-send"], #main footer [data-icon="send"], #main footer [data-icon="wds-ic-send-filled"]',
    // A busca do WhatsApp atual é um <input>, não um contenteditable.
    search: '#side input[role="textbox"], #side input[type="text"], #side div[contenteditable="true"]',
    results: '#pane-side span[title], [aria-label="Lista de conversas"] span[title]',
    conversationPanel: '[data-testid="conversation-panel-messages"]',
    chatList: '[aria-label="Lista de conversas"][role="grid"]',
    headerTitle: '#main header [data-testid="conversation-info-header-chat-title"] span[dir="auto"], #main header span[dir="auto"]',
    headerSub: '#main header span[title]',
  };

  // ---------- utilidades ----------
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // chave de comparação: ignora emojis, espaços e pontuação (o título do cabeçalho não traz os emojis do nome).
  const keyOf = (s) => norm(s).replace(/[^a-z0-9]/g, '');
  const collapse = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const clean = (s) => String(s || '').replace(/[\u200e\u200f\u202a-\u202e]/g, '').trim();
  const nodeText = (n) => {
    let out = '';
    n.childNodes.forEach((c) => {
      if (c.nodeType === 3) out += c.data;
      else if (c.nodeName === 'IMG') out += c.getAttribute('alt') || '';
      else if (c.nodeName === 'BR') out += '\n';
      else out += nodeText(c);
    });
    return out;
  };
  // Mensagens enviadas por versões antigas saíram com o texto duplicado (X+X); colapsa na leitura.
  const undouble = (t) => {
    const s = String(t || '').trim();
    for (let i = Math.floor(s.length * 0.4); i <= Math.ceil(s.length * 0.6); i++) {
      const a = collapse(s.slice(0, i)), b = collapse(s.slice(i));
      if (a.length > 3 && a === b) return s.slice(0, i).trim();
    }
    return s;
  };

  const title = () => clean(document.querySelector(SEL.headerTitle)?.textContent || '');
  // Best-effort: extrai número do contato da conversa aberta (DOM do WA nem sempre expõe).
  const chatPhone = () => {
    // Prioriza a ÚLTIMA mensagem RECEBIDA (dir=in): em conversa com o próprio número da Vizzion,
    // mensagens outgoing podem carregar o número da Vizzion no data-id; a msg recebida identifica o remetente.
    const headerCandidates = [];
    for (const el of document.querySelectorAll('#main header span[title], #main header span[dir="auto"]')) {
      const t = (el.getAttribute('title') || el.textContent || '').trim();
      if (/^\+?[\d][\d\s\-()]{8,}$/.test(t)) headerCandidates.push(t);
    }
    const recentEls = [...document.querySelectorAll('[data-testid^="conv-msg-"]')].slice(-16);
    const inCandidates = [];
    const otherCandidates = [];
    for (const el of recentEls) {
      const id = el.getAttribute('data-id') || '';
      const m = id.match(/(\d{10,15})@(?:c\.us|s\.whatsapp\.net|lid)/);
      if (!m) continue;
      const info = msgInfo(el);
      (info?.dir === 'in' ? inCandidates : otherCandidates).push(m[1]);
    }
    const t = title();
    if (/^\+?[\d][\d\s\-()]{8,}$/.test(t)) headerCandidates.push(t);
    for (const c of [...inCandidates.reverse(), ...headerCandidates, ...otherCandidates.reverse()]) {
      const d = digits(c); if (d.length >= 10 && d.length <= 15) return d;
    }
    return '';
  };

  const findAdjacentVideoCard = (message) => {
    const embeddedVideoCard = message.querySelector('[data-testid="video-content"]');
    if (embeddedVideoCard) return embeddedVideoCard;
    if (!/\b(video|mp4|m4v|mov)\b/i.test(norm(nodeText(message)))) return null;
    const panel = document.querySelector(SEL.conversationPanel);
    const textAnchor = message.querySelector('.copyable-text, [data-testid="selectable-text"]') || message;
    const hasVideoMarker = (root) => {
      const nodes = [root, ...root.querySelectorAll('[data-testid], [data-icon], [aria-label], [title], [download], video, source')];
      return nodes.some((node) => node.tagName === 'VIDEO' || node.tagName === 'SOURCE' ||
        /\bvideo\b|\.mp4\b/i.test([
          node.getAttribute('data-testid'),
          node.getAttribute('data-icon'),
          node.getAttribute('aria-label'),
          node.getAttribute('title'),
          node.getAttribute('download'),
          node.getAttribute('type'),
        ].join(' ')));
    };
    const isAboveAnchor = (candidate, anchor) => {
      const card = candidate.getBoundingClientRect();
      const text = anchor.getBoundingClientRect();
      const overlap = Math.max(0, Math.min(card.right, text.right) - Math.max(card.left, text.left));
      const gap = text.top - card.bottom;
      return card.width >= 120 && card.height >= 60 &&
        overlap >= Math.min(card.width, text.width) * 0.45 &&
        gap >= -30 && gap <= 180;
    };
    const findPrevious = (start, stopAt) => {
      let current = start;
      while (current && current !== stopAt) {
        const previous = current.previousElementSibling;
        if (previous) {
          if (previous.matches('[data-testid^="conv-msg-"]') || previous.querySelector('[data-testid^="conv-msg-"]')) break;
          if (hasVideoMarker(previous) || isAboveAnchor(previous, textAnchor)) return previous;
        }
        current = current.parentElement;
      }
      return null;
    };
    return findPrevious(textAnchor, message) || findPrevious(message, panel);
  };

  // ---------- leitura da conversa aberta ----------
  // Direção: o WhatsApp só desenha o "rabinho" (tail) na 1ª mensagem de cada sequência, então ele
  // sozinho perde mensagens. Cada mensagem traz um rótulo "Nome:" (ou "Você:") e só as enviadas
  // por nós têm ícone de status (Lida/Entregue/Enviada) no msg-meta.
  const msgInfo = (el) => {
    const id = el.getAttribute('data-id') || (el.getAttribute('data-testid') || '').replace('conv-msg-', '');
    const labelEl = [...el.querySelectorAll('span[aria-label]')].find((x) => /:$/.test(x.getAttribute('aria-label') || ''));
    const sender = clean((labelEl?.getAttribute('aria-label') || '').replace(/:$/, ''));
    const mine = /^(voce|you|vc)$/.test(norm(sender));
    const tailOut = !!el.querySelector('[data-testid="tail-out"], [data-icon="tail-out"]');
    const tailIn = !!el.querySelector('[data-testid="tail-in"], [data-icon="tail-in"]');
    const status = [...el.querySelectorAll('[data-testid="msg-meta"] [aria-label]')]
      .some((x) => /\b(lida|entregue|enviada|pendente|read|delivered|sent|pending)\b/.test(norm(x.getAttribute('aria-label'))));
    let dir = null;
    if (mine || tailOut || status) dir = 'out';
    else if (sender || tailIn) dir = 'in';
    if (!dir) return null; // avisos do sistema, separadores de data etc.
    const chunks = [...el.querySelectorAll('[data-testid="selectable-text"], span.selectable-text')]
      .map((n) => clean(nodeText(n))).filter(Boolean);
    const text = undouble([...new Set(chunks)].join('\n'));
    const mediaAttributes = [...el.querySelectorAll('[data-testid], [data-icon], [aria-label], [title], [download]')]
      .map((node) => [node.getAttribute('data-testid'), node.getAttribute('data-icon'), node.getAttribute('aria-label'), node.getAttribute('title'), node.getAttribute('download')].join(' '));
    const mediaMarker = mediaAttributes.some((attributes) => /\b[\w.-]+\.(?:mp4|mov|m4v|jpg|jpeg|png|webp|pdf|xlsx?|csv|tsv|txt)\b/i.test(attributes)) ||
      [...el.querySelectorAll('[data-testid], [data-icon], [aria-label]')]
      .some((node) => /video|media|document|attachment|download|baixa(r|ndo)/i
        .test(norm(`${node.getAttribute('data-testid') || ''} ${node.getAttribute('data-icon') || ''} ${node.getAttribute('aria-label') || ''}`)));
    const adjacentVideo = Boolean(findAdjacentVideoCard(el));
    const media = mediaMarker || Boolean(el.querySelector('video, audio, a[download], [data-testid*="document"], [data-testid="video-content"]')) ||
      adjacentVideo ||
      [...el.querySelectorAll('img[src]:not([src^="data:"])')]
        .some((node) => node.naturalWidth >= 80 && node.naturalHeight >= 80);
    const video = Boolean(el.querySelector('[data-testid="video-content"], video, source[type^="video/"]')) ||
      mediaAttributes.some((attributes) => /\bvideo\b|\.mp4\b|\.m4v\b|\.mov\b/i.test(attributes)) ||
      adjacentVideo;
    return { id, dir, sender, text, media, video };
  };
  const read = () => {
    const panel = document.querySelector(SEL.conversationPanel);
    if (!panel) return [];
    return [...panel.querySelectorAll('[data-testid^="conv-msg-"]')].slice(-30).map(msgInfo).filter(Boolean);
  };
  const isGroup = (msgs, chatName) => {
    const subtitleLooksLikeGroup = [...document.querySelectorAll(SEL.headerSub)].some((s) => {
      const t = s.getAttribute('title') || '';
      return t.includes(',') && !/online|visto|last seen|digitando|typing/i.test(t);
    });
    if (subtitleLooksLikeGroup) return true;
    const senders = (msgs || []).filter((m) => m.dir === 'in' && m.sender).map((m) => keyOf(m.sender));
    if (new Set(senders).size > 1) return true;
    const tk = keyOf(chatName || title());
    if (senders.length && tk && senders.some((k) => k && k !== tk && !tk.includes(k) && !k.includes(tk))) return true;
    return false;
  };

  CC.handlers.CHAT_STATUS = () => ({
    ok: true,
    loggedIn: !!document.querySelector(SEL.chatList) || !!document.querySelector('#pane-side'),
    chat: title(),
    group: isGroup(read(), title()),
  });
  CC.handlers.CHAT_READ = () => {
    const ms = read();
    return { ok: true, chat: title(), group: isGroup(ms, title()), messages: ms.filter((m) => m.text) };
  };
  const incomingMediaBlobs = new Map();
  const readPageMediaBlob = (url) => new Promise((resolve) => {
    const requestId = `media-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const channel = '__vizzion_wa_media_v1__';
    const onMessage = (event) => {
      const response = event.data;
      if (event.source !== window || event.origin !== location.origin ||
        response?.channel !== channel || response.type !== 'blob-result' ||
        response.requestId !== requestId) return;
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      resolve(response.ok && response.blob instanceof Blob ? response.blob : null);
    };
    const timer = setTimeout(() => {
      window.removeEventListener('message', onMessage);
      resolve(null);
    }, 10000);
    window.addEventListener('message', onMessage);
    window.postMessage({ channel, type: 'get-blob', requestId, url }, location.origin);
  });
  const readVideoBlobFromPage = async (message) => {
    const source = await CC.waitFor(() => {
      const roots = [
        message,
        document.querySelector('[data-testid="media-viewer-modal"]'),
      ].filter(Boolean);
      const candidates = roots.flatMap((root) => [
        ...(root.matches('video') ? [root] : []),
        ...root.querySelectorAll('video, source'),
      ]);
      return candidates.find((element) => {
        const url = element.currentSrc || element.src || element.parentElement?.currentSrc || '';
        return element.tagName === 'VIDEO' && url.startsWith('blob:') &&
          (element.videoWidth > 0 || element.readyState >= 2);
      }) || candidates.find((element) => {
        const url = element.currentSrc || element.src || element.parentElement?.currentSrc || '';
        return element.tagName === 'SOURCE' && url.startsWith('blob:');
      }) || null;
    }, 15000, 200);
    if (!source) return null;
    const url = source.currentSrc || source.src || source.parentElement?.currentSrc || '';
    const blob = await readPageMediaBlob(url) || await (async () => {
      const response = await fetch(url);
      if (!response.ok) throw new Error('Não foi possível ler o vídeo carregado pelo WhatsApp.');
      return response.blob();
    })();
    if (!blob.size) throw new Error('O WhatsApp disponibilizou um vídeo vazio.');
    return blob;
  };
  const openVideoViewer = async (videoCard) => {
    if (!videoCard?.isConnected) throw new Error('O cartão do vídeo não está mais disponível.');
    CC.diagnostic('video_viewer_open_started');
    videoCard.scrollIntoView({ block: 'center', inline: 'center' });
    CC.clickDeep(videoCard);
    let viewer = await CC.waitFor(() => document.querySelector('[data-testid="media-viewer-modal"]'), 7500, 200);
    if (viewer) {
      CC.diagnostic('video_viewer_opened', { method: 'dom' });
      return viewer;
    }
    CC.diagnostic('video_viewer_dom_click_failed', {}, 'warn');
    if (typeof CC.click === 'function') {
      CC.click(videoCard);
      viewer = await CC.waitFor(() => document.querySelector('[data-testid="media-viewer-modal"]'), 7500, 200);
    }
    if (viewer) {
      CC.diagnostic('video_viewer_opened', { method: 'legacy-dom' });
      return viewer;
    }
    throw new Error('A visualização do vídeo não abriu após os cliques DOM.');
  };
  const mp4HasAudioTrack = async (blob) => {
    if (!/video\/mp4/i.test(String(blob.type || ''))) return true;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const readType = (offset) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
    const walk = (start, end, insideTrack = false) => {
      let offset = start;
      while (offset + 8 <= end) {
        let size = new DataView(bytes.buffer).getUint32(offset);
        const type = readType(offset + 4);
        let headerSize = 8;
        if (size === 1 && offset + 16 <= end) {
          const high = new DataView(bytes.buffer).getUint32(offset + 8);
          const low = new DataView(bytes.buffer).getUint32(offset + 12);
          size = high * 0x100000000 + low;
          headerSize = 16;
        } else if (size === 0) {
          size = end - offset;
        }
        if (!Number.isFinite(size) || size < headerSize || offset + size > end) return false;
        if (type === 'hdlr' && insideTrack && offset + 16 <= end && readType(offset + 16) === 'soun') return true;
        if (['moov', 'trak', 'mdia'].includes(type) && walk(offset + headerSize, offset + size, insideTrack || type === 'trak')) return true;
        offset += size;
      }
      return false;
    };
    return walk(0, bytes.byteLength);
  };
  const closeVideoViewerInPage = async () => {
    const viewer = document.querySelector('[data-testid="media-viewer-modal"]');
    if (!viewer) return;
    const controls = [...viewer.querySelectorAll('button, [role="button"], [aria-label], [title], [data-icon]')];
    const closeButton = controls.find((element) => /\b(fechar|close)\b/i.test([
      element.getAttribute('aria-label'),
      element.getAttribute('title'),
      element.getAttribute('data-icon'),
      element.textContent,
    ].join(' ')));
    if (closeButton) {
      CC.clickDeep(closeButton);
      await CC.waitFor(() => document.querySelector('[data-testid="media-viewer-modal"]') ? null : true, 1500, 100);
    }
  };
  CC.handlers.CHAT_MEDIA = async ({ messageId, offset = 0, chatName = '', downloadToDisk = false }) => {
    const id = String(messageId || '');
    const start = Math.max(0, Number(offset) || 0);
    let blob = incomingMediaBlobs.get(id);
    if (!blob && String(chatName || '').trim()) {
      if (mediaCaptureRequested || mediaCaptureInProgress) {
        return { ok: false, error: 'Outra leitura de mídia do WhatsApp já está em andamento.' };
      }
      mediaCaptureRequested = true;
      const monitorIdle = await CC.waitFor(() => !busy, 120000, 150);
      if (!monitorIdle) {
        mediaCaptureRequested = false;
        return { ok: false, error: 'O monitor do WhatsApp não liberou a conversa para localizar o anexo.' };
      }
      mediaCaptureRequested = false;
      mediaCaptureInProgress = true;
      const previousChat = title();
      let targetChat = String(chatName).trim();
      try {
        const opened = await CC.handlers.CHAT_OPEN({ name: String(chatName).trim() });
        if (!opened?.ok) return { ok: false, error: opened?.error || 'Não foi possível abrir a conversa do anexo em segundo plano.' };
        targetChat = String(opened.chat || targetChat).trim();
        const message = await CC.waitFor(() => [...document.querySelectorAll('[data-testid^="conv-msg-"]')]
          .find((el) => (el.getAttribute('data-id') || (el.getAttribute('data-testid') || '').replace('conv-msg-', '')) === id), 12000, 200);
        if (!message) return { ok: false, error: 'A conversa abriu, mas a mensagem com o anexo não apareceu no WhatsApp.' };
        return await CC.handlers.CHAT_MEDIA({ messageId: id, offset: start, downloadToDisk });
      } finally {
        try {
          if (previousChat && keyOf(title()) === keyOf(targetChat) && keyOf(targetChat) !== keyOf(previousChat)) {
            const restored = await CC.handlers.CHAT_OPEN({ name: previousChat });
            if (!restored?.ok) throw new Error(restored?.error || 'Não foi possível restaurar a conversa anterior do WhatsApp.');
          }
        } finally {
          mediaCaptureInProgress = false;
        }
      }
    }
    const isNewBlob = !blob;
    let name = '';
    if (!blob) {
      const message = [...document.querySelectorAll('[data-testid^="conv-msg-"]')]
        .find((el) => (el.getAttribute('data-id') || (el.getAttribute('data-testid') || '').replace('conv-msg-', '')) === id);
      if (!message) return { ok: false, error: 'A mensagem com anexo não está mais carregada no WhatsApp.' };
      const videoCard = message.querySelector('[data-testid="video-content"]') || findAdjacentVideoCard(message);
      const videoMessage = Boolean(videoCard) || /\bvideo\b|\.mp4\b/i.test(nodeText(message)) ||
        [...message.querySelectorAll('[data-testid], [data-icon], [aria-label], [title], [download]')]
          .some((el) => /\bvideo\b|\.mp4\b/i.test([
            el.getAttribute('data-testid'), el.getAttribute('data-icon'), el.getAttribute('aria-label'),
            el.getAttribute('title'), el.getAttribute('download'),
          ].join(' ')));

      if (videoMessage) {
        if (!videoCard) return { ok: false, error: 'Não localizei o cartão de vídeo associado à mensagem.' };
        try {
          await openVideoViewer(videoCard);
          blob = await readVideoBlobFromPage(message);
          if (blob) CC.diagnostic('video_blob_read', { size: blob.size, type: blob.type });
          else CC.diagnostic('video_blob_not_found', {}, 'warn');
          if (blob && !(await mp4HasAudioTrack(blob))) {
            console.warn('[Vizzion/WA] O Blob da visualização não contém uma trilha de áudio; usando o fallback de download.');
            CC.diagnostic('video_blob_audio_missing', {}, 'warn');
            blob = null;
          }
          if (blob) await closeVideoViewerInPage();
        } catch (error) {
          CC.diagnostic('video_blob_read_failed', { reason: error?.message || String(error) }, 'warn');
          console.warn('[Vizzion/WA] Não consegui ler o Blob do vídeo diretamente:', error);
          try {
            await closeVideoViewerInPage();
          } catch (closeError) {
            CC.diagnostic('video_viewer_close_failed', { reason: closeError?.message || String(closeError) }, 'warn');
          }
        }
        if (!blob && downloadToDisk) {
          if (!videoCard) return { ok: false, error: 'Não localizei o cartão de vídeo associado à mensagem.' };
          if (!window.__CC_WA_VIDEO_CAPTURE?.capture) {
            return { ok: false, error: 'O módulo de captura de vídeo não foi carregado. Recarregue a extensão e o WhatsApp Web.' };
          }
          const captured = await window.__CC_WA_VIDEO_CAPTURE.capture({
            message,
            card: videoCard,
            messageId: id,
          });
          return { ok: true, downloadPath: captured.filename, downloadId: captured.downloadId };
        }
        if (!blob) return { ok: false, error: 'O WhatsApp ainda não disponibilizou o Blob do vídeo nesta mensagem.' };
      } else {
        const panel = document.querySelector(SEL.conversationPanel);
        if (!panel) return { ok: false, error: 'A conversa do WhatsApp não está disponível.' };
        blob = await new Promise((resolve, reject) => {
          let settled = false;
          let reading = false;
          let watchdog;
          const mediaEvents = ['loadedmetadata', 'loadeddata', 'canplay', 'load', 'error'];
          const finish = (error, result) => {
            if (settled) return;
            settled = true;
            clearTimeout(watchdog);
            observer.disconnect();
            mediaEvents.forEach((event) => panel.removeEventListener(event, inspect, true));
            if (error) reject(error);
            else resolve(result);
          };
          const mediaRoots = () => {
            const roots = [message];
            let current = message;
            while (current && current !== panel) {
              const previous = current.previousElementSibling;
              if (previous) {
                const hasMedia = previous.matches('video, audio, source, a[download], img') ||
                  previous.querySelector('video, audio, source, a[download], img');
                if (hasMedia) roots.push(previous);
                break;
              }
              current = current.parentElement;
            }
            return roots;
          };
          const inspect = async () => {
            if (settled || reading) return;
            if (!message.isConnected) {
              finish(new Error('A mensagem saiu da conversa antes de o WhatsApp disponibilizar o anexo.'));
              return;
            }
            const candidates = mediaRoots().flatMap((root) => [
              ...(root.matches('video, source, audio, a[download], img') ? [root] : []),
              ...root.querySelectorAll('video, source, audio, a[download], img'),
            ]);
            const source = candidates.find((element) => {
              const url = element.currentSrc || element.src || element.href || element.parentElement?.currentSrc || '';
              return url.startsWith('blob:') &&
                (element.tagName !== 'IMG' || (element.naturalWidth >= 80 && element.naturalHeight >= 80));
            });
            if (!source) return;
            const url = source.currentSrc || source.src || source.href || source.parentElement?.currentSrc;
            reading = true;
            try {
              const candidate = await readPageMediaBlob(url) || await (async () => {
                const response = await fetch(url);
                if (!response.ok) throw new Error('Não foi possível ler o anexo carregado pelo WhatsApp.');
                return response.blob();
              })();
              if (!candidate.size) throw new Error('O WhatsApp disponibilizou um arquivo vazio.');
              finish(null, candidate);
            } catch (error) {
              finish(error instanceof Error ? error : new Error(String(error)));
            }
          };
          const observer = new MutationObserver(() => { void inspect(); });
          observer.observe(panel, { attributes: true, attributeFilter: ['src', 'href', 'download'], childList: true, subtree: true });
          watchdog = setTimeout(() => finish(new Error(
            'O WhatsApp não disponibilizou o anexo original. Verifique se o arquivo abre normalmente e tente novamente.',
          )), 30000);
          mediaEvents.forEach((event) => panel.addEventListener(event, inspect, true));
          void inspect();
        });
      }

      const anchor = message.querySelector('a[download]');
      name = clean(name || anchor?.getAttribute('download') || anchor?.textContent || '');
      if (!name) {
        const type = blob.type.toLowerCase();
        const extension = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' :
          type === 'video/mp4' ? 'mp4' : type === 'application/pdf' ? 'pdf' : 'jpg';
        name = `whatsapp-${id}.${extension}`;
      }
      incomingMediaBlobs.set(id, blob);
      if (incomingMediaBlobs.size > 5) incomingMediaBlobs.delete(incomingMediaBlobs.keys().next().value);
    }
    if (isNewBlob) {
      const message = [...document.querySelectorAll('[data-testid^="conv-msg-"]')]
        .find((el) => (el.getAttribute('data-id') || (el.getAttribute('data-testid') || '').replace('conv-msg-', '')) === id);
      const anchorName = clean(message?.querySelector('a[download]')?.getAttribute('download') || message?.querySelector('a[download]')?.textContent || '');
      const extensionMimeTypes = {
        jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp4: 'video/mp4',
        pdf: 'application/pdf', csv: 'text/csv', tsv: 'text/tab-separated-values', txt: 'text/plain',
        xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      };
      const extension = anchorName.split('.').pop()?.toLowerCase() || '';
      const mimeType = (blob.type || extensionMimeTypes[extension] || 'application/octet-stream').toLowerCase();
      const inferredExtension = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : mimeType === 'video/mp4' ? 'mp4' : mimeType === 'application/pdf' ? 'pdf' : mimeType === 'text/csv' ? 'csv' : mimeType === 'text/tab-separated-values' ? 'tsv' : mimeType === 'text/plain' ? 'txt' : mimeType.includes('spreadsheetml') ? 'xlsx' : 'jpg';
      const fileName = anchorName || name || `whatsapp-${id}.${inferredExtension}`;
      const limit = 50 * 1024 * 1024;
      if (blob.size > limit) return { ok: false, error: `O anexo excede o limite de 50 MB (${Math.ceil(blob.size / (1024 * 1024))} MB).` };
      return { ok: true, name: fileName, mimeType, size: blob.size, chunkSize: 256 * 1024 };
    }
    const end = Math.min(blob.size, start + 256 * 1024);
    const bytes = new Uint8Array(await blob.slice(start, end).arrayBuffer());
    let binary = '';
    for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
    if (end >= blob.size) incomingMediaBlobs.delete(id);
    return { ok: true, offset: start, data: btoa(binary), done: end >= blob.size };
  };

  // ---------- escrita / envio ----------
  const setComposer = async (box, text) => {
    box.focus();
    const sel = getSelection();
    const range = document.createRange();
    range.selectNodeContents(box);
    sel.removeAllRanges();
    sel.addRange(range);
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    // O editor (Lexical) atualiza de forma assíncrona: espera antes de concluir que o paste falhou.
    // Antes o código testava na hora, achava que falhou e inseria o texto de novo (mensagem duplicada).
    const probe = collapse(text).slice(0, 12);
    const ok = await CC.waitFor(() => collapse(box.innerText).includes(probe), 2000, 100);
    if (!ok && !collapse(box.innerText)) {
      text.split('\n').forEach((line, i) => {
        if (i) document.execCommand('insertLineBreak');
        if (line) document.execCommand('insertText', false, line);
      });
      await CC.sleep(300);
    }
  };

  CC.handlers.CHAT_FILL = async ({ text, send, expectedChat }) => {
    const expected = String(expectedChat || '').trim();
    const sameChat = () => !expected || keyOf(title()) === keyOf(expected);
    if (!sameChat()) return { ok: false, blocked: true, error: `Envio bloqueado: a conversa aberta é "${title()}", mas a mensagem pertence a "${expected}".` };
    const box = await CC.waitFor(() => document.querySelector(SEL.compose), 8000);
    if (!box) return { ok: false, error: 'Abra uma conversa no WhatsApp Web primeiro.' };
    const message = String(text || '').trim();
    if (!message) return { ok: false, error: 'A mensagem está vazia.' };
    if (send && collapse(box.innerText) === collapse(message)) {
      return { ok: false, duplicatePrevented: true, error: 'A mesma mensagem já está no campo; envio cancelado para evitar duplicação.' };
    }
    await setComposer(box, message);
    await CC.sleep(400);
    // Trava anti-duplicação: se o campo ficou bem maior que a mensagem, não envia.
    if (collapse(box.innerText).length > collapse(message).length * 1.4 + 10) {
      return { ok: false, filled: true, sent: false, error: 'O campo ficou com texto a mais (possível duplicação); envio cancelado. Limpe o campo e tente de novo.' };
    }
    if (!send) return { ok: true, filled: true, msg: 'Mensagem colocada no campo. Revise antes de enviar.' };
    if (!sameChat()) return { ok: false, filled: true, sent: false, blocked: true, error: 'Envio bloqueado: a conversa mudou antes do envio.' };

    const btn = await CC.waitFor(() => [...document.querySelectorAll(SEL.sendButton)]
      .map((el) => el.closest('button,[role="button"]') || el)
      .find((el) => !el.disabled && el.getAttribute('aria-disabled') !== 'true'), 4000, 250);
    // UM único gesto de envio: botão se existir; senão Enter. Nunca os dois.
    if (btn) CC.clickDeep(btn);
    else {
      const k = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
      box.focus();
      box.dispatchEvent(new KeyboardEvent('keydown', k));
      box.dispatchEvent(new KeyboardEvent('keyup', k));
    }
    const cleared = await CC.waitFor(() => !(box.isConnected && collapse(box.innerText)), 4000, 150);
    if (cleared) return { ok: true, sent: true, msg: 'Mensagem enviada.' };
    return { ok: false, filled: true, sent: false, uncertain: true, error: 'Envio executado, mas o campo não confirmou a limpeza. Não repeti o envio; confira a conversa.' };
  };

  // Envia imagens coladas no campo de mensagem: o WhatsApp abre a pré-visualização e aí enviamos.
  // Como a marcação dessa tela não estava no HTML enviado, o botão é achado por diferença: são os
  // botões que NÃO existiam antes do paste. Entre eles vale o de rótulo/ícone "enviar" ou, na falta,
  // o mais ao canto inferior direito (posição padrão do botão verde de enviar).
  CC.handlers.CHAT_SEND_IMAGES = async ({ fileIds, expectedChat, caption }) => {
    const expected = String(expectedChat || '').trim();
    const sameChat = () => !expected || keyOf(title()) === keyOf(expected);
    if (!sameChat()) return { ok: false, blocked: true, error: `Fotos bloqueadas: a conversa aberta é "${title()}", não "${expected}".` };
    const files = (fileIds || []).map((id) => CC.files[id]).filter(Boolean);
    if (!files.length) return { ok: false, error: 'As fotos não chegaram à aba do WhatsApp.' };
    const box = await CC.waitFor(() => document.querySelector(SEL.compose), 8000);
    if (!box) return { ok: false, error: 'Campo de mensagem não encontrado.' };

    const CLICKABLE = 'button, [role="button"]';
    const before = new Set(document.querySelectorAll(CLICKABLE));
    const beforeCE = new Set(document.querySelectorAll('[contenteditable="true"]'));
    const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const describe = (el) => [el.getAttribute('aria-label'), el.getAttribute('data-testid'), el.querySelector('[data-icon]')?.getAttribute('data-icon'), el.querySelector('svg title')?.textContent].filter(Boolean).join('/') || el.tagName;
    // cabeçalho, lista lateral e rodapé do chat se redesenham sozinhos (ligação, pesquisar...): nunca são a pré-visualização
    const inChrome = (el) => !!el.closest('#main header, #side, #pane-side, #main footer, header');
    const newButtons = () => [...document.querySelectorAll(CLICKABLE)].filter((el) => !before.has(el) && visible(el) && !inChrome(el));
    // fecha a pré-visualização com Esc para não deixar a tela presa e bloquear as próximas mensagens
    const dismiss = async () => {
      const k = { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true };
      for (let i = 0; i < 2; i++) {
        (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', k));
        document.dispatchEvent(new KeyboardEvent('keyup', k));
        await CC.sleep(700);
        if (!newButtons().length) return true;
      }
      return false;
    };
    const findSend = () => {
      const list = newButtons();
      if (!list.length) return null;
      const byLabel = list.filter((el) => /enviar|send/i.test(describe(el)) && !/(mensagem de voz|voice)/i.test(describe(el)));
      if (byLabel.length) return byLabel.at(-1);
      return list.map((el) => ({ el, r: el.getBoundingClientRect() })).sort((x, y) => (y.r.left + y.r.top) - (x.r.left + x.r.top))[0].el;
    };
    // clica no elemento mais interno sob o centro do botão, para o evento passar por toda a cadeia de handlers
    const press = (btn) => {
      const r = btn.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const inner = document.elementFromPoint(x, y);
      CC.clickDeep(inner && btn.contains(inner) ? inner : btn);
    };

    box.focus();
    const dt = new DataTransfer();
    files.forEach((f) => dt.items.add(f));
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    const btn = await CC.waitFor(findSend, 12000, 250);
    fileIds.forEach((id) => { delete CC.files[id]; });
    const seen = newButtons().map(describe).slice(0, 8).join(' | ');
    log('botões novos após o paste:', seen);
    if (!btn) { await dismiss(); return { ok: false, error: `A tela de pré-visualização da foto não apareceu (aba oculta? botões novos: ${seen || 'nenhum'}).` }; }

    await CC.sleep(1200); // deixa a imagem carregar na pré-visualização
    if (!sameChat()) { await dismiss(); return { ok: false, blocked: true, error: 'Fotos bloqueadas: a conversa mudou antes do envio.' }; }
    const gone = () => !btn.isConnected || !visible(btn);

    // 1º gesto: clique no botão. Só se a tela continuar aberta, 2º gesto: Enter no campo de legenda.
    // Legenda (nome, preço e link) na própria foto: usa o campo editável novo da pré-visualização.
    let captionSent = false;
    const cap = String(caption || '').trim();
    if (cap && files.length === 1) {
      const capBox = await CC.waitFor(() => [...document.querySelectorAll('[contenteditable="true"]')].find((el) => !beforeCE.has(el) && visible(el)), 3000, 200);
      if (capBox) {
        await setComposer(capBox, cap);
        const txt = collapse(capBox.innerText);
        if (txt.length > collapse(cap).length * 1.4 + 10) { await dismiss(); return { ok: false, uncertain: true, error: 'Legenda ficou com texto a mais (possível duplicação); foto não enviada. Confira a conversa.' }; }
        captionSent = txt.includes(collapse(cap).slice(0, 12));
      }
      log('legenda na foto:', captionSent ? 'ok' : 'campo não encontrado — texto irá em mensagem separada');
    }
    log('clicando em enviar foto:', describe(btn));
    press(btn);
    if (await CC.waitFor(gone, 4000, 250)) return { ok: true, sent: files.length, captionSent };
    const enterTarget = document.activeElement && document.activeElement !== document.body ? document.activeElement : box;
    const k = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
    log('clique não fechou a tela; tentando Enter');
    enterTarget.dispatchEvent(new KeyboardEvent('keydown', k));
    enterTarget.dispatchEvent(new KeyboardEvent('keyup', k));
    if (await CC.waitFor(gone, 5000, 250)) return { ok: true, sent: files.length, captionSent };
    await dismiss();
    return { ok: false, uncertain: true, error: `Cliquei em "${describe(btn)}" e tentei Enter, mas a tela de fotos não fechou. Confira a conversa (botões novos: ${seen}).` };
  };

  CC.handlers.CHAT_OPEN = async ({ name }) => {
    const want = String(name || '').trim();
    if (!want) return { ok: false, error: 'Nome do contato/grupo vazio.' };
    if (keyOf(title()) === keyOf(want) && document.querySelector(SEL.conversationPanel)) {
      return { ok: true, chat: title(), alreadyOpen: true };
    }
    const box = await CC.waitFor(() => document.querySelector(SEL.search), 8000);
    if (!box) return { ok: false, error: 'Caixa de busca do WhatsApp não encontrada.' };
    CC.setText(box, want);
    const result = await CC.waitFor(() => {
      const matches = [...document.querySelectorAll(SEL.results)];
      const exact = matches.find((item) => keyOf(item.getAttribute('title') || item.textContent) === keyOf(want));
      if (exact) return { element: exact, chat: clean(exact.getAttribute('title') || exact.textContent) };
      const wantedDigits = digits(want);
      if (wantedDigits.length < 7) return null;
      for (const item of matches) {
        const row = item.closest('[data-testid="cell-frame-container"], [role="listitem"]') || item.parentElement?.parentElement;
        const searchableText = `${item.getAttribute('title') || ''} ${row?.textContent || item.textContent || ''}`;
        if (digits(searchableText).includes(wantedDigits)) {
          return { element: item, chat: clean(item.getAttribute('title') || item.textContent) };
        }
      }
      return null;
    }, 7000);
    if (!result?.element || !result.chat) return { ok: false, error: `Conversa/grupo "${want}" não encontrado na busca do WhatsApp.` };
    CC.clickDeep(result.element);
    const opened = await CC.waitFor(() => keyOf(title()) === keyOf(result.chat), 7000, 150);
    if (!opened) return { ok: false, error: `Cliquei no resultado, mas o WhatsApp não confirmou a abertura de "${result.chat}". Nada foi preenchido.` };
    await CC.sleep(500);
    return { ok: true, chat: title() };
  };

  // ---------- lista de conversas ----------
  const OUT_ICON = /read|check|delivered|msg-time|msg-sent|pending|schedule/i;
  const rowInfo = (row) => {
    const t = row.querySelector('[data-testid="cell-frame-title"] span[title], [data-testid="cell-frame-title"] [dir="auto"]');
    const name = clean(t?.getAttribute('title') || t?.textContent || '');
    if (!name) return null;
    const prev = row.querySelector('[data-testid="last-msg-status"]');
    const preview = undouble(clean(prev?.getAttribute('title') || prev?.textContent || ''));
    const time = clean(row.querySelector('[data-testid="chat-list-timestamp"]')?.textContent || '');
    const outgoing = !!prev && [...prev.querySelectorAll('svg title')].some((x) => OUT_ICON.test(x.textContent) && !/expand/i.test(x.textContent));
    return { row, name, key: keyOf(name) || name, time, preview, outgoing, badge: hasBadge(row), sig: `${time}|${preview}`, y: row.getBoundingClientRect().top };
  };
  // O HTML enviado não tinha nenhuma conversa não lida, então a marcação exata do contador não pôde ser
  // confirmada. Por isso a detecção NÃO depende só dele: veja também a mudança de prévia em detectNew().
  const hasBadge = (row) => {
    for (const el of row.querySelectorAll('[aria-label],[data-testid],[data-icon]')) {
      const s = norm([el.getAttribute('aria-label'), el.getAttribute('data-testid'), el.getAttribute('data-icon')].join(' '));
      if (/nao lid|unread/.test(s)) return true;
    }
    const col = row.querySelector('[data-testid="cell-frame-secondary"] [role="gridcell"][aria-colindex="1"]');
    return !!col && [...col.querySelectorAll('span')].some((el) => !el.children.length && /^\d{1,4}\+?$/.test((el.textContent || '').trim()));
  };
  const chatRows = () => {
    const pane = document.querySelector(SEL.chatList) || document.querySelector('#pane-side');
    if (!pane) return [];
    let rows = [...pane.querySelectorAll('[data-testid^="list-item-"]')];
    if (!rows.length) rows = [...pane.querySelectorAll('[role="row"]')];
    return rows.map(rowInfo).filter(Boolean);
  };

  // ---------- monitor ----------
  let running = false, runId = 0, busy = false, baselineDone = false;
  let mediaCaptureRequested = false, mediaCaptureInProgress = false;
  const sigs = new Map();      // chave da conversa -> última assinatura (hora|prévia) vista
  const handled = new Map();   // chave -> assinatura já tratada
  const answered = new Set();  // chave por conversa, mensagem e estado do anexo já enviada ao bot
  const pendingAppAcks = new Map();
  const failedAppAcks = new Set();
  const pending = [];          // fila FIFO por ordem de chegada: { key, name, at }
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== 'VIZZION_INCOMING_ACK') return false;
    const messageId = String(message.messageId || '');
    const awaiting = pendingAppAcks.get(messageId);
    if (awaiting) {
      pendingAppAcks.delete(messageId);
      if (message.handled === true) {
        answered.add(awaiting.answerKey);
        if (answered.size > 2000) {
          [...answered].slice(0, 1000).forEach((key) => answered.delete(key));
        }
        failedAppAcks.delete(messageId);
        log('painel confirmou recebimento', messageId);
      }
    }
    sendResponse({ ok: true });
    return true;
  });
  window.__CC_wa_ack = true;

  const detectNew = () => {
    const rows = chatRows();
    const fresh = [];
    for (const r of rows) {
      const prev = sigs.get(r.key);
      sigs.set(r.key, r.sig);
      const changed = baselineDone && prev !== r.sig;           // prévia/hora mudou (ou conversa nova)
      if ((r.badge || (changed && !r.outgoing)) && handled.get(r.key) !== r.sig && !pending.some((p) => p.key === r.key)) fresh.push(r);
    }
    baselineDone = true;
    // A lista fica ordenada da mais recente (topo) para a mais antiga (base): quem chegou primeiro está mais embaixo.
    fresh.sort((a, b) => b.y - a.y);
    const now = Date.now();
    fresh.forEach((r, i) => {
      pending.push({ key: r.key, name: r.name, sig: r.sig, at: now + i });
      log('nova interação', r.name, r.badge ? '(contador)' : '(prévia mudou)');
    });
  };

  let respondIfNeeded = async () => {
    const name = title();
    if (!name) return false;
    const ms = read();
    const incoming = ms.filter((message) => message.dir === 'in' && (message.text || message.media) &&
      !/chat ai vizzion operator connected|autentica(c|ç)(a|ã)o de admin iniciada|conex(a|ã)o recusada|conex(a|ã)o admin indispon/i.test(message.text));
    const latestIncoming = incoming[incoming.length - 1];
    if (!latestIncoming) return false;
    if (isGroup(ms, name)) { log('grupo ignorado', name); return false; }
    const k = keyOf(name);
    const delayedMedia = [...incoming].reverse().find((message) => message.media && message.text &&
      answered.has(`${k}:${message.id}:text`) && !answered.has(`${k}:${message.id}:media`));
    const latest = delayedMedia || latestIncoming;
    const answerKey = `${k}:${latest.id}:${latest.media ? 'media' : 'text'}`;
    if (answered.has(answerKey)) return false;
    if (failedAppAcks.has(latest.id)) return false;
    const now = Date.now();
    const previousAttempt = pendingAppAcks.get(latest.id);
    if (previousAttempt && now - previousAttempt.sentAt < 7000) return false;
    if (previousAttempt?.attempts >= 3) {
      pendingAppAcks.delete(latest.id);
      failedAppAcks.add(latest.id);
      if (failedAppAcks.size > 500) failedAppAcks.delete(failedAppAcks.values().next().value);
      log('painel não confirmou o recebimento após três tentativas', latest.id);
      return false;
    }
    const attempts = (previousAttempt?.attempts || 0) + 1;
    pendingAppAcks.set(latest.id, { answerKey, attempts, sentAt: now });
    log('encaminhando mensagem ao painel', name, latest.text.slice(0, 40), latest.media ? '(com mídia)' : '');
    void chrome.runtime.sendMessage({
      type: 'INCOMING', papel: CC.role === 'atendimento' ? 'atendimento' : 'painel', net: 'whatsapp', chat: name, senderPhone: chatPhone(), group: false, text: latest.text || (latest.media ? '[Anexo recebido]' : ''), hasMedia: latest.media, hasVideo: latest.video, messageId: latest.id,
      messages: ms.filter((m) => m.text).map(({ id, dir, text }) => ({ id, dir, text })), unreadScan: true,
    }).catch((error) => {
      log('não consegui encaminhar a mensagem recebida ao painel', error);
    });
    return true;
  };

  const openChat = async (key) => {
    const find = () => chatRows().find((r) => r.key === key);
    if (keyOf(title()) === key && document.querySelector(SEL.conversationPanel)) return true;
    for (const mode of ['title', 'container']) {
      const r = find();
      if (!r) return false;
      const target = mode === 'title'
        ? (r.row.querySelector('[data-testid="cell-frame-title"] span[title]') || r.row)
        : (r.row.querySelector('[data-testid="cell-frame-container"]') || r.row);
      CC.clickDeep(target);
      const ok = await CC.waitFor(() => {
        const cur = find();
        return (keyOf(title()) === key || !!cur?.row.querySelector('[aria-selected="true"]')) && document.querySelector(SEL.conversationPanel);
      }, 5000, 150);
      if (ok) {
        await CC.waitFor(() => read().length, 5000, 150);
        await CC.sleep(500);
        return true;
      }
    }
    return false;
  };

  const processQueue = async (id) => {
    while (pending.length && running && id === runId) {
      pending.sort((a, b) => a.at - b.at);
      const item = pending.shift();
      if (!(await openChat(item.key))) { log('não consegui abrir', item.name); continue; }
      log('iniciando conversa enfileirada', item.name);
      await respondIfNeeded();
      const after = chatRows().find((r) => r.key === item.key);
      if (after) {
        handled.set(item.key, item.sig);
        sigs.set(item.key, item.sig);
        if (after.sig !== item.sig) {
          log('nova mensagem permaneceu pendente durante a resposta', item.name);
        }
      }
      log('conversa enfileirada concluída', item.name);
    }
  };

  const tick = async () => {
    if (busy || !running || mediaCaptureRequested || mediaCaptureInProgress) return;
    busy = true;
    const id = runId;
    try {
      const hadBaseline = baselineDone;
      detectNew();
      await processQueue(id);
      if (hadBaseline && running && id === runId && !pending.length) await respondIfNeeded(); // conversa que já está aberta
    } catch (e) { log('erro no ciclo', e); }
    finally { busy = false; }
  };

  const loop = async (id) => {
    while (running && id === runId) {
      await tick();
      await CC.sleep(2500);
    }
  };

  // Reage rápido a mudanças do DOM e ao contador "(1) WhatsApp" do título, sem esperar o ciclo.
  let kicked = false;
  const kick = () => {
    if (!running || kicked || busy) return;
    kicked = true;
    CC.sleep(300).then(() => { kicked = false; tick().catch(() => {}); });
  };
  new MutationObserver(kick).observe(document.documentElement, { subtree: true, childList: true, characterData: true });
  const titleNode = document.querySelector('title');
  if (titleNode) new MutationObserver(kick).observe(titleNode, { childList: true, characterData: true, subtree: true });

  CC.handlers.CHAT_WATCH = ({ on }) => {
    if (!on) {
      running = false;
      runId++;
      return { ok: true, monitoring: false };
    }
    // Se o monitoramento já estiver ativo, mantém o estado para não reiniciar o ciclo
    // nem apagar o histórico de mensagens já respondidas (evita respostas duplicadas).
    if (running) {
      return { ok: true, monitoring: true, scope: 'todas as conversas individuais, por ordem de chegada' };
    }
    runId++;
    running = true;
    baselineDone = false;
    loop(runId);
    return { ok: true, monitoring: running, scope: 'todas as conversas individuais, por ordem de chegada' };
  };

  // ---------- Espelhamento do Vizzion Brain no WhatsApp ----------
  const adminConnections = new Map();
  const digits = (v) => String(v || '').replace(/\D/g, '');

  const isAdminChat = (name, connection) => {
    if (!connection) return false;
    const k = keyOf(name);
    if (!k) return false;
    return k.includes(connection.last5) ||
      (connection.chatKey && k === connection.chatKey) ||
      (k === keyOf(title()) && digits(chatPhone()).endsWith(connection.last5));
  };

  CC.handlers.ADMIN_MIRROR = async ({ role, text, phone }) => {
    if (role === 'user') return { ok: true, skipped: true };
    const phoneDigits = digits(phone);
    if (phoneDigits.length < 5) return { ok: false, error: 'Número do administrador inválido para o espelhamento.' };
    const phoneKey = phoneDigits;
    let connection = adminConnections.get(phoneKey);
    if (!connection) {
      connection = { last5: phoneDigits.slice(-5), chatKey: '' };
      adminConnections.set(phoneKey, connection);
    }
    const current = title();
    if (isAdminChat(current, connection) && !connection.chatKey) connection.chatKey = keyOf(current);
    if (!isAdminChat(current, connection)) {
      const find = () => chatRows().find((r) => r.key === connection.chatKey || r.key.includes(connection.last5));
      const row = find();
      if (!row) return { ok: false, error: 'Conversa do admin não encontrada na lista.' };
      const opened = await openChat(connection.chatKey || row.key);
      if (!opened || !isAdminChat(title(), connection)) {
        return { ok: false, error: 'O WhatsApp não confirmou a abertura da conversa admin; mensagem não enviada.' };
      }
      if (!connection.chatKey) connection.chatKey = keyOf(title());
    }
    const expectedChat = title();
    if (!expectedChat || !isAdminChat(expectedChat, connection)) {
      return { ok: false, error: 'A conversa aberta não corresponde ao administrador conectado; mensagem não enviada.' };
    }
    return CC.handlers.CHAT_FILL({ text, send: true, expectedChat });
  };

  window.__CC_wa = 1;
  delete window.__CC_wa_boot_error;
  } catch (error) {
    const detail = error instanceof Error ? `${error.message}${error.stack ? `\n${error.stack}` : ''}` : String(error);
    window.__CC_wa_boot_error = detail.slice(0, 4000);
    console.error('[Vizzion/WA] Falha ao inicializar o content script:', error);
    CC.handlers.CHAT_WATCH = () => ({
      ok: false,
      monitoring: false,
      error: `Falha ao inicializar whatsapp.js: ${window.__CC_wa_boot_error}`,
    });
  }
})();
