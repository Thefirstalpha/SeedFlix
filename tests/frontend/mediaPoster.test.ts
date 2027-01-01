import { describe, expect, it } from 'vitest';
import { buildTmdbPosterSrcSet } from '../../src/app/components/MediaPoster';

describe('buildTmdbPosterSrcSet', () => {
  it('generates responsive srcSet for TMDB poster URLs', () => {
    expect(buildTmdbPosterSrcSet('https://image.tmdb.org/t/p/w500/abc123.jpg')).toBe(
      'https://image.tmdb.org/t/p/w185/abc123.jpg 185w, ' +
        'https://image.tmdb.org/t/p/w342/abc123.jpg 342w, ' +
        'https://image.tmdb.org/t/p/w500/abc123.jpg 500w',
    );
  });

  it('returns undefined for non-TMDB URLs', () => {
    expect(buildTmdbPosterSrcSet('https://example.com/poster.jpg')).toBeUndefined();
    expect(buildTmdbPosterSrcSet('/local/poster.png')).toBeUndefined();
  });
});
