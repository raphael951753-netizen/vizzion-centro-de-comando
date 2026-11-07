// ==========================================================================
// VIZZION MELI COLETOR — Content Script para Páginas do Mercado Livre
// Responsável pela detecção de cupons e raspagem estruturada de produtos.
// Baseado na Especificação Técnica do Mercado Livre (Seções 2 a 7).
// ==========================================================================

(() => {
  if (window.__VIZZION_MELI_COLETOR_INITIALIZED__) return;
  window.__VIZZION_MELI_COLETOR_INITIALIZED__ = true;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();

  // Chave de IA para self-healing de seletores (enviada pelo painel)
  let aiKey = '';

  // Cache de seletores que funcionaram (chave = tipo, valor = seletor funcional)
  const selectorCache = {};

  // Envia logs para o painel da Vizzion (além do console do navegador)
  const vlog = (msg) => {
    try {
      const line = `[${new Date().toLocaleTimeString('pt-BR')}] ${msg}`;
      console.log(line);
      chrome.runtime.sendMessage({ action: 'MELI_LOG', message: msg, url: location.href, ts: Date.now() });
    } catch (_) {}
  };

  // --------------------------------------------------------------------------
  // CLASSIFICAÇÃO DE CATEGORIAS (Seção 6 da Especificação Técnica)
  // --------------------------------------------------------------------------
  const CATEGORY_MAP = [
    { name: 'Celulares e Telefonia', regex: /\b(iphone|smartphone|celular|samsung galaxy|motorola|xiaomi|redmi|poco|zenfone|infinix)\b/i },
    { name: 'Acessórios para Celular', regex: /\b(capa|capinha|pel[ií]cula|carregador|cabo usb|suporte celular|fone de ouvido|power bank)\b/i },
    { name: 'Informática', regex: /\b(notebook|laptop|computador|pc gamer|monitor|teclado|mouse|ssd|mem[oó]ria ram|placa de v[ií]deo|impressora|roteador)\b/i },
    { name: 'TV, Áudio e Vídeo', regex: /\b(smart tv|televis[aã]o|soundbar|caixa de som|jbl|alexa|echo dot|projetor|home theater)\b/i },
    { name: 'Eletrodomésticos', regex: /\b(geladeira|refrigerador|fog[aã]o|cooktop|micro-ondas|lava e seca|m[aá]quina de lavar|air fryer|fritadeira|aspirador|liquidificador|batedeira)\b/i },
    { name: 'Climatização', regex: /\b(ar[- ]condicionado|ventilador|climatizador|umidificador|aquecedor)\b/i },
    { name: 'Casa, Móveis e Decoração', regex: /\b(sof[aá]|cama|colch[aã]o|guarda-roupa|mesa|cadeira gamer|mesa de centro|cortina|tapete|lumin[aá]ria|espelho)\b/i },
    { name: 'Beleza e Cuidado Pessoal', regex: /\b(perfume|hidratante|shampoo|condicionador|secador|prancha|barbeador|maquiagem|protetor solar|skincare)\b/i },
    { name: 'Bebês', regex: /\b(fralda|carrinho de beb[eê]|cadeirinha|ber[cç]o|mamadeira|chupeta|len[cç]o umedecido)\b/i },
    { name: 'Brinquedos e Jogos', regex: /\b(lego|boneca|barbie|hot wheels|quebra-cabe[cç]a|jogo de tabuleiro|nerf|carrinho)\b/i },
    { name: 'Games', regex: /\b(playstation|ps5|ps4|xbox|nintendo switch|controle|joystick|jogo ps|jogo xbox)\b/i },
    { name: 'Esportes e Fitness', regex: /\b(t[eê]nis|haltere|anilha|suplemento|whey|creatina|bicicleta|esteira|roupa de treino)\b/i },
    { name: 'Ferramentas e Construção', regex: /\b(furadeira|parafusadeira|serra|esmerilhadeira|chave de fenda|alicate|tinta|torneira)\b/i },
    { name: 'Automotivo', regex: /\b(pneu|bateria de carro|capacete|som automotivo|l[aâ]mpada led|chave canivete|rastreador)\b/i },
    { name: 'Moda e Acessórios', regex: /\b(camisa|camiseta|cal[cç]a|vestido|jaqueta|rel[oó]gio|bolsa|mochila|carteira)\b/i },
    { name: 'Pet Shop', regex: /\b(ra[cç][aã]o|petisco|areia de gato|coleira|caminha pet|antipulgas|tapete higi[eê]nico)\b/i },
    { name: 'Mercado e Alimentos', regex: /\b(caf[eé]|cerveja|whisky|vinho|azeite|chocolate|leite|arroz)\b/i },
    { name: 'Livros, Papelaria e Escritório', regex: /\b(livro|caderno|caneta|folha a4|papelaria|planner)\b/i },
  ];

  function inferCategory(title) {
    if (!title) return 'Mercado Livre';
    for (const item of CATEGORY_MAP) {
      if (item.regex.test(title)) return item.name;
    }
    return 'Mercado Livre';
  }

  // --------------------------------------------------------------------------
  // SELF-HEALING DE SELETORES COM IA (Gemini)
  // Quando os seletores conhecidos falham, chama o Gemini para gerar
  // seletores alternativos com base no HTML da página.
  // --------------------------------------------------------------------------
  async function getAISelectors(html, tipo, contexto = '') {
    if (!aiKey) {
      vlog(`[Vizzion MELI] Self-healing IA: chave de IA não configurada, pulando.`);
      return [];
    }
    try {
      const snippet = html.slice(0, 8000);
      const prompt = `Você é um especialista em seletores CSS para web scraping. A página é do Mercado Livre Brasil.
Tipo de elemento buscado: ${tipo}
Contexto: ${contexto}

Seletores conhecidos que FALHARAM (não encontrados):
${JSON.stringify(selectorCache[tipo] || [], null, 2)}

HTML da página (primeiros 8000 chars):
${snippet}

Gere até 5 seletores CSS alternativos para encontrar elementos de "${tipo}" nesta página.
Responda APENAS com um array JSON de strings, exemplo:
["seletor1", "seletor2", "seletor3"]

Não inclua explicações, apenas o array JSON.`;

      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent?key=${aiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.1, maxOutputTokens: 1000 }
        })
      });

      if (!response.ok) {
        vlog(`[Vizzion MELI] Self-healing IA: erro HTTP ${response.status} ao consultar Gemini.`);
        return [];
      }

      const data = await response.json();
      const texto = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const match = texto.match(/\[[\s\S]*\]/);
      if (!match) return [];
      const seletores = JSON.parse(match[0]);
      vlog(`[Vizzion MELI] Self-healing IA: Gemini sugeriu ${seletores.length} seletores para "${tipo}".`);
      return seletores;
    } catch (e) {
      vlog(`[Vizzion MELI] Self-healing IA: erro ao consultar Gemini: ${e?.message || e}`);
      return [];
    }
  }

  // Tenta uma lista de seletores e retorna o primeiro que encontrar elementos
  function trySelectors(seletores) {
    for (const sel of seletores) {
      try {
        const els = document.querySelectorAll(sel);
        if (els && els.length > 0) {
          vlog(`[Vizzion MELI] Self-healing: seletor "${sel}" encontrou ${els.length} elementos.`);
          return sel;
        }
      } catch (_) {}
    }
    return null;
  }

  // --------------------------------------------------------------------------
  // NORMALIZAÇÃO E EXTRAÇÃO DE IDs E PREÇOS (Seção 4.1, 4.3 e 5)
  // --------------------------------------------------------------------------
  function extractIdFromUrl(url) {
    try {
      const u = new URL(url);
      const wid = u.searchParams.get('wid');
      if (wid && /^MLB\d+/i.test(wid)) return wid.toUpperCase();

      const path = u.pathname;
      const m1 = path.match(/\b(MLB[U]?\d+)\b/i);
      if (m1) return m1[1].toUpperCase();

      const m2 = path.match(/\/p\/(MLB\d+)/i);
      if (m2) return m2[1].toUpperCase();

      const m3 = path.match(/\/MLB-?(\d+)/i);
      if (m3) return ('MLB' + m3[1]).toUpperCase();
    } catch (_) {}
    return `MLB${Math.random().toString().slice(2, 11)}`;
  }

  function cleanProductUrl(rawUrl) {
    try {
      const u = new URL(rawUrl, location.href);
      // Remove parâmetros de rastreamento
      const keepParams = ['wid'];
      const searchParams = new URLSearchParams();
      for (const [k, v] of u.searchParams) {
        if (keepParams.includes(k)) searchParams.set(k, v);
      }
      u.search = searchParams.toString();
      u.hash = '';
      return u.href.replace(/\/+$/, '');
    } catch (_) {
      return rawUrl;
    }
  }

  function parsePrice(text) {
    if (!text) return 0;
    const cleaned = clean(text)
      .replace(/[^\d,.]/g, '')
      .replace(/\.(?=\d{3})/g, '') // remove pontos de milhar
      .replace(',', '.');          // vírgula decimal para ponto
    const n = parseFloat(cleaned);
    return isNaN(n) ? 0 : n;
  }

  // --------------------------------------------------------------------------
  // RASPAGEM DE CUPONS (Seção 2)
  // Identifica links _Container_ (ex: https://lista.mercadolivre.com.br/_Container_...)
  // tanto via SSR script JSON quanto pelo DOM renderizado.
  // --------------------------------------------------------------------------
  function findCouponCards() {
    const results = [];
    const seenUrls = new Set();

    // 1. Extração direta de scripts SSR/Hydration da página (Nordic / smart-coupons-frontend)
    try {
      const scripts = document.querySelectorAll('script');
      for (const s of scripts) {
        const text = s.textContent || '';
        if (!text.includes('_Container_') && !text.includes('filteredCouponsData') && !text.includes('rawCoupons')) continue;

        // Desescapar sequências unicode de barra (\u002F -> /) para montar URLs válidas
        const unescaped = text.replace(/\\u002F/g, '/').replace(/\\u002f/g, '/');

        // 1a. Captura links de ação embutidos no JSON: "action":{"...","value":"https://..."}
        // Só aceita links de cupom (_Container_ ou coupon_campaign_id), não qualquer link do ML.
        const actionRegex = /"action"\s*:\s*\{[^}]*"value"\s*:\s*"([^"]+)"/g;
        let match;
        while ((match = actionRegex.exec(unescaped)) !== null) {
          let u = match[1].replace(/\\\//g, '/').trim();
          if (!u || !(u.includes('_Container_') || u.includes('coupon_campaign_id'))) continue;
          try {
            const urlObj = new URL(u, location.href);
            u = urlObj.href.replace(/\/+$/, '');
          } catch (_) {}
          if (!u || !u.includes('mercadolivre.com.br') || u.includes('hp.mercadolibre.com')) continue;
          if (!seenUrls.has(u)) {
            seenUrls.add(u);
            const nameMatch = u.match(/_Container_([^?&]+)/i);
            const prettySlug = nameMatch ? nameMatch[1].replace(/[-_]/g, ' ') : `Cupom ${results.length + 1}`;
            results.push({
              index: results.length,
              couponName: `Cupom ${prettySlug}`.trim(),
              targetUrl: u,
            });
          }
        }

        // 1b. Extração direta dos arrays filteredCouponsData.coupons[].action.value e rawCoupons[].action.value
        const directRegex = /"action"\s*:\s*\{[^}]*"value"\s*:\s*"([^"]+_Container_[^"]+)"/g;
        let m2;
        while ((m2 = directRegex.exec(unescaped)) !== null) {
          let u = m2[1].replace(/\\\//g, '/').trim();
          try {
            const urlObj = new URL(u, location.href);
            u = urlObj.href.replace(/\/+$/, '');
          } catch (_) {}
          if (u && !seenUrls.has(u)) {
            seenUrls.add(u);
            const nameMatch = u.match(/_Container_([^?&]+)/i);
            const prettySlug = nameMatch ? nameMatch[1].replace(/[-_]/g, ' ') : `Cupom ${results.length + 1}`;
            results.push({
              index: results.length,
              couponName: `Cupom ${prettySlug}`.trim(),
              targetUrl: u,
            });
          }
        }

        // 1c. Fallback regex genérico para qualquer link _Container_ no script
        const generalUrls = unescaped.match(/https?:\/\/lista\.mercadolivre\.com\.br\/_Container_[^"\s\\)]+/g);
        if (generalUrls) {
          for (let rawU of generalUrls) {
            const u = rawU.trim();
            if (u && !seenUrls.has(u)) {
              seenUrls.add(u);
              const nameMatch = u.match(/_Container_([^?&]+)/i);
              const prettySlug = nameMatch ? nameMatch[1].replace(/[-_]/g, ' ') : `Cupom ${results.length + 1}`;
              results.push({
                index: results.length,
                couponName: `Cupom ${prettySlug}`.trim(),
                targetUrl: u,
              });
            }
          }
        }
      }
    } catch (_) {}

    // 2. Extração direta do DOM: links contendo _Container_ ou coupon_campaign_id
    // (apenas links de cupom, não qualquer link da página do ML)
    try {
      const directLinks = document.querySelectorAll('a[href*="_Container_"], a[href*="coupon_campaign_id"]');
      for (const link of directLinks) {
        const href = link.href;
        if (!href || !href.includes('mercadolivre.com.br') || href.includes('hp.mercadolibre.com')) continue;
        if (seenUrls.has(href)) continue;

        const card = link.closest('.andes-card, [class*="coupon"], [class*="card"], li, div');
        let couponName = '';
        if (card) {
          couponName = clean(card.innerText || card.textContent || '')
            .replace(/\b(conferir|copiar cupom|copiar c[oó]digo|ver regras|saiba mais|aplicar)\b/gi, '')
            .slice(0, 150)
            .trim();
        }
        if (!couponName) {
          const nameMatch = href.match(/_Container_([^?&]+)/i);
          couponName = nameMatch ? `Cupom ${nameMatch[1].replace(/[-_]/g, ' ')}` : `Cupom ${results.length + 1}`;
        }

        seenUrls.add(href);
        results.push({
          index: results.length,
          couponName,
          targetUrl: href,
        });
      }
    } catch (_) {}

    // 3. Extração via botões ou elementos com texto "Conferir"
    try {
      const candidates = [...document.querySelectorAll('button, [role="button"], a')];
      const couponButtons = candidates.filter((el) => {
        const label = clean(el.innerText || el.textContent || el.getAttribute('aria-label') || el.title || '');
        return /\b(conferir|pegar cupom|usar cupom|ver produtos|ativar)\b/i.test(label);
      });

      for (let i = 0; i < couponButtons.length; i++) {
        const btn = couponButtons[i];
        let container = btn.closest('.andes-card, [class*="coupon"], [class*="card"], li, div');
        let couponName = '';
        if (container) {
          couponName = clean(container.innerText || container.textContent || '')
            .replace(/\b(conferir|copiar cupom|copiar c[oó]digo|ver regras|saiba mais|aplicar)\b/gi, '')
            .slice(0, 150)
            .trim();
        }

        const anchor = btn.matches('a[href]') ? btn : btn.querySelector('a[href]') || btn.closest('a[href]') || container?.querySelector('a[href]');
        const rawUrl = anchor?.href || anchor?.getAttribute('href') ||
          btn.getAttribute('data-href') || btn.getAttribute('data-url') || btn.getAttribute('data-target-url');

        if (rawUrl) {
          try {
            const u = new URL(rawUrl, location.href);
            if (/^https?:/i.test(u.protocol) && !seenUrls.has(u.href) && u.hostname !== 'hp.mercadolibre.com') {
              seenUrls.add(u.href);
              results.push({
                index: results.length,
                couponName: couponName || `Cupom ${results.length + 1}`,
                targetUrl: u.href,
              });
            }
          } catch (_) {}
        }
      }
    } catch (_) {}

    vlog(`[Vizzion MELI] findCouponCards: ${results.length} cupons encontrados em ${location.href}`);
    return results;
  }

  // --------------------------------------------------------------------------
  // RASPAGEM DE PRODUTOS DE UMA LISTA (Seções 4, 5 e 6)
  // --------------------------------------------------------------------------
  function extractProductsFromPage(couponName = '') {
    const products = [];
    const seenUrls = new Set();

    // Seletores de cartões
    const cardSelectors = [
      '.poly-card',
      '.ui-search-result',
      '.ui-search-result__wrapper',
      'li.ui-search-layout__item',
      '.andes-card',
      '[data-testid*="result"]',
    ];

    let cards = [];
    let usedSelector = '';
    for (const sel of cardSelectors) {
      const found = [...document.querySelectorAll(sel)];
      if (found.length) {
        cards = found;
        usedSelector = sel;
        break;
      }
    }

    // Self-healing com IA: se nenhum seletor conhecido encontrou cards, chama o Gemini
    if (!cards.length) {
      const aiSeletores = await getAISelectors(document.documentElement.innerHTML, 'card_produto', 'carta de produto do Mercado Livre');
      const selEncontrado = trySelectors(aiSeletores);
      if (selEncontrado) {
        selectorCache['card_produto'] = selEncontrado;
        cards = [...document.querySelectorAll(selEncontrado)];
        usedSelector = selEncontrado;
        vlog(`[Vizzion MELI] extractProductsFromPage: self-healing IA encontrou ${cards.length} cards via "${selEncontrado}".`);
      }
    }

    vlog(`[Vizzion MELI] extractProductsFromPage (${couponName || 'sem cupom'}): ${cards.length} cards via seletor "${usedSelector || 'nenhum'}" em ${location.href}`);

    // Se não encontrou contêiner direto, busca links que sejam produtos ML
    if (!cards.length) {
      const links = [...document.querySelectorAll('a[href]')].filter((a) =>
        /\/p\/MLB|\/MLB-|\/UP\/MLBU|\/product\/MLB/i.test(a.href)
      );
      cards = [...new Set(links.map((a) => a.closest('div, li') || a))];
      vlog(`[Vizzion MELI] extractProductsFromPage fallback: ${cards.length} links de produto diretos`);
    }

    for (const card of cards) {
      try {
        // Link e URL
        const linkEl = card.querySelector('a[href*="/p/MLB"], a[href*="/MLB-"], a[href*="/UP/"], a[href]');
        const rawUrl = linkEl?.href || card.getAttribute('href');
        if (!rawUrl || !rawUrl.includes('mercadolivre.com.br')) continue;

        const normalizedUrl = cleanProductUrl(rawUrl);
        if (seenUrls.has(normalizedUrl)) continue;
        seenUrls.add(normalizedUrl);

        // ID
        const id = extractIdFromUrl(normalizedUrl);

        // Título (Seção 4.4)
        const titleEl = card.querySelector('a.poly-component__title, .poly-component__title, .ui-search-item__title, h2, h3, [class*="title"]');
        const title = clean(titleEl?.innerText || titleEl?.textContent || linkEl?.title || linkEl?.getAttribute('aria-label') || 'Produto Mercado Livre');

        // Imagem (Seção 4.5)
        const imgEl = card.querySelector('img.poly-component__picture, img[data-testid="picture"], img');
        let image = '';
        if (imgEl) {
          image = imgEl.getAttribute('data-src') ||
            imgEl.getAttribute('data-lazy') ||
            imgEl.getAttribute('data-lazy-src') ||
            imgEl.src ||
            '';
        }
        if (!image) {
          const sourceEl = card.querySelector('picture source[srcset], source[data-srcset]');
          const srcset = sourceEl?.getAttribute('srcset') || sourceEl?.getAttribute('data-srcset');
          if (srcset) image = srcset.split(',')[0].trim().split(' ')[0];
        }
        if (image.startsWith('//')) image = 'https:' + image;
        if (image.startsWith('data:')) image = ''; // ignora data URI

        // Preços (Seção 5)
        // 1. Preço atual
        const currentPriceEl = card.querySelector('.poly-price__current .andes-money-amount, .poly-component__price .andes-money-amount:not(.andes-money-amount--previous), .ui-search-price__second-line .andes-money-amount, .andes-money-amount:not(.andes-money-amount--previous)');
        let price = parsePrice(currentPriceEl?.innerText || currentPriceEl?.textContent || '');

        // 2. Preço anterior
        const prevPriceEl = card.querySelector('.andes-money-amount--previous, .poly-price__previous, .ui-search-price__original-value, s .andes-money-amount, del .andes-money-amount');
        let oldPrice = parsePrice(prevPriceEl?.innerText || prevPriceEl?.textContent || '');

        // 3. Regra especial: parcelas alternativas / preço com desconto
        const installmentEl = card.querySelector('.poly-price__installments, [class*="installments"]');
        const installmentText = clean(installmentEl?.innerText || '');
        let discountedPrice = 0;
        if (/^ou\s+R\$/i.test(installmentText)) {
          const altPrice = parsePrice(installmentText);
          if (altPrice > 0) {
            discountedPrice = price; // o preço principal vira com desconto
            price = altPrice;        // o alternativo vira o menor
          }
        }

        const category = inferCategory(title);

        products.push({
          id,
          title,
          price,
          oldPrice: oldPrice > price ? oldPrice : undefined,
          discountedPrice: discountedPrice > 0 ? discountedPrice : undefined,
          image,
          url: normalizedUrl,
          productUrl: normalizedUrl,
          category,
          couponName: couponName || '',
          store: 'Mercado Livre',
          inStock: true,
        });
      } catch (_) {}
    }

    return products;
  }

  // --------------------------------------------------------------------------
  // PAGINAÇÃO DE PRODUTOS (Seção 7)
  // --------------------------------------------------------------------------
  // --------------------------------------------------------------------------
  // URL DA PRÓXIMA PÁGINA (Seção 7)
  // Retorna a URL da próxima página de produtos, ou null se não houver.
  // --------------------------------------------------------------------------
  async function getNextPageUrl() {
    // A paginação do Mercado Livre só aparece após scroll até o final da página
    try {
      window.scrollTo(0, document.body.scrollHeight);
    } catch (_) {}
    await new Promise((resolve) => setTimeout(resolve, 1500));

    vlog(`[Vizzion MELI] getNextPageUrl: URL atual = ${location.href}`);

    const nextSelectors = [
      'li.andes-pagination__button--next a',
      'a.andes-pagination__link[aria-label*="Próxima"]',
      'a.andes-pagination__link[aria-label*="Siguiente"]',
      'a[aria-label*="Próxima" i]',
      'a[aria-label*="Next" i]',
      'a[title*="Próxima" i]',
      'a[title*="Seguinte" i]',
      '.andes-pagination__button--next:not([aria-disabled="true"]) a',
    ];

    for (const sel of nextSelectors) {
      const btn = document.querySelector(sel);
      if (btn && !btn.hasAttribute('disabled') && btn.getAttribute('aria-disabled') !== 'true') {
        const href = btn.href || btn.getAttribute('href');
        if (href) {
          vlog(`[Vizzion MELI] getNextPageUrl: encontrado via seletor "${sel}" -> ${href}`);
          return href;
        }
      }
    }

    // Fallback 1: paginação via _Desde_X nos links <a> do DOM
    try {
      const currentDesdeMatch = location.href.match(/_Desde_(\d+)/);
      const currentDesde = currentDesdeMatch ? parseInt(currentDesdeMatch[1], 10) : 1;
      vlog(`[Vizzion MELI] getNextPageUrl: _Desde_ atual = ${currentDesde}`);

      const desdeLinks = [];
      const links = [...document.querySelectorAll('a[href]')];
      for (const link of links) {
        const m = link.href.match(/_Desde_(\d+)/);
        if (!m) continue;
        desdeLinks.push({ num: parseInt(m[1], 10), href: link.href });
      }
      vlog(`[Vizzion MELI] getNextPageUrl: ${desdeLinks.length} links _Desde_ encontrados no DOM: ${desdeLinks.map((l) => `_Desde_${l.num}`).join(', ')}`);

      let nextUrl = null;
      let nextDesde = Infinity;
      for (const l of desdeLinks) {
        if (l.num > currentDesde && l.num < nextDesde) {
          nextDesde = l.num;
          nextUrl = l.href;
        }
      }
      if (nextUrl) {
        vlog(`[Vizzion MELI] getNextPageUrl: fallback _Desde_X -> próxima URL = ${nextUrl} (atual ${currentDesde})`);
        return nextUrl;
      }
      vlog(`[Vizzion MELI] getNextPageUrl: nenhum link _Desde_ maior que ${currentDesde} encontrado no DOM`);
    } catch (_) {
      vlog(`[Vizzion MELI] getNextPageUrl: erro no fallback _Desde_X`);
    }

    // Fallback 2: extrair próxima página do JSON SSR (pagination_nodes_url)
    try {
      const scripts = document.querySelectorAll('script');
      for (const s of scripts) {
        const text = s.textContent || '';
        if (!text.includes('pagination_nodes_url')) continue;
        const unescaped = text.replace(/\\u002F/g, '/').replace(/\\u002f/g, '/');
        const currentDesdeMatch = location.href.match(/_Desde_(\d+)/);
        const currentDesde = currentDesdeMatch ? parseInt(currentDesdeMatch[1], 10) : 1;

        const desdeMatches = [...unescaped.matchAll(/_Desde_(\d+)/g)];
        const desdeNums = desdeMatches.map((m) => parseInt(m[1], 10)).sort((a, b) => a - b);
        vlog(`[Vizzion MELI] getNextPageUrl: _Desde_ encontrados no JSON SSR: ${desdeNums.join(', ')} (atual ${currentDesde})`);

        const nextNum = desdeNums.find((n) => n > currentDesde);
        if (nextNum) {
          let nextUrl = location.href.replace(/_Desde_\d+/, `_Desde_${nextNum}`);
          if (!/_Desde_\d+/.test(location.href)) {
            const baseMatch = location.href.match(/(https?:\/\/[^/]+\/[^?#]*)/);
            if (baseMatch) {
              nextUrl = baseMatch[1].replace(/_Container_[^/]*/, `_Desde_${nextNum}_Container_`);
            }
          }
          vlog(`[Vizzion MELI] getNextPageUrl: fallback JSON SSR -> próxima URL = ${nextUrl}`);
          return nextUrl;
        }
        vlog(`[Vizzion MELI] getNextPageUrl: nenhum _Desde_ maior que ${currentDesde} no JSON SSR`);
        break;
      }
    } catch (_) {
      vlog(`[Vizzion MELI] getNextPageUrl: erro no fallback JSON SSR`);
    }

    vlog(`[Vizzion MELI] getNextPageUrl: sem próxima página via métodos conhecidos em ${location.href}`);

    // Self-healing com IA: último recurso quando todos os seletores conhecidos falham
    try {
      const aiSeletores = await getAISelectors(document.documentElement.innerHTML, 'botao_proxima_pagina', 'paginacao de produtos do Mercado Livre');
      const selEncontrado = trySelectors(aiSeletores);
      if (selEncontrado) {
        selectorCache['botao_proxima_pagina'] = selEncontrado;
        const btn = document.querySelector(selEncontrado);
        const href = btn?.href || btn?.getAttribute('href');
        if (href) {
          vlog(`[Vizzion MELI] Self-healing IA: proxima pagina encontrada via IA -> ${href}`);
          return href;
        }
      }
    } catch (_) {}

    vlog(`[Vizzion MELI] getNextPageUrl: sem próxima página em ${location.href}`);
    return null;
  }

  // Mantido para compatibilidade — delega para getNextPageUrl
  function findNextPageButton() {
    const url = getNextPageUrl();
    if (!url) return null;
    const tmp = document.createElement('a');
    tmp.href = url;
    return tmp;
  }

  // --------------------------------------------------------------------------
  // LISTENER DE COMANDOS DO PAINEL
  // --------------------------------------------------------------------------
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || !msg.action) return;

    if (msg.action === 'MELI_GET_COUPONS') {
      const coupons = findCouponCards();
      sendResponse({ ok: true, count: coupons.length, coupons });
      return;
    }
    if (msg.action === 'MELI_SCRAPE_PRODUCTS') {
      const products = extractProductsFromPage(msg.couponName || '');
      const nextUrl = await getNextPageUrl();
      vlog(`[Vizzion MELI] MELI_SCRAPE_PRODUCTS: ${products.length} produtos, nextPageUrl=${nextUrl ? 'sim' : 'nao'} em ${location.href}`);
      sendResponse({
        ok: true,
        count: products.length,
        products,
        hasNextPage: Boolean(nextUrl),
        nextPageUrl: nextUrl || '',
      });
      return true;
    }

    if (msg.action === 'MELI_GET_NEXT_PAGE_URL') {
      const nextUrl = await getNextPageUrl();
      vlog(`[Vizzion MELI] MELI_GET_NEXT_PAGE_URL: ${nextUrl ? 'sim: ' + nextUrl : 'nao'} em ${location.href}`);
      sendResponse({
        ok: true,
        hasNextPage: Boolean(nextUrl),
        nextPageUrl: nextUrl || '',
      });
      return true;
    }

    if (msg.action === 'MELI_CLICK_NEXT_PAGE') {
      const urlAntes = location.href;
      const nextUrl = await getNextPageUrl();
      if (nextUrl) {
        vlog(`[Vizzion MELI] MELI_CLICK_NEXT_PAGE: navegando diretamente para ${nextUrl}`);
        location.href = nextUrl;

        // Verifica se a URL mudou após a navegação (detecta loop na mesma página)
        setTimeout(() => {
          const urlDepois = location.href;
          const mudou = urlAntes !== urlDepois;
          vlog(`[Vizzion MELI] MELI_CLICK_NEXT_PAGE: URL antes=${urlAntes} | depois=${urlDepois} | mudou=${mudou}`);
          if (!mudou) {
            vlog(`[Vizzion MELI] MELI_CLICK_NEXT_PAGE: AVISO - URL não mudou após navegação, possivel loop na mesma página`);
          }
        }, 1500);
        sendResponse({ ok: true, clicked: true, nextUrl });
      } else {
        vlog(`[Vizzion MELI] MELI_CLICK_NEXT_PAGE: não há próxima página para navegar em ${urlAntes}`);
        sendResponse({ ok: false, error: 'Não há próxima página para navegar.' });
      }
      return true;
    }

    if (msg.action === 'MELI_SET_AI_KEY') {
      aiKey = msg.key || '';
      vlog(`[Vizzion MELI] Chave de IA ${aiKey ? 'configurada' : 'removida'} para self-healing.`);
      sendResponse({ ok: true });
      return true;
    }

    if (msg.action === 'MELI_PING') {
      sendResponse({ ok: true, url: location.href });
      return true;
    }
  });

  vlog('[Vizzion] Meli Coletor Content Script carregado com sucesso em ' + location.href);
})();
