import { describe, expect, it } from 'vitest';
import en from '../../src/app/i18n/locales/en';
import fr from '../../src/app/i18n/locales/fr';

function collectLeafKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') {
      keys.push(fullKey);
    } else if (value && typeof value === 'object') {
      keys.push(...collectLeafKeys(value as Record<string, unknown>, fullKey));
    }
  }
  return keys.sort();
}

describe('i18n locale parity', () => {
  it('keeps fr and en translation keys strictly in sync', () => {
    const frKeys = collectLeafKeys(fr as unknown as Record<string, unknown>);
    const enKeys = collectLeafKeys(en as unknown as Record<string, unknown>);
    expect(enKeys).toEqual(frKeys);
  });
});
