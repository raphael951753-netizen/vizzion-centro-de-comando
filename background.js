// Service worker: Vizzion Centro de Comando
// - Abre/foca o painel ao clicar no ícone.
// - Relógios CC_SLEEP / CC_ALARM para content scripts.
// - Entrega mensagens do WhatsApp ao painel, que controla atendimento e conexão admin.
// - Orquestração do coletor MELI com aba dedicada por cupom.
const NETWORK_COPY_FORMAT = 'vizzion-network-copy-v1';

const parseNetworkCopyPayload = (value = '') => {
  const text = String(value || '');
  try {
    const parsed = JSON.parse(text);
    if (parsed?.format !== NETWORK_COPY_FORMAT || !parsed.copies || typeof parsed.copies !== 'object') {
      return { text, textByNetwork: {}, fallbackText: text, isEncoded: false };
    }
    const textByNetwork = Object.fromEntries(Object.entries(parsed.copies)
      .filter(([, copy]) => typeof copy === 'string' && copy.trim())
      .map(([network, copy]) => [network, copy]));
    const fallback = typeof parsed.fallback === 'string' ? parsed.fallback : '';
    return {
      text: fallback || Object.values(textByNetwork)[0] || '',
      textByNetwork,
      fallbackText: fallback,
      isEncoded: true,
    };
  } catch {
    return { text, textByNetwork: {}, fallbackText: text, isEncoded: false };
  }
};

chrome.action.onClicked.addListener(async (tab) => {
  const url = chrome.runtime.getURL('dist/index.html');
  try {
    const all = await chrome.tabs.query({ url });
    const existing = all.find((t) => t.windowId === tab?.windowId) || all[0];
    if (existing?.id != null) {
      await chrome.tabs.update(existing.id, { active: true });
      if (existing.windowId != null) await chrome.windows.update(existing.windowId, { focused: true }).catch(() => {});
      return;
    }
  } catch (_) {}
  try {
    await chrome.tabs.create({ url, ...(tab?.windowId != null ? { windowId: tab.windowId } : {}) });
  } catch (_) {
    await chrome.tabs.create({ url });
  }
});

const openAttendanceWindow = async () => {
  const baseUrl = chrome.runtime.getURL('dist/index.html');
  const url = new URL(baseUrl);
  url.searchParams.set('view', 'attendance');
  const tabs = await chrome.tabs.query({});
  const existing = tabs.find((candidate) => {
    if (!String(candidate.url || '').startsWith(baseUrl)) return false;
    try { return new URL(candidate.url).searchParams.get('view') === 'attendance'; }
    catch { return false; }
  });
  if (existing?.id != null && existing.windowId != null) {
    if (existing.url !== url.toString()) await chrome.tabs.update(existing.id, { url: url.toString() });
    else await chrome.tabs.update(existing.id, { active: true });
    await chrome.windows.update(existing.windowId, { focused: true });
    return { ok: true, focused: true };
  }
  const created = await chrome.windows.create({
    url: url.toString(),
    type: 'normal',
    width: 1280,
    height: 860,
    focused: true,
  });
  if (created?.id == null) throw new Error('O Chrome não confirmou a criação da janela de atendimento.');
  return { ok: true, focused: false };
};

const remoteAdminClaims = new Map();
const REMOTE_ADMIN_CLAIM_TTL = 10 * 60 * 1000;

const sendDiagnostic = (event, details = {}, severity = 'info') => {
  try {
    chrome.runtime.sendMessage({
      type: 'WA_DIAGNOSTIC_EVENT',
      event,
      details: {
        papel: details?.papel === 'atendimento' ? 'atendimento' : 'painel',
        ...details,
        serviceWorkerAt: new Date().toISOString(),
      },
      severity,
    }, () => {
      void chrome.runtime.lastError;
    });
  } catch (_) {
    // O diagnóstico do service worker não pode interromper a automação.
  }
};

const ATTENDANCE_LOCK_KEY = 'vizzion_attendance_owner';
const ATTENDANCE_LOCK_NAME = 'vizzion-attendance-owner';
const ATTENDANCE_LOCK_TTL = 15 * 1000;

const withAttendanceLockMutex = async (callback) => {
  if (globalThis.navigator?.locks?.request) {
    return globalThis.navigator.locks.request(ATTENDANCE_LOCK_NAME, { mode: 'exclusive' }, callback);
  }
  return callback();
};

const readAttendanceOwner = async () => {
  const stored = await chrome.storage.session.get(ATTENDANCE_LOCK_KEY);
  return stored?.[ATTENDANCE_LOCK_KEY] || null;
};

const writeAttendanceDiagnostic = (event, owner, extra = {}, severity = 'info') => {
  sendDiagnostic(event, {
    papel: 'atendimento',
    sessionId: String(owner?.sessionId || ''),
    windowId: Number.isInteger(owner?.windowId) ? owner.windowId : null,
    tabId: Number.isInteger(owner?.tabId) ? owner.tabId : null,
    ...extra,
  }, severity);
};

const acquireAttendanceLock = async (ownerInput) => withAttendanceLockMutex(async () => {
  const owner = {
    sessionId: String(ownerInput?.sessionId || ''),
    windowId: Number(ownerInput?.windowId),
    tabId: Number(ownerInput?.tabId),
  };
  if (!owner.sessionId || !Number.isInteger(owner.windowId) || !Number.isInteger(owner.tabId)) {
    return { ok: false, owned: false, error: 'Dados inválidos para adquirir a posse do Atendimento.' };
  }
  const now = Date.now();
  const current = await readAttendanceOwner();
  const currentValid = current &&
    Number.isFinite(Number(current.expiresAt)) &&
    Number(current.expiresAt) > now &&
    String(current.sessionId || '') !== owner.sessionId;
  if (currentValid) {
    writeAttendanceDiagnostic('attendance_lock_denied', owner, {
      currentSessionId: String(current.sessionId || ''),
      currentWindowId: Number(current.windowId),
      currentTabId: Number(current.tabId),
    }, 'warn');
    return { ok: true, owned: false, owner: current };
  }

  const next = {
    ...owner,
    acquiredAt: current?.sessionId === owner.sessionId ? Number(current.acquiredAt) || now : now,
    lastHeartbeat: now,
    expiresAt: now + ATTENDANCE_LOCK_TTL,
  };
  await chrome.storage.session.set({ [ATTENDANCE_LOCK_KEY]: next });
  const verified = await readAttendanceOwner();
  if (verified?.sessionId !== owner.sessionId ||
      Number(verified.windowId) !== owner.windowId ||
      Number(verified.tabId) !== owner.tabId) {
    writeAttendanceDiagnostic('attendance_lock_lost_during_acquire', owner, {
      currentSessionId: String(verified?.sessionId || ''),
    }, 'error');
    return { ok: true, owned: false, owner: verified };
  }
  writeAttendanceDiagnostic(current?.sessionId === owner.sessionId
    ? 'attendance_lock_renewed'
    : current?.sessionId
      ? 'attendance_lock_expired_takeover'
      : 'attendance_lock_acquired', next, {
    previousSessionId: String(current?.sessionId || ''),
  });
  return { ok: true, owned: true, owner: next };
});

const heartbeatAttendanceLock = async (ownerInput) => withAttendanceLockMutex(async () => {
  const owner = await readAttendanceOwner();
  if (owner?.sessionId !== String(ownerInput?.sessionId || '') ||
      Number(owner.windowId) !== Number(ownerInput?.windowId) ||
      Number(owner.tabId) !== Number(ownerInput?.tabId)) {
    writeAttendanceDiagnostic('attendance_lock_lost', ownerInput, {
      currentSessionId: String(owner?.sessionId || ''),
    }, 'warn');
    return { ok: true, owned: false, owner };
  }
  const now = Date.now();
  const next = { ...owner, lastHeartbeat: now, expiresAt: now + ATTENDANCE_LOCK_TTL };
  await chrome.storage.session.set({ [ATTENDANCE_LOCK_KEY]: next });
  writeAttendanceDiagnostic('attendance_lock_heartbeat', next);
  return { ok: true, owned: true, owner: next };
});

const releaseAttendanceLock = async (ownerInput) => withAttendanceLockMutex(async () => {
  const owner = await readAttendanceOwner();
  if (owner?.sessionId !== String(ownerInput?.sessionId || '') ||
      Number(owner.windowId) !== Number(ownerInput?.windowId) ||
      Number(owner.tabId) !== Number(ownerInput?.tabId)) {
    return { ok: true, released: false };
  }
  await chrome.storage.session.remove(ATTENDANCE_LOCK_KEY);
  writeAttendanceDiagnostic('attendance_lock_released', owner);
  return { ok: true, released: true };
});

const claimRemoteAdminMessage = (key) => {
  const now = Date.now();
  for (const [claimKey, claimedAt] of remoteAdminClaims) {
    if (now - claimedAt > REMOTE_ADMIN_CLAIM_TTL) remoteAdminClaims.delete(claimKey);
  }
  if (!key || remoteAdminClaims.has(key)) return false;
  remoteAdminClaims.set(key, now);
  return true;
};

const socialPageQueues = new Map();
const socialPageRequests = new Map();
const incomingClaimStorageKey = 'vizzion_social_incoming_claims_v1';
const incomingClaimTtlMs = 10 * 60 * 1000;
const incomingMessageClaims = new Map();
const incomingMessageClaimsReady = (async () => {
  try {
    const storage = chrome.storage.session || chrome.storage.local;
    const stored = await storage.get(incomingClaimStorageKey);
    const entries = stored?.[incomingClaimStorageKey];
    if (entries && typeof entries === 'object') {
      for (const [key, expiresAt] of Object.entries(entries)) {
        if (Number(expiresAt) > Date.now()) incomingMessageClaims.set(key, Number(expiresAt));
      }
    }
  } catch (error) {
    console.warn('[Vizzion] Não foi possível restaurar as chaves de mensagens processadas:', error);
  }
})();
const claimIncomingMessage = async (key) => {
  await incomingMessageClaimsReady;
  const now = Date.now();
  for (const [claimedKey, expiresAt] of incomingMessageClaims) {
    if (expiresAt <= now) incomingMessageClaims.delete(claimedKey);
  }
  if (incomingMessageClaims.has(key)) return false;
  incomingMessageClaims.set(key, now + incomingClaimTtlMs);
  while (incomingMessageClaims.size > 5000) {
    incomingMessageClaims.delete(incomingMessageClaims.keys().next().value);
  }
  try {
    const storage = chrome.storage.session || chrome.storage.local;
    await storage.set({
      [incomingClaimStorageKey]: Object.fromEntries(incomingMessageClaims),
    });
  } catch (error) {
    console.warn('[Vizzion] Não foi possível persistir a chave da mensagem processada:', error);
  }
  return true;
};
const executeSocialPageAction = async (network, tabId, frameId, action, text) => {
  if (network === 'tiktok') {
    const prepareResult = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [frameId] },
      world: 'MAIN',
      func: (actionName) => {
        const root = document.querySelector('[data-e2e="dm-new-chatbox"]') || document;
        const candidates = [...root.querySelectorAll(
          '[contenteditable="true"][role="textbox"], [contenteditable="true"], textarea'
        )].filter((element) => element.getClientRects().length);
        const box = candidates.find((element) =>
          /Enviar uma mensagem|Send a message|Message/i.test(
            `${element.getAttribute('aria-label') || ''} ${element.getAttribute('placeholder') || ''}`
          )
        ) || candidates.find((element) => element === document.activeElement) || candidates[0] || null;
        if (!box) {
          return {
            ok: false,
            error: 'Campo de resposta do TikTok não encontrado.',
            candidateCount: candidates.length,
            documentHasFocus: document.hasFocus(),
            visibility: document.visibilityState,
          };
        }
        box.focus();
        if (actionName === 'fill') {
          if (box.isContentEditable) {
            box.replaceChildren();
          } else if ('value' in box) {
            box.value = '';
          }
          box.dispatchEvent(new InputEvent('beforeinput', {
            bubbles: true,
            cancelable: true,
            inputType: 'deleteContent',
            data: null,
          }));
          box.dispatchEvent(new InputEvent('input', {
            bubbles: true,
            inputType: 'deleteContent',
            data: null,
          }));
        }
        const textValue = String(box.isContentEditable
          ? (box.innerText || box.textContent || '')
          : (box.value || ''));
        return {
          ok: actionName === 'enter' || !textValue,
          activeElement: document.activeElement === box,
          isContentEditable: Boolean(box.isContentEditable),
          tagName: box.tagName,
          ariaLabel: box.getAttribute('aria-label') || '',
          currentLength: textValue.length,
          documentHasFocus: document.hasFocus(),
          visibility: document.visibilityState,
        };
      },
      args: [action],
    });
    const prepared = prepareResult?.[0]?.result;
    if (!prepared?.ok) {
      return prepared || { ok: false, error: 'Não foi possível preparar o editor do TikTok.' };
    }
    const target = { tabId };
    try {
      await chrome.debugger.attach(target, '1.3');
      if (action === 'fill') {
        await chrome.debugger.sendCommand(target, 'Input.insertText', { text });
        await new Promise((resolve) => setTimeout(resolve, 500));
      } else if (action === 'enter') {
        const common = {
          key: 'Enter',
          code: 'Enter',
          windowsVirtualKeyCode: 13,
          nativeVirtualKeyCode: 13,
        };
        await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', {
          type: 'rawKeyDown',
          ...common,
        });
        await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', {
          type: 'keyUp',
          ...common,
        });
        await new Promise((resolve) => setTimeout(resolve, 300));
      } else {
        return { ok: false, error: 'Ação não suportada no editor do TikTok.' };
      }
    } catch (error) {
      return {
        ok: false,
        error: `Não consegui controlar a entrada real do TikTok: ${error?.message || error}`,
      };
    } finally {
      try {
        await chrome.debugger.detach(target);
      } catch (_) {}
    }

    if (action === 'fill') {
      const verifyResult = await chrome.scripting.executeScript({
        target: { tabId, frameIds: [frameId] },
        world: 'MAIN',
        func: (expected) => {
          const root = document.querySelector('[data-e2e="dm-new-chatbox"]') || document;
          const candidates = [...root.querySelectorAll(
            '[contenteditable="true"][role="textbox"], [contenteditable="true"], textarea'
          )].filter((element) => element.getClientRects().length);
          const box = candidates.find((element) => element === document.activeElement) || candidates[0] || null;
          if (!box) return { ok: false, error: 'Campo do TikTok desapareceu após a digitação.' };
          const normalize = (value) => String(value || '')
            .replace(/[\u200B-\u200D\uFEFF]/g, '')
            .replace(/\r\n?/g, '\n')
            .replace(/\s+/g, ' ')
            .trim();
          const actual = String(box.isContentEditable
            ? (box.innerText || box.textContent || '')
            : (box.value || ''));
          const matches = normalize(actual) === normalize(expected);
          return {
            ok: matches,
            error: matches ? '' : 'O TikTok não confirmou o texto completo no campo de resposta.',
            activeElement: document.activeElement === box,
            expectedLength: expected.length,
            actualLength: actual.length,
            isContentEditable: Boolean(box.isContentEditable),
            insertionMethod: 'cdp-input-insert-text',
            sendButtonFound: Boolean(document.querySelector('[data-e2e="dm-new-send-btn"]')),
            documentHasFocus: document.hasFocus(),
            visibility: document.visibilityState,
          };
        },
        args: [text],
      });
      return verifyResult?.[0]?.result || {
        ok: false,
        error: 'O TikTok não respondeu à confirmação da digitação.',
      };
    }
    return {
      ok: true,
      activeElement: true,
      insertionMethod: 'cdp-enter',
      documentHasFocus: true,
      visibility: 'visible',
    };
  }
  const results = await chrome.scripting.executeScript({
    target: { tabId, frameIds: [frameId] },
    world: 'MAIN',
    func: async (networkName, actionName, messageText) => {
      const platformName = networkName === 'facebook' ? 'Messenger' : networkName === 'tiktok' ? 'TikTok' : 'Instagram';
      const rootSelector = networkName === 'instagram'
        ? '[data-pagelet="IGDComposerForCannes"]'
        : networkName === 'facebook'
          ? '[data-pagelet="MWInboxDetail_MessageList_ThreadComposer"]'
          : '[data-e2e="dm-new-chatbox"]';
      const root = document.querySelector(rootSelector);
      const editorCandidates = root
        ? [...root.querySelectorAll('[contenteditable="true"], textarea')]
          .filter((element) => element.getClientRects().length)
        : [];
      const box = networkName === 'instagram'
        ? root?.querySelector('[contenteditable="true"][role="textbox"][aria-placeholder="Mensagem..."][data-lexical-editor="true"]') ||
          root?.querySelector('[contenteditable="true"][role="textbox"][aria-placeholder="Message..."][data-lexical-editor="true"]') ||
          editorCandidates.find((element) => element === document.activeElement) ||
          editorCandidates.find((element) => /mensagem|message/i.test(element.getAttribute('aria-placeholder') || '')) ||
          editorCandidates.find((element) => /mensagem|message/i.test(element.getAttribute('aria-label') || '')) ||
          editorCandidates.find((element) => element.getAttribute('role') === 'textbox') ||
          editorCandidates.find((element) => element.getAttribute('data-lexical-editor') === 'true') ||
          editorCandidates[0] || null
        : editorCandidates.find((element) => element === document.activeElement) ||
          editorCandidates.find((element) => element.getAttribute('role') === 'textbox') ||
          editorCandidates.find((element) => /mensagem|message/i.test(
            `${element.getAttribute('aria-placeholder') || ''} ${element.getAttribute('aria-label') || ''}`
          )) ||
          editorCandidates[0] || null;
      const editorDiagnostics = editorCandidates.map((element, index) => ({
        index,
        active: element === document.activeElement,
        tagName: element.tagName,
        role: element.getAttribute('role') || '',
        contentEditable: element.getAttribute('contenteditable') || '',
        isContentEditable: element.isContentEditable,
        ariaLabel: element.getAttribute('aria-label') || '',
        ariaPlaceholder: element.getAttribute('aria-placeholder') || '',
        lexical: element.getAttribute('data-lexical-editor') === 'true',
        innerTextLength: String(element.innerText || '').length,
        textContentLength: String(element.textContent || '').length,
      }));
      if (!box) return {
        ok: false,
        error: `Editor de mensagem do ${platformName} não encontrado no contexto da página.`,
        composerFound: Boolean(root),
        lexicalEditorsFound: editorCandidates.filter((element) => element.getAttribute('data-lexical-editor') === 'true').length,
        editorCandidateCount: editorCandidates.length,
        editorDiagnostics,
        documentHasFocus: document.hasFocus(),
        visibility: document.visibilityState,
      };
      const readTextCandidates = () => ({
        innerText: String(box.innerText || ''),
        textContent: String(box.textContent || ''),
      });
      const readText = () => {
        const candidates = readTextCandidates();
        return candidates.innerText.length >= candidates.textContent.length
          ? candidates.innerText
          : candidates.textContent;
      };
      const normalizeText = (value) => String(value || '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
      const normalizeTikTokText = (value) => normalizeText(
        String(value || '').replace(/[\u200B-\u200D\uFEFF]/g, '')
      );
      const normalizeWithoutLineBreaks = (value) => normalizeText(String(value || '').replace(/\r\n?|\n/g, ''));
      const normalizeLineLayout = (value) => String(value || '')
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((line) => normalizeText(line))
        .join('\n')
        .trim();
      const findTikTokSendButton = () => {
        const buttonRoot = document.querySelector('[data-e2e="dm-new-chat-bottom"]') || root;
        const directCandidate = buttonRoot?.querySelector('[data-e2e="dm-new-send-btn"]');
        const directButton = directCandidate?.closest('button, [role="button"]') || directCandidate;
        if (directButton?.getClientRects().length) return directButton;
        return [...(buttonRoot?.querySelectorAll('button, [role="button"]') || [])]
          .filter((element) => element.getClientRects().length)
          .find((element) => {
            const label = normalizeText([
              element.getAttribute('aria-label'),
              element.getAttribute('title'),
              element.innerText,
              element.querySelector('[aria-label]')?.getAttribute('aria-label'),
              element.querySelector('svg title')?.textContent,
            ].filter(Boolean).join(' '));
            return /\b(send|enviar)\b/.test(label) &&
              !/(voice|clipe de voz|reaction|reacao|curtida)/.test(label);
          }) || null;
      };
      box.focus();
      if (actionName === 'fill') {
        const expected = String(messageText || '');
        if (networkName === 'tiktok' &&
            (box instanceof HTMLTextAreaElement || box instanceof HTMLInputElement)) {
          const valuePrototype = box instanceof HTMLTextAreaElement
            ? HTMLTextAreaElement.prototype
            : HTMLInputElement.prototype;
          const setValue = Object.getOwnPropertyDescriptor(valuePrototype, 'value')?.set;
          if (!setValue) {
            return { ok: false, error: 'Não consegui atualizar o campo de resposta do TikTok.' };
          }
          setValue.call(box, '');
          box.dispatchEvent(new InputEvent('input', {
            bubbles: true,
            inputType: 'deleteContentBackward',
            data: null,
          }));
          await new Promise((resolve) => setTimeout(resolve, 250));
          setValue.call(box, expected);
          box.dispatchEvent(new InputEvent('input', {
            bubbles: true,
            inputType: 'insertText',
            data: expected,
          }));
          box.dispatchEvent(new Event('change', { bubbles: true }));
          await new Promise((resolve) => setTimeout(resolve, 250));
          const actual = String(box.value || '');
          const textMatches = normalizeLineLayout(actual) === normalizeLineLayout(expected);
          if (!textMatches) {
            return {
              ok: false,
              error: 'O TikTok não confirmou o texto completo no campo de resposta.',
              activeElement: document.activeElement === box,
              expectedLength: expected.length,
              actualLength: actual.length,
              insertionMethod: 'native-value+input-event',
              documentHasFocus: document.hasFocus(),
              visibility: document.visibilityState,
            };
          }
          if (networkName === 'tiktok' && !box.isContentEditable) {
            return {
              ok: false,
              error: 'O campo de resposta do TikTok não está habilitado para edição.',
              activeElement: document.activeElement === box,
              documentHasFocus: document.hasFocus(),
              visibility: document.visibilityState,
            };
          }
          const sendButton = findTikTokSendButton();
          return {
            ok: true,
            activeElement: document.activeElement === box,
            expectedLength: expected.length,
            actualLength: actual.length,
            insertionMethod: 'native-value+input-event',
            sendButtonFound: Boolean(sendButton),
            sendButtonEnabled: Boolean(sendButton &&
              sendButton.getAttribute('aria-disabled') !== 'true' &&
              !sendButton.disabled),
            documentHasFocus: document.hasFocus(),
            visibility: document.visibilityState,
          };
        }
        if (networkName === 'tiktok' && box.isContentEditable) {
          const selection = window.getSelection();
          const clearRange = document.createRange();
          clearRange.selectNodeContents(box);
          selection?.removeAllRanges();
          selection?.addRange(clearRange);
          const deletedSelection = document.execCommand('delete');
          await new Promise((resolve) => setTimeout(resolve, 150));
          const clearedInnerText = String(box.innerText || '');
          const clearedTextContent = String(box.textContent || '');
          if (normalizeTikTokText(clearedInnerText) || normalizeTikTokText(clearedTextContent)) {
            return {
              ok: false,
              error: 'O TikTok não limpou o editor; parei para não misturar o rascunho anterior com a resposta.',
              activeElement: document.activeElement === box,
              expectedLength: expected.length,
              clearedInnerTextLength: clearedInnerText.length,
              clearedTextContentLength: clearedTextContent.length,
              deletedSelection,
              clearMethod: 'range-select-content-delete',
              isContentEditable: box.isContentEditable,
              documentHasFocus: document.hasFocus(),
              visibility: document.visibilityState,
            };
          }
          const insertRange = document.createRange();
          insertRange.selectNodeContents(box);
          insertRange.collapse(false);
          selection?.removeAllRanges();
          selection?.addRange(insertRange);
          const insertResults = [];
          expected.split('\n').forEach((line, index) => {
            if (index) insertResults.push(document.execCommand('insertLineBreak'));
            if (line) insertResults.push(document.execCommand('insertText', false, line));
          });
          if (selection?.rangeCount) selection.collapseToEnd();
          await new Promise((resolve) => setTimeout(resolve, 300));
          const innerText = String(box.innerText || '');
          const textContent = String(box.textContent || '');
          const populatedText = [innerText, textContent]
            .filter((value) => normalizeTikTokText(value));
          const textMatches = populatedText.length > 0 &&
            populatedText.every((value) => normalizeTikTokText(value) === normalizeTikTokText(expected));
          const actualLength = Math.max(innerText.length, textContent.length);
          if (!textMatches) {
            return {
              ok: false,
              error: 'O TikTok não confirmou o texto completo no campo de resposta.',
              activeElement: document.activeElement === box,
              expectedLength: expected.length,
              actualLength,
              innerTextLength: innerText.length,
              textContentLength: textContent.length,
              innerTextMatches: normalizeTikTokText(innerText) === normalizeTikTokText(expected),
              textContentMatches: normalizeTikTokText(textContent) === normalizeTikTokText(expected),
              insertionMethod: 'execCommand-contenteditable',
              deletedSelection,
              insertCommandSucceeded: insertResults.every(Boolean),
              sendButtonFound: Boolean(findTikTokSendButton()),
              isContentEditable: box.isContentEditable,
              documentHasFocus: document.hasFocus(),
              visibility: document.visibilityState,
            };
          }
          const sendButton = findTikTokSendButton();
          return {
            ok: true,
            activeElement: document.activeElement === box,
            expectedLength: expected.length,
            actualLength,
            innerTextLength: innerText.length,
            textContentLength: textContent.length,
            innerTextMatches: normalizeTikTokText(innerText) === normalizeTikTokText(expected),
            textContentMatches: normalizeTikTokText(textContent) === normalizeTikTokText(expected),
            insertionMethod: 'execCommand-contenteditable',
            deletedSelection,
            insertCommandSucceeded: insertResults.every(Boolean),
            sendButtonFound: Boolean(sendButton),
            sendButtonEnabled: Boolean(sendButton &&
              sendButton.getAttribute('aria-disabled') !== 'true' &&
              !sendButton.disabled),
            isContentEditable: box.isContentEditable,
            documentHasFocus: document.hasFocus(),
            visibility: document.visibilityState,
          };
        }
        const selectedAll = document.execCommand('selectAll');
        const deletedSelection = document.execCommand('delete');
        let usedRangeFallback = false;
        let clearMethod = 'execCommand-selectAll-delete';
        await new Promise((resolve) => setTimeout(resolve, 250));
        let clearReadings = readTextCandidates();
        const hasDraft = () => Boolean(normalizeText(clearReadings.innerText) || normalizeText(clearReadings.textContent));
        if (hasDraft()) {
          usedRangeFallback = true;
          clearMethod = 'range-select-delete';
          const range = document.createRange();
          range.selectNodeContents(box);
          const selection = window.getSelection();
          selection?.removeAllRanges();
          selection?.addRange(range);
          document.execCommand('delete');
          box.dispatchEvent(new InputEvent('input', {
            bubbles: true,
            inputType: 'deleteContentBackward',
            data: null,
          }));
          await new Promise((resolve) => setTimeout(resolve, 250));
          clearReadings = readTextCandidates();
        }
        if (hasDraft()) {
          clearMethod = 'contenteditable-clear+input-event';
          box.replaceChildren();
          box.dispatchEvent(new InputEvent('input', {
            bubbles: true,
            inputType: 'deleteContentBackward',
            data: null,
          }));
          await new Promise((resolve) => setTimeout(resolve, 250));
          clearReadings = readTextCandidates();
        }
        if (hasDraft()) {
          return {
            ok: false,
            error: `O ${platformName} não limpou o rascunho; parei para não juntar respostas.`,
            activeElement: document.activeElement === box,
            currentLength: readText().length,
            innerTextLength: clearReadings.innerText.length,
            textContentLength: clearReadings.textContent.length,
            clearMethod,
            draftPreserved: true,
            selectedAll,
            deletedSelection,
            usedRangeFallback,
            documentHasFocus: document.hasFocus(),
            visibility: document.visibilityState,
          };
        }
        const expectedLines = expected.replace(/\r\n?/g, '\n').split('\n');
        const expectedLineBreakCount = Math.max(0, expectedLines.length - 1);
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', expected);
        const pasteEvent = new ClipboardEvent('paste', {
          clipboardData,
          bubbles: true,
          cancelable: true,
        });
        box.dispatchEvent(pasteEvent);
        const pasteDefaultPrevented = pasteEvent.defaultPrevented;
        const immediateTextCandidates = readTextCandidates();
        // Give Instagram/Lexical time to reconcile the contenteditable DOM
        // with its internal editor state before deciding the fill failed.
        await new Promise((resolve) => setTimeout(resolve, 250));
        let actual = readText();
        const insertionMethod = 'clipboard-paste-event';
        let textCandidates = readTextCandidates();
        const expectedLayout = normalizeLineLayout(expected);
        const innerTextMatches = normalizeLineLayout(textCandidates.innerText) === expectedLayout;
        const textContentMatches = expectedLineBreakCount === 0 &&
          normalizeLineLayout(textCandidates.textContent) === expectedLayout;
        const actualLineBreakCount = Math.max(0, normalizeLineLayout(textCandidates.innerText).split('\n').length - 1);
        const lineBreaksPreserved = actualLineBreakCount === expectedLineBreakCount;
        const contentMatchesIgnoringLineBreaks = normalizeWithoutLineBreaks(textCandidates.innerText) === normalizeWithoutLineBreaks(expected);
        const textMatches = expectedLineBreakCount > 0
          ? innerTextMatches && lineBreaksPreserved
          : innerTextMatches || textContentMatches;
        if (!textMatches) {
          const actualLength = actual.length;
          return {
            ok: false,
            error: `O editor do ${platformName} não confirmou o texto completo.`,
            activeElement: document.activeElement === box,
            documentHasFocus: document.hasFocus(),
            visibility: document.visibilityState,
            expectedLength: expected.length,
            actualLength,
            innerTextLength: textCandidates.innerText.length,
            textContentLength: textCandidates.textContent.length,
            immediateInnerTextLength: immediateTextCandidates.innerText.length,
            immediateTextContentLength: immediateTextCandidates.textContent.length,
            innerTextMatches: normalizeText(textCandidates.innerText) === normalizeText(expected),
            textContentMatches: normalizeText(textCandidates.textContent) === normalizeText(expected),
            lineLayoutMatches: innerTextMatches,
            expectedLineBreakCount,
            actualLineBreakCount,
            lineBreaksPreserved,
            contentMatchesIgnoringLineBreaks,
            partialDraftCleared: false,
            partialDraftPreserved: true,
            editorCandidateCount: editorCandidates.length,
            selectedEditor: editorDiagnostics.find((entry) => editorCandidates[entry.index] === box) || null,
            editorDiagnostics,
            insertionMethod,
            pasteEventDispatched: true,
            pasteDefaultPrevented,
          };
        }
        const button = [...root.querySelectorAll('button, [role="button"]')]
          .filter((element) => element.getClientRects().length)
          .find((element) => {
            const label = [
              element.getAttribute('aria-label'),
              element.getAttribute('title'),
              element.innerText,
              element.querySelector('[aria-label]')?.getAttribute('aria-label'),
              element.querySelector('svg title')?.textContent,
            ].filter(Boolean).join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
            return /\b(send|enviar)\b/.test(label) &&
              !/(voice|clipe de voz|reaction|reacao|curtida)/.test(label);
          });
        return {
          ok: true,
          error: '',
          activeElement: document.activeElement === box,
          expectedLength: expected.length,
          actualLength: actual.length,
          innerTextLength: textCandidates.innerText.length,
          textContentLength: textCandidates.textContent.length,
          immediateInnerTextLength: immediateTextCandidates.innerText.length,
          immediateTextContentLength: immediateTextCandidates.textContent.length,
          innerTextMatches: normalizeText(textCandidates.innerText) === normalizeText(expected),
          textContentMatches: normalizeText(textCandidates.textContent) === normalizeText(expected),
          lineLayoutMatches: innerTextMatches,
          expectedLineBreakCount,
          actualLineBreakCount,
          lineBreaksPreserved,
          contentMatchesIgnoringLineBreaks,
          editorCandidateCount: editorCandidates.length,
          selectedEditor: editorDiagnostics.find((entry) => editorCandidates[entry.index] === box) || null,
          editorDiagnostics,
          sendButtonEnabled: Boolean(button && button.getAttribute('aria-disabled') !== 'true'),
          sendButtonFound: Boolean(button),
          activeElement: document.activeElement === box,
          documentHasFocus: document.hasFocus(),
          visibility: document.visibilityState,
          selectedAll,
          deletedSelection,
          usedRangeFallback,
          insertionMethod,
          pasteEventDispatched: true,
          pasteDefaultPrevented,
          clearMethod,
        };
      }
      if (actionName === 'send-button') {
        const buttonRoot = networkName === 'tiktok'
          ? document.querySelector('[data-e2e="dm-new-chat-bottom"]') || root
          : root;
        const buttonCandidates = [...(buttonRoot?.querySelectorAll('button, [role="button"]') || [])]
          .filter((element) => element.getClientRects().length);
        const labeledButton = buttonRoot?.querySelector('div[role="button"][aria-label="Enviar"]') ||
          buttonRoot?.querySelector('div[role="button"][aria-label="Send"]');
        const sendIcon = buttonRoot?.querySelector('svg[aria-label="Send"]');
        const accessibleButton = buttonCandidates.find((element) => {
          const label = [
            element.getAttribute('aria-label'),
            element.getAttribute('title'),
            element.innerText,
            element.querySelector('[aria-label]')?.getAttribute('aria-label'),
            element.querySelector('svg title')?.textContent,
          ].filter(Boolean).join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
          return /\b(send|enviar)\b/.test(label) &&
            !/(voice|clipe de voz|reaction|reacao|curtida)/.test(label);
        });
        const tiktokButton = networkName === 'tiktok' ? findTikTokSendButton() : null;
        const button = networkName === 'instagram'
          ? labeledButton || sendIcon?.closest('[role="button"]') || sendIcon
          : networkName === 'tiktok'
            ? tiktokButton?.closest('button, [role="button"]') || tiktokButton || accessibleButton
            : accessibleButton;
        if (!button || button.getAttribute('aria-disabled') === 'true' || button.disabled) {
          return {
            ok: true,
            clicked: false,
            reason: button ? 'disabled' : 'not-found',
            composerDraftLength: readText().length,
            buttonFound: Boolean(button),
            buttonAriaLabel: button?.getAttribute('aria-label') || '',
            buttonRole: button?.getAttribute('role') || '',
            documentHasFocus: document.hasFocus(),
            visibility: document.visibilityState,
          };
        }
        button.click();
        return {
          ok: true,
          clicked: true,
          activeElement: document.activeElement === box,
          documentHasFocus: document.hasFocus(),
          visibility: document.visibilityState,
          composerDraftLength: readText().length,
          buttonAriaLabel: button.getAttribute('aria-label') || '',
          buttonRole: button.getAttribute('role') || '',
          buttonAriaDisabled: button.getAttribute('aria-disabled') || '',
          matchedBy: networkName === 'instagram'
            ? (labeledButton ? 'aria-label' : 'send-svg')
            : 'accessible-label',
        };
      }
      if (actionName === 'enter') {
        const eventOptions = {
          key: 'Enter', code: 'Enter', keyCode: 13, which: 13,
          bubbles: true, cancelable: true,
        };
        const keydown = new KeyboardEvent('keydown', eventOptions);
        const dispatchAccepted = box.dispatchEvent(keydown);
        const keypress = new KeyboardEvent('keypress', eventOptions);
        box.dispatchEvent(keypress);
        const keyup = new KeyboardEvent('keyup', eventOptions);
        box.dispatchEvent(keyup);
        return {
          ok: true,
          activeElement: document.activeElement === box,
          documentHasFocus: document.hasFocus(),
          visibility: document.visibilityState,
          draftLength: readText().length,
          eventDefaultPrevented: keydown.defaultPrevented || keypress.defaultPrevented,
          dispatchAccepted,
          eventIsTrusted: keydown.isTrusted,
        };
      }
      return { ok: false, error: `Ação inválida para o editor do ${platformName}.` };
    },
    args: [network, action, text],
  });
  return results?.[0]?.result || {
    ok: false,
    error: `A página do ${network === 'facebook' ? 'Messenger' : 'Instagram'} não retornou o resultado do editor.`,
  };
};

const enqueueSocialPageAction = (network, tabId, frameId, action, text, requestId, papel) => {
  const eventName = (suffix) => {
    if (network === 'tiktok') return `tiktok_page_action_${suffix}`;
    if (network !== 'instagram') return `facebook_page_action_${suffix}`;
    if (suffix === 'text_confirmed') return 'instagram_page_text_confirmed';
    if (suffix === 'send_button_action') return 'instagram_page_send_button_action';
    if (suffix === 'enter_dispatched') return 'instagram_page_enter_dispatched';
    return `instagram_page_action_${suffix}`;
  };
  const now = Date.now();
  for (const [key, entry] of socialPageRequests) {
    if (entry.expiresAt <= now) socialPageRequests.delete(key);
  }
  const requestKey = `${tabId}|${network}|${action}|${requestId}`;
  const existing = socialPageRequests.get(requestKey);
  if (existing) {
    sendDiagnostic(eventName('deduplicated'), { papel, tabId, network, action });
    return existing.promise;
  }
  const previous = socialPageQueues.get(tabId) || Promise.resolve();
  const operation = previous.catch(() => undefined).then(async () => {
    sendDiagnostic(eventName('started'), { papel, tabId, network, action });
    const result = await executeSocialPageAction(network, tabId, frameId, action, text);
    sendDiagnostic(eventName('result'), {
      papel,
      tabId,
      network,
      action,
      ok: result?.ok === true,
      error: String(result?.error || ''),
      activeElement: result?.activeElement,
      documentHasFocus: result?.documentHasFocus,
      visibility: result?.visibility,
      composerFound: result?.composerFound,
      lexicalEditorsFound: result?.lexicalEditorsFound,
      editorCandidateCount: result?.editorCandidateCount,
      selectedEditor: result?.selectedEditor,
      editorDiagnostics: result?.editorDiagnostics,
      expectedLength: result?.expectedLength,
      actualLength: result?.actualLength,
      innerTextLength: result?.innerTextLength,
      textContentLength: result?.textContentLength,
      immediateInnerTextLength: result?.immediateInnerTextLength,
      immediateTextContentLength: result?.immediateTextContentLength,
      innerTextMatches: result?.innerTextMatches,
      textContentMatches: result?.textContentMatches,
      clearedInnerTextLength: result?.clearedInnerTextLength,
      clearedTextContentLength: result?.clearedTextContentLength,
      isContentEditable: result?.isContentEditable,
      lineLayoutMatches: result?.lineLayoutMatches,
      expectedLineBreakCount: result?.expectedLineBreakCount,
      actualLineBreakCount: result?.actualLineBreakCount,
      lineBreaksPreserved: result?.lineBreaksPreserved,
      contentMatchesIgnoringLineBreaks: result?.contentMatchesIgnoringLineBreaks,
      insertionMethod: result?.insertionMethod || '',
      pasteEventDispatched: result?.pasteEventDispatched,
      pasteDefaultPrevented: result?.pasteDefaultPrevented,
      partialDraftCleared: result?.partialDraftCleared,
      partialDraftPreserved: result?.partialDraftPreserved,
      draftPreserved: result?.draftPreserved,
      clearMethod: result?.clearMethod || '',
      draftLength: result?.draftLength,
      composerDraftLength: result?.composerDraftLength,
      sendButtonFound: result?.sendButtonFound,
      sendButtonEnabled: result?.sendButtonEnabled,
      clicked: result?.clicked,
      reason: result?.reason || '',
      eventDefaultPrevented: result?.eventDefaultPrevented,
      eventIsTrusted: result?.eventIsTrusted,
    }, result?.ok ? 'info' : 'error');
    const platformName = network === 'facebook' ? 'Messenger' : network === 'tiktok' ? 'TikTok' : 'Instagram';
    if (!result?.ok) throw new Error(result?.error || `O ${platformName} recusou a ação na página.`);
    sendDiagnostic(action === 'fill'
      ? eventName('text_confirmed')
      : action === 'send-button'
        ? eventName('send_button_action')
        : eventName('enter_dispatched'), {
      papel,
      tabId,
      network,
      action,
      activeElement: result.activeElement,
      ...(action === 'send-button' ? {
        clicked: result.clicked,
        reason: result.reason || '',
        matchedBy: result.matchedBy || '',
        buttonAriaLabel: result.buttonAriaLabel || '',
        buttonRole: result.buttonRole || '',
        buttonAriaDisabled: result.buttonAriaDisabled || '',
        composerDraftLength: result.composerDraftLength,
        documentHasFocus: result.documentHasFocus,
        visibility: result.visibility,
      } : {}),
      ...(action === 'fill' ? {
        expectedLength: result.expectedLength,
        actualLength: result.actualLength,
        sendButtonEnabled: result.sendButtonEnabled,
        sendButtonFound: result.sendButtonFound,
        selectedAll: result.selectedAll,
        deletedSelection: result.deletedSelection,
        usedRangeFallback: result.usedRangeFallback,
        insertCommandSucceeded: result.insertCommandSucceeded,
        inputEventDefaultPrevented: result.inputEventDefaultPrevented,
        documentHasFocus: result.documentHasFocus,
        visibility: result.visibility,
      } : { draftLength: result.draftLength }),
    });
    return result;
  });
  const queued = operation.finally(() => {
    if (socialPageQueues.get(tabId) === queued) socialPageQueues.delete(tabId);
  });
  socialPageQueues.set(tabId, queued);
  socialPageRequests.set(requestKey, { promise: queued, expiresAt: now + 30000 });
  return queued;
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'SOCIAL_INCOMING_CLAIM') {
    const tabId = Number(message.tabId);
    const network = String(message.network || '');
    const papel = String(message.papel || '');
    const messageId = String(message.messageId || '').slice(0, 512);
    if (network !== 'instagram' || papel !== 'atendimento' || !Number.isInteger(tabId) || !messageId) {
      sendResponse({ claimed: false, reason: 'invalid-claim' });
      return false;
    }
    chrome.tabs.get(tabId).then(async (tab) => {
      let host = '';
      try { host = new URL(String(tab.url || '')).hostname; } catch { /* URL inválida */ }
      if (host !== 'www.instagram.com') {
        sendResponse({ claimed: false, reason: 'invalid-tab' });
        return;
      }
      const key = `instagram|atendimento|${messageId}`;
      const claimed = await claimIncomingMessage(key);
      sendDiagnostic(claimed ? 'social_incoming_global_claimed' : 'social_incoming_global_duplicate_suppressed', {
        network,
        tabId,
        messageId,
      }, claimed ? 'info' : 'warn');
      sendResponse({ claimed, reason: claimed ? '' : 'already-claimed' });
    }).catch((error) => {
      sendResponse({ claimed: false, reason: String(error?.message || error) });
    });
    return true;
  }
  if (message?.type === 'SOCIAL_PAGE_ACTION' || message?.type === 'INSTAGRAM_PAGE_ACTION') {
    const network = message.type === 'INSTAGRAM_PAGE_ACTION'
      ? 'instagram'
      : String(message.network || '');
    const tabId = Number(sender?.tab?.id);
    const frameId = Number(sender?.frameId);
    const action = String(message.action || '');
    const senderUrl = String(sender?.url || sender?.tab?.url || '');
    const expectedHost = network === 'instagram'
      ? 'www.instagram.com'
      : network === 'facebook'
        ? 'www.facebook.com'
        : network === 'tiktok'
          ? 'www.tiktok.com'
          : '';
    let host = '';
    try { host = new URL(senderUrl).hostname; } catch { /* URL inválida */ }
    if (!Number.isInteger(tabId) || !Number.isInteger(frameId) || !expectedHost || host !== expectedHost ||
        !['fill', 'enter', 'send-button'].includes(action)) {
      sendResponse({ ok: false, error: 'Ação social recusada: rede, aba, frame ou comando inválido.' });
      return false;
    }
    const requestId = String(message.requestId || '').slice(0, 256) || `manual-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const text = String(message.text || '');
    if (action === 'fill' && text.length > 5000) {
      const platformName = network === 'facebook' ? 'Messenger' : network === 'tiktok' ? 'TikTok' : 'Instagram';
      sendResponse({ ok: false, error: `A resposta excede o limite de texto do ${platformName}.` });
      return false;
    }
    enqueueSocialPageAction(network, tabId, frameId, action, text, requestId,
      message.papel === 'atendimento' ? 'atendimento' : 'painel')
      .then(sendResponse)
      .catch((error) => {
        const reason = String(error?.message || error);
        sendDiagnostic(`${network}_page_action_failed`, {
          papel: message.papel,
          tabId,
          network,
          action,
          reason,
        }, 'error');
        sendResponse({ ok: false, error: reason });
      });
    return true;
  }
  if (message?.type === 'ATTENDANCE_LOCK_ACQUIRE' ||
      message?.type === 'ATTENDANCE_LOCK_HEARTBEAT' ||
      message?.type === 'ATTENDANCE_LOCK_RELEASE') {
    if (message.papel !== 'atendimento') {
      sendResponse({ ok: false, owned: false, error: 'Somente o papel atendimento pode controlar a posse da janela.' });
      return false;
    }
    const operation = message.type === 'ATTENDANCE_LOCK_ACQUIRE'
      ? acquireAttendanceLock
      : message.type === 'ATTENDANCE_LOCK_HEARTBEAT'
        ? heartbeatAttendanceLock
        : releaseAttendanceLock;
    if (!operation) return false;
    operation(message.owner)
      .then(sendResponse)
      .catch((error) => sendResponse({ ok: false, owned: false, error: String(error?.message || error) }));
    return true;
  }
  if (message?.type === 'CLAIM_REMOTE_ADMIN_MESSAGE') {
    sendResponse({ ok: true, claimed: claimRemoteAdminMessage(String(message.key || '')) });
    return false;
  }
  if (message?.type !== 'OPEN_ATTENDANCE_WINDOW') return false;
  openAttendanceWindow()
    .then(sendResponse)
    .catch((error) => sendResponse({ ok: false, error: String(error?.message || error) }));
  return true;
});

const withWhatsAppDebugger = async (tabId, action, context = {}) => {
  const target = { tabId };
  sendDiagnostic('wa_debugger_attach_started', { ...context, tabId });
  try {
    await chrome.debugger.attach(target, '1.3');
    sendDiagnostic('wa_debugger_attached', { ...context, tabId });
  } catch (error) {
    sendDiagnostic('wa_debugger_attach_failed', {
      ...context,
      tabId,
      reason: String(error?.message || error),
    }, 'error');
    throw error;
  }
  try {
    sendDiagnostic('wa_debugger_focus_preserved', { ...context, tabId });
    await action(target);
    sendDiagnostic('wa_debugger_action_succeeded', { ...context, tabId });
  } catch (error) {
    sendDiagnostic('wa_debugger_action_failed', {
      ...context,
      tabId,
      reason: String(error?.message || error),
    }, 'error');
    throw error;
  } finally {
    try {
      await chrome.debugger.detach(target);
      sendDiagnostic('wa_debugger_detached', { ...context, tabId });
    } catch (error) {
      sendDiagnostic('wa_debugger_detach_failed', {
        ...context,
        tabId,
        reason: String(error?.message || error),
      }, 'warn');
      console.warn('[Vizzion] Não foi possível desconectar o depurador da aba WhatsApp:', error);
    }
  }
};

const dispatchWhatsAppKey = (target, key, keyCode) => {
  const common = {
    key,
    code: key,
    windowsVirtualKeyCode: keyCode,
    nativeVirtualKeyCode: keyCode,
  };
  return chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', { type: 'rawKeyDown', ...common })
    .then(() => chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', { type: 'keyUp', ...common }));
};

const clickWhatsAppAt = (tabId, x, y, button, context = {}) => withWhatsAppDebugger(tabId, async (target) => {
  const mouse = { x, y, button, clickCount: 1 };
  sendDiagnostic('wa_debugger_mouse_command_started', { tabId, phase: 'pressed', ...mouse });
  await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', { type: 'mousePressed', ...mouse });
  sendDiagnostic('wa_debugger_mouse_command_succeeded', { tabId, phase: 'pressed', ...mouse });
  sendDiagnostic('wa_debugger_mouse_command_started', { tabId, phase: 'released', ...mouse });
  await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', { type: 'mouseReleased', ...mouse });
  sendDiagnostic('wa_debugger_mouse_command_succeeded', { tabId, phase: 'released', ...mouse });
}, { ...context, command: 'WA_VIDEO_CLICK' });

const exitWhatsAppSelection = (tabId, context = {}) => withWhatsAppDebugger(tabId, (target) =>
  dispatchWhatsAppKey(target, 'Escape', 27), { ...context, command: 'WA_VIDEO_ESCAPE' });

const searchChromeDownloads = (query) => new Promise((resolve, reject) => {
  try {
    chrome.downloads.search(query, (items) => {
      const runtimeError = chrome.runtime.lastError;
      if (runtimeError) {
        reject(new Error(runtimeError.message));
        return;
      }
      resolve(Array.isArray(items) ? items : []);
    });
  } catch (error) {
    reject(error);
  }
});

const tabMutationQueues = new Map();
const tabMutationKeys = new Map();

const enqueueTabMutation = (tabId, commandKey, operation) => {
  const key = String(commandKey || '');
  const keys = tabMutationKeys.get(tabId) || new Set();
  if (keys.has(key)) {
    const error = new Error(`O comando ${key} já está em execução nesta aba.`);
    error.code = 'TAB_COMMAND_DUPLICATE';
    return Promise.reject(error);
  }
  keys.add(key);
  tabMutationKeys.set(tabId, keys);

  const previous = tabMutationQueues.get(tabId) || Promise.resolve();
  const current = previous
    .catch(() => undefined)
    .then(operation);
  tabMutationQueues.set(tabId, current);

  return current.finally(() => {
    keys.delete(key);
    if (!keys.size) tabMutationKeys.delete(tabId);
    if (tabMutationQueues.get(tabId) === current) tabMutationQueues.delete(tabId);
  });
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (['WA_VIDEO_CLICK', 'WA_VIDEO_ESCAPE', 'WA_MEDIA_DOWNLOAD_FIND'].includes(message?.type)) {
    const tabId = sender.tab?.id;
    const senderUrl = sender.url || sender.tab?.url || '';
    const commandContext = {
      command: String(message.type),
      papel: message.papel === 'atendimento' ? 'atendimento' : 'painel',
      tabId: tabId ?? null,
      windowId: sender.tab?.windowId ?? null,
      frameId: sender.frameId ?? null,
      senderUrl,
    };
    sendDiagnostic('wa_video_command_received', commandContext);
    if (message.papel !== 'atendimento' || tabId == null || sender.frameId !== 0 || !/^https:\/\/web\.whatsapp\.com\//i.test(senderUrl)) {
      sendDiagnostic('wa_video_command_rejected', {
        ...commandContext,
        reason: message.papel !== 'atendimento'
          ? 'A ação de vídeo só pode ser executada pelo papel atendimento.'
          : 'A ação de vídeo só pode ser executada pela aba principal do WhatsApp Web.',
      }, 'warn');
      sendResponse({ ok: false, error: 'A ação de vídeo só pode ser executada pela aba principal do WhatsApp Web.' });
      return false;
    }

    if (message.type === 'WA_MEDIA_DOWNLOAD_FIND') {
      const startedAfter = new Date(String(message.startedAfter || ''));
      if (!Number.isFinite(startedAfter.getTime()) || startedAfter.getTime() > Date.now()) {
        sendDiagnostic('wa_video_command_rejected', {
          ...commandContext,
          reason: 'O horário de início da busca pelo download é inválido.',
        }, 'warn');
        sendResponse({ ok: false, error: 'O horário de início da busca pelo download é inválido.' });
        return false;
      }
      searchChromeDownloads({
        startedAfter: startedAfter.toISOString(),
        orderBy: ['-startTime'],
      }).then((items) => {
        const isVideoDownload = (item) => /\.mp4$/i.test(String(item.filename || '')) ||
          String(item.mime || '').toLowerCase() === 'video/mp4';
        const videoDownloads = items.filter(isVideoDownload);
        const sameTabDownload = videoDownloads.find((item) =>
          item.tabId === tabId || item.tabId === -1) ||
          (videoDownloads.length === 1 ? videoDownloads[0] : null);
        if (!sameTabDownload) {
          sendResponse({ ok: true, download: null });
          return;
        }
        sendResponse({
          ok: true,
          download: {
            id: sameTabDownload.id,
            state: sameTabDownload.state,
            filename: sameTabDownload.filename,
            error: sameTabDownload.error || '',
          },
        });
      }).catch((error) => {
        sendResponse({ ok: false, error: String(error?.message || error) });
      });
      return true;
    }

    const x = Number(message.x);
    const y = Number(message.y);
    const viewportWidth = Number(message.viewportWidth);
    const viewportHeight = Number(message.viewportHeight);
    if (message.type === 'WA_VIDEO_CLICK' &&
      (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(viewportWidth) || !Number.isFinite(viewportHeight) ||
        x < 0 || y < 0 || x >= viewportWidth || y >= viewportHeight || !['left', 'right'].includes(message.button))) {
      sendDiagnostic('wa_video_command_rejected', {
        ...commandContext,
        reason: 'A posição ou o tipo do clique está inválido para o WhatsApp.',
        x,
        y,
        viewportWidth,
        viewportHeight,
        button: message.button,
      }, 'warn');
      sendResponse({ ok: false, error: 'A posição ou o tipo do clique está inválido para o WhatsApp.' });
      return false;
    }
    const action = message.type === 'WA_VIDEO_CLICK'
      ? () => clickWhatsAppAt(tabId, x, y, message.button, commandContext)
      : () => exitWhatsAppSelection(tabId, commandContext);
    const commandKey = String(message.commandId || message.type);
    sendDiagnostic('wa_tab_command_queued', { ...commandContext, commandKey });
    enqueueTabMutation(tabId, commandKey, async () => {
      sendDiagnostic('wa_tab_command_started', { ...commandContext, commandKey });
      return action();
    }).then(
      () => {
        sendDiagnostic('wa_video_command_succeeded', { ...commandContext, commandKey });
        sendResponse({ ok: true });
      },
      (error) => {
        const duplicate = error?.code === 'TAB_COMMAND_DUPLICATE';
        sendDiagnostic(duplicate ? 'wa_tab_command_duplicate' : 'wa_video_command_failed', {
          ...commandContext,
          commandKey,
          reason: String(error?.message || error),
        }, duplicate ? 'warn' : 'error');
        sendResponse({
          ok: false,
          code: error?.code || 'WA_VIDEO_COMMAND_FAILED',
          error: String(error?.message || error),
        });
      },
    );
    return true;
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

// --------------------------------------------------------------------------
// SERVIÇO LOCAL: alarmes persistentes de publicação e sessão da extensão.
// O token do usuário também fica em chrome.storage.local como fallback para alarmes após reinícios.
// --------------------------------------------------------------------------
const VIZZION_API = 'https://ewzexxgdvkjiepmpkkxg.supabase.co/functions/v1/vizzion-api';
const SERVICE_SCHEDULES_KEY = 'vizzionServiceSchedules';
const SERVICE_REFRESH_KEY = 'vizzionServiceRefreshToken';
const SERVICE_DEVICE_KEY = 'vizzionServiceDeviceId';
const LEGACY_SERVICE_SCHEDULE_SYNC_ALARM = 'vizzion-post-schedule-sync';

const serviceGet = (keys) => new Promise((resolve) => chrome.storage.local.get(keys, resolve));
const serviceSet = (value) => new Promise((resolve) => chrome.storage.local.set(value, resolve));
const sessionGet = (keys) => new Promise((resolve) => chrome.storage.session.get(keys, resolve));
const sessionSet = (value) => new Promise((resolve) => chrome.storage.session.set(value, resolve));

async function serviceDeviceId() {
  const saved = await serviceGet(SERVICE_DEVICE_KEY);
  if (saved[SERVICE_DEVICE_KEY]) return saved[SERVICE_DEVICE_KEY];
  const id = crypto.randomUUID();
  await serviceSet({ [SERVICE_DEVICE_KEY]: id });
  return id;
}

async function serviceApi(path, method = 'GET', body) {
  const session = await sessionGet('vizzionServiceSession');
  let token = session.vizzionServiceSession || '';
  let refreshToken = '';
  if (!token) {
    const saved = await serviceGet(['vizzionServiceSession', SERVICE_REFRESH_KEY]);
    token = saved.vizzionServiceSession || '';
    refreshToken = saved[SERVICE_REFRESH_KEY] || '';
  } else {
    const saved = await serviceGet(SERVICE_REFRESH_KEY);
    refreshToken = saved[SERVICE_REFRESH_KEY] || '';
  }
  if (!token) throw new Error('Abra o painel e entre novamente para reativar o serviço local.');
  const request = (accessToken) => fetch(`${VIZZION_API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${accessToken}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let response = await request(token);
  if (response.status === 401 && refreshToken) {
    const refreshResponse = await fetch(`${VIZZION_API}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    const refreshed = await refreshResponse.json().catch(() => ({}));
    if (refreshResponse.ok && refreshed?.session?.access_token) {
      token = String(refreshed.session.access_token);
      refreshToken = String(refreshed.session.refresh_token || refreshToken);
      await sessionSet({ vizzionServiceSession: token });
      await serviceSet({ vizzionServiceSession: token, [SERVICE_REFRESH_KEY]: refreshToken });
      response = await request(token);
    }
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error || `API recusou a operação (${response.status}).`);
  return data;
}

async function scheduleServiceAlarm(schedule) {
  const parsedTime = Date.parse(schedule.scheduledFor || schedule.runAt || '');
  if (!Number.isFinite(parsedTime)) throw new Error('Horário inválido no agendamento; o alarme não foi criado.');
  const when = Math.max(parsedTime, Date.now() + 1000);
  const name = `vizzion-post:${schedule.id}`;
  await chrome.alarms.clear(name);
  await chrome.alarms.create(name, { when });
}

async function serviceSchedules() {
  const saved = await serviceGet(SERVICE_SCHEDULES_KEY);
  return saved[SERVICE_SCHEDULES_KEY] || {};
}

async function syncServiceSchedule(schedule) {
  const persistedSchedule = Object.fromEntries(Object.entries({
    id: schedule?.id,
    projectId: schedule?.projectId,
    networks: schedule?.networks,
    text: schedule?.text,
    mediaType: schedule?.mediaType,
    mediaPath: schedule?.mediaPath,
    mediaUrl: schedule?.mediaUrl,
    mediaMimeType: schedule?.mediaMimeType,
    mediaName: schedule?.mediaName,
    scheduledFor: schedule?.scheduledFor,
    runAt: schedule?.runAt,
    status: schedule?.status,
    networkStatus: schedule?.networkStatus || {},
    createdAt: schedule?.createdAt,
  }).filter(([, value]) => value !== undefined && value !== null));
  if (!persistedSchedule.id) throw new Error('O agendamento não possui identificador válido.');
  const all = await serviceSchedules();
  all[persistedSchedule.id] = persistedSchedule;
  await serviceSet({ [SERVICE_SCHEDULES_KEY]: all });
  const hasProcessedNetwork = Object.values(persistedSchedule.networkStatus || {}).includes('processed');
  if (['scheduled', 'processing'].includes(persistedSchedule.status) && !hasProcessedNetwork) await scheduleServiceAlarm(persistedSchedule);
  else await chrome.alarms.clear(`vizzion-post:${persistedSchedule.id}`);
}

async function removeServiceSchedule(id) {
  const all = await serviceSchedules();
  delete all[id];
  await serviceSet({ [SERVICE_SCHEDULES_KEY]: all });
  await chrome.alarms.clear(`vizzion-post:${id}`);
}

async function reconcileServiceSchedules(remoteSchedules) {
  if (!Array.isArray(remoteSchedules)) throw new Error('A lista remota de agendamentos é inválida.');
  const now = Date.now();
  const expired = remoteSchedules.filter((schedule) => ['scheduled', 'processing'].includes(schedule?.status) &&
    !Object.values(schedule?.networkStatus || {}).includes('processed') &&
    Number.isFinite(Date.parse(schedule.scheduledFor || schedule.runAt || '')) &&
    Date.parse(schedule.scheduledFor || schedule.runAt || '') <= now);
  for (const schedule of expired) {
    try {
      await serviceApi(`/post-schedules/${encodeURIComponent(schedule.id)}`, 'DELETE');
      await removeServiceSchedule(String(schedule.id));
      sendDiagnostic('service_schedule_expired', { scheduleId: String(schedule.id), scheduledFor: schedule.scheduledFor || schedule.runAt });
    } catch (error) {
      console.error(`[Vizzion] Não foi possível remover o item vencido ${schedule.id}:`, error);
    }
  }
  const schedules = remoteSchedules.filter((schedule) => ['scheduled', 'processing'].includes(schedule?.status) &&
    !Object.values(schedule?.networkStatus || {}).includes('processed') &&
    Date.parse(schedule.scheduledFor || schedule.runAt || '') > now);
  const scheduledIds = new Set(schedules.map((schedule) => String(schedule.id)));
  const local = await serviceSchedules();
  let localChanged = false;
  for (const id of Object.keys(local)) {
    if (!scheduledIds.has(id)) {
      delete local[id];
      await chrome.alarms.clear(`vizzion-post:${id}`);
      localChanged = true;
    }
  }
  if (localChanged) await serviceSet({ [SERVICE_SCHEDULES_KEY]: local });
  for (const schedule of schedules) await syncServiceSchedule(schedule);
}

async function restoreServiceSchedules() {
  const schedules = await serviceSchedules();
  for (const schedule of Object.values(schedules)) {
    if (!['scheduled', 'processing'].includes(schedule?.status) || Object.values(schedule?.networkStatus || {}).includes('processed')) continue;
    try { await scheduleServiceAlarm(schedule); }
    catch (error) { console.error(`[Vizzion] Não foi possível restaurar o alarme ${schedule.id}:`, error); }
  }
}

const initializeServiceScheduleAlarms = async () => {
  await chrome.alarms.clear(LEGACY_SERVICE_SCHEDULE_SYNC_ALARM);
  await restoreServiceSchedules();
  await runDueServiceSchedules();
};

chrome.runtime.onInstalled.addListener(() => {
  initializeServiceScheduleAlarms().catch((error) => console.error('[Vizzion] Falha ao restaurar alarmes de publicação:', error));
});
chrome.runtime.onStartup.addListener(() => {
  initializeServiceScheduleAlarms().catch((error) => console.error('[Vizzion] Falha ao restaurar alarmes de publicação:', error));
});

async function executeServiceSchedule(schedule) {
  sendDiagnostic('service_schedule_execution_started', {
    scheduleId: String(schedule?.id || ''),
    networks: Array.isArray(schedule?.networks) ? schedule.networks : [],
    scheduledFor: schedule?.scheduledFor || schedule?.runAt || null,
  });
  if (!schedule?.mediaPath && (!schedule?.mediaUrl || !String(schedule.mediaUrl).startsWith('data:'))) {
    throw new Error('A mídia agendada não está disponível na extensão nem no armazenamento privado.');
  }
  const mediaResponse = schedule.mediaPath
    ? await serviceApi(`/post-schedules/${encodeURIComponent(schedule.id)}/media`)
    : { mediaUrl: schedule.mediaUrl };
  if (!mediaResponse?.mediaUrl) throw new Error('A API não retornou a mídia do agendamento.');
  const deviceId = await serviceDeviceId();
  await serviceApi(`/post-schedules/${encodeURIComponent(schedule.id)}`, 'PATCH', { status: 'processing', deviceId });
  sendDiagnostic('service_schedule_processing_marked', {
    scheduleId: String(schedule.id),
    deviceId,
  });
  const mediaFetch = await fetch(mediaResponse.mediaUrl);
  if (!mediaFetch.ok) throw new Error('Não foi possível baixar a mídia agendada.');
  const blob = await mediaFetch.blob();
  if (!blob.size) throw new Error('A mídia agendada está vazia.');
  const file = new File([blob], schedule.mediaName || `${schedule.id}`, {
    type: schedule.mediaMimeType || blob.type || (schedule.mediaType === 'video' ? 'video/mp4' : 'image/jpeg'),
  });
  const copy = parseNetworkCopyPayload(schedule.text);
  const { publishPost } = await import('./src/functions.js');
  const results = await publishPost({
    text: copy.text,
    textByNetwork: copy.textByNetwork,
    networks: schedule.networks || [],
    files: [file],
    autoPost: true,
  });
  sendDiagnostic('service_schedule_publish_result', {
    scheduleId: String(schedule.id),
    results: Object.fromEntries(Object.entries(results).map(([network, result]) => [
      network,
      { success: Boolean(result?.success), error: result?.success ? undefined : String(result?.error || '') },
    ])),
  });
  const resultEntries = Object.entries(results);
  const failures = resultEntries.filter(([, result]) => !result.success);
  if (!resultEntries.length || failures.length) {
    const succeeded = resultEntries.filter(([, result]) => result.success).map(([network]) => network);
    const failed = failures.map(([network, result]) => `${network}: ${result.error || 'falha sem detalhe'}`);
    throw new Error([
      succeeded.length ? `Publicado em: ${succeeded.join(', ')}.` : '',
      failed.length ? `Falhou em: ${failed.join('; ')}.` : 'Nenhuma rede foi selecionada.',
    ].filter(Boolean).join(' '));
  }
  await serviceApi(`/post-schedules/${encodeURIComponent(schedule.id)}`, 'PATCH', { status: 'published', deviceId });
  await removeServiceSchedule(schedule.id);
  sendDiagnostic('service_schedule_execution_succeeded', {
    scheduleId: String(schedule.id),
    networks: resultEntries.map(([network]) => network),
  });
  return results;
}

let serviceScheduleQueueRunning = false;
let serviceScheduleQueueRerun = false;
async function failServiceSchedule(schedule, error) {
  const reason = String(error?.message || error).slice(0, 2000);
  sendDiagnostic('service_schedule_execution_failed', {
    scheduleId: String(schedule?.id || ''),
    reason,
  }, 'error');
  try {
    const all = await serviceSchedules();
    if (all[schedule.id]) {
      all[schedule.id] = { ...all[schedule.id], status: 'failed', lastError: reason };
      await serviceSet({ [SERVICE_SCHEDULES_KEY]: all });
    }
    await chrome.alarms.clear(`vizzion-post:${schedule.id}`);
  } catch (storageError) {
    console.error(`[Vizzion] Não foi possível atualizar a fila local para ${schedule.id}:`, storageError);
  }
  try {
    await serviceApi(`/post-schedules/${encodeURIComponent(schedule.id)}`, 'PATCH', { status: 'failed', lastError: reason });
  } catch (statusError) {
    sendDiagnostic('service_schedule_failure_record_failed', {
      scheduleId: String(schedule?.id || ''),
      reason,
      statusError: String(statusError?.message || statusError),
    }, 'error');
    console.error(`[Vizzion] Não foi possível registrar a falha da publicação ${schedule.id} no servidor:`, statusError);
  }
}

async function runDueServiceSchedules() {
  if (serviceScheduleQueueRunning) {
    serviceScheduleQueueRerun = true;
    return;
  }
  serviceScheduleQueueRunning = true;
  try {
    while (true) {
      const all = await serviceSchedules();
      const now = Date.now();
      const due = Object.values(all)
        .filter((schedule) => ['scheduled', 'processing'].includes(schedule?.status) &&
          !Object.values(schedule?.networkStatus || {}).includes('processed') &&
          Date.parse(schedule.scheduledFor || schedule.runAt || '') <= now)
        .sort((left, right) => {
          const byTime = Date.parse(left.scheduledFor || left.runAt || '') - Date.parse(right.scheduledFor || right.runAt || '');
          if (byTime) return byTime;
          const byCreated = Date.parse(left.createdAt || '') - Date.parse(right.createdAt || '');
          if (Number.isFinite(byCreated) && byCreated) return byCreated;
          return String(left.id).localeCompare(String(right.id));
        });
      if (!due.length) break;
      const schedule = due[0];
      // O horário é o limite para processamento manual. Alarmes apenas removem
      // itens vencidos; a publicação passa a acontecer pelo processamento da fila.
      try {
        await serviceApi(`/post-schedules/${encodeURIComponent(schedule.id)}`, 'DELETE');
        await removeServiceSchedule(String(schedule.id));
        sendDiagnostic('service_schedule_expired', {
          scheduleId: String(schedule.id),
          scheduledFor: schedule.scheduledFor || schedule.runAt || null,
        });
      } catch (error) {
        console.error(`[Vizzion] Falha ao remover item vencido ${schedule.id}:`, error);
        await chrome.alarms.create(`vizzion-post:${schedule.id}`, { when: Date.now() + 60_000 });
        break;
      }
    }
  } catch (error) {
    console.error('[Vizzion] Falha ao percorrer a fila de publicações:', error);
  } finally {
    serviceScheduleQueueRunning = false;
    if (serviceScheduleQueueRerun) {
      serviceScheduleQueueRerun = false;
      runDueServiceSchedules();
    }
  }
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (!alarm.name.startsWith('vizzion-post:')) return;
  runDueServiceSchedules();
});

chrome.runtime.onMessage.addListener((m, _sender, sendResponse) => {
  if (!m?.type?.startsWith('SERVICE_')) return false;
  (async () => {
    if (m.type === 'SERVICE_SET_SESSION') {
      const tok = String(m.token || '');
      const refreshTok = String(m.refreshToken || '');
      await sessionSet({ vizzionServiceSession: tok });
      await serviceSet({
        vizzionServiceSession: tok,
        [SERVICE_REFRESH_KEY]: refreshTok,
      });
      await chrome.alarms.clear(LEGACY_SERVICE_SCHEDULE_SYNC_ALARM);
      sendResponse({ ok: true, deviceId: await serviceDeviceId() }); return;
    }
    if (m.type === 'SERVICE_SCHEDULES_RECONCILE') {
      await reconcileServiceSchedules(m.schedules);
      sendResponse({ ok: true }); return;
    }
    if (m.type === 'SERVICE_SCHEDULE_UPSERT') { await syncServiceSchedule(m.schedule); sendResponse({ ok: true }); return; }
    if (m.type === 'SERVICE_SCHEDULE_REMOVE') { await removeServiceSchedule(String(m.id || '')); sendResponse({ ok: true }); return; }
    sendResponse({ ok: false, error: 'Comando do serviço desconhecido.' });
  })().catch((error) => sendResponse({ ok: false, error: String(error?.message || error) }));
  return true;
});
