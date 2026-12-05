import React, { useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, ExternalLink, FileSpreadsheet, LoaderCircle, Tag, Upload } from 'lucide-react';
import { readCatalogRows } from '../catalogFile';
import { buildCouponWorkbook } from '../couponWorkbook';
import { chunkShopeeProducts, enrichedShopeeProductRows, parseShopeeProductRows, requiresShopeeCouponAssociation, type ShopeeProductLink } from '../shopeeProducts';
import type { Product } from '../types';

const COUPON_PAGE_URL = 'https://shopee.com.br/m/cupom-de-desconto';

export type CouponStatus = {
  name: string;
  value: string;
  status: string;
  detailUrl: string;
  searchUrl: string;
  duration: string;
  minimumPurchase: string;
  collectedAt: string;
  collectedAtIso?: string;
  productUrls: string[];
  warning?: string;
};

export type ShopeeCouponImport = Pick<CouponStatus, 'name' | 'value' | 'status' | 'detailUrl' | 'duration' | 'minimumPurchase' | 'collectedAtIso'>;

const couponDisplayName = (name: string, value: string, minimumPurchase: string) =>
  [name.trim(), value.trim(), minimumPurchase.trim() ? `Min ${minimumPurchase.trim()}` : ''].filter(Boolean).join(' ').slice(0, 160);

export type ShopeeEnrichmentResult = {
  products: Product[];
  errors: Array<{ url: string; message: string; code?: string }>;
};

export type ShopeeFeedMatchResult = ShopeeEnrichmentResult & {
  unmatched: ShopeeProductLink[];
};

type GarimpoCuponsViewProps = {
  projectId: string;
  canUseAffiliateApi: boolean;
  onMatchFeed: (projectId: string, products: ShopeeProductLink[]) => Promise<ShopeeFeedMatchResult>;
  onEnrich: (projectId: string, products: ShopeeProductLink[]) => Promise<ShopeeEnrichmentResult>;
  onImport: (projectId: string, coupons: ShopeeCouponImport[], products: Product[]) => Promise<Product[]>;
};

type ProductRow = {
  url: string;
  couponNames: string[];
};

type ImportedProductRow = ShopeeProductLink & {
  requiresCouponAssociation: boolean;
};

type ShopeeEnrichmentSession = {
  projectId: string;
  coupons: CouponStatus[];
  productFileRows: ImportedProductRow[];
  productFileName: string;
  selectedCouponNames: string[];
  enrichedProducts: Product[];
  enrichmentErrors: Array<{ url: string; message: string; code?: string }>;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const isProductRow = (value: unknown): value is Product =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  typeof value.title === 'string' &&
  typeof value.url === 'string' &&
  typeof value.price === 'number' &&
  typeof value.category === 'string' &&
  typeof value.store === 'string' &&
  typeof value.sales === 'number' &&
  typeof value.rating === 'number';

const isShopeeProductLink = (value: unknown): value is ShopeeProductLink =>
  isRecord(value) &&
  typeof value.url === 'string' &&
  Array.isArray(value.couponNames) &&
  value.couponNames.every((name) => typeof name === 'string') &&
  (value.offerLink === undefined || typeof value.offerLink === 'string');

const isStoredProductRow = (value: unknown): value is ShopeeProductLink & { requiresCouponAssociation?: boolean } => {
  if (!isRecord(value)) return false;
  const requiresCouponAssociation = value.requiresCouponAssociation;
  return isShopeeProductLink(value) &&
    (requiresCouponAssociation === undefined || typeof requiresCouponAssociation === 'boolean');
};

const isEnrichmentError = (value: unknown): value is { url: string; message: string; code?: string } =>
  isRecord(value) &&
  typeof value.url === 'string' &&
  typeof value.message === 'string' &&
  (value.code === undefined || typeof value.code === 'string');

const isCouponStatus = (value: unknown): value is CouponStatus =>
  isRecord(value) &&
  typeof value.name === 'string' &&
  typeof value.value === 'string' &&
  typeof value.status === 'string' &&
  typeof value.detailUrl === 'string' &&
  typeof value.searchUrl === 'string' &&
  typeof value.duration === 'string' &&
  typeof value.minimumPurchase === 'string' &&
  typeof value.collectedAt === 'string' &&
  Array.isArray(value.productUrls) &&
  value.productUrls.every((url) => typeof url === 'string');

const getEnrichmentSessionKey = (projectId: string) =>
  `vizzion_shopee_enrichment_v1:${encodeURIComponent(projectId)}`;

const readEnrichmentSession = (projectId: string): ShopeeEnrichmentSession | null => {
  if (!projectId) return null;
  try {
    const raw = sessionStorage.getItem(getEnrichmentSessionKey(projectId));
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) ||
      value.projectId !== projectId ||
      !Array.isArray(value.coupons) ||
      !Array.isArray(value.productFileRows) ||
      !Array.isArray(value.selectedCouponNames) ||
      !Array.isArray(value.enrichedProducts) ||
      !Array.isArray(value.enrichmentErrors) ||
      !value.productFileRows.every(isStoredProductRow) ||
      !value.enrichedProducts.every(isProductRow) ||
      !value.enrichmentErrors.every(isEnrichmentError) ||
      !value.coupons.every(isCouponStatus) ||
      !value.selectedCouponNames.every((name) => typeof name === 'string')) {
      throw new Error('Os dados salvos do enriquecimento não têm um formato válido.');
    }
    return {
      projectId,
      coupons: value.coupons,
      productFileRows: value.productFileRows.map((row) => ({
        ...row,
        requiresCouponAssociation: row.requiresCouponAssociation === true,
      })),
      productFileName: typeof value.productFileName === 'string' ? value.productFileName : '',
      selectedCouponNames: value.selectedCouponNames,
      enrichedProducts: value.enrichedProducts,
      enrichmentErrors: value.enrichmentErrors,
    };
  } catch (error) {
    console.warn('[Vizzion] Não foi possível recuperar a sessão de enriquecimento Shopee:', error);
    return null;
  }
};

type ChromeTab = {
  id?: number;
  status?: string;
  url?: string;
};

type ChromeApi = {
  tabs: {
    create(options: { url: string; active: boolean }): Promise<ChromeTab>;
    get(tabId: number): Promise<ChromeTab>;
    update(tabId: number, options: { url: string; active?: boolean }): Promise<ChromeTab>;
    onUpdated: {
      addListener(listener: (tabId: number, changeInfo: { status?: string }) => void): void;
      removeListener(listener: (tabId: number, changeInfo: { status?: string }) => void): void;
    };
  };
  scripting: {
    executeScript<T>(options: {
      target: { tabId: number };
      func: (...args: unknown[]) => T | Promise<T>;
      args?: unknown[];
    }): Promise<Array<{ result?: T }>>;
  };
};

type CouponCard = {
  name: string;
  value: string;
  status: string;
  detailUrl: string;
  canCollect: boolean;
};

type ListingResult = {
  coupons: CouponCard[];
  blocked: boolean;
};

type CouponDetails = {
  name: string;
  value: string;
  status: string;
  duration: string;
  minimumPurchase: string;
  searchUrl: string;
  suggestedSearchUrl: string;
  blocked: boolean;
};

type SearchPageResult = {
  productUrls: string[];
  scannedLinks: number;
  currentPage: number;
  pageCount: number;
  hasNextPage: boolean;
  hasPageNavigation: boolean;
  blocked: boolean;
};

const chromeApi = () => (globalThis as typeof globalThis & { chrome?: ChromeApi }).chrome;

const normalizeCouponName = (value: string) => value.trim().toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');

const getProductIdentity = (productUrl: string) => {
  const parsedUrl = new URL(productUrl);
  const itemIds = parsedUrl.pathname.match(/-i\.(\d+)\.(\d+)/i)
    || parsedUrl.pathname.match(/\/product\/(\d+)\/(\d+)(?:\/|$)/i)
    || parsedUrl.pathname.match(/\/(\d{6,})\/(\d{6,})(?:\/|$)/);
  if (itemIds) return `${itemIds[1]}:${itemIds[2]}`;
  parsedUrl.search = '';
  return parsedUrl.href.replace(/\/$/, '').toLowerCase();
};

const mergeShopeeProducts = (rows: ImportedProductRow[]) => {
  const merged = new Map<string, ImportedProductRow>();
  for (const row of rows) {
    let identity: string;
    try { identity = getProductIdentity(row.url); }
    catch { identity = row.url.trim().toLowerCase(); }
    const existing = merged.get(identity);
    if (existing) {
      existing.couponNames = [...new Set([...existing.couponNames, ...row.couponNames])];
      if (row.offerLink) existing.offerLink = row.offerLink;
      existing.requiresCouponAssociation = existing.requiresCouponAssociation && row.requiresCouponAssociation;
    } else {
      merged.set(identity, { ...row, couponNames: [...row.couponNames] });
    }
  }
  return [...merged.values()];
};

const formatCollectionTime = () => new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'medium',
  timeZone: 'America/Sao_Paulo',
}).format(new Date());

const waitForTab = async (api: ChromeApi, tabId: number) => {
  await new Promise<void>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      api.tabs.onUpdated.removeListener(onUpdated);
      reject(new Error('A Shopee demorou demais para carregar a página.'));
    }, 45000);
    const onUpdated = (updatedTabId: number, changeInfo: { status?: string }) => {
      if (updatedTabId !== tabId || changeInfo.status !== 'complete') return;
      window.clearTimeout(timeout);
      api.tabs.onUpdated.removeListener(onUpdated);
      resolve();
    };
    api.tabs.onUpdated.addListener(onUpdated);
    void api.tabs.get(tabId).then((current) => {
      if (current.status !== 'complete') return;
      window.clearTimeout(timeout);
      api.tabs.onUpdated.removeListener(onUpdated);
      resolve();
    }).catch((error) => {
      window.clearTimeout(timeout);
      api.tabs.onUpdated.removeListener(onUpdated);
      reject(error);
    });
  });
};

const executeInTab = async <T,>(
  api: ChromeApi,
  tabId: number,
  func: (...args: unknown[]) => T | Promise<T>,
  args: unknown[] = [],
): Promise<T> => {
  const frames = await api.scripting.executeScript<T>({
    target: { tabId },
    func,
    args,
  });
  const result = frames[0]?.result;
  if (result === undefined) throw new Error('A Shopee não retornou o conteúdo da página.');
  return result;
};

const downloadWorkbook = async (coupons: CouponStatus[], products: ProductRow[]) => {
  if (!coupons.length) return;
  const couponRows = [
    ['nome_cupom', 'valor_ou_desconto', 'status', 'duracao', 'compra_minima', 'coletado_em', 'url_cupom', 'produtos_encontrados'],
    ...coupons.map((coupon) => [
      coupon.name,
      coupon.value,
      coupon.status,
      coupon.duration,
      coupon.minimumPurchase,
      coupon.collectedAt,
      coupon.detailUrl,
      String(coupon.productUrls.length),
    ]),
  ];
  const productRows = [
    ['url_produto', 'cupons_aplicaveis'],
    ...products.map((product) => [product.url, product.couponNames.join(', ')]),
  ];
  const blob = await buildCouponWorkbook([
    { name: 'Cupons', rows: couponRows },
    { name: 'Produtos', rows: productRows },
  ]);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `garimpo-cupons-shopee-${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const downloadEnrichedWorkbook = async (
  products: Product[],
  errors: Array<{ url: string; message: string; code?: string }>,
) => {
  if (!products.length) throw new Error('Ainda não há produtos enriquecidos para exportar.');
  const sheets = [{ name: 'Produtos enriquecidos', rows: enrichedShopeeProductRows(products) }];
  if (errors.length) {
    sheets.push({
      name: 'Falhas',
      rows: [
        ['url_produto', 'erro', 'codigo'],
        ...errors.map((error) => [error.url, error.message, error.code || '']),
      ],
    });
  }
  const blob = await buildCouponWorkbook(sheets);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `garimpo-shopee-enriquecido-${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const readCouponListing = async (api: ChromeApi, tabId: number): Promise<ListingResult> => {
  return executeInTab(api, tabId, async () => {
    const pause = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
    let unchangedHeight = 0;
    let previousHeight = 0;
    for (let step = 0; step < 20 && unchangedHeight < 3; step += 1) {
      window.scrollTo(0, document.body.scrollHeight);
      await pause(450);
      const currentHeight = document.body.scrollHeight;
      unchangedHeight = currentHeight === previousHeight ? unchangedHeight + 1 : 0;
      previousHeight = currentHeight;
    }

    const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();
    const anchors = [...document.querySelectorAll<HTMLAnchorElement>('a[href]')]
      .filter((anchor) => /\/voucher\/details(?:[/?#]|$)/i.test(anchor.href));
    const found = new Map<string, CouponCard>();

    for (const anchor of anchors) {
      let card: HTMLElement = anchor;
      let cardText = '';
      let rawCardText = '';
      for (let depth = 0; depth < 6 && card.parentElement; depth += 1) {
        card = card.parentElement;
        const rawText = card.innerText || '';
        const text = normalize(rawText);
        if (text.length >= 20 && text.length <= 1200) {
          cardText = text;
          rawCardText = rawText;
          if (card.querySelector('button,[role="button"]')) break;
        }
      }
      if (!cardText) {
        rawCardText = anchor.innerText || anchor.getAttribute('aria-label') || '';
        cardText = normalize(rawCardText);
      }
      const lines = rawCardText.split(/[\n\r]+/).map(normalize).filter(Boolean);
      const value = cardText.match(/(?:\d+(?:[.,]\d+)?\s*%\s*(?:de\s*)?(?:desconto|off|cashback)?|R\$\s*\d+(?:[.,]\d{1,2})?)/i)?.[0] || '';
      const statusMatch = cardText.match(/esgotad[oa]|resgatad[oa]|coletad[oa]|dispon[ií]vel|expirad[oa]|coletar|resgatar|receber|obter/i)?.[0] || '';
      const status = /esgotad/i.test(statusMatch) ? 'Esgotado'
        : /resgatad/i.test(statusMatch) ? 'Resgatado'
          : /coletad/i.test(statusMatch) ? 'Coletado'
            : /expirad/i.test(statusMatch) ? 'Expirado'
              : /dispon[ií]vel|coletar|resgatar|receber|obter/i.test(statusMatch) ? 'Disponível para coleta'
                : 'Status não identificado';
      const name = lines.find((line) => (
        !/esgotad[oa]|resgatad[oa]|coletad[oa]|dispon[ií]vel|expirad[oa]|coletar|resgatar|receber|obter/i.test(line) &&
        !/^(condições|condicoes|cupom|limitado|produtos selecionados)$/i.test(line) &&
        !/^(?:\d+(?:[.,]\d+)?\s*%|R\$)/i.test(line)
      )) || 'Cupom sem nome identificado';
      const canCollect = [...card.querySelectorAll<HTMLElement>('button,[role="button"],a')]
        .some((button) => /^(coletar|resgatar|receber|obter|collect|claim)\b/i.test(normalize(button.innerText || button.getAttribute('aria-label') || '')));
      const detailUrl = anchor.href;
      if (!found.has(detailUrl)) found.set(detailUrl, { name, value, status, detailUrl, canCollect });
    }

    return {
      coupons: [...found.values()],
      blocked: /\/verify\/traffic\/error/i.test(location.pathname) || /is_logged_in=false/i.test(location.search),
    };
  });
};

const clickCollectCoupon = async (api: ChromeApi, tabId: number, detailUrl: string) => {
  return executeInTab(api, tabId, async (...args: unknown[]) => {
    const pause = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
    const url = String(args[0] || '');
    let target = [...document.querySelectorAll<HTMLAnchorElement>('a[href]')]
      .find((anchor) => anchor.href === url);
    let card: HTMLElement | null = target || null;
    for (let depth = 0; depth < 6 && card?.parentElement; depth += 1) {
      card = card.parentElement;
      const button = [...card.querySelectorAll<HTMLElement>('button,[role="button"],a')]
        .find((candidate) => /^(coletar|resgatar|receber|obter|collect|claim)\b/i.test(
          (candidate.innerText || candidate.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim(),
        ));
      if (button) {
          const label = (button.innerText || button.getAttribute('aria-label') || '').trim();
          button.click();
          await pause(1200);
          target = [...document.querySelectorAll<HTMLAnchorElement>('a[href]')]
            .find((anchor) => anchor.href === url);
          card = target || null;
          const cardText = card?.parentElement?.innerText || '';
          const state = cardText.match(/esgotad[oa]|resgatad[oa]|coletad[oa]|expirad[oa]/i)?.[0] || '';
          const status = /esgotad/i.test(state) ? 'Esgotado'
            : /resgatad/i.test(state) ? 'Resgatado'
              : /coletad/i.test(state) ? 'Coletado'
                : /expirad/i.test(state) ? 'Expirado'
                  : '';
          return { clicked: true, label, status };
      }
    }
    return { clicked: false, label: '', status: '' };
  }, [detailUrl]);
};

const readCouponDetails = async (api: ChromeApi, tabId: number): Promise<CouponDetails> => {
  return executeInTab(api, tabId, () => {
    const text = (document.body.innerText || '').replace(/\s+/g, ' ').trim();
    const name = [...document.querySelectorAll<HTMLElement>('h1,h2,h3,[class*="voucher"]')]
      .map((element) => (element.innerText || '').replace(/\s+/g, ' ').trim())
      .find((value) => value.length > 2 && value.length < 120) || '';
    const value = text.match(/(?:\d+(?:[.,]\d+)?\s*%\s*(?:de\s*)?(?:desconto|off|cashback)?|R\$\s*\d+(?:[.,]\d{1,2})?)/i)?.[0] || '';
    const statusMatch = text.match(/esgotad[oa]|resgatad[oa]|coletad[oa]|expirad[oa]/i)?.[0] || '';
    const status = /esgotad/i.test(statusMatch) ? 'Esgotado'
      : /resgatad/i.test(statusMatch) ? 'Resgatado'
        : /coletad/i.test(statusMatch) ? 'Coletado'
          : /expirad/i.test(statusMatch) ? 'Expirado'
            : '';
    const validity = text.match(/per[ií]odo de validade\s*(.+?)(?=\s+(?:recompensa|produtos v[aá]lidos|pagamento|log[ií]stica|dispositivo|mais detalhes)|$)/i)?.[1]?.trim()
      || text.match(/v[aá]lido at[eé]:?\s*([^.!?]+?)(?=\s+(?:limitado|per[ií]odo|recompensa)|$)/i)?.[1]?.trim()
      || '';
    const minimumValue = text.match(/(?:nas\s+compras?\s+acima\s+de|compras?\s+acima\s+de|compra\s+m[ií]nima(?:\s+de)?|pedido\s+m[ií]nimo(?:\s+de)?|valor\s+m[ií]nimo(?:\s+de)?)[^R$]{0,40}R\$\s*(\d+(?:[.,]\d{1,2})?)/i)?.[1] || '';
    const searchUrl = [...document.querySelectorAll<HTMLAnchorElement>('a[href]')]
      .map((anchor) => anchor.href)
      .find((href) => {
        try {
          const parsed = new URL(href);
          return parsed.hostname.endsWith('shopee.com.br') && parsed.pathname === '/search' && parsed.searchParams.has('evcode');
        } catch {
          return false;
        }
      }) || '';

    const detail = new URL(location.href);
    const suggested = new URL('/search', detail.origin);
    detail.searchParams.forEach((value, key) => {
      if (key !== 'from_source' && key !== 'preSource') suggested.searchParams.set(key, value);
    });
    suggested.searchParams.set('preSource', 'voucher-pages/tnc');
    if (!suggested.searchParams.has('source')) suggested.searchParams.set('source', '0');

    return {
      name,
      value,
      status,
      duration: validity || 'Não identificado',
      minimumPurchase: minimumValue ? `R$ ${minimumValue}` : 'Não identificado',
      searchUrl,
      suggestedSearchUrl: suggested.href,
      blocked: /\/verify\/traffic\/error/i.test(location.pathname) || /is_logged_in=false/i.test(location.search),
    };
  });
};

const readSearchPage = async (api: ChromeApi, tabId: number): Promise<SearchPageResult> => {
  return executeInTab(api, tabId, async () => {
    const pause = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
    const productPattern = /(?:-i\.\d+\.\d+(?:[/?#]|$)|\/product\/\d+\/\d+(?:[/?#]|$)|\/\d{6,}\/\d{6,}(?:[/?#]|$))/i;
    const getProductUrls = () => [...new Set(
      [...document.querySelectorAll<HTMLAnchorElement>('a[href]')]
        .map((anchor) => {
          const href = anchor.getAttribute('href') || anchor.href;
          try {
            const url = new URL(href, location.href);
            return /(^|\.)shopee\.com\.br$/i.test(url.hostname) && productPattern.test(url.pathname)
              ? url.href
              : '';
          } catch {
            return '';
          }
        })
        .filter(Boolean),
    )];
    const getPageNavigation = () => document.querySelector<HTMLElement>(
      'nav[aria-label="Navegação entre páginas"].shopee-page-controller, nav[aria-label="Navegação entre páginas"]',
    );

    await pause(1200);
    let previousProductCount = -1;
    let stableProductCount = 0;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const currentProductCount = getProductUrls().length;
      if (currentProductCount > 0 && currentProductCount === previousProductCount) stableProductCount += 1;
      else stableProductCount = 0;
      if (currentProductCount > 0 && stableProductCount >= 2) break;
      previousProductCount = currentProductCount;
      await pause(500);
    }

    let unchangedHeight = 0;
    let previousHeight = 0;
    for (let step = 0; step < 24 && unchangedHeight < 3; step += 1) {
      window.scrollTo(0, document.body.scrollHeight);
      const scrollable = [...document.querySelectorAll<HTMLElement>('div')]
        .filter((element) => {
          const style = window.getComputedStyle(element);
          return element.scrollHeight > element.clientHeight + 100 && /auto|scroll/.test(style.overflowY);
        })
        .sort((left, right) => right.scrollHeight - left.scrollHeight)[0];
      if (scrollable) scrollable.scrollTop = scrollable.scrollHeight;
      await pause(500);
      const currentHeight = document.body.scrollHeight;
      unchangedHeight = currentHeight === previousHeight ? unchangedHeight + 1 : 0;
      previousHeight = currentHeight;
    }

    const productUrls = getProductUrls();
    const navigation = getPageNavigation();
    const pageButtons = [...(navigation?.querySelectorAll<HTMLButtonElement>('button') || [])];
    const activePage = Number(pageButtons.find((button) =>
      button.className.includes('shopee-button-solid--primary') ||
      button.getAttribute('aria-current') === 'page',
    )?.innerText.trim() || '1');
    const pageCount = Math.max(0, ...pageButtons.map((button) => Number(button.innerText.trim()) || 0));
    const nextButton = navigation?.querySelector<HTMLButtonElement>('button.shopee-icon-button--right');
    const hasNextPage = Boolean(nextButton &&
      !nextButton.disabled &&
      nextButton.getAttribute('aria-disabled') !== 'true' &&
      !/disabled/i.test(nextButton.className) &&
      activePage < pageCount);

    return {
      productUrls,
      scannedLinks: document.querySelectorAll('a[href]').length,
      currentPage: activePage,
      pageCount,
      hasNextPage,
      hasPageNavigation: Boolean(navigation),
      blocked: /\/verify\/traffic\/error/i.test(location.pathname) || /is_logged_in=false/i.test(location.search),
    };
  });
};

const clickNextPage = async (api: ChromeApi, tabId: number, currentPage: number) => {
  return executeInTab(api, tabId, async (...args: unknown[]) => {
    const pageBeforeClick = Number(args[0]);
    const pause = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
    const getNavigation = () => document.querySelector<HTMLElement>(
      'nav[aria-label="Navegação entre páginas"].shopee-page-controller, nav[aria-label="Navegação entre páginas"]',
    );
    const navigation = getNavigation();
    const rightButton = navigation?.querySelector<HTMLButtonElement>('button.shopee-icon-button--right');
    if (!navigation || !rightButton || rightButton.disabled || rightButton.getAttribute('aria-disabled') === 'true') return false;
    const nextNumberButton = [...navigation.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => Number(button.innerText.trim()) === pageBeforeClick + 1);
    (nextNumberButton || rightButton).click();

    for (let attempt = 0; attempt < 20; attempt += 1) {
      await pause(500);
      const updatedNavigation = getNavigation();
      const activePage = Number([...(updatedNavigation?.querySelectorAll<HTMLButtonElement>('button') || [])]
        .find((button) => button.className.includes('shopee-button-solid--primary') || button.getAttribute('aria-current') === 'page')
        ?.innerText.trim() || '1');
      if (activePage !== pageBeforeClick) return true;
    }
    return false;
  }, [currentPage]);
};

export const GarimpoCuponsView: React.FC<GarimpoCuponsViewProps> = ({ projectId, canUseAffiliateApi, onMatchFeed, onEnrich, onImport }) => {
  const [initialEnrichmentSession] = useState(() => readEnrichmentSession(projectId));
  const [pageUrl, setPageUrl] = useState(COUPON_PAGE_URL);
  const [scraperTabId, setScraperTabId] = useState<number | null>(null);
  const [autoCollect, setAutoCollect] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [statusMessage, setStatusMessage] = useState('Abra a página de cupons da Shopee para começar.');
  const [currentCoupon, setCurrentCoupon] = useState('');
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [coupons, setCoupons] = useState<CouponStatus[]>(initialEnrichmentSession?.coupons || []);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [productFileRows, setProductFileRows] = useState<ImportedProductRow[]>(initialEnrichmentSession?.productFileRows || []);
  const [productFileName, setProductFileName] = useState(initialEnrichmentSession?.productFileName || '');
  const [selectedCouponNames, setSelectedCouponNames] = useState<string[]>(initialEnrichmentSession?.selectedCouponNames || []);
  const [enrichedProducts, setEnrichedProducts] = useState<Product[]>(initialEnrichmentSession?.enrichedProducts || []);
  const [enrichmentErrors, setEnrichmentErrors] = useState<Array<{ url: string; message: string; code?: string }>>(initialEnrichmentSession?.enrichmentErrors || []);
  const [importStatus, setImportStatus] = useState(initialEnrichmentSession?.productFileRows.length
    ? `Sessão recuperada: ${initialEnrichmentSession.productFileRows.length} link(s) selecionados e ${initialEnrichmentSession.enrichedProducts.length} já enriquecido(s).`
    : '');
  const [persistenceWarning, setPersistenceWarning] = useState('');
  const [isEnriching, setIsEnriching] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const productFileInputRef = useRef<HTMLInputElement | null>(null);
  const cancelRef = useRef(false);

  React.useEffect(() => {
    if (!projectId) return;
    const session: ShopeeEnrichmentSession = {
      projectId,
      coupons,
      productFileRows,
      productFileName,
      selectedCouponNames,
      enrichedProducts,
      enrichmentErrors,
    };
    try {
      sessionStorage.setItem(getEnrichmentSessionKey(projectId), JSON.stringify(session));
      setPersistenceWarning('');
    } catch (error) {
      console.error('[Vizzion] Não foi possível salvar o progresso do enriquecimento Shopee:', error);
      setPersistenceWarning('Não foi possível salvar a seleção e o progresso desta sessão no navegador.');
    }
  }, [projectId, coupons, productFileRows, productFileName, selectedCouponNames, enrichedProducts, enrichmentErrors]);

  const handleProductFiles = async (files?: FileList | File[]) => {
    if (!files?.length) return;
    const selectedFiles = [...files];
    const parsedRows: ImportedProductRow[] = [];
    const fileCoupons: CouponStatus[] = [];
    const parsedFileNames: string[] = [];
    const fileErrors: string[] = [];
    for (const file of selectedFiles) {
      try {
        const isXlsx = /\.xlsx$/i.test(file.name);
        if (!isXlsx && !/\.csv$/i.test(file.name)) throw new Error('Selecione CSVs externos ou o XLSX interno da coleta de cupons.');
        const rows = await readCatalogRows(file, isXlsx ? 'Produtos' : undefined);
        const fileProducts = parseShopeeProductRows(rows).map((product) => ({
          ...product,
          requiresCouponAssociation: requiresShopeeCouponAssociation(isXlsx ? 'xlsx' : 'csv', product),
        }));
        parsedRows.push(...fileProducts);
        parsedFileNames.push(file.name);
        if (isXlsx) {
          let couponRows: string[][];
          try {
            couponRows = await readCatalogRows(file, 'Cupons');
          } catch (error) {
            fileErrors.push(`${file.name}: produtos lidos, mas não foi possível ler a aba de cupons (${error instanceof Error ? error.message : 'erro desconhecido'}).`);
            continue;
          }
          if (couponRows.length > 1) {
            const headers = couponRows[0].map((header) => header.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '_'));
            const column = (...aliases: string[]) => headers.findIndex((header) => aliases.includes(header));
            const nameColumn = column('nome_cupom', 'cupom', 'coupon_name', 'name');
            const valueColumn = column('valor_ou_desconto', 'valor', 'desconto', 'value');
            const statusColumn = column('status');
            const durationColumn = column('duracao', 'validade', 'duration');
            const minimumColumn = column('compra_minima', 'valor_minimo', 'minimum_purchase');
            const collectedColumn = column('coletado_em', 'collected_at');
            const urlColumn = column('url_cupom', 'link_cupom', 'detail_url');
            if (nameColumn >= 0) {
              couponRows.slice(1).forEach((row) => {
                const name = String(row[nameColumn] || '').trim();
                if (!name) return;
                const collectedAt = collectedColumn >= 0 ? String(row[collectedColumn] || '').trim() : '';
                const detailUrl = urlColumn >= 0 ? String(row[urlColumn] || '').trim() : '';
                fileCoupons.push({
                  name,
                  value: valueColumn >= 0 ? String(row[valueColumn] || '').trim() : '',
                  status: statusColumn >= 0 ? String(row[statusColumn] || '').trim() : 'Importado da planilha',
                  detailUrl,
                  searchUrl: detailUrl,
                  duration: durationColumn >= 0 ? String(row[durationColumn] || '').trim() : '',
                  minimumPurchase: minimumColumn >= 0 ? String(row[minimumColumn] || '').trim() : '',
                  collectedAt,
                  collectedAtIso: collectedAt && !Number.isNaN(Date.parse(collectedAt)) ? new Date(collectedAt).toISOString() : undefined,
                  productUrls: [],
                });
              });
            }
          }
        }
      } catch (error) {
        fileErrors.push(`${file.name}: ${error instanceof Error ? error.message : 'Não foi possível ler o arquivo.'}`);
      }
    }
    if (!parsedFileNames.length) {
      setImportStatus(`Nenhum arquivo novo foi carregado; a seleção anterior foi preservada. ${fileErrors.join(' ')}`);
      return;
    }
    if (fileCoupons.length) {
      setCoupons((current) => [...new Map([...current, ...fileCoupons].map((coupon) => [coupon.detailUrl || couponDisplayName(coupon.name, coupon.value, coupon.minimumPurchase), coupon])).values()]);
    }
    const parsed = mergeShopeeProducts(parsedRows);
    setProductFileRows(parsed);
    setProductFileName(parsedFileNames.join(', '));
    setEnrichedProducts([]);
    setEnrichmentErrors([]);
    setImportStatus(`${parsed.length} link(s) únicos prontos para enriquecimento em ${parsedFileNames.length} arquivo(s).${fileErrors.length ? ` Arquivo(s) ignorado(s): ${fileErrors.join(' ')}` : ''}`);
  };
  const handleEnrichProducts = async () => {
    if (!canUseAffiliateApi) {
      setImportStatus('Somente o MASTERADMIN pode usar a Open API e importar produtos do Garimpo.');
      return;
    }
    if (!projectId) {
      setImportStatus('Selecione um projeto autorizado antes de continuar.');
      return;
    }
    const preparedRows = productFileRows.map((row) => ({
      url: row.url,
      offerLink: row.offerLink,
      couponNames: row.couponNames.length
        ? row.couponNames
        : row.requiresCouponAssociation
          ? selectedCouponNames
          : [],
    }));
    if (preparedRows.some((row, index) =>
      productFileRows[index].requiresCouponAssociation && !row.couponNames.length)) {
      setImportStatus('No XLSX de cupons, associe cada produto sem cupom ou Offer Link a um cupom. Os CSVs não exigem associação.');
      return;
    }

    const existingProducts = enrichedProducts.filter((product) => product.projectId === projectId);
    const completedIdentities = new Set(existingProducts.flatMap((product) => {
      try {
        return product.productUrl ? [getProductIdentity(product.productUrl)] : [];
      } catch {
        return [];
      }
    }));
    const pendingRows = preparedRows.filter((row) => {
      try {
        return !completedIdentities.has(getProductIdentity(row.url));
      } catch {
        return true;
      }
    });
    if (!pendingRows.length) {
      setEnrichedProducts(existingProducts);
      setImportStatus('Todos os links deste arquivo já foram enriquecidos.');
      return;
    }

    setIsEnriching(true);
    setEnrichedProducts(existingProducts);
    setEnrichmentErrors([]);
    setImportStatus(`Continuando com ${pendingRows.length} link(s) ainda não enriquecido(s)...`);
    const successfulProducts: Product[] = [...existingProducts];
    const failedRows: ShopeeEnrichmentResult['errors'] = [];
    let stoppedByShopee = false;
    try {
      const feedBatches = chunkShopeeProducts(pendingRows, 2000);
      for (const [feedBatchIndex, feedBatch] of feedBatches.entries()) {
        setImportStatus(`Consultando o feed Shopee e criando links afiliados curtos (${feedBatchIndex * 2000 + 1}-${Math.min((feedBatchIndex + 1) * 2000, pendingRows.length)} de ${pendingRows.length} links restantes)...`);
        const feedResult = await onMatchFeed(projectId, feedBatch);
        successfulProducts.push(...feedResult.products);
        failedRows.push(...feedResult.errors);
        setEnrichedProducts([...successfulProducts]);
        setEnrichmentErrors([...failedRows]);

        const fallbackBatches = chunkShopeeProducts(feedResult.unmatched, 10);
        for (const [fallbackIndex, productBatch] of fallbackBatches.entries()) {
          const batch = await onEnrich(projectId, productBatch);
          successfulProducts.push(...batch.products);
          failedRows.push(...batch.errors);
          setEnrichedProducts([...successfulProducts]);
          setEnrichmentErrors([...failedRows]);
          setImportStatus(`Enriquecidos ${successfulProducts.length}/${preparedRows.length} produto(s); consulta direta ${fallbackIndex + 1}/${fallbackBatches.length} e criação de links curtos para itens fora do feed.`);
          if (batch.errors.some((item) => {
            const code = Number(item.code);
            return ['10000', '10010', '10020', '10030', '429'].includes(String(item.code || '')) ||
              (Number.isInteger(code) && code >= 400 && code < 600);
          })) {
            failedRows.push({
              url: '',
              message: 'Os demais links não foram enviados porque a Shopee informou erro sistêmico, de formato, autenticação ou limite de requisições.',
            });
            setEnrichmentErrors([...failedRows]);
            stoppedByShopee = true;
            break;
          }
        }
        if (stoppedByShopee) break;
      }
      setImportStatus(`${successfulProducts.length} produto(s) enriquecidos${failedRows.length ? `; ${failedRows.length} item(ns) precisam de conferência. Clique em "Continuar enriquecimento" para retomar os links pendentes` : ''}.`);
    } catch (error) {
      setImportStatus(error instanceof Error ? error.message : 'Não foi possível enriquecer os produtos.');
    } finally {
      setIsEnriching(false);
    }
  };

  const handleImportShopeeProducts = async () => {
    if (!canUseAffiliateApi) {
      setImportStatus('Somente o MASTERADMIN pode importar o Garimpo.');
      return;
    }
    if (!projectId || !enrichedProducts.length) return;
    const systemicCodes = new Set(['10000', '10010', '10020', '10030', '429', 'short_link_interrupted', 'short_link_request_failed']);
    const hasSystemicFailure = enrichmentErrors.some((item) => {
      const code = String(item.code || '').trim().toLowerCase();
      const numericCode = Number(code);
      const message = String(item.message || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      return !String(item.url || '').trim() || systemicCodes.has(code) ||
        (Number.isInteger(numericCode) && numericCode >= 400) ||
        message.includes('erro sistemico') || message.includes('processamento interrompido pela shopee');
    });
    if (hasSystemicFailure) {
      setImportStatus('Importacao pausada: a Shopee sinalizou uma falha geral. Os ' + enrichedProducts.length + ' produtos enriquecidos continuam preservados; tente continuar o enriquecimento antes de importar.');
      return;
    }
    const couponNames = [...new Set(enrichedProducts.flatMap((product) => product.couponNames || []))];
    const couponInputs: ShopeeCouponImport[] = couponNames.map((name) => {
      const knownCoupon = coupons.find((coupon) => normalizeCouponName(coupon.name) === normalizeCouponName(name) ||
        normalizeCouponName(couponDisplayName(coupon.name, coupon.value, coupon.minimumPurchase)) === normalizeCouponName(name));
      return {
        name,
        value: knownCoupon?.value || '',
        status: knownCoupon?.status || 'Importado da planilha',
        detailUrl: knownCoupon?.detailUrl || '',
        duration: knownCoupon?.duration || '',
        minimumPurchase: knownCoupon?.minimumPurchase || '',
        collectedAtIso: knownCoupon?.collectedAtIso || new Date().toISOString(),
      };
    });

    const skippedMessage = enrichmentErrors.length ? '\n\n' + enrichmentErrors.length + ' link(s) com falha individual serao ignorados; somente os produtos enriquecidos com sucesso entram no catalogo.' : '';
    if (!window.confirm('Importar ' + enrichedProducts.length + ' produto(s) para o catalogo e associar os cupons desta coleta (' + couponInputs.length + ')?\n\nProdutos existentes serao deduplicados; os vinculos atuais permanecem ate voce desvincula-los no catalogo.' + skippedMessage)) return;
    setIsImporting(true);
    setImportStatus(`Preparando atualização: ${enrichedProducts.length} produto(s) e ${couponInputs.length} cupom(ns)...`);
    try {
      const savedProducts = await onImport(projectId, couponInputs, enrichedProducts);
      setEnrichedProducts(savedProducts);
      setImportStatus(savedProducts.length + ' produto(s) importados ou atualizados no catalogo' + (enrichmentErrors.length ? '; ' + enrichmentErrors.length + ' link(s) com falha individual foram ignorados.' : '.'));
    } catch (error) {
      setImportStatus(error instanceof Error ? error.message : 'Não foi possível atualizar os produtos e cupons.');
    } finally {
      setIsImporting(false);
    }
  };
  const openCouponPage = async () => {
    const api = chromeApi();
    if (!api?.tabs || !api?.scripting) {
      setStatusMessage('A extensão precisa das permissões de abas e scripting para ler a Shopee.');
      return;
    }
    try {
      const target = new URL(pageUrl);
      if (target.origin !== 'https://shopee.com.br' || target.pathname.replace(/\/$/, '') !== '/m/cupom-de-desconto') {
        throw new Error('Use a página oficial de cupons da Shopee informada no campo.');
      }
      const tab = await api.tabs.create({ url: pageUrl, active: true });
      if (tab.id == null) throw new Error('O Chrome não retornou o identificador da aba da Shopee.');
      setScraperTabId(tab.id);
      setStatusMessage('Aguardando a página da Shopee. Resolva eventuais avisos de idioma, cookies ou login e depois inicie a coleta.');
      await waitForTab(api, tab.id);
      setStatusMessage('Página pronta. A coleta será feita nesta aba da Shopee.');
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'Não foi possível abrir a Shopee.');
    }
  };

  const startCollection = async () => {
    const api = chromeApi();
    if (!api?.tabs || !api?.scripting) {
      setStatusMessage('A API de abas e scripting do Chrome não está disponível.');
      return;
    }
    if (scraperTabId == null) {
      setStatusMessage('Abra primeiro a página de cupons da Shopee.');
      return;
    }
    if (autoCollect && !window.confirm('A coleta pode clicar em botões de coleta/resgate de cupons disponíveis na sua conta Shopee. Deseja permitir esses cliques nesta execução?')) return;

    setIsRunning(true);
    cancelRef.current = false;
    setProducts([]);
    setCoupons([]);
    setWarnings([]);
    setSelectedCouponNames([]);
    const couponSummaries: CouponStatus[] = [];
    const productRegistry = new Map<string, ProductRow>();
    const currentProducts = () => [...productRegistry.values()].map((product) => ({
      ...product,
      couponNames: [...product.couponNames],
    }));
    const warn = (message: string) => setWarnings((current) => [...current, message]);

    try {
      const tab = await api.tabs.get(scraperTabId);
      if (!String(tab.url || '').startsWith('https://shopee.com.br/')) {
        throw new Error('A aba de coleta não está na Shopee. Abra novamente a página de cupons.');
      }
      if (!/\/m\/cupom-de-desconto/.test(String(tab.url || ''))) {
        await api.tabs.update(scraperTabId, { url: pageUrl, active: true });
        await waitForTab(api, scraperTabId);
      }

      const listing = await readCouponListing(api, scraperTabId);
      if (listing.blocked) {
        throw new Error('A Shopee bloqueou a página por verificação de tráfego ou sessão deslogada. Resolva o login/verificação manualmente na aba aberta e tente novamente; o raspador não contorna essa proteção.');
      }
      if (!listing.coupons.length) {
        throw new Error('Não encontrei links de detalhes de cupons visíveis. Confira login/consentimentos e tente novamente; a página pode ter mudado.');
      }

      setStatusMessage(`${listing.coupons.length} cupom(ns) encontrados. Percorrendo detalhes e produtos...`);

      for (let index = 0; index < listing.coupons.length; index += 1) {
        if (cancelRef.current) break;
        const listedCoupon = listing.coupons[index];
        setCurrentCoupon(listedCoupon.name);
        setStatusMessage(`Cupom ${index + 1}/${listing.coupons.length}: ${listedCoupon.name}`);
        const collectedAt = formatCollectionTime();
        const collectedAtIso = new Date().toISOString();
        let couponStatus = listedCoupon.status;
        let warning = '';

        if (autoCollect && listedCoupon.canCollect && !/esgotad[oa]|resgatad[oa]|coletad[oa]/i.test(couponStatus)) {
          const clicked = await clickCollectCoupon(api, scraperTabId, listedCoupon.detailUrl);
          if (clicked.clicked) {
            couponStatus = clicked.status || `Clique em “${clicked.label}” realizado; status não confirmado`;
            if (!clicked.status) warning = 'O botão foi clicado, mas a Shopee não confirmou o novo status do cupom.';
          } else {
            warning = 'A página indicou uma ação de coleta, mas o botão não pôde ser localizado novamente.';
          }
        } else if (autoCollect && /disponível para coleta/i.test(couponStatus)) {
          warning = 'Cupom disponível, mas não encontrei um botão de coleta reconhecido. Verifique manualmente na Shopee.';
        }

        await api.tabs.update(scraperTabId, { url: listedCoupon.detailUrl, active: true });
        await waitForTab(api, scraperTabId);
        const details = await readCouponDetails(api, scraperTabId);
        if (details.blocked) {
          throw new Error('A Shopee bloqueou a página por verificação de tráfego ou sessão deslogada. Resolva o login/verificação manualmente na aba aberta e tente novamente.');
        }
        const sourceCouponName = listedCoupon.name !== 'Cupom sem nome identificado'
          ? listedCoupon.name
          : details.name || listedCoupon.name;
        const value = listedCoupon.value || details.value;
        const couponName = couponDisplayName(sourceCouponName, value, details.minimumPurchase);
        if (details.status) couponStatus = details.status;
        const searchUrl = details.searchUrl || details.suggestedSearchUrl;
        const summary: CouponStatus = {
          name: couponName,
          value,
          status: couponStatus,
          detailUrl: listedCoupon.detailUrl,
          searchUrl,
          duration: details.duration,
          minimumPurchase: details.minimumPurchase,
          collectedAt,
          collectedAtIso,
          productUrls: [],
        };

        if (/(esgotad|expirad|encerrad|vencid)/i.test(couponStatus)) {
          warning = 'Cupom esgotado; produtos ignorados.';
          summary.warning = warning;
          couponSummaries.push(summary);
          warn(`${couponName}: ${warning}`);
          setCoupons([...couponSummaries]);
          continue;
        }

        if (!searchUrl || !/^https:\/\/shopee\.com\.br\/search\?/.test(searchUrl)) {
          warning = 'Link de busca dos produtos não encontrado nem montado com segurança.';
          summary.warning = warning;
          couponSummaries.push(summary);
          warn(`${couponName}: ${warning}`);
          setCoupons([...couponSummaries]);
          continue;
        }

        await api.tabs.update(scraperTabId, { url: searchUrl, active: true });
        await waitForTab(api, scraperTabId);
        const seenPages = new Set<string>();
        const couponProductIds = new Set<string>();
        let pageNumber = 0;
        let reachedEnd = false;

        while (pageNumber < 100 && !cancelRef.current) {
          const page = await readSearchPage(api, scraperTabId);
          if (page.blocked) {
            throw new Error('A Shopee bloqueou a busca por verificação de tráfego ou sessão deslogada. Resolva isso manualmente na aba aberta; o raspador não contorna essa proteção.');
          }
          const pageKey = `${page.currentPage}|${page.productUrls.slice(0, 3).join('|')}`;
          if (!page.productUrls.length) {
            warning = `Nenhum link de produto reconhecido (${page.scannedLinks} links examinados; paginação ${page.hasPageNavigation ? 'presente' : 'não encontrada'}).`;
            break;
          }
          if (seenPages.has(pageKey)) {
            warning = `A página ${page.currentPage} repetiu os mesmos produtos; a raspagem foi interrompida para evitar duplicação.`;
            break;
          }
          seenPages.add(pageKey);
          pageNumber += 1;
          setStatusMessage(`${couponName}: página ${page.currentPage}${page.pageCount ? ` de ${page.pageCount}` : ''} — ${page.productUrls.length} links encontrados.`);
          let addedOnPage = 0;
          for (const productUrl of page.productUrls) {
            const productId = getProductIdentity(productUrl);
            if (!couponProductIds.has(productId)) {
              couponProductIds.add(productId);
              summary.productUrls.push(productUrl);
              addedOnPage += 1;
            }
            const existing = productRegistry.get(productId);
            if (existing) {
              if (!existing.couponNames.includes(couponName)) existing.couponNames.push(couponName);
            } else {
              productRegistry.set(productId, { url: productUrl, couponNames: [couponName] });
            }
          }
          setCoupons([...couponSummaries, summary]);
          setProducts(currentProducts());

          if (page.hasNextPage) {
            const advanced = await clickNextPage(api, scraperTabId, page.currentPage);
            if (advanced) continue;
            warning = 'A Shopee mostrou a paginação, mas não foi possível confirmar a mudança do número da página.';
            break;
          }
          if (page.productUrls.length >= 50 && addedOnPage > 0) {
            warning = 'A página contém 50 ou mais produtos, mas não foi possível identificar a próxima página. Confira se a paginação terminou.';
          } else {
            reachedEnd = true;
          }
          break;
        }

        if (pageNumber >= 100) warning = 'Limite de segurança de 100 páginas atingido.';
        if (!summary.productUrls.length) {
          warning = warning || 'Nenhum link de produto foi identificado nesta busca.';
        }
        if (!reachedEnd && !warning && !cancelRef.current) warning = 'Não foi possível confirmar o fim da paginação.';
        summary.warning = warning;
        if (warning) warn(`${couponName}: ${warning}`);
        couponSummaries.push(summary);
        setCoupons([...couponSummaries]);
        setProducts(currentProducts());
      }

      const result = cancelRef.current
        ? `Coleta cancelada. ${productRegistry.size} produto(s) únicos preservados para exportação.`
        : `Coleta concluída: ${couponSummaries.length} cupom(ns), ${productRegistry.size} produto(s) únicos.`;
      setStatusMessage(result);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'A coleta falhou.');
    } finally {
      setCurrentCoupon('');
      setIsRunning(false);
    }
  };

  const cancelCollection = () => {
    cancelRef.current = true;
    setStatusMessage('Cancelando após a etapa atual...');
  };

  const productCount = products.length;

  const handleWorkbookDownload = async () => {
    try {
      await downloadWorkbook(coupons, products);
      setStatusMessage('Planilha Excel com as abas Cupons e Produtos exportada.');
    } catch (error) {
      setStatusMessage(error instanceof Error ? `Falha ao criar a planilha: ${error.message}` : 'Falha ao criar a planilha Excel.');
    }
  };

  const handleEnrichedWorkbookDownload = async () => {
    try {
      await downloadEnrichedWorkbook(enrichedProducts, enrichmentErrors);
      setImportStatus(`Arquivo XLSX baixado com ${enrichedProducts.length} produto(s) enriquecido(s)${enrichmentErrors.length ? ` e ${enrichmentErrors.length} falha(s)` : ''}.`);
    } catch (error) {
      setImportStatus(error instanceof Error ? `Falha ao criar o XLSX enriquecido: ${error.message}` : 'Falha ao criar o XLSX enriquecido.');
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-[#1f2b3a] bg-[#121922] p-5 space-y-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#13e1d3]/10 text-[#13e1d3]">
            <Tag className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">Garimpo e Cupons</h1>
            <p className="text-xs text-slate-400">Coleta informações dos cupons e produtos elegíveis em uma planilha Excel com duas abas.</p>
          </div>
        </div>

        <label className="block space-y-1.5">
          <span className="text-xs font-semibold text-slate-300">Página de cupons</span>
          <input
            value={pageUrl}
            onChange={(event) => setPageUrl(event.target.value)}
            disabled={isRunning}
            className="w-full rounded-xl border border-[#25364b] bg-[#0b1016] px-3 py-2.5 text-xs text-white focus:border-[#13e1d3] focus:outline-none disabled:opacity-60"
          />
        </label>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void openCouponPage()}
            disabled={isRunning}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-800 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-50"
          >
            <ExternalLink className="h-4 w-4" />
            Abrir Shopee
          </button>
          <button
            type="button"
            onClick={() => void startCollection()}
            disabled={isRunning || scraperTabId == null}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#1768ff] to-[#13e1d3] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50"
          >
            {isRunning ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Tag className="h-4 w-4" />}
            Iniciar raspagem
          </button>
          {isRunning && (
            <button type="button" onClick={cancelCollection} className="rounded-xl border border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-300">
              Cancelar
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleWorkbookDownload()}
            disabled={!coupons.length || isRunning}
            className="inline-flex items-center gap-2 rounded-xl border border-[#13e1d3]/40 px-4 py-2.5 text-xs font-semibold text-[#13e1d3] disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            Exportar Excel ({productCount} produtos únicos)
          </button>
        </div>

        <label className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-100">
          <input
            type="checkbox"
            checked={autoCollect}
            onChange={(event) => setAutoCollect(event.target.checked)}
            disabled={isRunning}
            className="mt-0.5 accent-amber-400"
          />
          <span>
            Permitir clique em “Coletar/Resgatar” para cupons disponíveis. Isso altera o estado da sua conta Shopee; haverá uma confirmação antes de iniciar.
          </span>
        </label>

        <div className="rounded-xl border border-[#25364b] bg-[#0e141c] px-4 py-3 text-xs text-slate-300" role="status">
          {statusMessage}
          {currentCoupon && <div className="mt-1 truncate text-[#13e1d3]">{currentCoupon}</div>}
        </div>

        <div className="flex items-start gap-2 text-[11px] text-slate-500">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
          <p>Deixe a aba da Shopee aberta. A coleta depende dos elementos visíveis, do login e da estrutura atual do site. CAPTCHA, bloqueios ou paginação não identificada serão sinalizados; não são contornados.</p>
        </div>
      </section>

      <section className="rounded-2xl border border-[#1f2b3a] bg-[#121922] p-5 space-y-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#1768ff]/10 text-[#5b9bff]">
            <FileSpreadsheet className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-white">Enriquecer e importar produtos Shopee</h2>
            <p className="text-[11px] text-slate-400">Aceita o XLSX interno de cupons e vários CSVs externos. O Offer Link do CSV é preservado sem conversão.</p>
          </div>
        </div>

        <input
          ref={productFileInputRef}
          multiple
          type="file"
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="hidden"
          onChange={(event) => {
            void handleProductFiles(event.target.files || undefined);
            event.target.value = '';
          }}
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => productFileInputRef.current?.click()}
            disabled={isEnriching || isImporting}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-50"
          >
            <Upload className="h-4 w-4" />
            Selecionar XLSX/CSVs
          </button>
          {productFileName && <span className="max-w-[280px] truncate text-xs text-slate-400">{productFileName} · {productFileRows.length} link(s)</span>}
          <button
            type="button"
            onClick={() => void handleEnrichProducts()}
            disabled={!canUseAffiliateApi || !productFileRows.length || isEnriching || isImporting}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#1768ff] to-[#13e1d3] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50"
          >
            {isEnriching ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Tag className="h-4 w-4" />}
            {enrichedProducts.length > 0 && enrichedProducts.length < productFileRows.length
              ? 'Continuar enriquecimento'
              : 'Enriquecer pela Shopee'}
          </button>
          <button
            type="button"
            onClick={() => void handleEnrichedWorkbookDownload()}
            disabled={!enrichedProducts.length || isImporting}
            className="inline-flex items-center gap-2 rounded-xl border border-sky-500/40 px-4 py-2.5 text-xs font-semibold text-sky-300 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            Baixar XLSX enriquecido {enrichedProducts.length ? `(${enrichedProducts.length})` : ''}
          </button>
          <button
            type="button"
            onClick={() => void handleImportShopeeProducts()}
            disabled={!canUseAffiliateApi || !enrichedProducts.length || isEnriching || isImporting}
            className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/40 px-4 py-2.5 text-xs font-semibold text-emerald-300 disabled:opacity-50"
          >
            {isImporting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            Importar {enrichedProducts.length ? `(${enrichedProducts.length})` : ''} ao catálogo
          </button>
        </div>

        {coupons.length > 0 && (
          <fieldset className="space-y-2 rounded-xl border border-[#25364b] bg-[#0e141c] p-3">
            <legend className="px-1 text-[11px] font-semibold text-slate-300">Vincular linhas sem cupom na planilha aos cupons coletados</legend>
            <div className="flex flex-wrap gap-2">
              {coupons.map((coupon, index) => (
                <label key={`${coupon.detailUrl}-${index}`} className="flex items-center gap-2 rounded-lg border border-[#25364b] px-3 py-2 text-[11px] text-slate-300">
                  <input
                    type="checkbox"
                    checked={selectedCouponNames.includes(coupon.name)}
                    onChange={() => setSelectedCouponNames((current) => current.includes(coupon.name)
                      ? current.filter((name) => name !== coupon.name)
                      : [...current, coupon.name])}
                    disabled={isEnriching || isImporting}
                    className="accent-[#13e1d3]"
                  />
                  <span>{coupon.name}</span>
                </label>
              ))}
            </div>
            <p className="text-[10px] text-slate-500">Cupons informados em cada linha do arquivo têm prioridade sobre esta seleção.</p>
          </fieldset>
        )}

        <div className="rounded-xl border border-[#25364b] bg-[#0e141c] px-4 py-3 text-xs text-slate-300" role="status">
          {importStatus || (canUseAffiliateApi
            ? `Projeto selecionado: ${projectId || 'nenhum'}. Configure as credenciais Shopee nos secrets da Edge Function para usar a Open API.`
            : 'Somente o MASTERADMIN pode usar a Open API e importar produtos do Garimpo.')}
        </div>
        {persistenceWarning && (
          <p className="text-xs text-amber-300" role="alert">{persistenceWarning}</p>
        )}
        {enrichedProducts.length > 0 && (
          <div className="overflow-hidden rounded-xl border border-emerald-500/20">
            <div className="border-b border-emerald-500/20 px-3 py-2 text-[11px] font-semibold text-emerald-300">
              Prévia: {enrichedProducts.length} produto(s) enriquecidos
            </div>
            <div className="divide-y divide-[#1f2b3a]">
              {enrichedProducts.slice(0, 10).map((product) => (
                <div key={`${product.projectId}-${product.id}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[11px]">
                  <span className="min-w-[220px] flex-1 truncate text-slate-200">{product.title}</span>
                  <span className="text-slate-300">{product.price.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</span>
                  <span className="max-w-[240px] truncate text-slate-500">{(product.couponNames || []).join(', ')}</span>
                  <a href={product.url} target="_blank" rel="noreferrer" className="text-[#13e1d3] hover:underline">Link afiliado</a>
                </div>
              ))}
            </div>
            {enrichedProducts.length > 10 && <p className="px-3 py-2 text-[10px] text-slate-500">Mostrando os primeiros 10 resultados.</p>}
          </div>
        )}
        {enrichmentErrors.length > 0 && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
            <h3 className="mb-2 text-xs font-bold text-amber-200">Links que não foram enriquecidos</h3>
            <ul className="list-disc space-y-1 pl-5 text-[11px] text-amber-100">
              {enrichmentErrors.map((item, index) => (
                <li key={`${index}-${item.url}`}>
                  {item.url && <span className="mr-1 break-all">{item.url} —</span>}{item.message}
                  {item.code && <span> (código {item.code})</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {warnings.length > 0 && (
        <section className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4">
          <h2 className="mb-2 text-xs font-bold text-amber-200">Itens que precisam de conferência</h2>
          <ul className="list-disc space-y-1 pl-5 text-xs text-amber-100">
            {warnings.map((warning, index) => <li key={`${index}-${warning}`}>{warning}</li>)}
          </ul>
        </section>
      )}

      {coupons.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-[#1f2b3a] bg-[#121922]">
          <div className="border-b border-[#1f2b3a] px-4 py-3">
            <h2 className="text-sm font-bold text-white">Cupons encontrados ({coupons.length})</h2>
            <p className="mt-1 text-[11px] text-slate-400">O Excel terá uma aba de cupons e outra de produtos únicos com todos os cupons aplicáveis.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-left text-xs">
              <thead className="bg-[#0e141c] text-[10px] uppercase text-slate-400">
                <tr>
                  <th className="px-4 py-3">Cupom</th>
                  <th className="px-4 py-3">Valor / %</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Duração</th>
                  <th className="px-4 py-3">Compra mínima</th>
                  <th className="px-4 py-3">Coletado em</th>
                  <th className="px-4 py-3">Produtos</th>
                  <th className="px-4 py-3">Aviso</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1f2b3a]">
                {coupons.map((coupon, index) => (
                  <tr key={`${coupon.detailUrl}-${index}`}>
                    <td className="max-w-[260px] px-4 py-3 text-slate-200">{coupon.name}</td>
                    <td className="px-4 py-3 text-slate-300">{coupon.value || 'Não identificado'}</td>
                    <td className="px-4 py-3 text-slate-300">{coupon.status}</td>
                    <td className="max-w-[220px] px-4 py-3 text-slate-300">{coupon.duration}</td>
                    <td className="px-4 py-3 text-slate-300">{coupon.minimumPurchase}</td>
                    <td className="px-4 py-3 text-slate-300">{coupon.collectedAt}</td>
                    <td className="px-4 py-3 text-[#13e1d3]">{coupon.productUrls.length}</td>
                    <td className="max-w-[260px] px-4 py-3 text-amber-200">{coupon.warning || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
