import JSZip from 'jszip';
import { Product } from './types';

const MAX_FILE_BYTES = 15 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;

const normalizeHeader = (value: unknown) => String(value ?? '')
  .trim()
  .replace(/^\uFEFF/, '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/['"]/g, '')
  .replace(/\s+/g, '_');

export async function readCatalogRows(file: File, sheetName?: string): Promise<string[][]> {
  if (!file.size || file.size > MAX_FILE_BYTES) throw new Error('A planilha precisa ter até 15 MB.');
  const rows = /\.xlsx$/i.test(file.name) ? await readXlsxRows(file, sheetName) : parseDelimitedText(await file.text());
  if (rows.length > 50001) throw new Error('A planilha excede o limite de 50.000 linhas de produtos.');
  return rows;
}

function parseDelimitedText(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const delimiter = [';', ',', '\t'].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"' && quoted && text[index + 1] === '"') {
      cell += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (!quoted && character === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (!quoted && (character === '\n' || character === '\r')) {
      if (character === '\r' && text[index + 1] === '\n') index += 1;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += character;
    }
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

async function readXlsxRows(file: File, sheetName?: string): Promise<string[][]> {
  const zip = await JSZip.loadAsync(file);
  const zipEntries = Object.values(zip.files) as Array<JSZip.JSZipObject & { _data?: { uncompressedSize?: number } }>;
  const uncompressedSize = zipEntries.reduce((total, entry) => total + Number(entry._data?.uncompressedSize || 0), 0);
  if (uncompressedSize > MAX_UNCOMPRESSED_BYTES) throw new Error('A planilha descompactada excede o limite de 100 MB.');

  const readXml = async (path: string) => {
    const entry = zip.file(path);
    if (!entry) throw new Error('A planilha XLSX está incompleta ou inválida.');
    const xml = new DOMParser().parseFromString(await entry.async('text'), 'application/xml');
    if (xml.querySelector('parsererror')) throw new Error('Não foi possível interpretar o XML da planilha XLSX.');
    return xml;
  };
  const workbook = await readXml('xl/workbook.xml');
  const sheets = [...workbook.getElementsByTagName('sheet')];
  const selectedSheet = sheetName
    ? sheets.find((item) => item.getAttribute('name')?.trim().toLowerCase() === sheetName.trim().toLowerCase())
    : sheets[0];
  if (sheetName && !selectedSheet) throw new Error(`A planilha XLSX não contém a aba "${sheetName}".`);
  const relationshipId = selectedSheet?.getAttribute('r:id') || selectedSheet?.getAttribute('id');
  if (!relationshipId) throw new Error('A planilha XLSX não contém uma aba válida.');
  const relationships = await readXml('xl/_rels/workbook.xml.rels');
  const relation = [...relationships.getElementsByTagName('Relationship')].find((item) => item.getAttribute('Id') === relationshipId);
  const target = relation?.getAttribute('Target');
  if (!target) throw new Error('Não foi possível localizar a primeira aba da planilha.');
  const sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.?\//, '')}`;
  const sheet = await readXml(sheetPath);
  const sharedStringsEntry = zip.file('xl/sharedStrings.xml');
  const sharedStrings = sharedStringsEntry
    ? [...(await readXml('xl/sharedStrings.xml')).getElementsByTagName('si')].map((item) =>
      [...item.getElementsByTagName('t')].map((part) => part.textContent || '').join(''))
    : [];
  const rows: string[][] = [];
  const columnIndex = (reference: string) => {
    const letters = /^([A-Z]+)/i.exec(reference)?.[1]?.toUpperCase() || '';
    return [...letters].reduce((value, letter) => value * 26 + letter.charCodeAt(0) - 64, 0) - 1;
  };

  for (const rowElement of [...sheet.getElementsByTagName('row')]) {
    const row: string[] = [];
    for (const cellElement of [...rowElement.getElementsByTagName('c')]) {
      const index = columnIndex(cellElement.getAttribute('r') || '');
      if (index < 0 || index > 1000) continue;
      const type = cellElement.getAttribute('t') || '';
      const value = cellElement.getElementsByTagName('v')[0]?.textContent || '';
      const inlineText = [...cellElement.getElementsByTagName('t')].map((part) => part.textContent || '').join('');
      row[index] = type === 's' ? sharedStrings[Number(value)] || '' : type === 'inlineStr' ? inlineText : value;
    }
    if (row.some((cell) => Boolean(cell?.trim()))) rows.push(row.map((cell) => String(cell || '').trim()));
  }
  return rows;
}

export function parseCatalogRows(rows: string[][], projectId: string, defaultStore: string): Product[] {
  if (rows.length < 2) return [];
  const headers = rows[0].map(normalizeHeader);
  const findColumn = (aliases: string[], fuzzyAliases = aliases) => {
    for (const alias of aliases) {
      const exactIndex = headers.indexOf(alias);
      if (exactIndex !== -1) return exactIndex;
    }
    return headers.findIndex((header) => fuzzyAliases.some((alias) => header.includes(alias)));
  };
  const idIndex = findColumn(
    ['id', 'codigo', 'sku', 'product_id', 'productid', 'item_id', 'itemid'],
    ['codigo', 'sku', 'product_id', 'productid', 'item_id', 'itemid'],
  );
  const shopIdIndex = findColumn(['shop_id', 'shopid']);
  const itemIdIndex = findColumn(['item_id', 'itemid']);
  const titleIndex = findColumn(
    ['titulo', 'title', 'product_name', 'productname', 'product_title', 'producttitle', 'nome_produto', 'nome', 'name', 'produto', 'descricao', 'description'],
    ['product_name', 'productname', 'product_title', 'producttitle', 'nome_produto', 'titulo', 'title', 'descricao', 'description'],
  );
  const explicitPriceIndex = findColumn(
    ['price', 'preco', 'preco_(r$)', 'valor', 'preco_atual', 'current_price', 'currentprice', 'product_price', 'productprice'],
    ['preco_atual', 'current_price', 'currentprice', 'product_price', 'productprice'],
  );
  const priceMinIndex = findColumn(['price_min', 'pricemin', 'min_price', 'minimum_price', 'preco_min']);
  const priceIndex = explicitPriceIndex !== -1 ? explicitPriceIndex : priceMinIndex;
  const oldPriceIndex = findColumn(
    ['preco_antigo', 'preco_anterior', 'old_price', 'oldprice', 'valor_antigo', 'original_price', 'originalprice', 'de'],
    ['preco_antigo', 'preco_anterior', 'old_price', 'oldprice', 'valor_antigo', 'original_price', 'originalprice'],
  );
  const priceMaxIndex = findColumn(['price_max', 'pricemax']);
  const priceDiscountRateIndex = findColumn(['price_discount_rate', 'pricediscountrate']);
  const productUrlIndex = findColumn(
    ['link_oficial', 'url_produto', 'url_do_produto', 'product_url', 'producturl', 'pagina_produto', 'link_do_produto', 'link_produto', 'product_link', 'productlink', 'item_url', 'itemurl', 'origin_link', 'originlink'],
    ['link_oficial', 'url_produto', 'url_do_produto', 'product_url', 'producturl', 'pagina_produto', 'link_do_produto', 'link_produto', 'product_link', 'productlink', 'item_url', 'itemurl', 'origin_link', 'originlink'],
  );
  const catalogAffiliateUrlIndex = findColumn(['catalog_affiliate_url', 'catalogaffiliateurl']);
  const offerLinkIndex = findColumn(['offer_link', 'offerlink']);
  const affiliateIndex = catalogAffiliateUrlIndex !== -1 ? catalogAffiliateUrlIndex : findColumn(
    ['link_afiliado', 'url_afiliado', 'affiliate_link', 'affiliatelink', 'affiliate_url', 'affiliateurl', 'offer_link', 'offerlink', 'afiliado'],
    ['link_afiliado', 'url_afiliado', 'affiliate_link', 'affiliatelink', 'affiliate_url', 'affiliateurl', 'offer_link', 'offerlink', 'afiliado'],
  );
  const urlIndex = findColumn(['link', 'url'], []);
  const imageIndex = findColumn(
    ['imagem', 'image', 'foto', 'img', 'url_da_imagem', 'imagem_url', 'imagem_do_produto', 'image_url', 'imageurl'],
    ['url_da_imagem', 'imagem_url', 'imagem_do_produto', 'image_url', 'imageurl'],
  );
  const categoryIndex = findColumn(
    ['categoria', 'category', 'category_name', 'categoryname', 'product_category', 'productcategory', 'departamento', 'secao'],
    ['category_name', 'categoryname', 'product_category', 'productcategory', 'departamento', 'secao'],
  );
  const storeIndex = findColumn(['loja', 'store', 'marketplace', 'plataforma'], ['marketplace', 'plataforma']);
  const shopNameIndex = findColumn(['shop_name', 'shopname']);
  const commissionRateIndex = findColumn(['commission_rate', 'commissionrate']);
  const appExistRateIndex = findColumn(['app_exist_rate', 'appexistrate']);
  const appNewRateIndex = findColumn(['app_new_rate', 'appnewrate']);
  const webExistRateIndex = findColumn(['web_exist_rate', 'webexistrate']);
  const webNewRateIndex = findColumn(['web_new_rate', 'webnewrate']);
  const sellerCommissionRateIndex = findColumn(['seller_commission_rate', 'sellercommissionrate']);
  const shopeeCommissionRateIndex = findColumn(['shopee_commission_rate', 'shopeecommissionrate']);
  const commissionIndex = findColumn(['commission']);
  const periodStartTimeIndex = findColumn(['period_start_time', 'periodstarttime']);
  const periodEndTimeIndex = findColumn(['period_end_time', 'periodendtime']);
  const shopTypeIndex = findColumn(['shop_type', 'shoptype']);
  const salesIndex = findColumn(
    ['vendas', 'sales', 'sales_count', 'salescount', 'vendidos', 'sold', 'items_sold', 'itemssold'],
    ['sales_count', 'salescount', 'vendidos', 'items_sold', 'itemssold'],
  );
  const ratingIndex = findColumn(
    ['nota', 'rating', 'rating_star', 'ratingstar', 'avaliacao', 'estrelas'],
    ['rating_star', 'ratingstar', 'avaliacao', 'estrelas'],
  );
  const couponIdsIndex = findColumn(['coupon_ids', 'couponids', 'cupons_ids']);
  const couponNamesIndex = findColumn(
    ['coupon_names', 'couponnames', 'coupon_name', 'couponname', 'coupons', 'coupon', 'cupons_aplicaveis', 'nome_cupom', 'cupom_nome', 'cupons'],
  );
  const shopeeCategoryIdsIndex = findColumn(['shopee_category_ids', 'shopeecategoryids', 'product_cat_ids', 'productcatids']);
  const inStockIndex = findColumn(['in_stock', 'instock', 'disponibilidade', 'available', 'is_available', 'isavailable', 'status_estoque']);
  const isShopeeEnriched = [
    'shop_id', 'shopid', 'item_id', 'itemid', 'product_name', 'productname',
    'price_min', 'pricemin', 'product_link', 'productlink', 'offer_link', 'offerlink',
    'product_url', 'producturl', 'image_url', 'imageurl', 'coupon_names', 'couponnames',
    'coupon_ids', 'couponids', 'shopee_category_ids', 'shopeecategoryids',
  ].some((header) => headers.includes(header));
  const isShopeeLinkOnly = titleIndex === -1 && priceIndex === -1 &&
    ['url_produto', 'url_do_produto', 'link_produto', 'link_do_produto'].some((header) => headers.includes(header));
  if (isShopeeLinkOnly) {
    throw new Error('Este arquivo contém apenas links da Shopee. Enriqueça os produtos antes de importá-los ao catálogo.');
  }
  if (isShopeeEnriched && titleIndex === -1) {
    throw new Error('O CSV Shopee enriquecido precisa ter uma coluna de nome do produto, como productName ou titulo.');
  }
  if (isShopeeEnriched && priceIndex === -1) {
    throw new Error('O CSV Shopee enriquecido precisa ter uma coluna de preço atual, como priceMin ou preco.');
  }

  const textAt = (row: string[], index: number) => index < 0 ? '' : String(row[index] || '').trim();
  const parsePrice = (value: string) => {
    let normalized = value.replace(/[^\d,.-]/g, '');
    if (normalized.includes(',') && normalized.includes('.')) normalized = normalized.replace(/\./g, '').replace(',', '.');
    else if (normalized.includes(',')) normalized = normalized.replace(',', '.');
    const price = Number.parseFloat(normalized);
    return normalized && Number.isFinite(price) ? price : null;
  };
  const parseList = (value: string) => {
    const text = value.trim();
    if (!text) return [];
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        return [...new Set(parsed.map((item) => String(item || '').trim()).filter(Boolean))];
      }
    } catch {
      // Delimited Shopee CSV cells are also accepted.
    }
    return [...new Set(text.split(/[;,|]/).map((item) => item.trim()).filter(Boolean))];
  };
  const parseAvailability = (value: string) => {
    const normalized = value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '_');
    if (['false', '0', 'nao', 'esgotado', 'indisponivel', 'out_of_stock', 'unavailable'].includes(normalized)) return false;
    if (['true', '1', 'sim', 'disponivel', 'available', 'in_stock'].includes(normalized)) return true;
    return true;
  };
  const affiliateUrlIndex = affiliateIndex !== -1 ? affiliateIndex : urlIndex;
  const officialUrlIndex = productUrlIndex !== -1
    ? productUrlIndex
    : urlIndex !== -1 && urlIndex !== affiliateIndex
      ? urlIndex
      : affiliateIndex === -1
        ? urlIndex
        : -1;

  return rows.slice(1).flatMap((row, index) => {
    if (!row.some((cell) => cell.trim())) return [];
    const rowNumber = index + 2;
    const title = textAt(row, titleIndex);
    const priceValue = priceIndex === -1 ? null : parsePrice(textAt(row, priceIndex));
    if (isShopeeEnriched && !title) throw new Error(`Linha ${rowNumber}: informe o nome do produto no CSV Shopee.`);
    if (isShopeeEnriched && priceValue === null) throw new Error(`Linha ${rowNumber}: informe um preço válido no CSV Shopee.`);
    const price = priceIndex === -1 ? 99.9 : priceValue ?? 0;
    const oldPriceValue = oldPriceIndex === -1 ? null : parsePrice(textAt(row, oldPriceIndex));
    const salesValue = textAt(row, salesIndex);
    const ratingValue = textAt(row, ratingIndex);
    const parsedSales = Number.parseInt(salesValue, 10);
    const parsedRating = Number.parseFloat(ratingValue.replace(',', '.'));
    const sales = salesIndex === -1 || !salesValue
      ? isShopeeEnriched ? 0 : 150
      : Number.isFinite(parsedSales) ? parsedSales : isShopeeEnriched ? 0 : 150;
    const rating = ratingIndex === -1 || !ratingValue
      ? isShopeeEnriched ? 0 : 4.8
      : Number.isFinite(parsedRating) ? parsedRating : isShopeeEnriched ? 0 : 4.8;
    const productUrl = textAt(row, officialUrlIndex);
    const affiliateUrl = textAt(row, affiliateUrlIndex) || textAt(row, offerLinkIndex) || productUrl;
    const itemId = textAt(row, itemIdIndex);
    const explicitId = textAt(row, idIndex);
    let shopId = textAt(row, shopIdIndex);
    if (!shopId && productUrl) {
      try {
        const path = new URL(productUrl).pathname;
        shopId = /\/product\/(\d+)\/(\d+)/i.exec(path)?.[1] || /\/i\.(\d+)\.(\d+)/i.exec(path)?.[1] || '';
      } catch { /* malformed URLs are retained for explicit review */ }
    }
    const id = shopId && itemId ? `${shopId}:${itemId}` : explicitId || `prod-file-${Date.now()}-${index}`;
    const stockValue = textAt(row, inStockIndex);
    const couponIds = couponIdsIndex === -1 ? undefined : parseList(textAt(row, couponIdsIndex));
    const couponNames = couponNamesIndex === -1 ? undefined : parseList(textAt(row, couponNamesIndex));
    const shopeeCategoryIds = shopeeCategoryIdsIndex === -1 ? undefined : parseList(textAt(row, shopeeCategoryIdsIndex));
    const store = textAt(row, storeIndex) || (isShopeeEnriched ? 'Shopee' : defaultStore);
    const shopeeOffer = isShopeeEnriched ? {
      itemId: itemId || undefined,
      shopId: shopId || undefined,
      productName: title || undefined,
      price: explicitPriceIndex === -1 ? undefined : textAt(row, explicitPriceIndex) || undefined,
      priceMin: textAt(row, priceMinIndex) || undefined,
      priceMax: textAt(row, priceMaxIndex) || undefined,
      priceDiscountRate: textAt(row, priceDiscountRateIndex) || undefined,
      imageUrl: textAt(row, imageIndex) || undefined,
      productCatIds: shopeeCategoryIds,
      productLink: productUrl || undefined,
      offerLink: textAt(row, offerLinkIndex) || undefined,
      shopName: textAt(row, shopNameIndex) || undefined,
      sales: salesValue || undefined,
      ratingStar: ratingValue || undefined,
      commissionRate: textAt(row, commissionRateIndex) || undefined,
      appExistRate: textAt(row, appExistRateIndex) || undefined,
      appNewRate: textAt(row, appNewRateIndex) || undefined,
      webExistRate: textAt(row, webExistRateIndex) || undefined,
      webNewRate: textAt(row, webNewRateIndex) || undefined,
      sellerCommissionRate: textAt(row, sellerCommissionRateIndex) || undefined,
      shopeeCommissionRate: textAt(row, shopeeCommissionRateIndex) || undefined,
      commission: textAt(row, commissionIndex) || undefined,
      periodStartTime: textAt(row, periodStartTimeIndex) || undefined,
      periodEndTime: textAt(row, periodEndTimeIndex) || undefined,
      shopType: shopTypeIndex === -1 ? undefined : parseList(textAt(row, shopTypeIndex)),
    } : undefined;

    return [{
      id,
      title: title || `Produto ${index + 1}`,
      price,
      oldPrice: oldPriceValue !== null && oldPriceValue > price ? oldPriceValue : undefined,
      url: affiliateUrl,
      productUrl,
      image: textAt(row, imageIndex),
      category: textAt(row, categoryIndex) || 'Geral',
      store,
      sales,
      rating,
      inStock: stockValue ? parseAvailability(stockValue) : true,
      projectId,
      ...(couponIds ? { couponIds } : {}),
      ...(couponNames ? { couponNames } : {}),
      ...(shopeeCategoryIds ? { shopeeCategoryIds } : {}),
      ...(shopeeOffer ? { shopeeOffer } : {}),
    }];
  });
}

export function catalogRowsAsText(rows: string[][], maxRows = 250) {
  return rows.slice(0, maxRows)
    .map((row) => row.slice(0, 30).map((cell) => cell.replace(/\s+/g, ' ').trim().slice(0, 300)).join(' | '))
    .join('\n')
    .slice(0, 100000);
}
