import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { createTranslator } from 'next-intl';

type Messages = Record<string, unknown>;

function flattenMessages(obj: Messages, prefix = ''): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(result, flattenMessages(value as Messages, fullKey));
    } else {
      result[fullKey] = String(value);
    }
  }
  return result;
}

const ruMessages = JSON.parse(
  readFileSync(resolve(process.cwd(), 'messages/ru.json'), 'utf8')
) as Messages;
const enMessages = JSON.parse(
  readFileSync(resolve(process.cwd(), 'messages/en.json'), 'utf8')
) as Messages;

describe('i18n messages', () => {
  it('keeps identical key sets between ru.json and en.json', () => {
    const ruFlat = flattenMessages(ruMessages);
    const enFlat = flattenMessages(enMessages);

    const missingInEn = Object.keys(ruFlat).filter((k) => !(k in enFlat));
    const missingInRu = Object.keys(enFlat).filter((k) => !(k in ruFlat));

    assert.deepEqual(missingInEn, [], `Keys missing in en.json: ${missingInEn.join(', ')}`);
    assert.deepEqual(missingInRu, [], `Keys missing in ru.json: ${missingInRu.join(', ')}`);
  });

  it('parses all ICU messages in ru.json and en.json without syntax errors', () => {
    const errors: string[] = [];

    for (const [locale, messages] of [
      ['ru', ruMessages],
      ['en', enMessages],
    ] as const) {
      const flat = flattenMessages(messages);
      const t = createTranslator({
        locale,
        messages: messages as never,
        onError(error) {
          // Игнорируем FORMATTING_ERROR от отсутствующих runtime-аргументов ({count}, {name}),
          // но ловим любые ошибки разбора ICU (например, незакрытые теги <key>).
          if (error.code !== 'FORMATTING_ERROR') {
            errors.push(`${locale}: ${error.code} - ${error.message}`);
          }
        },
      });

      for (const [key, raw] of Object.entries(flat)) {
        // Проверяем, что нет незакрытых угловых скобок вроде <key>
        if (/<[a-zA-Z][^>]*>/.test(raw)) {
          errors.push(`${locale}.${key}: contains unescaped angle-bracket tag "${raw}"`);
        }
        t(key as never);
      }
    }

    assert.deepEqual(errors, []);
  });
});
