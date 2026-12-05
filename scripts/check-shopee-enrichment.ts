import { strict as assert } from 'node:assert';
import { requiresShopeeCouponAssociation } from '../src/shopeeProducts';

const row = { url: 'https://shopee.com.br/product/123/456', couponNames: [] };

assert.equal(requiresShopeeCouponAssociation('csv', { ...row, offerLink: 'https://shopee.com.br/abc' }), false);
assert.equal(requiresShopeeCouponAssociation('csv', row), false);
assert.equal(requiresShopeeCouponAssociation('xlsx', row), true);
assert.equal(requiresShopeeCouponAssociation('xlsx', { ...row, couponNames: ['Cupom'] }), false);
assert.equal(requiresShopeeCouponAssociation('xlsx', { ...row, offerLink: 'https://shopee.com.br/abc' }), false);

console.log('Verificações de associação de cupons no enriquecimento Shopee passaram.');
