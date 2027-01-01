import type { FtpFileInfo } from '../../services/ftpService';

export function formatSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  const units = ['o', 'Ko', 'Mo', 'Go', 'To'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v >= 100 ? 0 : 1)} ${units[i]}`;
}

export function joinPath(base: string, name: string): string {
  return base.endsWith('/') ? `${base}${name}` : `${base}/${name}`;
}

export function buildBreadcrumbs(path: string): { label: string; path: string }[] {
  const parts = path.replace(/^\//, '').split('/').filter(Boolean);
  const crumbs = [{ label: '/', path: '/' }];
  let current = '';
  for (const part of parts) {
    current += `/${part}`;
    crumbs.push({ label: part, path: current });
  }
  return crumbs;
}

export function sortItems(list: FtpFileInfo[]): FtpFileInfo[] {
  return [...list].sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export function getStorageBarColorClass(percent: number): string {
  if (percent > 90) return 'bg-red-500';
  if (percent > 70) return 'bg-amber-500';
  return 'bg-cyan-500';
}

export function getStorageTextColorClass(percent: number): string {
  if (percent > 90) return 'text-red-400';
  if (percent > 70) return 'text-amber-400';
  return 'text-cyan-300';
}

export function getCrumbClass(isCurrent: boolean, isAboveRoot: boolean): string {
  if (isCurrent) {
    return 'text-white font-medium cursor-default';
  }
  if (isAboveRoot) {
    return 'text-white/20 cursor-default';
  }
  return 'text-cyan-400 hover:text-cyan-200 hover:bg-white/5';
}

const CACHE_MAX = 40;

export function lruSet(cache: Map<string, FtpFileInfo[]>, key: string, value: FtpFileInfo[]) {
  if (cache.has(key)) cache.delete(key);
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(key, value);
}
