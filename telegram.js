// Telegram Web (versões K e A). Seletores centralizados no topo.
(() => {
  if (window.__CC_tg) return;
  window.__CC_tg = 1;
  const CC = window.__CC;

  const isK = () => !!document.querySelector('.bubbles-inner');
  const q = (k, a) => document.querySelector(isK() ? k : a);

  const title = () => (q('.chat-info .peer-title', '.MiddleHeader .fullName, .ChatInfo .fullName')?.innerText || '').trim();
  const compose = () => q('.input-message-input[contenteditable="true"]', '#editable-message-text');
  const peerId = (element) => {
    const node = element?.matches?.('[data-peer-id]') ? element : element?.closest?.('[data-peer-id]');
    return String(node?.getAttribute('data-peer-id') || '');
  };
  const isIndividualPeer = (element) => {
    if (!element) return false;
    const id = peerId(element);
    const hints = `${element.className || ''} ${element.querySelector?.('.is-forum, .is-topic')?.className || ''}`;
    return /^\d+$/.test(id) && Number(id) > 0 && !/is-forum|is-topic|channel/i.test(hints);
  };
  const chatRows = () => [...new Set(document.querySelectorAll(
    '#column-left .chatlist-chat[data-peer-id], #column-left .ListItem[data-peer-id], .LeftColumn .ListItem[data-peer-id], .chatlist .chatlist-chat[data-peer-id], a.ListItem[data-peer-id]'
  ))];
  const activePeer = () => document.querySelector(
    '.chat-info [data-peer-id], .MiddleHeader [data-peer-id], .ChatInfo [data-peer-id]'
  );
  const isIndividualChat = () => {
    const header = q('.chat-info', '.MiddleHeader, .ChatInfo');
    const activeTitle = norm(title());
    const matchingRow = header && activeTitle
      ? chatRows().find((row) =>
        norm(row.querySelector('.peer-title, .fullName, [title], [dir="auto"]')?.textContent) === activeTitle
      )
      : null;
    const peer = activePeer() || matchingRow;
    if (!isIndividualPeer(peer)) return false;
    return !/membros|members|inscritos|subscribers/i.test(
      q('.chat-info .info', '.ChatInfo .status')?.innerText || ''
    );
  };
  const isGroup = () => !isIndividualChat();

  const read = () => {
    const list = isK()
      ? [...document.querySelectorAll('.bubbles-inner .bubble[data-mid]')].map((b) => ({
          dir: b.classList.contains('is-out') ? 'out' : 'in',
          text: (b.querySelector('.message')?.innerText || '').trim(),
        }))
      : [...document.querySelectorAll('.messages-container .Message')].map((m) => ({
          dir: m.classList.contains('own') ? 'out' : 'in',
          text: (m.querySelector('.text-content')?.innerText || '').trim(),
        }));
    return list.filter((m) => m.text).slice(-12);
  };

  CC.handlers.CHAT_STATUS = () => ({ ok: true, loggedIn: !!compose() || !!title(), chat: title(), group: isGroup() });
  CC.handlers.CHAT_READ = () => ({ ok: true, chat: title(), group: isGroup(), messages: read() });

  CC.handlers.CHAT_FILL = async ({ text, send, expectedChat, allowGroup }) => {
    const expected = String(expectedChat || '').trim();
    const outgoingText = String(text || '').trim();
    const permittedChat = () => allowGroup === true || isIndividualChat();
    if (!outgoingText) return { ok: false, error: 'A mensagem está vazia.' };
    if (!permittedChat()) return { ok: false, blocked: true, error: 'Envio bloqueado: só é permitido responder contatos individuais do Telegram.' };
    if (expected && norm(title()) !== norm(expected)) return { ok: false, blocked: true, error: `Envio bloqueado: a conversa aberta é "${title()}", não "${expected}".` };
    const box = await CC.waitFor(compose, 5000);
    if (!box) return { ok: false, error: 'Abra uma conversa no Telegram Web primeiro.' };
    if (!permittedChat()) return { ok: false, blocked: true, error: 'Envio bloqueado porque o chat aberto não foi identificado como contato individual.' };
    if (expected && norm(title()) !== norm(expected)) return { ok: false, blocked: true, error: 'Envio bloqueado porque a conversa mudou.' };
    const beforeSignature = read().map((message) => `${message.dir}:${message.text}`).join('\n');
    CC.setText(box, outgoingText);
    if (send) {
      await CC.sleep(400);
      if (!permittedChat() || (expected && norm(title()) !== norm(expected))) return { ok: false, blocked: true, error: 'Envio bloqueado porque a conversa mudou antes do clique.' };
      const btn = q('button.btn-send', 'button.Button.send, button[aria-label="Send Message"]');
      if (!btn) return { ok: false, error: 'Botão de enviar não encontrado.' };
      btn.click();
      const sent = await CC.waitFor(() => {
        const messages = read();
        const signature = messages.map((message) => `${message.dir}:${message.text}`).join('\n');
        const latest = messages[messages.length - 1];
        return signature !== beforeSignature && latest?.dir === 'out' && norm(latest.text) === norm(outgoingText);
      }, 5000, 200);
      if (!sent) return { ok: false, sent: false, uncertain: true, error: 'O Telegram não confirmou a mensagem enviada. Confira a conversa; não repeti o envio.' };
    }
    return { ok: true, sent: Boolean(send) };
  };

  CC.handlers.CHAT_OPEN = async ({ name, allowGroup }) => {
    const input = document.querySelector('#column-left .input-search-input, #telegram-search-input');
    if (!input) return { ok: false, error: 'Caixa de busca do Telegram não encontrada.' };
    input.focus();
    CC.setText(input, name);
    const want = norm(name);
    const hit = await CC.waitFor(
      () => {
        const rows = chatRows().filter((row) => allowGroup === true || isIndividualPeer(row));
        const candidates = rows.map((row) => {
          const titleNode = row.querySelector('.peer-title, .fullName, [title], [dir="auto"]');
          return {
            row,
            title: (titleNode?.getAttribute('title') || titleNode?.innerText || '').trim(),
            searchText: `${titleNode?.getAttribute('title') || ''} ${row.innerText || ''}`,
          };
        });
        const exact = candidates.find(({ title }) => norm(title) === want);
        if (exact) return exact;
        const wantedDigits = String(name || '').replace(/\D/g, '');
        if (wantedDigits.length < 7) return null;
        return candidates.find(({ searchText }) => searchText.replace(/\D/g, '').includes(wantedDigits)) || null;
      },
      5000
    );
    if (!hit) return { ok: false, error: `${allowGroup === true ? 'Conversa' : 'Contato individual'} "${name}" não encontrado.` };
    CC.click(hit.row);
    await CC.sleep(900);
    if ((allowGroup !== true && !isIndividualChat()) || norm(title()) !== norm(hit.title)) {
      return { ok: false, blocked: true, error: 'A abertura da conversa não foi confirmada.' };
    }
    return { ok: true, chat: title() };
  };

  let watchToken = 0;
  let monitoring = false;
  let scanning = false;
  let monitorObserver = null;
  let observerQueued = false;
  let last = '';
  const seenByChat = new Map();
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const sig = () => {
    const ms = read();
    const l = ms[ms.length - 1];
    return l ? `${title()}|${ms.length}|${l.dir}|${l.text}` : '';
  };
  const notifyIncoming = async (chatName, group, ms) => {
    if (group || !isIndividualChat()) return;
    const latest = ms[ms.length - 1];
    if (!latest || latest.dir !== 'in' || !latest.text) return;
    const key = `${chatName}|${latest.text}`;
    if (seenByChat.get(chatName) === key) return;
    seenByChat.set(chatName, key);
    try {
      await chrome.runtime.sendMessage({
        type: 'INCOMING',
        papel: CC.role === 'atendimento' ? 'atendimento' : 'painel',
        net: 'telegram',
        chat: chatName,
        group,
        text: latest.text,
        messages: ms,
        unreadScan: true,
      });
    } catch (error) {
      console.warn('[Vizzion] Não foi possível encaminhar mensagem do Telegram ao painel:', error);
    }
  };
  const unreadRows = () => {
    const candidates = chatRows();
    const found = [];
    for (const row of candidates) {
      if (!row.getClientRects().length || !isIndividualPeer(row)) continue;
      const labels = [...row.querySelectorAll('[aria-label], [title], .badge, .counter, .unread, .UnreadBadge, .unread-count')]
        .map(el => norm([el.getAttribute('aria-label'), el.getAttribute('title'), el.innerText, el.className].filter(Boolean).join(' ')));
      const unread = labels.some(s => /unread|nao lida|mensagem nova|new message|\bunread\b/.test(s)) ||
        !!row.querySelector('.unread, .UnreadBadge, .unread-count, .badge, .counter') && /\d+/.test(row.innerText || '');
      if (!unread) continue;
      const titleNode = row.querySelector('.peer-title, .fullName, [title], [dir="auto"]');
      const name = (titleNode?.getAttribute('title') || titleNode?.innerText || '').trim();
      if (!name || found.some(x => x.row === row)) continue;
      found.push({ row, name });
    }
    return found;
  };
  const scanUnread = async () => {
    for (const item of unreadRows()) {
      if (!monitoring) return;
      CC.click(item.row);
      await CC.sleep(900);
      const chatName = title() || item.name;
      const ms = read();
      await notifyIncoming(chatName, isGroup(), ms);
      await CC.sleep(250);
    }
  };
  const tick = async () => {
    if (scanning || !monitoring) return;
    scanning = true;
    try {
      await scanUnread();
      const ms = read();
      const latest = ms[ms.length - 1];
      if (!isGroup() && latest?.dir === 'in' && latest.text) {
        const s = sig();
        if (s !== last) {
          last = s;
          await notifyIncoming(title(), isGroup(), ms);
        }
      }
    } finally { scanning = false; }
  };
  const monitorLoop = async (token) => {
    while (monitoring && token === watchToken) {
      try { await tick(); }
      catch (error) { console.warn('[Vizzion] Falha ao verificar mensagens do Telegram:', error); }
      await CC.sleep(2500);
    }
  };
  const observedMessageSurface = () => document.querySelector(
    '.bubbles-inner, .messages-container, #column-center, #page-chats'
  );
  const startMessageObserver = () => {
    if (monitorObserver) return;
    const surface = observedMessageSurface();
    if (!surface) return;
    monitorObserver = new MutationObserver(() => {
      if (!monitoring || observerQueued) return;
      observerQueued = true;
      queueMicrotask(() => {
        observerQueued = false;
        if (monitoring) void tick();
      });
    });
    monitorObserver.observe(surface, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['class', 'data-mid', 'style'],
    });
  };
  const stopMessageObserver = () => {
    monitorObserver?.disconnect();
    monitorObserver = null;
    observerQueued = false;
  };
  CC.handlers.CHAT_WATCH = ({ on }) => {
    watchToken += 1;
    monitoring = Boolean(on);
    if (monitoring) {
      last = '';
      startMessageObserver();
      void monitorLoop(watchToken);
    } else stopMessageObserver();
    return { ok: true, monitoring, scope: 'conversas não lidas e conversa aberta' };
  };
})();
