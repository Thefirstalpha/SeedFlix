import { describe, expect, it } from 'vitest';
import {
  buildBreadcrumbs,
  formatSize,
  getStorageBarColorClass,
  joinPath,
  sortItems,
} from '../../src/app/components/ftp/ftpExplorerUtils';
import type { FtpFileInfo } from '../../src/app/services/ftpService';

describe('ftpExplorerUtils', () => {
  it('formats file sizes in French units', () => {
    expect(formatSize(0)).toBe('—');
    expect(formatSize(500)).toBe('500 o');
    expect(formatSize(2048)).toBe('2.0 Ko');
    expect(formatSize(3 * 1024 ** 3)).toBe('3.0 Go');
  });

  it('joins paths cleanly', () => {
    expect(joinPath('/', 'movies')).toBe('/movies');
    expect(joinPath('/media', 'movies')).toBe('/media/movies');
    expect(joinPath('/media/', 'movies')).toBe('/media/movies');
  });

  it('builds breadcrumbs from nested paths', () => {
    expect(buildBreadcrumbs('/media/films/4k')).toEqual([
      { label: '/', path: '/' },
      { label: 'media', path: '/media' },
      { label: 'films', path: '/media/films' },
      { label: '4k', path: '/media/films/4k' },
    ]);
  });

  it('sorts directories before files alphabetically', () => {
    const items: FtpFileInfo[] = [
      { name: 'z.mkv', size: 100, isDirectory: false, modifiedAt: '' },
      { name: 'b-dir', size: 0, isDirectory: true, modifiedAt: '' },
      { name: 'a.mkv', size: 100, isDirectory: false, modifiedAt: '' },
      { name: 'a-dir', size: 0, isDirectory: true, modifiedAt: '' },
    ];
    expect(sortItems(items).map((i) => i.name)).toEqual(['a-dir', 'b-dir', 'a.mkv', 'z.mkv']);
  });

  it('returns storage bar color thresholds', () => {
    expect(getStorageBarColorClass(50)).toBe('bg-cyan-500');
    expect(getStorageBarColorClass(75)).toBe('bg-amber-500');
    expect(getStorageBarColorClass(95)).toBe('bg-red-500');
  });
});
