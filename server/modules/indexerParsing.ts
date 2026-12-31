import { IndexerMovieResult, IndexerSeriesResult } from '../../common/indexer';
import { IndexerSettings } from '../../common/settings';
import { normalizeImdbId } from './availabilityCache';
import { ErrorCode } from './errors';

interface TorznabAttr {
  name?: string;
  value?: string | number;
}

interface TorznabItemBlock {
  title?: string;
  link?: string;
  guid?: string | { '#text'?: string };
  pubDate?: string;
  'torznab:attr'?: TorznabAttr | TorznabAttr[];
}

export interface TorznabRssXml {
  rss?: {
    channel?: {
      item?: TorznabItemBlock | TorznabItemBlock[];
    };
  };
}

const QUALITY_PATTERNS: Array<{ regex: RegExp; value: string }> = [
  { regex: /(?:^|[\s._\-[\]()])(?:2160p|2160|4k|uhd)(?:$|[\s._\-[\]()])/i, value: '2160p' },
  { regex: /(?:^|[\s._\-[\]()])(?:1080p|1080i|1080)(?:$|[\s._\-[\]()])/i, value: '1080p' },
  { regex: /(?:^|[\s._\-[\]()])(?:720p|720)(?:$|[\s._\-[\]()])/i, value: '720p' },
  { regex: /(?:^|[\s._\-[\]()])(?:480p|480|576p|576|sd)(?:$|[\s._\-[\]()])/i, value: '480p' },
];

const SOURCE_PATTERNS: Array<{ regex: RegExp; value: string }> = [
  { regex: /(?:^|[\s._\-[\]()])(?:web-?dl|web)(?:$|[\s._\-[\]()])/i, value: 'WEB' },
  { regex: /(?:^|[\s._\-[\]()])(?:webrip)(?:$|[\s._\-[\]()])/i, value: 'WEBRip' },
  { regex: /(?:^|[\s._\-[\]()])(?:hdrip)(?:$|[\s._\-[\]()])/i, value: 'HDRip' },
  { regex: /(?:^|[\s._\-[\]()])(?:bdrip|brrip)(?:$|[\s._\-[\]()])/i, value: 'BDRip' },
  { regex: /(?:^|[\s._\-[\]()])(?:dvdrip|dvd)(?:$|[\s._\-[\]()])/i, value: 'DVDRip' },
  { regex: /(?:^|[\s._\-[\]()])(?:hdtv)(?:$|[\s._\-[\]()])/i, value: 'HDTV' },
  { regex: /(?:^|[\s._\-[\]()])(?:sdtv)(?:$|[\s._\-[\]()])/i, value: 'SDTV' },
  { regex: /(?:^|[\s._\-[\]()])(?:bluray|remux)(?:$|[\s._\-[\]()])/i, value: 'BluRay' },
];

const LANGUAGE_PATTERNS: Array<{ regex: RegExp; value: string }> = [
  { regex: /(?:^|[\s._\-[\]()])(?:vostfr|subfrench)(?:$|[\s._\-[\]()])/i, value: 'VOSTFR' },
  { regex: /(?:^|[\s._\-[\]()])(?:truefrench|vff)(?:$|[\s._\-[\]()])/i, value: 'VFF' },
  { regex: /(?:^|[\s._\-[\]()])(?:vf2)(?:$|[\s._\-[\]()])/i, value: 'VF2' },
  { regex: /(?:^|[\s._\-[\]()])(?:vfq)(?:$|[\s._\-[\]()])/i, value: 'VFQ' },
  { regex: /(?:^|[\s._\-[\]()])(?:multi)(?:$|[\s._\-[\]()])/i, value: 'MULTI' },
  { regex: /(?:^|[\s._\-[\]()])(?:french|vf)(?:$|[\s._\-[\]()])/i, value: 'VF' },
  { regex: /(?:^|[\s._\-[\]()])(?:vo|eng|english)(?:$|[\s._\-[\]()])/i, value: 'VO' },
];

export function normalizeQuality(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const val = String(raw).trim().toLowerCase();
  if (['2160', '2160p', '4k', 'uhd'].includes(val)) return '2160p';
  if (['1080', '1080p', '1080i'].includes(val)) return '1080p';
  if (['720', '720p'].includes(val)) return '720p';
  if (['480', '480p', '576', '576p', 'sd'].includes(val)) return '480p';
  return extractQuality(val) || val;
}

export function normalizeLanguage(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const val = String(raw).trim();
  const upper = val.toUpperCase();
  if (['VOSTFR', 'SUBFRENCH'].includes(upper)) return 'VOSTFR';
  if (['VFF', 'TRUEFRENCH'].includes(upper)) return 'VFF';
  if (['VF2'].includes(upper)) return 'VF2';
  if (['VFQ'].includes(upper)) return 'VFQ';
  if (['MULTI'].includes(upper)) return 'MULTI';
  if (['VF', 'FRENCH', 'FR'].includes(upper)) return 'VF';
  if (['VO', 'ENG', 'ENGLISH', 'EN'].includes(upper)) return 'VO';
  return extractLanguage(val) || upper;
}

export function extractQuality(title: string): string | null {
  const normalized = String(title || '');
  for (const { regex, value } of QUALITY_PATTERNS) {
    if (regex.test(normalized)) {
      return value;
    }
  }
  return null;
}

export function extractSource(title: string): string | null {
  const normalized = String(title || '');
  for (const { regex, value } of SOURCE_PATTERNS) {
    if (regex.test(normalized)) {
      return value;
    }
  }
  return null;
}

export function extractLanguage(title: string): string | null {
  const normalized = String(title || '');
  for (const { regex, value } of LANGUAGE_PATTERNS) {
    if (regex.test(normalized)) {
      return value;
    }
  }
  return null;
}

export function extractSeasonNumber(title: string): number | null {
  const normalized = String(title || '').toLowerCase();

  const textSeasonMatch = /(?:saison|season)[\s._-]?(\d{1,3})(?=[^a-z0-9]|$)/.exec(normalized);
  if (textSeasonMatch?.[1]) {
    return Number(textSeasonMatch[1]);
  }

  const seasonMatch = /(?:^|[^a-z0-9])s(\d{1,3})(?=e\d{1,4}|[\s._-]e\d{1,4}|[^a-z0-9]|$)/.exec(
    normalized,
  );
  if (seasonMatch?.[1]) {
    return Number(seasonMatch[1]);
  }

  const crossMatch = /(?:^|[^a-z0-9])(\d{1,2})x\d{1,4}(?=[^a-z0-9]|$)/.exec(normalized);
  if (crossMatch?.[1]) {
    return Number(crossMatch[1]);
  }

  return null;
}

export function extractEpisodeNumber(title: string): number | null {
  const normalized = String(title || '').toLowerCase();

  const compactMatch = /(?:^|[^a-z0-9])s\d{1,3}[\s._-]?e(\d{1,4})(?=[^a-z0-9]|$)/.exec(normalized);
  if (compactMatch?.[1]) {
    return Number(compactMatch[1]);
  }

  const crossMatch = /(?:^|[^a-z0-9])\d{1,2}x(\d{1,4})(?=[^a-z0-9]|$)/.exec(normalized);
  if (crossMatch?.[1]) {
    return Number(crossMatch[1]);
  }

  const textEpisodeMatch =
    /(?:^|[^a-z0-9])(?:episode|épisode|ep)[\s._-]?(\d{1,4})(?=[^a-z0-9]|$)/.exec(normalized);
  if (textEpisodeMatch?.[1]) {
    return Number(textEpisodeMatch[1]);
  }

  const episodeMatch = /(?:^|[^a-z0-9])e(\d{1,4})(?=[^a-z0-9]|$)/.exec(normalized);
  if (episodeMatch?.[1]) {
    return Number(episodeMatch[1]);
  }

  return null;
}

export function humanFileSize(size: number): string {
  const i = size === 0 ? 0 : Math.floor(Math.log(size) / Math.log(1024));
  const humanSize = Number((size / Math.pow(1024, i)).toFixed(2));
  const unit = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'][i];
  return `${humanSize} ${unit}`;
}

function normalizeTorznabAttrs(block: TorznabItemBlock): TorznabAttr[] {
  const attr = block['torznab:attr'];
  if (Array.isArray(attr)) {
    return attr;
  }
  if (attr) {
    return [attr];
  }
  return [];
}

function extractTorznabAttrMap(
  block: TorznabItemBlock,
): Record<string, string | number | undefined> {
  const attributes: Record<string, string | number | undefined> = {};
  for (const item of normalizeTorznabAttrs(block)) {
    if (item?.name) {
      attributes[item.name] = item.value;
    }
  }
  return attributes;
}

function extractGuid(block: TorznabItemBlock): string {
  const guidMatch =
    typeof block.guid === 'object' && block.guid !== null
      ? block.guid['#text'] || String(block.guid)
      : block.guid;
  return String(guidMatch);
}

export async function parseMovieIndexerResponse(
  xmlBody: TorznabRssXml | unknown,
): Promise<IndexerMovieResult[]> {
  const body = xmlBody as TorznabRssXml | null | undefined;
  if (!body?.rss?.channel) {
    throw new ErrorCode('Invalid Indexer response format');
  }

  const rawItemBlocks = body.rss.channel.item || [];
  const itemBlocks = Array.isArray(rawItemBlocks) ? rawItemBlocks : [rawItemBlocks];

  const results: IndexerMovieResult[] = [];

  for (const block of itemBlocks) {
    if (!block) continue;
    const title = String(block.title ?? '');
    const attributes = extractTorznabAttrMap(block);
    const imdbRaw = attributes.imdbid ?? attributes.imdb;

    results.push({
      title,
      link: typeof block.link === 'string' ? block.link : '',
      guid: extractGuid(block),
      pubDate: typeof block.pubDate === 'string' ? block.pubDate : undefined,
      tmdbId:
        attributes.tmdbid !== undefined && attributes.tmdbid !== ''
          ? String(attributes.tmdbid)
          : undefined,
      imdbId: normalizeImdbId(imdbRaw !== undefined ? String(imdbRaw) : undefined) || undefined,
      size: attributes.size ? Number(attributes.size) : undefined,
      sizeHuman: attributes.size ? humanFileSize(Number(attributes.size)) : undefined,
      seeders: attributes.seeders ? Number(attributes.seeders) : undefined,
      leechers: attributes.leechers ? Number(attributes.leechers) : undefined,
      quality:
        extractQuality(title) ||
        normalizeQuality(
          attributes.quality !== undefined ? String(attributes.quality) : undefined,
        ) ||
        undefined,
      language:
        extractLanguage(title) ||
        normalizeLanguage(
          attributes.language !== undefined ? String(attributes.language) : undefined,
        ) ||
        undefined,
      categories: attributes.categories
        ? String(attributes.categories)
            .split(',')
            .map((s) => s.trim())
        : undefined,
    });
  }

  return results;
}

export async function parseSeriesIndexerResponse(
  xmlBody: TorznabRssXml | unknown,
): Promise<IndexerSeriesResult[]> {
  const body = xmlBody as TorznabRssXml | null | undefined;
  if (!body?.rss?.channel) {
    throw new ErrorCode('Invalid Indexer response format');
  }

  const rawItemBlocks = body.rss.channel.item || [];
  const itemBlocks = Array.isArray(rawItemBlocks) ? rawItemBlocks : [rawItemBlocks];

  const results: IndexerSeriesResult[] = [];

  for (const block of itemBlocks) {
    if (!block) continue;
    const title = typeof block.title === 'string' ? block.title : '';
    const attributes = extractTorznabAttrMap(block);
    const imdbRaw = attributes.imdbid ?? attributes.imdb;

    results.push({
      title,
      link: typeof block.link === 'string' ? block.link : '',
      guid: extractGuid(block),
      pubDate: typeof block.pubDate === 'string' ? block.pubDate : undefined,
      tmdbId:
        attributes.tmdbid !== undefined && attributes.tmdbid !== ''
          ? String(attributes.tmdbid)
          : undefined,
      imdbId: normalizeImdbId(imdbRaw !== undefined ? String(imdbRaw) : undefined) || undefined,
      size: attributes.size ? Number(attributes.size) : undefined,
      sizeHuman: attributes.size ? humanFileSize(Number(attributes.size)) : undefined,
      seeders: attributes.seeders ? Number(attributes.seeders) : undefined,
      leechers: attributes.leechers ? Number(attributes.leechers) : undefined,
      quality:
        extractQuality(title) ||
        normalizeQuality(
          attributes.quality !== undefined ? String(attributes.quality) : undefined,
        ) ||
        undefined,
      language:
        extractLanguage(title) ||
        normalizeLanguage(
          attributes.language !== undefined ? String(attributes.language) : undefined,
        ) ||
        undefined,
      categories: attributes.categories
        ? String(attributes.categories)
            .split(',')
            .map((s) => s.trim())
        : undefined,
      seasonNumber: attributes.season
        ? Number(attributes.season)
        : extractSeasonNumber(title) || undefined,
      episodeNumber: attributes.episode
        ? Number(attributes.episode)
        : extractEpisodeNumber(title) || undefined,
    });
  }

  return results;
}

function matchesQualityFilter(
  result: IndexerMovieResult | IndexerSeriesResult,
  qualities?: string[],
): boolean {
  if (!Array.isArray(qualities) || qualities.length === 0 || qualities.includes('all')) {
    return true;
  }
  const normalizedQuality = normalizeQuality(extractQuality(result.title) || result.quality);
  if (!normalizedQuality) return false;
  const targetQualities = qualities.map(normalizeQuality).filter(Boolean);
  return targetQualities.includes(normalizedQuality);
}

function matchesLanguageFilter(
  result: IndexerMovieResult | IndexerSeriesResult,
  languages?: string[],
): boolean {
  if (!Array.isArray(languages) || languages.length === 0 || languages.includes('all')) {
    return true;
  }
  const normalizedLanguage = normalizeLanguage(extractLanguage(result.title) || result.language);
  if (!normalizedLanguage) return false;
  const targetLanguages = languages.map(normalizeLanguage).filter(Boolean);
  return targetLanguages.includes(normalizedLanguage);
}

function matchesSeedersAndSizeFilter(
  result: IndexerMovieResult | IndexerSeriesResult,
  settings: IndexerSettings,
): boolean {
  if (
    settings.minSeeders &&
    settings.minSeeders > 0 &&
    (result.seeders ?? 0) < settings.minSeeders
  ) {
    return false;
  }
  if (result.size === undefined || result.size === null) {
    return true;
  }
  if (
    settings.minSizeMb &&
    settings.minSizeMb > 0 &&
    result.size < settings.minSizeMb * 1024 * 1024
  ) {
    return false;
  }
  if (
    settings.maxSizeMb &&
    settings.maxSizeMb > 0 &&
    result.size > settings.maxSizeMb * 1024 * 1024
  ) {
    return false;
  }
  return true;
}

function matchesExcludedKeywords(
  result: IndexerMovieResult | IndexerSeriesResult,
  excludedKeywords?: string[],
): boolean {
  if (!Array.isArray(excludedKeywords) || excludedKeywords.length === 0) {
    return true;
  }
  const lowerTitle = String(result.title || '').toLowerCase();
  return !excludedKeywords.some((kw) => {
    const normalizedKw = kw.trim().toLowerCase();
    return Boolean(normalizedKw && lowerTitle.includes(normalizedKw));
  });
}

export function matchesIndexerFilters(
  result: IndexerMovieResult | IndexerSeriesResult,
  settings?: IndexerSettings | null,
): boolean {
  if (!settings) return true;
  return (
    matchesQualityFilter(result, settings.qualities) &&
    matchesLanguageFilter(result, settings.languages) &&
    matchesSeedersAndSizeFilter(result, settings) &&
    matchesExcludedKeywords(result, settings.excludedKeywords)
  );
}

export function getQualityPriorityIndex(
  item: { title?: string; quality?: string | null },
  settings?: IndexerSettings | null,
): number {
  const qualities = settings?.qualities;
  if (!Array.isArray(qualities) || qualities.length === 0 || qualities.includes('all')) {
    return 0;
  }
  const normalizedTarget = qualities.map(normalizeQuality).filter(Boolean) as string[];
  const rawQuality = extractQuality(item.title || '') || item.quality;
  const normalizedItem = normalizeQuality(rawQuality);
  if (!normalizedItem) return normalizedTarget.length;
  const idx = normalizedTarget.indexOf(normalizedItem);
  return idx === -1 ? normalizedTarget.length : idx;
}

export function sortByBestRelease<
  T extends { title?: string; quality?: string | null; seeders?: number | null },
>(items: T[], settings?: IndexerSettings | null): T[] {
  return [...items].sort((a, b) => {
    const priorityDiff =
      getQualityPriorityIndex(a, settings) - getQualityPriorityIndex(b, settings);
    if (priorityDiff !== 0) return priorityDiff;
    return (b.seeders ?? 0) - (a.seeders ?? 0);
  });
}
