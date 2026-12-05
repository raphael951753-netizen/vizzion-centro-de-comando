import { strict as assert } from 'node:assert';
import { parseCatalogRows } from '../src/catalogFile';
import { enrichedShopeeProductRows } from '../src/shopeeProducts';

const [offerProduct] = parseCatalogRows([
  ['shopId', 'itemId', 'productName', 'priceMin', 'priceMax', 'imageUrl', 'productCatIds', 'productLink', 'offerLink', 'sales', 'ratingStar', 'couponNames'],
  ['123', '456', 'Fone Bluetooth', '129.90', '199.90', 'https://img.example/fone.jpg', '[100,200]', 'https://shopee.example/product/123/456', 'https://affiliate.example/fone', '0', '4.9', 'Cupom A, Cupom B'],
], 'project-1', 'Mercado Livre');

assert.equal(offerProduct.id, '123:456');
assert.equal(offerProduct.title, 'Fone Bluetooth');
assert.equal(offerProduct.price, 129.9);
assert.equal(offerProduct.oldPrice, undefined);
assert.equal(offerProduct.productUrl, 'https://shopee.example/product/123/456');
assert.equal(offerProduct.url, 'https://affiliate.example/fone');
assert.equal(offerProduct.store, 'Shopee');
assert.equal(offerProduct.sales, 0);
assert.equal(offerProduct.rating, 4.9);
assert.deepEqual(offerProduct.shopeeCategoryIds, ['100', '200']);
assert.deepEqual(offerProduct.couponNames, ['Cupom A', 'Cupom B']);

const fullOfferRows = enrichedShopeeProductRows([{
  id: '123:456',
  title: 'Fone Bluetooth',
  price: 129.9,
  url: 'https://s.shopee.com.br/abc123',
  productUrl: 'https://shopee.example/product/123/456',
  image: 'https://img.example/fone.jpg',
  category: 'Shopee',
  store: 'Shopee',
  sales: 42,
  rating: 4.9,
  couponIds: ['coupon-1'],
  couponNames: ['Cupom A'],
  shopeeCategoryIds: ['100', '200'],
  shopeeOffer: {
    itemId: '456',
    shopId: '123',
    productName: 'Fone Bluetooth',
    price: 129.9,
    priceMin: 119.9,
    priceMax: 199.9,
    priceDiscountRate: 35,
    imageUrl: 'https://img.example/fone.jpg',
    productCatIds: [100, 200],
    productLink: 'https://shopee.example/product/123/456',
    offerLink: 'https://affiliate.example/api-offer',
    shopName: 'Loja Exemplo',
    sales: 42,
    ratingStar: 4.9,
    commissionRate: 0.1,
    appExistRate: 0.08,
    appNewRate: 0.12,
    webExistRate: 0.07,
    webNewRate: 0.11,
    periodStartTime: 1700000000,
    periodEndTime: 1700600000,
    shopType: [2],
    sellerCommissionRate: 0.06,
    shopeeCommissionRate: 0.04,
    commission: 3.5,
  },
}]);

assert.deepEqual(fullOfferRows[0].slice(3, 26), [
  'productName', 'price', 'priceMin', 'priceMax', 'priceDiscountRate', 'imageUrl',
  'productCatIds', 'productLink', 'offerLink', 'shopName', 'sales', 'ratingStar',
  'commissionRate', 'appExistRate', 'appNewRate', 'webExistRate', 'webNewRate',
  'sellerCommissionRate', 'shopeeCommissionRate', 'commission', 'periodStartTime',
  'periodEndTime', 'shopType',
]);
assert.equal(fullOfferRows[1][4], '129.9');
assert.equal(fullOfferRows[1][5], '119.9');
assert.equal(fullOfferRows[1][6], '199.9');
assert.equal(fullOfferRows[1][7], '35');
assert.equal(fullOfferRows[1][12], 'Loja Exemplo');
assert.equal(fullOfferRows[1][15], '0.1');
assert.equal(fullOfferRows[1][16], '0.08');
assert.equal(fullOfferRows[1][20], '0.06');
assert.equal(fullOfferRows[1][21], '0.04');
assert.equal(fullOfferRows[1][22], '3.5');
assert.equal(fullOfferRows[1][23], '1700000000');
assert.equal(fullOfferRows[1][24], '1700600000');
assert.equal(fullOfferRows[1][25], '[2]');
assert.equal(fullOfferRows[1][31], 'https://s.shopee.com.br/abc123');

const partialOfferRow = enrichedShopeeProductRows([{
  id: '123:456',
  title: 'Título normalizado',
  price: 129.9,
  url: 'https://affiliate.example/fone',
  productUrl: 'https://shopee.example/product/123/456',
  image: 'https://img.example/fone.jpg',
  category: 'Shopee',
  store: 'Shopee',
  sales: 0,
  rating: 0,
  shopeeOffer: {},
}])[1];

assert.equal(partialOfferRow[1], '123');
assert.equal(partialOfferRow[2], '456');
assert.equal(partialOfferRow[3], 'Título normalizado');
assert.equal(partialOfferRow[4], '129.9');
assert.equal(partialOfferRow[5], '');
assert.equal(partialOfferRow[8], 'https://img.example/fone.jpg');
assert.equal(partialOfferRow[10], 'https://shopee.example/product/123/456');
assert.equal(partialOfferRow[13], '');
assert.equal(partialOfferRow[14], '');

const [roundTripProduct] = parseCatalogRows(fullOfferRows, 'project-1', 'Mercado Livre');
assert.equal(roundTripProduct.id, '123:456');
assert.equal(roundTripProduct.title, 'Fone Bluetooth');
assert.equal(roundTripProduct.price, 129.9);
assert.equal(roundTripProduct.oldPrice, undefined);
assert.equal(roundTripProduct.url, 'https://s.shopee.com.br/abc123');
assert.equal(roundTripProduct.productUrl, 'https://shopee.example/product/123/456');
assert.equal(roundTripProduct.shopeeOffer?.price, '129.9');
assert.equal(roundTripProduct.shopeeOffer?.priceMin, '119.9');
assert.equal(roundTripProduct.shopeeOffer?.priceMax, '199.9');
assert.deepEqual(roundTripProduct.couponIds, ['coupon-1']);
assert.deepEqual(roundTripProduct.couponNames, ['Cupom A']);
assert.deepEqual(roundTripProduct.shopeeCategoryIds, ['100', '200']);
assert.equal(roundTripProduct.shopeeOffer?.offerLink, 'https://affiliate.example/api-offer');
assert.equal(roundTripProduct.shopeeOffer?.shopName, 'Loja Exemplo');
assert.equal(roundTripProduct.shopeeOffer?.commission, '3.5');
assert.equal(roundTripProduct.shopeeOffer?.priceDiscountRate, '35');
assert.equal(roundTripProduct.shopeeOffer?.appExistRate, '0.08');
assert.equal(roundTripProduct.shopeeOffer?.sellerCommissionRate, '0.06');
assert.equal(roundTripProduct.shopeeOffer?.shopeeCommissionRate, '0.04');
assert.equal(roundTripProduct.shopeeOffer?.periodStartTime, '1700000000');
assert.equal(roundTripProduct.shopeeOffer?.periodEndTime, '1700600000');
assert.deepEqual(roundTripProduct.shopeeOffer?.shopType, ['2']);

const [legacyProduct] = parseCatalogRows([
  ['id', 'titulo', 'preco', 'preco_antigo', 'link', 'imagem', 'categoria', 'loja', 'vendas', 'nota'],
  ['MLB1', 'Cadeira', '799,90', '1.199,00', 'https://affiliate.example/cadeira', 'https://img.example/cadeira.jpg', 'Móveis', 'Mercado Livre', '1200', '4.8'],
], 'project-1', 'Shopee');

assert.equal(legacyProduct.id, 'MLB1');
assert.equal(legacyProduct.price, 799.9);
assert.equal(legacyProduct.oldPrice, 1199);
assert.equal(legacyProduct.store, 'Mercado Livre');

assert.throws(
  () => parseCatalogRows([
    ['url_produto', 'cupons_aplicaveis'],
    ['https://shopee.example/product/123/456', 'Cupom A'],
  ], 'project-1', 'Shopee'),
  /contém apenas links da Shopee/,
);

console.log('Verificações de CSV/XLSX de catálogo passaram.');
