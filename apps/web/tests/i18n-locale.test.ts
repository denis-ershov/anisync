import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_LOCALE,
  normalizeLocale,
  resolveLocaleFromAcceptLanguage,
} from '@/lib/i18n/locale';

test('normalizeLocale maps supported language tags and rejects unsupported ones', () => {
  assert.equal(normalizeLocale('ru'), 'ru');
  assert.equal(normalizeLocale('ru-RU'), 'ru');
  assert.equal(normalizeLocale('EN_US'), 'en');
  assert.equal(normalizeLocale('fr-FR'), null);
  assert.equal(normalizeLocale(''), null);
  assert.equal(DEFAULT_LOCALE, 'en');
});

test('resolveLocaleFromAcceptLanguage respects q-weights and falls back to null', () => {
  assert.equal(resolveLocaleFromAcceptLanguage('ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7'), 'ru');
  assert.equal(resolveLocaleFromAcceptLanguage('de-DE,de;q=0.9,en;q=0.8,ru;q=0.5'), 'en');
  assert.equal(resolveLocaleFromAcceptLanguage('ja,zh;q=0.9,ru;q=0.7'), 'ru');
  assert.equal(resolveLocaleFromAcceptLanguage('ja,fr;q=0.8'), null);
});
