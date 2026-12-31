import { describe, expect, it } from 'vitest';
import {
  getSafeNotificationMessage,
  maskEpisodeLabel,
} from '../../src/app/utils/notificationSpoiler';

describe('notificationSpoiler', () => {
  it('masks episode title after SxxExx', () => {
    expect(maskEpisodeLabel('Breaking Bad S05E14 - Ozymandias: disponible')).toBe(
      'Breaking Bad S05E14: disponible',
    );
    expect(maskEpisodeLabel('Severance S02E01 – Hello, Ms. Cobel')).toBe('Severance S02E01');
  });

  it('does not alter message when spoiler mode is disabled', () => {
    const msg = 'Show S01E02 - Huge Spoiler';
    expect(getSafeNotificationMessage(msg, false, 'episode')).toBe(msg);
  });

  it('does not alter non-episode notifications when mediaType is specified', () => {
    const msg = 'Movie S01E02 - Subtitle';
    expect(getSafeNotificationMessage(msg, true, 'movie')).toBe(msg);
  });

  it('masks episode notifications when spoiler mode is enabled', () => {
    expect(getSafeNotificationMessage('Show S01E02 - Huge Spoiler', true, 'episode')).toBe(
      'Show S01E02',
    );
  });
});
