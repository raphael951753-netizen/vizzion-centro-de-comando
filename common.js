// Utilitários compartilhados pelos content scripts (rodam dentro das abas das redes).
(() => {
  if (window.__CC) return;
  const CC = (window.__CC = { handlers: {}, parts: {}, files: {}, role: 'painel', protocolVersion: '2026-11-23-telegram-background-1' });
  CC.diagnostic = (event, details = {}, severity = 'info') => {
    try {
      chrome.runtime.sendMessage({
        type: 'WA_DIAGNOSTIC_EVENT',
        event: String(event || 'content_script_event'),
        details: {
          papel: CC.role === 'atendimento' ? 'atendimento' : 'painel',
          ...(details && typeof details === 'object' ? details : { value: details }),
        },
        severity: ['info', 'warn', 'error'].includes(severity) ? severity : 'info',
      });
    } catch (_) {
      // O diagnóstico não pode interromper a automação.
    }
  };

  // Em aba oculta o Chrome limita setTimeout (1x/s e até 1x/min). Para esperas longas
  // o relógio vem do service worker, que não sofre essa limitação.
  CC.sleep = (ms) => new Promise((resolve) => {
    const n = Math.min(Number(ms) || 0, 60000);
    if (n < 120) return setTimeout(resolve, n);
    // Preferir relógio do service worker para abas ocultas; evitar resolver por timeout de fallback,
    // senão CC.waitFor avança rápido demais em background e o envio "parece" travado até focar a aba.
    let done = false;
    const fin = () => { if (!done) { done = true; resolve(); } };
    if (!document.hidden) return setTimeout(fin, n);
    try {
      chrome.runtime.sendMessage({ type: 'CC_ALARM', ms: n }, () => {
        if (chrome.runtime.lastError) return setTimeout(fin, n);
        fin();
      });
    } catch (_) { setTimeout(fin, n); }
  });

  CC.waitFor = async (fn, timeout = 15000, step = 300) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      let v;
      try { v = fn(); } catch (_) {}
      if (v) return v;
      await CC.sleep(step);
    }
    return null;
  };

  // Escreve texto em <input>, <textarea> ou campo contenteditable (editores React/Lexical/Draft).
  CC.setText = (el, text) => {
    el.focus();
    if (!el.isContentEditable) {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, text);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    const sel = getSelection();
    const range = document.createRange();
    range.selectNodeContents(el);
    sel.removeAllRanges();
    sel.addRange(range);
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    const probe = text.trim().slice(0, 12);
    if (probe && !el.innerText.includes(probe)) {
      text.split('\n').forEach((line, i) => {
        if (i) document.execCommand('insertLineBreak');
        if (line) document.execCommand('insertText', false, line);
      });
    }
  };

  CC.click = (el) => {
    ['mousedown', 'mouseup', 'click'].forEach((t) =>
      el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }))
    );
  };

  // Clique completo (pointer + mouse) no elemento mais interno: o evento sobe (bubbles) por todos
  // os ancestrais, então qualquer handler do React na cadeia é acionado.
  CC.clickDeep = (el) => {
    const r = el.getBoundingClientRect();
    const o = { bubbles: true, cancelable: true, composed: true, view: window, button: 0,
      clientX: r.left + Math.min(r.width / 2, 40), clientY: r.top + r.height / 2 };
    ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach((t) => {
      const Ev = t.startsWith('pointer') && window.PointerEvent ? PointerEvent : MouseEvent;
      el.dispatchEvent(new Ev(t, o));
    });
  };

  CC.findByText = (selector, regex) =>
    [...document.querySelectorAll(selector)].find((e) =>
      regex.test(((e.innerText || '') + ' ' + (e.getAttribute('aria-label') || '')).trim())
    );

  CC.attach = (input, fileOrFiles) => {
    const files = Array.isArray(fileOrFiles) ? fileOrFiles : [fileOrFiles];
    const dt = new DataTransfer();
    files.filter(Boolean).forEach(file => dt.items.add(file));
    if (files.filter(Boolean).length > 1) input.multiple = true;
    input.files = dt.files;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };

  CC.banner = (msg) => {
    let b = document.getElementById('__cc_banner');
    if (!b) {
      b = document.createElement('div');
      b.id = '__cc_banner';
      b.style.cssText =
        'position:fixed;z-index:2147483647;left:50%;top:12px;transform:translateX(-50%);background:#14222b;color:#fff;padding:10px 16px;border-radius:8px;font:14px system-ui;box-shadow:0 4px 20px rgba(0,0,0,.35);cursor:pointer';
      b.title = 'Clique para fechar';
      b.onclick = () => b.remove();
      document.body.appendChild(b);
    }
    b.textContent = msg;
  };

  chrome.runtime.onMessage.addListener((m, _sender, send) => {
    if (m?.papel === 'atendimento' || m?.papel === 'painel') CC.role = m.papel;
    if (m.type === 'PING') {
      send({
        ok: true,
        commonVersion: CC.protocolVersion || 'legacy',
        hasWhatsAppHandler: typeof CC.handlers.CHAT_WATCH === 'function',
        hasInstagramReplyQueue: typeof CC.handlers.SOCIAL_REPLY_RESULT === 'function' &&
          typeof CC.handlers.CHAT_REOPEN === 'function',
        hasWhatsAppAckHandler: window.__CC_wa_ack === true,
        hasWhatsAppVideoCapture: typeof window.__CC_WA_VIDEO_CAPTURE?.capture === 'function',
        hasPostFillHandler: typeof CC.handlers.POST_FILL === 'function',
        hasQueuePostHandler: typeof CC.handlers.POST_QUEUE === 'function',
        whatsappBootError: String(window.__CC_wa_boot_error || ''),
      });
      return;
    }
    if (m.type === 'FILE_RELEASE') {
      const ids = Array.isArray(m.ids) ? m.ids.filter((id) => typeof id === 'string') : [];
      for (const id of ids) {
        delete CC.files[id];
        delete CC.parts[id];
      }
      send({ ok: true, released: ids.length });
      return;
    }
    if (m.type === 'FILE_CHUNK') {
      const arr = (CC.parts[m.id] = CC.parts[m.id] || []);
      arr[m.idx] = Uint8Array.from(atob(m.data), (c) => c.charCodeAt(0));
      let file = null;
      if (arr.filter(Boolean).length === m.total) {
        file = new File(arr, m.name, { type: m.mime || 'application/octet-stream' });
        CC.files[m.id] = file;
        delete CC.parts[m.id];
      }
      send({
        ok: true,
        id: m.id,
        complete: Boolean(file),
        ...(file ? { name: file.name, size: file.size, mime: file.type } : {}),
      });
      return;
    }
    const h = CC.handlers[m.type];
    if (!h) {
      if (m.type === 'CHAT_WATCH') {
        const detail = window.__CC_wa_boot_error;
        send({
          ok: false,
          error: detail
            ? `Falha ao inicializar whatsapp.js: ${String(detail).slice(0, 4000)}`
            : 'O handler CHAT_WATCH não foi registrado pela aba.',
        });
      }
      return;
    }
    Promise.resolve(h(m)).then(send).catch((e) => send({ ok: false, error: String((e && e.message) || e) }));
    return true;
  });
})();
