import { describe, expect, it } from 'vitest';
import {
  normalizeLanguageCode,
  toSortedUnique,
  toTmdbOriginalLanguageCode,
  yearToDateBounds,
} from '../../src/app/utils/homeFilters';

describe('homeFilters', () => {
  it('deduplicates and sorts strings with French locale', () => {
    expect(toSortedUnique(['Action', 'Comédie', 'Action', 'Drame'])).toEqual([
      'Action',
      'Comédie',
      'Drame',
    ]);
  });

  it('normalizes localized language names to ISO codes', () => {
    expect(normalizeLanguageCode('Français')).toBe('fr');
    expect(normalizeLanguageCode('english')).toBe('en');
    expect(normalizeLanguageCode('Japonais')).toBe('ja');
    expect(normalizeLanguageCode('')).toBe('unknown');
    expect(normalizeLanguageCode(undefined)).toBe('unknown');
  });

  it('maps filter language to TMDB original language code', () => {
    expect(toTmdbOriginalLanguageCode('all')).toBeUndefined();
    expect(toTmdbOriginalLanguageCode('unknown')).toBeUndefined();
    expect(toTmdbOriginalLanguageCode('Français')).toBe('fr');
    expect(toTmdbOriginalLanguageCode('ko')).toBe('ko');
  });

  it('parses year bounds safely', () => {
    expect(yearToDateBounds('2010', '2025')).toEqual({ safeFrom: 2010, safeTo: 2025 });
    expect(yearToDateBounds('', 'invalid')).toEqual({ safeFrom: undefined, safeTo: undefined });
    expect(yearToDateBounds('-5', '0')).toEqual({ safeFrom: undefined, safeTo: undefined });
  });
});
