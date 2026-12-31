import { describe, expect, it } from 'vitest';
import {
  computeUploadEfficiency,
  formatAddedDate,
  formatEta,
  formatRate,
  formatSize,
} from '../../src/app/utils/downloadFormatters';

describe('downloadFormatters', () => {
  describe('formatRate', () => {
    it('returns 0 B/s for non-positive or invalid values', () => {
      expect(formatRate(0)).toBe('0 B/s');
      expect(formatRate(-10)).toBe('0 B/s');
      expect(formatRate(Number.NaN)).toBe('0 B/s');
    });

    it('formats bytes, KB, MB and GB per second', () => {
      expect(formatRate(512)).toBe('512 B/s');
      expect(formatRate(1536)).toBe('1.5 KB/s');
      expect(formatRate(10 * 1024 * 1024)).toBe('10.0 MB/s');
      expect(formatRate(2 * 1024 ** 3)).toBe('2.0 GB/s');
    });
  });

  describe('formatSize', () => {
    it('returns 0 B for non-positive values', () => {
      expect(formatSize(0)).toBe('0 B');
      expect(formatSize(-1)).toBe('0 B');
    });

    it('formats sizes across units', () => {
      expect(formatSize(500)).toBe('500 B');
      expect(formatSize(2048)).toBe('2.0 KB');
      expect(formatSize(1.5 * 1024 ** 3)).toBe('1.5 GB');
      expect(formatSize(2 * 1024 ** 4)).toBe('2.0 TB');
    });
  });

  describe('formatEta', () => {
    it('handles negative, zero, seconds, minutes and hours', () => {
      expect(formatEta(-1, 'Unknown', 'Done')).toBe('Unknown');
      expect(formatEta(0, 'Unknown', 'Done')).toBe('Done');
      expect(formatEta(45, 'Unknown', 'Done')).toBe('45s');
      expect(formatEta(125, 'Unknown', 'Done')).toBe('2m 5s');
      expect(formatEta(3665, 'Unknown', 'Done')).toBe('1h 1m');
    });
  });

  describe('formatAddedDate', () => {
    it('returns unknown label for invalid timestamps', () => {
      expect(formatAddedDate(0, 'Unknown')).toBe('Unknown');
      expect(formatAddedDate(-100, 'Unknown')).toBe('Unknown');
    });

    it('formats valid unix timestamps', () => {
      const formatted = formatAddedDate(1700000000, 'Unknown');
      expect(formatted).not.toBe('Unknown');
      expect(formatted.length).toBeGreaterThan(0);
    });
  });

  describe('computeUploadEfficiency', () => {
    it('returns null when addedDate is invalid', () => {
      expect(computeUploadEfficiency(1024 ** 3, 0)).toBeNull();
      expect(computeUploadEfficiency(1024 ** 3, -5)).toBeNull();
    });

    it('computes GB uploaded per day', () => {
      const nowMs = 1_700_000_000_000;
      const twoDaysAgoSec = nowMs / 1000 - 2 * 86400;
      const uploadedBytes = 4 * 1024 ** 3; // 4 GB over 2 days = 2 GB/day
      expect(computeUploadEfficiency(uploadedBytes, twoDaysAgoSec, nowMs)).toBeCloseTo(2, 5);
    });
  });
});
