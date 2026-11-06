// ==========================================================================
// VIZZION MELI CONVERSOR — Content Script para o Linkbuilder
// Roda em: https://www.mercadolivre.com.br/afiliados/linkbuilder*
// Baseado na Especificação Técnica do Mercado Livre (Seções 9 a 12).
// ==========================================================================

(() => {
  if (window.__VIZZION_MELI_CONVERSOR_INITIALIZED__) return;
  window.__VIZZION_MELI_CONVERSOR_INITIALIZED__ = true;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();

  // --------------------------------------------------------------------------
  // HEURÍSTICA DE PONTUAÇÃO PARA LOCALIZAR A TEXTAREA DE ENTRADA (Seção 9.2)
  // --------------------------------------------------------------------------
  function findInputArea() {
    const candidates = [
      ...document.querySelectorAll('textarea, input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="checkbox"])'),
    ].filter((el) => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        !el.disabled &&
        !el.readOnly
      );
    });

    let bestEl = null;
    let bestScore = -999;

    for (const el of candidates) {
      let score = 0;
      const textMeta = [
        el.getAttribute('aria-label') || '',
        el.getAttribute('placeholder') || '',
        el.getAttribute('name') || '',
        el.getAttribute('id') || '',
        el.closest('label')?.innerText || '',
        el.previousElementSibling?.innerText || '',
      ]
        .join(' ')
        .toLowerCase();

      if (el.tagName.toLowerCase() === 'textarea') score += 2;
      if (/\b(produto|link|url|links)\b/i.test(textMeta)) score += 5;
      if (/\b(cole|digite|insira|adicionar)\b/i.test(textMeta)) score += 3;
      if (/\b(busca|pesquisa|email|senha|password|login)\b/i.test(textMeta)) score -= 8;

      if (score > bestScore) {
        bestScore = score;
        bestEl = el;
      }
    }

    if (!bestEl || bestScore <= 0) {
      // Fallback: primeira textarea visível
      const visibleTextarea = [...document.querySelectorAll('textarea')].find((t) => {
        const rect = t.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      });
      return visibleTextarea || null;
    }

    return bestEl;
  }

  // --------------------------------------------------------------------------
  // LOCALIZAÇÃO DO BOTÃO "GERAR" (Seção 9.3)
  // --------------------------------------------------------------------------
  function findGenerateButton() {
    const candidates = [...document.querySelectorAll('button, [role="button"], input[type="submit"]')].filter((el) => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden' && !el.disabled;
    });

    // 1. Procura correspondência exata
    for (const el of candidates) {
      const text = clean(el.innerText || el.textContent || el.value || '').toLowerCase();
      if (/^(gerar|gerar link|gerar links|criar link|converter)$/i.test(text)) {
        return el;
      }
    }

    // 2. Procura botão que contenha "gerar"
    for (const el of candidates) {
      const text = clean(el.innerText || el.textContent || el.value || '').toLowerCase();
      if (/\bgerar\b/i.test(text) && !/\bcancelar\b/i.test(text)) {
        return el;
      }
    }

    return null;
  }

  // --------------------------------------------------------------------------
  // DETECÇÃO DE CAPTCHA / BLOQUEIO GLOBAL (Seção 10.2)
  // --------------------------------------------------------------------------
  function detectCaptchaOrBlock() {
    const bodyText = document.body ? document.body.innerText.toLowerCase() : '';
    const indicators = [
      'verificação de segurança',
      'confirme que você é humano',
      'atividade suspeita',
      'muitas requisições',
      'limite de requisições excedido',
      'bloqueio temporário',
      'hcaptcha',
      'recaptcha',
      'cf-turnstile',
    ];

    for (const ind of indicators) {
      if (bodyText.includes(ind)) return ind;
    }

    const captchaIframe = document.querySelector('iframe[src*="captcha"], iframe[src*="recaptcha"], iframe[src*="turnstile"]');
    if (captchaIframe) return 'CAPTCHA iframe detectado';

    return null;
  }

  // --------------------------------------------------------------------------
  // INSERÇÃO NATIVA DE LINKS E DISPARO DE EVENTOS (Seção 9.4)
  // --------------------------------------------------------------------------
  function insertLinksIntoField(inputEl, urls) {
    const textValue = urls.join('\n');
    inputEl.focus();

    // Usa o setter nativo para ser compatível com React / Virtual DOM
    const proto = inputEl instanceof HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) {
      desc.set.call(inputEl, textValue);
    } else {
      inputEl.value = textValue;
    }

    inputEl.dispatchEvent(new Event('input', { bubbles: true }));
    inputEl.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // --------------------------------------------------------------------------
  // EXTRAÇÃO DOS RESULTADOS CONVERTIDOS COM MAPEAMENTO 1 PARA 1 (Seção 9.5 e 11)
  // --------------------------------------------------------------------------
  function parseLinkbuilderResults(inputEl, urlsSent) {
    // 1. Verifica se há uma textarea de saída (comum no Linkbuilder do ML)
    const textareas = [...document.querySelectorAll('textarea')].filter((t) => t !== inputEl);
    for (const ta of textareas) {
      const val = clean(ta.value || '');
      if (val && (val.includes('meli.la') || val.includes('/sec/') || val.includes('affiliat') || val.includes('http'))) {
        const lines = val.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        if (lines.length > 0) {
          return mapLinesToUrls(urlsSent, lines);
        }
      }
    }

    // 2. Verifica elementos de resultado em lista / tabela
    const resultAnchors = [...document.querySelectorAll('a[href*="meli.la"], a[href*="/sec/"], a[href*="affiliat"]')];
    if (resultAnchors.length > 0) {
      const links = resultAnchors.map((a) => a.href);
      return mapLinesToUrls(urlsSent, links);
    }

    // 3. Verifica mensagens de erro individuais (Seção 10.1)
    const errorElements = [...document.querySelectorAll('[role="alert"], .andes-message, [class*="error"], [class*="alert"]')];
    const errorTexts = errorElements.map((el) => clean(el.innerText || '')).filter(Boolean);

    return urlsSent.map((url) => {
      const errorMsg = errorTexts.find((e) => /não eleg[ií]vel|não participa|indispon[ií]vel/i.test(e));
      return {
        url,
        affiliateUrl: null,
        status: errorMsg ? 'Não elegível' : 'Pendente',
        error: errorMsg || null,
      };
    });
  }

  function mapLinesToUrls(urlsSent, resultLines) {
    const isAffiliate = (s) => /https?:\/\/.*(meli\.la|\/sec\/|affiliat|tracking)/i.test(s);

    // Se a quantidade for exata: mapeamento 1 para 1 direto (Seção 11)
    if (resultLines.length === urlsSent.length) {
      return urlsSent.map((url, i) => {
        const line = resultLines[i] || '';
        const ok = isAffiliate(line);
        return {
          url,
          affiliateUrl: ok ? line : null,
          status: ok ? 'OK' : (line || 'Erro de conversão'),
          error: ok ? null : (line || 'Falha no link'),
        };
      });
    }

    // Se tiver menos linhas, associa as que têm URL e marca as restantes como pendentes para retry
    return urlsSent.map((url, i) => {
      const line = resultLines[i] || '';
      const ok = isAffiliate(line);
      return {
        url,
        affiliateUrl: ok ? line : null,
        status: ok ? 'OK' : 'Pendente',
        error: ok ? null : 'Não retornado no lote',
      };
    });
  }

  // --------------------------------------------------------------------------
  // CONVERSÃO DE UM LOTE DE ATÉ 30 URLs (Seção 12)
  // --------------------------------------------------------------------------
  async function processBatch(urls) {
    if (!urls || !urls.length) return { ok: true, results: [] };

    // Checagem de CAPTCHA
    const blockReason = detectCaptchaOrBlock();
    if (blockReason) {
      return { ok: false, captcha: true, error: `Conversão pausada: ${blockReason}. Resolva na aba do Linkbuilder e retome.` };
    }

    const inputEl = findInputArea();
    if (!inputEl) {
      return { ok: false, error: 'Campo de texto do Linkbuilder não encontrado na página.' };
    }

    // Limpa campo anterior e insere os links
    insertLinksIntoField(inputEl, urls);
    await sleep(600);

    const generateBtn = findGenerateButton();
    if (!generateBtn) {
      return { ok: false, error: 'Botão "Gerar" não encontrado no Linkbuilder.' };
    }

    generateBtn.click();

    // Aguarda processamento e renderização dos links gerados (até 12 segundos)
    let results = [];
    let ready = false;
    for (let wait = 0; wait < 12; wait++) {
      await sleep(1000);
      const captchaNow = detectCaptchaOrBlock();
      if (captchaNow) {
        return { ok: false, captcha: true, error: `Atenção: ${captchaNow} apareceu durante a geração.` };
      }

      results = parseLinkbuilderResults(inputEl, urls);
      const hasSomeOk = results.some((r) => r.status === 'OK');
      const hasSomeError = results.some((r) => r.status === 'Não elegível');

      if (hasSomeOk || hasSomeError || results.length === urls.length) {
        ready = true;
        break;
      }
    }

    return {
      ok: true,
      ready,
      results,
    };
  }

  // --------------------------------------------------------------------------
  // LISTENER DE COMANDOS DO PAINEL
  // --------------------------------------------------------------------------
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || !msg.action) return;

    if (msg.action === 'MELI_CONVERT_BATCH') {
      (async () => {
        try {
          const res = await processBatch(msg.urls || []);
          sendResponse(res);
        } catch (err) {
          sendResponse({ ok: false, error: String(err?.message || err) });
        }
      })();
      return true; // resposta assíncrona
    }

    if (msg.action === 'MELI_CHECK_LB_STATUS') {
      const inputEl = findInputArea();
      const btn = findGenerateButton();
      const captcha = detectCaptchaOrBlock();
      sendResponse({
        ok: true,
        ready: Boolean(inputEl && btn),
        hasInput: Boolean(inputEl),
        hasButton: Boolean(btn),
        captcha: Boolean(captcha),
        captchaReason: captcha,
        url: location.href,
      });
      return;
    }
  });

  console.log('[Vizzion] Meli Conversor Content Script carregado no Linkbuilder com sucesso!');
})();
