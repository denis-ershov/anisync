import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CATALOG_PAGE_SIZES,
  DEFAULT_CATALOG_PAGE_SIZE,
  isCatalogPageSize,
  toCatalogPageSize,
} from '../src/lib/ui/catalog-pagination';

test('catalog page sizes are 24/48/96 and divisible by 2, 3, 4, and 6-column grids', () => {
  assert.deepEqual([...CATALOG_PAGE_SIZES], [24, 48, 96]);
  for (const size of CATALOG_PAGE_SIZES) {
    assert.equal(size % 2, 0);
    assert.equal(size % 3, 0);
    assert.equal(size % 4, 0);
    assert.equal(size % 6, 0);
  }
  assert.equal(DEFAULT_CATALOG_PAGE_SIZE, 24);
});

test('toCatalogPageSize validates, maps legacy 25/50/100 values, and falls back', () => {
  assert.equal(isCatalogPageSize(24), true);
  assert.equal(isCatalogPageSize(25), false);
  assert.equal(toCatalogPageSize('48'), 48);
  assert.equal(toCatalogPageSize('25'), 24);
  assert.equal(toCatalogPageSize('50'), 48);
  assert.equal(toCatalogPageSize('100'), 96);
  assert.equal(toCatalogPageSize('7'), DEFAULT_CATALOG_PAGE_SIZE);
});
