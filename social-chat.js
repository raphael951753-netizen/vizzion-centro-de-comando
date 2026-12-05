// Leitura conservadora de conversas nas caixas de entrada sociais.
(() => {
  const CC = window.__CC;
  if (!CC || window.__CC_social_chat) return;

  const host = location.hostname;
  const network = host === 'www.instagram.com'
    ? 'instagram'
    : host === 'www.facebook.com'
      ? 'facebook'
      : host === 'www.tiktok.com'
        ? 'tiktok'
        : '';
  if (!network) return;
  if (network === 'tiktok' && window === window.top) return;
  window.__CC_social_chat = true;

  const config = {
    instagram: {
      route: () => location.pathname.startsWith('/direct/'),
      rows: ['main [role="button"]'],
      messages: ['main [data-testid*="message"]', 'main [role="listitem"]', 'main [role="group"] [dir="auto"]', 'main [role="group"]', 'main div[dir="auto"]', 'main [role="presentation"]'],
      title: [
        '[data-pagelet="IGDInboxHeaderOffMsys"] h2[dir="auto"]',
        '[data-pagelet="IGDInboxHeaderOffMsys"] [role="heading"]',
        'main header [dir="auto"]', 'main header h1', 'main header h2', 'main header h3',
      ],
      composer: [
        '[data-pagelet="IGDComposerForCannes"] [contenteditable="true"][role="textbox"][aria-placeholder="Mensagem..."][data-lexical-editor="true"]',
        '[data-pagelet="IGDComposerForCannes"] [contenteditable="true"][role="textbox"][aria-placeholder="Message..."][data-lexical-editor="true"]',
        'main [contenteditable="true"][role="textbox"][aria-label*="Mensagem"]',
        'main [contenteditable="true"][role="textbox"][aria-label*="Message"]',
        'main [contenteditable="true"][data-placeholder*="Mensagem"]',
        'main [contenteditable="true"][data-placeholder*="Message"]',
        'main textarea[placeholder*="Mensagem"]',
        'main textarea[placeholder*="Message"]',
        'main textarea',
        'main [contenteditable="true"][role="textbox"]',
        'main [role="textbox"]',
        'main [contenteditable="true"]',
      ],
    },
    facebook: {
      route: () => /^\/messages(?:\/|$)/.test(location.pathname),
      rows: ['[data-pagelet="MWInboxThreadListContainer"] [role="row"]', '[role="grid"] [role="row"]', '[role="grid"] [role="gridcell"]'],
      messages: [
        '[data-pagelet="MWV2MessageList"] [data-message-id][aria-roledescription="mensagem"]',
        '[data-pagelet="MWMessageRow"] [data-message-id][aria-roledescription="mensagem"]',
        '[data-pagelet="MWInboxDetail"] [role="log"] > *',
        '[role="main"] [role="log"] > *',
        '[role="main"] [role="listitem"] [dir="auto"]',
        '[role="main"] [role="listitem"]',
        '[role="main"] [data-testid*="message"]',
      ],
      title: [
        '[data-pagelet="MWInboxDetail"] h3[dir="auto"]',
        '[data-pagelet="MWInboxDetail"] [role="heading"]',
        '[role="main"] [role="heading"]', '[role="main"] h1', '[role="main"] h2', '[role="main"] h3',
      ],
      composer: [
        '[data-pagelet="MWInboxDetail_MessageList_ThreadComposer"] [contenteditable="true"][role="textbox"]',
        '[data-pagelet="MWInboxDetail_MessageList_ThreadComposer"] [role="textbox"]',
        '[role="main"] [contenteditable="true"][role="textbox"]',
        '[role="main"] textarea', '[role="main"] [contenteditable="true"]',
      ],
    },
    tiktok: {
      route: () => window !== window.top && (
        location.pathname.startsWith('/business-suite/messages') ||
        (location.pathname === '/messages' && new URLSearchParams(location.search).get('scene') === 'business') ||
        Boolean(document.querySelector('[data-e2e="dm-new-conversation-list"], [data-e2e="dm-new-chatbox"]'))
      ),
      rows: ['[data-e2e="dm-new-conversation-item"]'],
      messages: ['[data-e2e="dm-new-chatbox"] [data-e2e="dm-new-chat-item"] [dir="auto"]', '[data-e2e="dm-new-chatbox"] [data-e2e="dm-new-chat-item"]', '[data-testid*="message-item"]', '[data-e2e*="message-item"]'],
      title: [
        '[data-e2e="dm-new-chatbox"] [data-e2e="dm-new-chat-nickname"]',
        '[data-e2e="dm-new-chatbox"] [data-e2e="dm-new-conversation-nickname"]',
        '[data-e2e="dm-new-chatbox"] [dir="auto"]',
        '[data-e2e="dm-new-conversation-header"] [data-e2e="dm-new-conversation-nickname"]',
        '[data-e2e="dm-new-conversation-header"] [dir="auto"]',
        '[data-testid*="conversation-title"]',
        'main header [dir="auto"]',
        'main h1',
        'main h2',
      ],
      composer: [
        '[data-e2e="dm-new-chatbox"] [contenteditable="true"]',
        '[data-e2e="dm-new-chatbox"] textarea',
        '[data-e2e="dm-new-chatbox"] [role="textbox"]',
        '[data-testid*="message"] [contenteditable="true"]',
        'main textarea',
        'main [contenteditable="true"][role="textbox"]',
        'main [contenteditable="true"]',
      ],
    },
  }[network];

  const normalize = (value) => String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const normalizeTikTokText = (value) => normalize(
    String(value || '').replace(/[\u200B-\u200D\uFEFF]/g, '')
  );
  const tiktokEditorTextCandidates = (box) => (box.isContentEditable
    ? [box.innerText, box.textContent]
    : [box.value]
  ).map((value) => String(value || ''));
  const tiktokEditorMatches = (box, expected) => {
    const populated = tiktokEditorTextCandidates(box)
      .filter((value) => normalizeTikTokText(value));
    return populated.length > 0 &&
      populated.every((value) => normalizeTikTokText(value) === normalizeTikTokText(expected));
  };
  const normalizeLineLayout = (value) => String(value || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => normalize(line))
    .join('\n')
    .trim();
  const conversationId = () => {
    const path = String(location.pathname || '');
    if (network === 'instagram') {
      return path.match(/^\/direct\/(?:t\/)?([^/]+)/i)?.[1] || '';
    }
    if (network === 'facebook') {
      return path.match(/^\/messages\/(?:e2ee\/)?t\/([^/]+)/i)?.[1] || '';
    }
    return '';
  };
  const conversationUrl = () => `${location.origin}${location.pathname}`;
  const visible = (element) => Boolean(element?.getClientRects?.().length);
  const firstVisible = (selectors, root = document) => {
    for (const selector of selectors) {
      const element = [...root.querySelectorAll(selector)].find(visible);
      if (element) return element;
    }
    return null;
  };
  const isGenericTitle = (value) => /^(?:messages?|messenger|direct|inbox|caixa de entrada|mensagens|conversas|business suite|tiktok)$/i.test(normalize(value));
  const title = () => {
    const element = firstVisible(config.title);
    const value = String(element?.getAttribute('title') || element?.innerText || '').trim();
    const conversation = value.replace(/^(?:conversa com|conversation with)\s+/i, '').trim();
    return isGenericTitle(conversation) ? '' : conversation;
  };
  const conversationName = (row) => {
    const candidates = [
      ...[...row.querySelectorAll('[data-e2e="dm-new-conversation-nickname"], [dir="auto"]')]
        .map((element) => element.innerText),
      row.getAttribute('aria-label'),
      row.getAttribute('title'),
      ...[...row.querySelectorAll('[aria-label], [title]')]
        .map((element) => element.getAttribute('aria-label') || element.getAttribute('title')),
    ];
    return candidates.map((value) => String(value || '').split(/[,·|]/)[0].trim())
      .find((value) => value && value.length < 120 && !/^(?:unread|new message|mensagem nova|visualizado|seen)$/i.test(value))
      || '';
  };
  const messageNodeSelectors = config.messages.join(',');
  const messageNodes = () => [...document.querySelectorAll(messageNodeSelectors)]
    .filter((element) => visible(element) && (element.innerText || '').trim())
    .filter((element) => !element.querySelector(messageNodeSelectors))
    .slice(-80);
  const messageSurface = (element) => {
    for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
      if (node.matches('[role="log"]')) return node;
      const style = window.getComputedStyle(node);
      if (/(auto|scroll)/.test(style.overflowY) && node.clientWidth > 0) return node;
    }
    return element.closest('main, [role="main"]');
  };
  const directionOf = (element) => {
    const nestedMessageHints = [...element.querySelectorAll('[aria-label]')]
      .map((child) => child.getAttribute('aria-label') || '')
      .filter((value) => /message|mensagem|sent|received|enviad|recebid/i.test(value));
    let node = element;
    for (let depth = 0; node && depth < 4; depth += 1, node = node.parentElement) {
      const hints = normalize([
        node.getAttribute('aria-label'),
        node.getAttribute('data-testid'),
        node.getAttribute('data-e2e'),
        node.getAttribute('data-sender'),
        node.className,
        ...(node === element ? nestedMessageHints : []),
      ].filter((value) => typeof value === 'string').join(' '));
      if (/\b(outgoing|sent|own|from me|message-out|message-sent|enviada|enviado|voce enviou)\b/.test(hints)) return 'out';
      if (/\b(incoming|received|message-in|message-received|recebida|recebido|received from)\b/.test(hints)) return 'in';
    }
    if (network === 'tiktok' && element.closest('[data-e2e="dm-new-chat-item"]')?.querySelector('[data-e2e="chat-avatar"]')) return 'in';

    const surface = network === 'tiktok'
      ? element.closest('[data-e2e="dm-new-message-list"]')
      : network === 'instagram'
        ? element.closest('[role="group"]') || messageSurface(element)
        : messageSurface(element);
    if (network === 'facebook' && /https?:\/\/|(?:^|\s)www\./i.test(String(element.innerText || ''))) {
      const textNodeRect = [...element.querySelectorAll('div[dir="auto"], span[dir="auto"], a[href]')]
        .filter(visible)
        .filter((child) => normalize(child.innerText || child.textContent))
        .map((child) => child.getBoundingClientRect())
        .find((rect) => rect.width > 0);
      if (textNodeRect && surface) {
        const surfaceRect = surface.getBoundingClientRect();
        const leftGap = Math.max(0, textNodeRect.left - surfaceRect.left);
        const rightGap = Math.max(0, surfaceRect.right - textNodeRect.right);
        if (Math.abs(leftGap - rightGap) > Math.max(24, surfaceRect.width * 0.08)) {
          return leftGap > rightGap ? 'out' : 'in';
        }
      }
      return 'in';
    }
    if (!surface) return '';
    const surfaceRect = surface.getBoundingClientRect();
    const facebookTextRect = network === 'facebook'
      ? [...element.querySelectorAll('div[dir="auto"], span[dir="auto"]')]
        .filter((child) => visible(child) && normalize(child.innerText))
        .map((child) => child.getBoundingClientRect())
        .filter((rect) => rect.width > 0 && rect.width < surfaceRect.width * 0.8)
        .sort((left, right) => left.width - right.width)[0]
      : null;
    const messageRect = facebookTextRect || element.getBoundingClientRect();
    if (!surfaceRect.width || !messageRect.width || messageRect.width >= surfaceRect.width * 0.8) return '';
    const leftGap = Math.max(0, messageRect.left - surfaceRect.left);
    const rightGap = Math.max(0, surfaceRect.right - messageRect.right);
    const alignmentThreshold = Math.max(24, surfaceRect.width * 0.08);
    if (Math.abs(leftGap - rightGap) <= alignmentThreshold) return '';
    return leftGap > rightGap ? 'out' : 'in';
  };
  const readMessages = () => messageNodes().map((element, index) => {
      const text = String(element.innerText || '').trim();
      const dir = directionOf(element);
      const timestamp = element.querySelector('time[datetime]')?.getAttribute('datetime') ||
        element.querySelector('[data-timestamp]')?.getAttribute('data-timestamp') || '';
      const nativeId = element.getAttribute('data-message-id') ||
        element.getAttribute('data-testid') ||
        element.getAttribute('data-e2e') ||
        element.id;
      const domIdentity = `dom-${dir}-${timestamp}-${normalize(text).slice(0, 180)}`;
      return {
        element,
        text,
        dir,
        id: String(nativeId || `${domIdentity}-${index}`),
        dedupeId: String(nativeId || domIdentity),
      };
    }).filter((entry) => {
      if (!entry.text) return false;
      return true;
    });
  const isUnread = (row) => {
    if (network === 'tiktok' && row.querySelector('[data-e2e="dm-new-conversation-unread"]')) return true;
    const hints = normalize([
      row.getAttribute('aria-label'),
      row.getAttribute('title'),
      row.getAttribute('data-testid'),
      row.getAttribute('data-e2e'),
      row.className,
      ...[...row.querySelectorAll('[aria-label], [title], [data-testid], [class*="unread"], [class*="Unread"]')]
        .map((element) => [
          element.getAttribute('aria-label'),
          element.getAttribute('title'),
          element.getAttribute('data-testid'),
          element.className,
          element.innerText,
        ].filter(Boolean).join(' ')),
      row.innerText,
    ].filter(Boolean).join(' '));
    if (/\b(unread|unseen|new message|new messages|mensagem nova|mensagens novas|nao lida|nao lido)\b/.test(hints)) return true;
    const previewNodes = [...row.querySelectorAll('[dir="auto"]')]
      .filter(visible)
      .filter((element) => !/^\d+\s*(?:s|m|min|h|d|sem|w|mo)\b/i.test(normalize(element.innerText)))
    const preview = previewNodes[previewNodes.length - 1];
    if (!preview) return false;
    const weight = window.getComputedStyle(preview).fontWeight;
    return weight === 'bold' || Number(weight) >= 600;
  };
  const isConversationRow = (row) => {
    if (network === 'instagram') {
      return Boolean(row.querySelector('img, [role="img"]')) &&
        row.querySelectorAll('[dir="auto"]').length >= 2;
    }
    if (network === 'facebook') {
      return Boolean(row.querySelector('[role="gridcell"]')) &&
        Boolean(row.querySelector('img, [role="img"]')) &&
        row.querySelectorAll('[dir="auto"]').length >= 2;
    }
    return true;
  };
  const conversationRowCandidates = () =>
    [...new Set(config.rows.flatMap((selector) => [...document.querySelectorAll(selector)]))];
  const conversationRows = () => conversationRowCandidates()
    .filter((row) => visible(row) && isConversationRow(row) && conversationName(row));
  const facebookConversationTarget = (row) => {
    for (const link of row.querySelectorAll('a[href]')) {
      try {
        const url = new URL(link.href, location.href);
        const match = url.pathname.match(/^\/messages\/(?:e2ee\/)?t\/([^/]+)/i);
        if (url.origin === location.origin && match) {
          return { element: link, conversationId: match[1] };
        }
      } catch {
        continue;
      }
    }
    return { element: row, conversationId: '' };
  };
  const inViewport = (element) => {
    const rect = element.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0 &&
      rect.bottom > 0 && rect.top < window.innerHeight &&
      rect.right > 0 && rect.left < window.innerWidth)) return false;
    for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      const style = window.getComputedStyle(parent);
      if (!/(auto|scroll|hidden|clip)/.test(style.overflowY || '')) continue;
      const bounds = parent.getBoundingClientRect();
      if (rect.bottom <= bounds.top || rect.top >= bounds.bottom) return false;
    }
    return true;
  };
  const unreadRows = (rows = conversationRows()) => rows.filter((row) =>
    isUnread(row) && (network !== 'tiktok' || inViewport(row))
  );
  const rowSignatures = new Map();
  let rowBaselineReady = false;
  let lastFacebookScanSignature = '';
  let lastFacebookScanDiagnosticAt = 0;
  const rowSignature = (row) => {
    const name = normalize(conversationName(row));
    const values = [...row.querySelectorAll('[dir="auto"], [aria-label], [title]')]
      .map((element) => normalize(element.innerText || element.getAttribute('aria-label') || element.getAttribute('title')))
      .filter((value) => value && value !== name)
      .slice(-4);
    return values.join('|');
  };
  const changedConversationRows = (rows = conversationRows()) => {
    const changed = [];
    for (const row of rows) {
      const name = conversationName(row);
      const key = normalize(name) || name;
      const signature = rowSignature(row);
      const previous = rowSignatures.get(key);
      rowSignatures.set(key, signature);
      if (rowBaselineReady && (previous === undefined || previous !== signature)) changed.push(row);
    }
    if (rows.length) rowBaselineReady = true;
    return changed;
  };
  const socialReplyResults = new Map();
  CC.handlers.SOCIAL_REPLY_RESULT = ({ messageId, success, error }) => {
    const key = String(messageId || '');
    if (!key) return { ok: false, error: 'Identificador da resposta ausente.' };
    socialReplyResults.set(key, { success: success === true, error: String(error || '') });
    if (socialReplyResults.size > 200) socialReplyResults.delete(socialReplyResults.keys().next().value);
    return { ok: true };
  };
  const waitForSocialReply = async (messageId) => {
    const result = await CC.waitFor(() => socialReplyResults.get(messageId), 180000, 500);
    socialReplyResults.delete(messageId);
    if (!result) {
      CC.diagnostic('social_reply_wait_timeout', { network, messageId }, 'error');
      return false;
    }
    if (!result.success) {
      CC.diagnostic('social_reply_failed', { network, messageId, reason: result.error }, 'error');
      return false;
    }
    return true;
  };
  const scanRows = async (rows, token) => {
    const chatNames = [...new Set(rows.map(conversationName).filter(Boolean))];
    let clickedRows = 0;
    let confirmedOpens = 0;
    for (const [candidateIndex, chatName] of chatNames.entries()) {
      if (!monitoring || token !== monitorToken) return false;
      const row = conversationRows().find((candidate) =>
        normalize(conversationName(candidate)) === normalize(chatName)
      );
      if (!row) continue;
      const clickTarget = network === 'facebook'
        ? facebookConversationTarget(row)
        : { element: row, conversationId: '' };
      CC.clickDeep(clickTarget.element);
      clickedRows += 1;
      const openedTitle = await CC.waitFor(() => {
        const currentTitle = title();
        const titleMatches = currentTitle && normalize(currentTitle) === normalize(chatName);
        const conversationMatches = !clickTarget.conversationId || conversationId() === clickTarget.conversationId;
        return titleMatches && conversationMatches ? currentTitle : '';
      }, 8000, 250);
      if (network === 'facebook') {
        const route = location.pathname.replace(/\/t\/[^/]+(?=\/|$)/, '/t/[id]');
        CC.diagnostic(openedTitle
          ? 'facebook_conversation_selected'
          : 'facebook_conversation_selection_failed', {
          route,
          candidateIndex: candidateIndex + 1,
          candidateCount: chatNames.length,
          threadLinkFound: clickTarget.element !== row,
          conversationIdMatched: !clickTarget.conversationId || conversationId() === clickTarget.conversationId,
        }, openedTitle ? 'info' : 'warn');
        if (!openedTitle) {
          CC.diagnostic('facebook_conversation_scan_paused', {
            candidateIndex: candidateIndex + 1,
            candidateCount: chatNames.length,
            reason: 'conversation_selection_failed',
          }, 'warn');
          return false;
        }
      }
      if (!openedTitle) continue;
      confirmedOpens += 1;
      if (network === 'facebook') {
        const conversationState = await waitForFacebookConversationReady(
          chatName,
          clickTarget.conversationId,
          candidateIndex + 1,
          chatNames.length,
        );
        if (!conversationState) return false;
        if (!conversationState.incomingMessageCount && conversationState.unclassifiedMessageCount) {
          CC.diagnostic('facebook_message_direction_unresolved', {
            candidateIndex: candidateIndex + 1,
            candidateCount: chatNames.length,
            messageNodeCount: conversationState.messageNodeCount,
            unclassifiedMessageCount: conversationState.unclassifiedMessageCount,
          }, 'error');
          CC.diagnostic('facebook_conversation_scan_paused', {
            candidateIndex: candidateIndex + 1,
            candidateCount: chatNames.length,
            reason: 'message_direction_unresolved',
          }, 'warn');
          return false;
        }
      }
      if (!await notifyUnansweredMessages(openedTitle)) {
        if (network === 'facebook') {
          CC.diagnostic('facebook_conversation_scan_paused', {
            candidateIndex: candidateIndex + 1,
            candidateCount: chatNames.length,
            reason: 'reply_not_confirmed',
          }, 'warn');
        }
        return false;
      }
    }
    if (network === 'facebook' && chatNames.length) {
      CC.diagnostic('facebook_conversation_scan_complete', {
        candidateCount: chatNames.length,
        clickedRows,
        confirmedOpens,
        currentTitleDetected: Boolean(title()),
      });
    }
    return true;
  };

  const seenMessages = new Set();
  const failedMessages = new Set();
  let monitorToken = 0;
  let monitoring = false;
  let scanRunning = false;

  const notifyUnansweredMessages = async (chatName) => {
    const chat = String(chatName || title()).trim();
    if (!chat) return;
    const currentConversationId = conversationId();
    const messages = readMessages();
    let lastOutgoing = -1;
    messages.forEach((message, index) => {
      if (message.dir === 'out') lastOutgoing = index;
    });
    const unanswered = lastOutgoing < 0
      ? messages.slice(-1).filter((entry) => entry.dir === 'in')
      : messages.slice(lastOutgoing + 1).filter((entry) => entry.dir === 'in');
    // No Instagram, responda somente a mensagem pendente mais recente da
    // conversa. Mensagens antigas não podem disputar o mesmo editor de resposta.
    const pendingMessages = network === 'instagram' ? unanswered.slice(-1) : unanswered;
    for (const message of pendingMessages) {
      const messageKey = `${currentConversationId || chat.toLowerCase()}::${message.id}`;
      if (failedMessages.has(messageKey)) return false;
      if (seenMessages.has(messageKey)) continue;
      seenMessages.add(messageKey);
      if (seenMessages.size > 5000) seenMessages.delete(seenMessages.values().next().value);
      const messageId = `${network}:${messageKey}`;
      const claimId = `${network}:${currentConversationId || chat.toLowerCase()}::${message.dedupeId || message.id}`;
      CC.diagnostic('social_incoming_detected', {
        network,
        chat,
        conversationId: currentConversationId,
        messageId,
        claimId,
        textLength: message.text.length,
      });
      try {
        await chrome.runtime.sendMessage({
          type: 'INCOMING',
          papel: CC.role === 'atendimento' ? 'atendimento' : 'painel',
          net: network,
          chat,
          conversationId: currentConversationId,
          conversationUrl: conversationUrl(),
          text: message.text,
          messageId,
          claimId,
          messages: [{ id: message.id, dir: message.dir, text: message.text }],
          awaitReply: ['instagram', 'facebook'].includes(network) && CC.role === 'atendimento',
        });
        CC.diagnostic('social_incoming_dispatched', { network, chat, messageId });
        if (['instagram', 'facebook'].includes(network) && CC.role === 'atendimento') {
          if (!await waitForSocialReply(messageId)) {
            failedMessages.add(messageKey);
            return false;
          }
        }
      } catch (error) {
        CC.diagnostic('social_incoming_dispatch_failed', {
          network,
          chat,
          messageId,
          reason: error instanceof Error ? error.message : String(error),
        }, 'error');
        // Keep later scans from skipping or resending a message with an uncertain result.
        if (network === 'facebook' || network === 'instagram') {
          failedMessages.add(messageKey);
          return false;
        }
        continue;
      }
    }
    return true;
  };

  const scanUnread = async (token) => {
    if (failedMessages.size) return false;
    if (network !== 'tiktok') {
      const rows = conversationRows();
      const unread = unreadRows(rows);
      const changed = changedConversationRows(rows);
      const candidates = network === 'facebook'
        ? unread
        : [...new Set([...unread, ...changed])];
      if (network === 'facebook') {
        const messages = readMessages();
        const summary = {
          route: location.pathname.replace(/\/t\/[^/]+(?=\/|$)/, '/t/[id]'),
          rawRowCount: conversationRowCandidates().length,
          conversationRowCount: rows.length,
          unreadRowCount: unread.length,
          changedRowCount: changed.length,
          candidateRowCount: candidates.length,
          messageNodeCount: messages.length,
          incomingMessageCount: messages.filter((message) => message.dir === 'in').length,
          outgoingMessageCount: messages.filter((message) => message.dir === 'out').length,
          unclassifiedMessageCount: messages.filter((message) => !message.dir).length,
          openConversationDetected: Boolean(title()),
          composerDetected: Boolean(composer()),
        };
        const signature = JSON.stringify(summary);
        const now = Date.now();
        if (signature !== lastFacebookScanSignature || now - lastFacebookScanDiagnosticAt >= 30000) {
          CC.diagnostic('facebook_monitor_scan', summary);
          lastFacebookScanSignature = signature;
          lastFacebookScanDiagnosticAt = now;
        }
      }
      return scanRows(candidates, token);
    }

    const list = document.querySelector('[data-e2e="dm-new-conversation-list"]');
    if (!list) return true;
    const originalScrollTop = list.scrollTop;
    let expectedScrollTop = originalScrollTop;
    const pageSize = Math.max(120, Math.floor(list.clientHeight * 0.8));
    const pageCount = Math.min(30, Math.max(1, Math.ceil(list.scrollHeight / pageSize)));
    try {
      for (let page = 0; page < pageCount; page += 1) {
        const scanCompleted = await scanRows(unreadRows(), token);
        if (!scanCompleted || !monitoring || token !== monitorToken) return false;
        const nextScrollTop = Math.min(list.scrollTop + pageSize, list.scrollHeight - list.clientHeight);
        if (nextScrollTop <= list.scrollTop) break;
        list.scrollTop = nextScrollTop;
        expectedScrollTop = nextScrollTop;
        list.dispatchEvent(new Event('scroll', { bubbles: true }));
        await CC.sleep(400);
      }
    } finally {
      if (list.isConnected && list.scrollTop === expectedScrollTop && originalScrollTop !== expectedScrollTop) {
        list.scrollTop = originalScrollTop;
        list.dispatchEvent(new Event('scroll', { bubbles: true }));
      }
    }
    return true;
  };

  const monitorLoop = async (token) => {
    while (monitoring && token === monitorToken) {
      if (!scanRunning) {
        scanRunning = true;
        try {
          const scanCompleted = await scanUnread(token);
          if (!monitoring || token !== monitorToken) break;
          if (scanCompleted !== false) await notifyUnansweredMessages(title());
        } catch (error) {
          console.warn(`[Vizzion] Falha ao verificar mensagens do ${network}:`, error);
        } finally {
          scanRunning = false;
        }
      }
      await CC.sleep(2500);
    }
  };

  const composer = () => firstVisible(config.composer);
  const waitForFacebookConversationReady = async (chatName, expectedConversationId, candidateIndex, candidateCount) => {
    let previousSignature = '';
    let stableSince = 0;
    let lastState = {
      titleMatched: false,
      conversationIdMatched: false,
      messageNodeCount: 0,
      incomingMessageCount: 0,
      outgoingMessageCount: 0,
      unclassifiedMessageCount: 0,
      composerDetected: false,
    };
    const ready = await CC.waitFor(() => {
      const currentTitle = title();
      const titleMatched = Boolean(currentTitle && normalize(currentTitle) === normalize(chatName));
      const conversationIdMatched = !expectedConversationId || conversationId() === expectedConversationId;
      const messages = readMessages();
      const composerDetected = Boolean(composer());
      lastState = {
        titleMatched,
        conversationIdMatched,
        messageNodeCount: messages.length,
        incomingMessageCount: messages.filter((message) => message.dir === 'in').length,
        outgoingMessageCount: messages.filter((message) => message.dir === 'out').length,
        unclassifiedMessageCount: messages.filter((message) => !message.dir).length,
        composerDetected,
      };
      if (!titleMatched || !conversationIdMatched || !composerDetected || !messages.length) {
        previousSignature = '';
        stableSince = 0;
        return null;
      }
      const signature = messages.map((message) => `${message.id}:${message.dir}:${message.text}`).join('\u0000');
      if (signature !== previousSignature) {
        previousSignature = signature;
        stableSince = Date.now();
        return null;
      }
      if (Date.now() - stableSince < 1000) return null;
      return lastState;
    }, 30000, 250);
    if (!ready) {
      CC.diagnostic('facebook_conversation_load_timeout', {
        route: location.pathname.replace(/\/t\/[^/]+(?=\/|$)/, '/t/[id]'),
        candidateIndex,
        candidateCount,
        ...lastState,
      }, 'error');
      return null;
    }
    CC.diagnostic('facebook_conversation_ready', {
      route: location.pathname.replace(/\/t\/[^/]+(?=\/|$)/, '/t/[id]'),
      candidateIndex,
      candidateCount,
      ...ready,
    });
    return ready;
  };
  const socialPageAction = async (action, requestId, text = '') => {
    let result;
    try {
      result = await chrome.runtime.sendMessage({
        type: 'SOCIAL_PAGE_ACTION',
        network,
        action,
        requestId: String(requestId || ''),
        text,
        papel: CC.role === 'atendimento' ? 'atendimento' : 'painel',
      });
    } catch (error) {
      CC.diagnostic(`${network}_page_action_transport_failed`, {
        action,
        reason: String(error?.message || error),
      }, 'error');
      throw error;
    }
    CC.diagnostic(`${network}_page_action_response`, {
      action,
      ok: result?.ok === true,
      activeElement: result?.activeElement,
      documentHasFocus: result?.documentHasFocus,
      visibility: result?.visibility,
      expectedLength: result?.expectedLength,
      actualLength: result?.actualLength,
      innerTextLength: result?.innerTextLength,
      textContentLength: result?.textContentLength,
      innerTextMatches: result?.innerTextMatches,
      textContentMatches: result?.textContentMatches,
      clearedInnerTextLength: result?.clearedInnerTextLength,
      clearedTextContentLength: result?.clearedTextContentLength,
      isContentEditable: result?.isContentEditable,
      sendButtonFound: result?.sendButtonFound,
      sendButtonEnabled: result?.sendButtonEnabled,
      clicked: result?.clicked,
      matchedBy: result?.matchedBy || '',
      reason: result?.reason || '',
      draftLength: result?.draftLength,
      composerDraftLength: result?.composerDraftLength,
      eventDefaultPrevented: result?.eventDefaultPrevented,
      eventIsTrusted: result?.eventIsTrusted,
      error: String(result?.error || ''),
    }, result?.ok === false ? 'error' : 'info');
    if (!result?.ok) {
      const platform = network === 'facebook' ? 'Messenger' : network === 'tiktok' ? 'TikTok' : 'Instagram';
      throw new Error(result?.error || `${platform} page action was not confirmed.`);
    }
    return result;
  };
  const setSocialText = async (box, text, requestId) => {
    const target = String(text || '');
    const expectedLayout = normalizeLineLayout(target);
    const expectsLineBreaks = /\r|\n/.test(target);
    const editorMatches = (readings) => expectsLineBreaks
      ? normalizeLineLayout(readings.innerText) === expectedLayout
      : normalize(readings.innerText) === normalize(target) || normalize(readings.textContent) === normalize(target);
    const readEditorText = () => ({
      innerText: String(box.innerText || ''),
      textContent: String(box.textContent || ''),
    });
    let readings = readEditorText();
    if (editorMatches(readings)) {
      CC.diagnostic(`${network}_reply_editor_already_matches`, {
        expectedLength: target.length,
        innerTextLength: readings.innerText.length,
        textContentLength: readings.textContent.length,
        expectedLineBreakCount: Math.max(0, expectedLayout.split('\n').length - 1),
        actualLineBreakCount: Math.max(0, normalizeLineLayout(readings.innerText).split('\n').length - 1),
      });
      return;
    }
    const result = await socialPageAction('fill', requestId, target);
    readings = readEditorText();
    const textMatches = editorMatches(readings);
    if (!textMatches) {
      CC.diagnostic(`${network}_reply_editor_rejected`, {
        expectedLength: target.length,
        innerTextLength: readings.innerText.length,
        textContentLength: readings.textContent.length,
        expectedLineBreakCount: Math.max(0, expectedLayout.split('\n').length - 1),
        actualLineBreakCount: Math.max(0, normalizeLineLayout(readings.innerText).split('\n').length - 1),
        textMatches,
        lexicalEditor: box.getAttribute('data-lexical-editor') === 'true',
      }, 'error');
      const platform = network === 'facebook' ? 'Messenger' : 'Instagram';
      throw new Error(`${platform} did not confirm the full reply text in the editor.`);
    }
    CC.diagnostic(`${network}_reply_editor_filled`, {
      expectedLength: target.length,
      innerTextLength: readings.innerText.length,
      textContentLength: readings.textContent.length,
      expectedLineBreakCount: Math.max(0, expectedLayout.split('\n').length - 1),
      actualLineBreakCount: Math.max(0, normalizeLineLayout(readings.innerText).split('\n').length - 1),
      textMatches,
      activeElement: result.activeElement,
      sendButtonFound: result.sendButtonFound,
      sendButtonEnabled: result.sendButtonEnabled,
    });
  };
  const sendButton = () => {
    const findButton = (root) => [...root.querySelectorAll('button, [role="button"]')].filter(visible).find((element) => {
      const label = normalize([
        element.getAttribute('aria-label'),
        element.getAttribute('title'),
        element.innerText,
        element.querySelector('[aria-label]')?.getAttribute('aria-label'),
        element.querySelector('svg title')?.textContent,
      ].filter(Boolean).join(' '));
      return /\b(send|enviar)\b/.test(label) && !/(voice|clipe de voz|reaction|reacao|curtida)/.test(label);
    }) || null;
    if (network === 'instagram') {
      const instagramComposer = document.querySelector('[data-pagelet="IGDComposerForCannes"]');
      if (!instagramComposer) return null;
      const explicitSend = [...instagramComposer.querySelectorAll(
        '[role="button"][aria-label="Enviar"], [role="button"][aria-label="Send"]'
      )].find((element) => visible(element) && element.getAttribute('aria-disabled') !== 'true');
      return explicitSend || findButton(instagramComposer);
    }
    if (network === 'facebook') {
      const messengerComposer = document.querySelector('[data-pagelet="MWInboxDetail_MessageList_ThreadComposer"]');
      const scopedButton = messengerComposer && findButton(messengerComposer);
      if (scopedButton) return scopedButton;
    }
    return findButton(document);
  };
  const sendTikTokMessage = async (box, text, requestId) => {
    const before = readMessages().map((message) => `${message.dir}:${message.text}`).join('\n');
    const drafts = tiktokEditorTextCandidates(box);
    const draftLength = Math.max(...drafts.map((draft) => draft.length));
    if (!tiktokEditorMatches(box, text)) {
      throw new Error('O TikTok não confirmou o rascunho antes do Enter.');
    }
    CC.diagnostic('tiktok_reply_send_attempt', {
      method: 'enter',
      draftLength,
      activeElement: document.activeElement === box,
      documentHasFocus: document.hasFocus(),
    });
    const enterResult = await socialPageAction('enter', requestId);
    const sent = await CC.waitFor(() => {
      const messages = readMessages();
      const signature = messages.map((message) => `${message.dir}:${message.text}`).join('\n');
      const latest = messages[messages.length - 1];
      return signature !== before && latest?.dir === 'out' && normalize(latest.text) === normalize(text);
    }, 5000, 250);
    if (!sent) {
      CC.diagnostic('tiktok_reply_send_unconfirmed', {
        method: 'enter',
        eventDefaultPrevented: enterResult.eventDefaultPrevented,
        draftLength: Number(enterResult.draftLength) || 0,
      }, 'error');
      throw new Error('O TikTok não confirmou o envio após o Enter; confira a conversa antes de tentar novamente.');
    }
    CC.diagnostic('tiktok_reply_send_confirmed', { method: 'enter' });
  };
  const setTikTokText = async (box, text, requestId) => {
    await socialPageAction('fill', requestId, text);
    const enteredTexts = tiktokEditorTextCandidates(box);
    if (!tiktokEditorMatches(box, text)) {
      throw new Error('O TikTok não aceitou o texto no campo de resposta.');
    }
    CC.diagnostic('tiktok_reply_editor_filled', {
      expectedLength: String(text || '').length,
      actualLength: Math.max(...enteredTexts.map((value) => value.length)),
      innerTextMatches: box.isContentEditable &&
        normalizeTikTokText(String(box.innerText || '')) === normalizeTikTokText(text),
      textContentMatches: box.isContentEditable &&
        normalizeTikTokText(String(box.textContent || '')) === normalizeTikTokText(text),
      activeElement: document.activeElement === box,
    });
  };

  CC.handlers.CHAT_STATUS = () => ({
    ok: true,
    loggedIn: config.route(),
    chat: title(),
    network,
  });

  CC.handlers.CHAT_REOPEN = async ({ expectedChat, expectedConversationId }) => {
    if (!config.route()) {
      return { ok: false, error: `A caixa de mensagens do ${network} não está aberta.` };
    }
    const expected = normalize(expectedChat);
    const expectedConversation = String(expectedConversationId || '');
    if ((!expected || normalize(title()) === expected) &&
      (!expectedConversation || conversationId() === expectedConversation)) {
      return { ok: true, chat: title(), conversationId: conversationId() };
    }
    const row = conversationRows().find((candidate) =>
      normalize(conversationName(candidate)) === expected
    );
    if (!row) {
      return { ok: false, error: `Não encontrei "${expectedChat}" na lista para retomar a resposta.` };
    }
    CC.clickDeep(row);
    const reopened = await CC.waitFor(() => {
      const currentTitle = title();
      return currentTitle &&
        normalize(currentTitle) === expected &&
        (!expectedConversation || conversationId() === expectedConversation)
        ? currentTitle
        : '';
    }, 10000, 250);
    if (!reopened) {
      return { ok: false, error: `Não consegui voltar à conversa "${expectedChat}" para concluir a resposta.` };
    }
    return { ok: true, chat: reopened, conversationId: conversationId() };
  };

  const handleChatFill = async ({ text, send, expectedChat, expectedConversationId, requestId }) => {
    if (!config.route()) return { ok: false, error: `Abra a caixa de mensagens do ${network} antes de responder.` };
    const expected = normalize(expectedChat);
    if (expected && normalize(title()) !== expected) {
      return { ok: false, blocked: true, error: `Envio bloqueado: a conversa aberta no ${network} não corresponde a "${expectedChat}".` };
    }
    const expectedConversation = String(expectedConversationId || '');
    if (expectedConversation && conversationId() !== expectedConversation) {
      return { ok: false, blocked: true, error: `Envio bloqueado: a conversa aberta no ${network} não corresponde à conversa esperada.` };
    }
    const box = composer();
    if (!box) return { ok: false, error: `Campo de resposta do ${network} não encontrado.` };
    if (expected && normalize(title()) !== expected) {
      return { ok: false, blocked: true, error: 'Envio bloqueado porque a conversa mudou.' };
    }
    if (expectedConversation && conversationId() !== expectedConversation) {
      return { ok: false, blocked: true, error: 'Envio bloqueado porque a conversa mudou antes do preenchimento.' };
    }
    const outgoingText = String(text || '');
    if (network === 'tiktok') await setTikTokText(box, outgoingText, requestId);
    else if (network === 'instagram' || network === 'facebook') await setSocialText(box, outgoingText, requestId);
    else CC.setText(box, outgoingText);
    if (!send) return { ok: true };
    await CC.sleep(['instagram', 'facebook'].includes(network) ? 500 : 300);
    if (expected && normalize(title()) !== expected) {
      return { ok: false, blocked: true, error: 'Envio bloqueado porque a conversa mudou antes do envio.' };
    }
    if (expectedConversation && conversationId() !== expectedConversation) {
      return { ok: false, blocked: true, error: 'Envio bloqueado porque a conversa mudou antes do envio.' };
    }
    if (network === 'tiktok') {
      await sendTikTokMessage(box, outgoingText, requestId);
      return { ok: true, sent: true };
    }
    if (network === 'instagram') {
      const previousOutgoing = readMessages().filter((message) => message.dir === 'out').slice(-1)[0]?.id || '';
      const expectedText = normalize(outgoingText);
      const expectedLayout = normalizeLineLayout(outgoingText);
      const expectsLineBreaks = /\r|\n/.test(outgoingText);
      const matchesOutgoing = (value) => expectsLineBreaks
        ? normalizeLineLayout(value) === expectedLayout
        : normalize(value) === expectedText;
      const messageList = document.querySelector('[data-pagelet="IGDMessagesList"]');
      const exactHistoryMatchCount = () => messageList
        ? [...messageList.querySelectorAll('[dir="auto"], [role="group"], [role="listitem"]')]
          .filter((element) => visible(element) && !box.contains(element) && matchesOutgoing(element.innerText)).length
        : 0;
      const previousExactHistoryMatches = exactHistoryMatchCount();
      const getSendEvidence = () => {
        const draftInnerText = String(box.innerText || '');
        const draftTextContent = String(box.textContent || '');
        const draft = draftInnerText.length >= draftTextContent.length ? draftInnerText : draftTextContent;
        const innerTextMatchesExpected = matchesOutgoing(draftInnerText);
        // textContent cannot reliably represent visual line breaks in contenteditable.
        const textContentMatchesExpected = !expectsLineBreaks && normalize(draftTextContent) === expectedText;
        const outgoing = readMessages().filter((message) => message.dir === 'out');
        const latest = outgoing[outgoing.length - 1];
        const exactCount = exactHistoryMatchCount();
        const sendButton = document.querySelector(
          '[data-pagelet="IGDComposerForCannes"] div[role="button"][aria-label="Enviar"], [data-pagelet="IGDComposerForCannes"] div[role="button"][aria-label="Send"]'
        );
        return {
          draftLength: draft.length,
          innerTextLength: draftInnerText.length,
          textContentLength: draftTextContent.length,
          expectedLineBreakCount: Math.max(0, expectedLayout.split('\n').length - 1),
          actualLineBreakCount: Math.max(0, normalizeLineLayout(draftInnerText).split('\n').length - 1),
          lineBreaksPreserved: !expectsLineBreaks || normalizeLineLayout(draftInnerText) === expectedLayout,
          innerTextMatchesExpected,
          textContentMatchesExpected,
          composerEmpty: !normalize(draftInnerText) && !normalize(draftTextContent),
          draftMatchesExpected: innerTextMatchesExpected || textContentMatchesExpected,
          latestOutgoingMatches: Boolean(latest && latest.id !== previousOutgoing && matchesOutgoing(latest.text)),
          newExactHistoryMatch: exactCount > previousExactHistoryMatches,
          exactHistoryMatchCount: exactCount,
          previousExactHistoryMatches,
          sendButtonFound: Boolean(sendButton),
          sendButtonDisabled: sendButton?.getAttribute('aria-disabled') === 'true',
          editorFocused: document.activeElement === box,
          documentHasFocus: document.hasFocus(),
          visibility: document.visibilityState,
        };
      };
      const confirmInstagramSend = () => {
        const evidence = getSendEvidence();
        if (evidence.latestOutgoingMatches || evidence.newExactHistoryMatch) {
          return { source: 'message-history', evidence };
        }
        if (evidence.composerEmpty) return { source: 'composer-cleared', evidence };
        return null;
      };
      CC.diagnostic('instagram_reply_send_precheck', getSendEvidence());
      const buttonResult = await socialPageAction('send-button', requestId);
      let sendMethod = 'page-world-send-button';
      CC.diagnostic('instagram_reply_send_attempt', {
        method: sendMethod,
        buttonClicked: buttonResult.clicked,
        buttonReason: buttonResult.reason || '',
      });
      let sent = await CC.waitFor(confirmInstagramSend, buttonResult.clicked ? 1800 : 100, 200);
      CC.diagnostic('instagram_reply_send_after_button', {
        confirmed: Boolean(sent),
        confirmation: sent?.source || '',
        ...getSendEvidence(),
      }, sent ? 'info' : 'warn');
      if (!sent && getSendEvidence().draftMatchesExpected) {
        sendMethod = buttonResult.clicked ? 'send-button+page-world-enter' : 'page-world-enter';
        CC.diagnostic('instagram_reply_send_fallback', {
          method: 'page-world-enter',
          buttonClicked: buttonResult.clicked,
          buttonReason: buttonResult.reason || '',
        }, 'warn');
        await socialPageAction('enter', requestId);
        sent = await CC.waitFor(confirmInstagramSend, 8500, 250);
        CC.diagnostic('instagram_reply_send_after_enter', {
          confirmed: Boolean(sent),
          confirmation: sent?.source || '',
          ...getSendEvidence(),
        }, sent ? 'info' : 'warn');
      }
      if (!sent) {
        CC.diagnostic('instagram_reply_send_unconfirmed', {
          method: sendMethod,
          ...getSendEvidence(),
        }, 'error');
        return { ok: false, uncertain: true, error: 'Instagram kept the reply in the composer after the scoped Send button and Enter attempts. Check the conversation before retrying.' };
      }
      CC.diagnostic('instagram_reply_send_confirmed', { method: sendMethod, confirmation: sent.source });
      return { ok: true, sent: true, confirmation: sent.source };
    }
    const button = sendButton();
    if (!button) return { ok: false, error: `Botão de envio do ${network} não identificado; a resposta ficou no campo de texto.` };
    const previousMessageIds = network === 'facebook'
      ? new Set(readMessages().map((message) => message.id))
      : new Set();
    if (network === 'facebook') {
      const buttonResult = await socialPageAction('send-button', requestId);
      if (!buttonResult.clicked) {
        CC.diagnostic('facebook_reply_send_button_not_clicked', {
          reason: buttonResult.reason || '',
          buttonFound: buttonResult.buttonFound,
          buttonAriaLabel: buttonResult.buttonAriaLabel || '',
        }, 'error');
        return { ok: false, error: 'O Messenger não confirmou o clique único no botão de envio; a resposta ficou no campo de texto.' };
      }
    } else CC.clickDeep(button);
    if (network !== 'facebook') return { ok: true };
    const expectedReply = normalize(outgoingText);
    const expectedPrefix = expectedReply.slice(0, Math.min(80, expectedReply.length));
    const expectedSuffix = expectedReply.slice(-Math.min(80, expectedReply.length));
    const replyMatchType = (message) => {
      const observedText = normalize(message.text);
      if (expectedReply && observedText.includes(expectedReply)) return 'full-text';
      if (expectedReply.length >= 200 && observedText.includes(expectedPrefix) && observedText.includes(expectedSuffix)) {
        return 'reply-boundaries';
      }
      return '';
    };
    let matchingMessageCount = 0;
    let firstMatchAt = 0;
    const sent = await CC.waitFor(() => {
      const newMatchingMessages = readMessages().filter((message) =>
        !previousMessageIds.has(message.id) &&
        replyMatchType(message)
      );
      if (!newMatchingMessages.length) {
        matchingMessageCount = 0;
        firstMatchAt = 0;
        return null;
      }
      if (newMatchingMessages.length > 1) {
        return { duplicate: true, matchingMessageCount: newMatchingMessages.length };
      }
      if (matchingMessageCount !== newMatchingMessages.length) {
        matchingMessageCount = newMatchingMessages.length;
        firstMatchAt = Date.now();
        return null;
      }
      if (Date.now() - firstMatchAt < 500) return null;
      const composerEmpty = !normalize(box.innerText || box.value || box.textContent || '');
      if (newMatchingMessages[0].dir === 'out') {
        return { duplicate: false, confirmation: 'outgoing-message-history', matchType: replyMatchType(newMatchingMessages[0]), matchingMessageCount };
      }
      if (composerEmpty) {
        return { duplicate: false, confirmation: 'new-message-history-and-empty-composer', matchType: replyMatchType(newMatchingMessages[0]), matchingMessageCount };
      }
      return null;
    }, 10000, 250);
    if (sent?.duplicate) {
      CC.diagnostic('facebook_reply_duplicate_detected', {
        matchingMessageCount: sent.matchingMessageCount,
      }, 'error');
      return { ok: false, uncertain: true, error: 'O Messenger exibiu respostas duplicadas; a fila foi pausada para evitar novos envios.' };
    }
    if (!sent) {
      const observedMessages = readMessages();
      const newObservedMessages = observedMessages.filter((message) => !previousMessageIds.has(message.id));
      CC.diagnostic('facebook_reply_send_unconfirmed', {
        expectedLength: outgoingText.length,
        messageNodeCount: observedMessages.length,
        previousMessageNodeCount: previousMessageIds.size,
        newMessageNodeCount: newObservedMessages.length,
        newOutgoingMessageCount: newObservedMessages.filter((message) => message.dir === 'out').length,
        newUnclassifiedMessageCount: newObservedMessages.filter((message) => !message.dir).length,
        maxNewMessageTextLength: Math.max(0, ...newObservedMessages.map((message) => normalize(message.text).length)),
        expectedPrefixObserved: Boolean(expectedPrefix && newObservedMessages.some((message) => normalize(message.text).includes(expectedPrefix))),
        expectedSuffixObserved: Boolean(expectedSuffix && newObservedMessages.some((message) => normalize(message.text).includes(expectedSuffix))),
        composerEmpty: !normalize(box.innerText || box.value || box.textContent || ''),
      }, 'error');
      return { ok: false, uncertain: true, error: 'O Messenger não confirmou a resposta na conversa; verifique antes de tentar novamente.' };
    }
    CC.diagnostic('facebook_reply_send_confirmed', { confirmation: sent.confirmation, matchType: sent.matchType });
    return { ok: true, sent: true, confirmation: sent.confirmation };
  };

  const socialChatFillRequests = new Map();
  CC.handlers.CHAT_FILL = (message = {}) => {
    if (!['instagram', 'facebook'].includes(network) || !message.requestId) return handleChatFill(message);
    const requestKey = `${conversationId()}|${String(message.requestId)}`;
    const existing = socialChatFillRequests.get(requestKey);
    if (existing) {
      CC.diagnostic(`${network}_chat_fill_duplicate_suppressed`, { requestId: String(message.requestId) }, 'warn');
      return existing;
    }
    const operation = handleChatFill(message);
    socialChatFillRequests.set(requestKey, operation);
    setTimeout(() => {
      if (socialChatFillRequests.get(requestKey) === operation) socialChatFillRequests.delete(requestKey);
    }, 30000);
    return operation;
  };

  CC.handlers.CHAT_WATCH = ({ on }) => {
    monitorToken += 1;
    monitoring = Boolean(on);
    if (monitoring) {
      if (!config.route()) {
        monitoring = false;
        return { ok: false, monitoring: false, error: `A aba do ${network} não está na caixa de mensagens esperada.` };
      }
      CC.diagnostic('social_chat_watch_started', { network, route: location.pathname });
      void monitorLoop(monitorToken);
    } else {
      CC.diagnostic('social_chat_watch_stopped', { network, route: location.pathname });
    }
    return { ok: true, monitoring, scope: 'conversa aberta e conversas pendentes detectadas na lista' };
  };
})();
