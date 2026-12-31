export function formatRate(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) {
    return '0 B/s';
  }

  const units = ['B/s', 'KB/s', 'MB/s', 'GB/s'];
  let value = bytesPerSec;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }

  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[index]}`;
}

export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }

  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }

  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[index]}`;
}

export function formatAddedDate(timestamp: number, unknownLabel: string): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return unknownLabel;
  }

  try {
    return new Date(timestamp * 1000).toLocaleString();
  } catch {
    return unknownLabel;
  }
}

export function formatEta(seconds: number, unknownLabel: string, finishedLabel: string): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return unknownLabel;
  }
  if (seconds === 0) {
    return finishedLabel;
  }

  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;

  if (h > 0) {
    return `${h}h ${m}m`;
  }
  if (m > 0) {
    return `${m}m ${s}s`;
  }

  return `${s}s`;
}

// Go envoyés par jour depuis l'ajout : indique quels torrents rapportent le plus d'upload.
export function computeUploadEfficiency(
  uploadedEver: number,
  addedDate: number,
  nowMs: number = Date.now(),
): number | null {
  if (!Number.isFinite(addedDate) || addedDate <= 0) {
    return null;
  }

  const safeUploaded = Number.isFinite(uploadedEver) && uploadedEver > 0 ? uploadedEver : 0;
  const daysSinceAdded = Math.max((nowMs / 1000 - addedDate) / 86400, 1 / 24);
  const uploadedGB = safeUploaded / 1024 ** 3;
  return uploadedGB / daysSinceAdded;
}
