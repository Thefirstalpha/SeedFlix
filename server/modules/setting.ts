import { readStore, runInTransaction } from './db';

interface GlobalConfig {
  tmdbApiKey: string | null;
  pullAuto: boolean;
  pullAutoIntervalMinutes: number;
  webPushVapidKeys: {
    publicKey: string;
    privateKey: string;
  } | null;
  webauthnRpId: string | null;
  webauthnOrigin: string | null;
}

export function clampPullAutoInterval(minutes: unknown): number {
  const num = Number(minutes);
  if (!Number.isFinite(num) || num < 1) return 5;
  return Math.min(1440, Math.round(num));
}

export function readGlobalConfig(): GlobalConfig {
  const config = readStore('global_config', 0);
  return {
    tmdbApiKey: config?.tmdbApiKey || null,
    pullAuto: config?.pullAuto ?? true,
    pullAutoIntervalMinutes:
      config?.pullAutoIntervalMinutes !== undefined
        ? clampPullAutoInterval(config.pullAutoIntervalMinutes)
        : 5,
    webPushVapidKeys:
      config?.webPushVapidKeys?.publicKey && config?.webPushVapidKeys?.privateKey
        ? {
            publicKey: String(config.webPushVapidKeys.publicKey),
            privateKey: String(config.webPushVapidKeys.privateKey),
          }
        : null,
    webauthnRpId:
      typeof config?.webauthnRpId === 'string' && config.webauthnRpId.trim()
        ? config.webauthnRpId.trim()
        : null,
    webauthnOrigin:
      typeof config?.webauthnOrigin === 'string' && config.webauthnOrigin.trim()
        ? config.webauthnOrigin.trim()
        : null,
  };
}

export function updateGlobalConfig(newConfig: Partial<GlobalConfig>) {
  return runInTransaction(({ writeStore }) => {
    const currentConfig = readGlobalConfig();
    const updatedConfig = { ...currentConfig, ...newConfig };
    writeStore('global_config', 0, updatedConfig);
  });
}

export async function getTmdbApiKey() {
  const config = readGlobalConfig();
  if (config.tmdbApiKey) {
    return config.tmdbApiKey;
  }

  return null;
}
