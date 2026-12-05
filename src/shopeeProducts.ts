import type { Product } from './types';

export type ShopeeProductLink = {
  url: string;
  couponNames: string[];
  offerLink?: string;
};

export function requiresShopeeCouponAssociation(
  fileType: 'csv' | 'xlsx',
  product: ShopeeProductLink,
): boolean {
  return fileType === 'xlsx' && !product.couponNames.length && !product.offerLink;
}

export function chunkShopeeProducts<T extends { couponNames?: string[] }>(
  products: T[],
  batchSize: number,
  maxCouponNames?: number,
): T[][] {
  if (!Number.isInteger(batchSize) || batchSize < 1) throw new Error('O tamanho do lote precisa ser um inteiro positivo.');
  if (maxCouponNames !== undefined && (!Number.isInteger(maxCouponNames) || maxCouponNames < 1)) {
    throw new Error('O limite de cupons por lote precisa ser um inteiro positivo.');
  }
  const batches: T[][] = [];
  let batch: T[] = [];
  let batchCouponNames = new Set<string>();

  for (const product of products) {
    const productCouponNames = [...new Set((product.couponNames || []).map((name) => name.trim()).filter(Boolean))];
    if (maxCouponNames !== undefined && productCouponNames.length > maxCouponNames) {
      throw new Error(`Um produto tem mais de ${maxCouponNames} cupons associados.`);
    }
    const newCouponNames = productCouponNames.filter((name) => !batchCouponNames.has(name));
    const exceedsCouponLimit = maxCouponNames !== undefined &&
      batchCouponNames.size + newCouponNames.length > maxCouponNames;
    if (batch.length && (batch.length >= batchSize || exceedsCouponLimit)) {
      batches.push(batch);
      batch = [];
      batchCouponNames = new Set<string>();
    }
    batch.push(product);
    productCouponNames.forEach((name) => batchCouponNames.add(name));
  }
  if (batch.length) batches.push(batch);
  return batches;
}

const normalizeHeader = (value: string) => value
  .trim()
  .replace(/^\uFEFF/, '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/['"]/g, '')
  .replace(/\s+/g, '_');

export function parseShopeeProductRows(rows: string[][]): ShopeeProductLink[] {
  if (rows.length < 2) throw new Error('O arquivo precisa ter cabeçalho e pelo menos uma linha de produto.');

  const headers = rows[0].map(normalizeHeader);
  const urlColumn = headers.findIndex((header) =>
    ['url_produto', 'pagina_produto', 'url_do_produto', 'link_produto', 'link_do_produto', 'link_oficial', 'product_url', 'product_link', 'item_url', 'url', 'link'].includes(header));
  if (urlColumn < 0) {
    throw new Error('Não encontrei uma coluna de link. Use um cabeçalho como url_produto, product_url ou link.');
  }

  const couponColumn = headers.findIndex((header) =>
    ['cupons_aplicaveis', 'cupom', 'nome_cupom', 'cupom_nome', 'cupons', 'coupon', 'coupon_name', 'coupon_names', 'coupons'].includes(header));
  const offerLinkColumn = headers.findIndex((header) =>
    ['offer_link', 'offerlink', 'link_afiliado', 'affiliate_link', 'affiliate_url'].includes(header));
  const products = rows.slice(1).flatMap((row) => {
    const url = String(row[urlColumn] || '').trim();
    if (!url) return [];
    const offerLink = offerLinkColumn < 0 ? '' : String(row[offerLinkColumn] || '').trim();
    const couponNames = couponColumn < 0
      ? []
      : [...new Set(String(row[couponColumn] || '')
        .split(/[;,|]/)
        .map((name) => name.trim())
        .filter(Boolean))];
    return [{ url, couponNames, ...(offerLink ? { offerLink } : {}) }];
  });

  if (!products.length) throw new Error('Não encontrei links de produtos no arquivo.');
  return products;
}

const workbookCell = (value: unknown): string => {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value) ?? '';
};

export function enrichedShopeeProductRows(products: Product[]): string[][] {
  return [
    [
      'id', 'shopId', 'itemId', 'productName', 'price', 'priceMin', 'priceMax', 'priceDiscountRate',
      'imageUrl', 'productCatIds', 'productLink', 'offerLink', 'shopName', 'sales', 'ratingStar',
      'commissionRate', 'appExistRate', 'appNewRate', 'webExistRate', 'webNewRate',
      'sellerCommissionRate', 'shopeeCommissionRate', 'commission', 'periodStartTime',
      'periodEndTime', 'shopType', 'couponIds', 'couponNames', 'category', 'store', 'inStock',
      'catalogAffiliateUrl',
    ],
    ...products.map((product) => {
      const offer = product.shopeeOffer || {};
      const offerCell = (value: unknown, fallback: unknown) =>
        workbookCell(value === undefined || value === null || value === '' ? fallback : value);
      const [fallbackShopId = '', fallbackItemId = ''] = product.id.split(':');
      return [
        product.id,
        offerCell(offer.shopId, fallbackShopId),
        offerCell(offer.itemId, fallbackItemId),
        offerCell(offer.productName, product.title),
        offerCell(offer.price, product.price),
        workbookCell(offer.priceMin),
        workbookCell(offer.priceMax),
        workbookCell(offer.priceDiscountRate),
        offerCell(offer.imageUrl, product.image),
        offerCell(offer.productCatIds, product.shopeeCategoryIds ?? []),
        offerCell(offer.productLink, product.productUrl),
        workbookCell(offer.offerLink),
        workbookCell(offer.shopName),
        workbookCell(offer.sales),
        workbookCell(offer.ratingStar),
        workbookCell(offer.commissionRate),
        workbookCell(offer.appExistRate),
        workbookCell(offer.appNewRate),
        workbookCell(offer.webExistRate),
        workbookCell(offer.webNewRate),
        workbookCell(offer.sellerCommissionRate),
        workbookCell(offer.shopeeCommissionRate),
        workbookCell(offer.commission),
        workbookCell(offer.periodStartTime),
        workbookCell(offer.periodEndTime),
        workbookCell(offer.shopType),
        workbookCell(product.couponIds ?? []),
        workbookCell(product.couponNames ?? []),
        workbookCell(product.category),
        workbookCell(product.store),
        workbookCell(product.inStock !== false),
        workbookCell(product.url),
      ];
    }),
  ];
}
