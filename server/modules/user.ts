import { User, WebPushSubscription } from '../../common/user';
import { createAuth } from './auth';
import { decryptSecret, encryptSecret } from './crypto';
import { db, readStore, runInTransaction } from './db';

function normalizeWebPushSubscriptions(subscriptions: unknown): WebPushSubscription[] {
  if (!Array.isArray(subscriptions)) return [];

  return subscriptions
    .filter(
      (subscription: any) =>
        subscription?.id &&
        subscription?.name &&
        subscription?.endpoint &&
        subscription?.keys?.p256dh &&
        subscription?.keys?.auth,
    )
    .map((subscription: any) => ({
      id: String(subscription.id),
      name: String(subscription.name),
      endpoint: String(subscription.endpoint),
      keys: {
        p256dh: String(subscription.keys.p256dh),
        auth: String(subscription.keys.auth),
      },
      createdAt: String(subscription.createdAt || new Date(0).toISOString()),
    }));
}

function normalizeDiscordNotification(discord: any): User['notifications']['discord'] {
  if (discord === null || discord === undefined) return null;
  return { webhookUrl: String(discord.webhookUrl) };
}

export function serializeUser(user: User): Record<string, any> {
  const copy: any = JSON.parse(JSON.stringify(user));
  if (copy.settings?.indexer?.token) {
    copy.settings.indexer.token = encryptSecret(copy.settings.indexer.token);
  }
  if (copy.settings?.transmission?.password) {
    copy.settings.transmission.password = encryptSecret(copy.settings.transmission.password);
  }
  if (copy.settings?.ftp?.password) {
    copy.settings.ftp.password = encryptSecret(copy.settings.ftp.password);
  }
  if (copy.settings?.ftp?.privateKey) {
    copy.settings.ftp.privateKey = encryptSecret(copy.settings.ftp.privateKey);
  }
  if (copy.settings?.ftp?.passphrase) {
    copy.settings.ftp.passphrase = encryptSecret(copy.settings.ftp.passphrase);
  }
  return copy;
}

export function sanitizeUser(user: User | null): Record<string, any> | null {
  if (!user) return null;
  const copy: any = JSON.parse(JSON.stringify(user));

  if (copy.settings?.indexer) {
    copy.settings.indexer.hasToken = Boolean(copy.settings.indexer.token?.trim());
    delete copy.settings.indexer.token;
  }
  if (copy.settings?.transmission) {
    copy.settings.transmission.hasPassword = Boolean(copy.settings.transmission.password?.trim());
    delete copy.settings.transmission.password;
  }
  if (copy.settings?.ftp) {
    copy.settings.ftp.hasPassword = Boolean(copy.settings.ftp.password?.trim());
    copy.settings.ftp.hasPrivateKey = Boolean(copy.settings.ftp.privateKey?.trim());
    copy.settings.ftp.hasPassphrase = Boolean(copy.settings.ftp.passphrase?.trim());
    delete copy.settings.ftp.password;
    delete copy.settings.ftp.privateKey;
    delete copy.settings.ftp.passphrase;
  }
  if (copy.notifications?.discord?.webhookUrl) {
    copy.notifications.discord.webhookUrl = 'configured';
  }

  return copy;
}

function parseOptionalPositiveNumber(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function normalizeUserIndexerSettings(raw: any): User['settings']['indexer'] {
  if (raw === null || raw === undefined) {
    return null;
  }
  return {
    url: String(raw.url || ''),
    token: decryptSecret(String(raw.token || '')) || '',
    qualities: Array.isArray(raw.qualities) ? raw.qualities.map(String) : [],
    languages: Array.isArray(raw.languages) ? raw.languages.map(String) : [],
    autoDownload: Boolean(raw.autoDownload),
    minSeeders: parseOptionalPositiveNumber(raw.minSeeders),
    minSizeMb: parseOptionalPositiveNumber(raw.minSizeMb),
    maxSizeMb: parseOptionalPositiveNumber(raw.maxSizeMb),
    excludedKeywords: Array.isArray(raw.excludedKeywords) ? raw.excludedKeywords.map(String) : [],
    prefetchEnabled: Boolean(raw.prefetchEnabled),
    prefetchIntervalSeconds: parseOptionalPositiveNumber(raw.prefetchIntervalSeconds),
    prefetchDailyLimit: parseOptionalPositiveNumber(raw.prefetchDailyLimit),
    prefetchMediaTypes: Array.isArray(raw.prefetchMediaTypes)
      ? raw.prefetchMediaTypes
          .map(String)
          .filter((t: string): t is 'movie' | 'series' => t === 'movie' || t === 'series')
      : ['movie', 'series'],
    prefetchSearchKeywords: Array.isArray(raw.prefetchSearchKeywords)
      ? raw.prefetchSearchKeywords.map((k: unknown) => String(k).trim()).filter(Boolean)
      : [],
  };
}

export const getUser = (id: number): User | null => {
  const user = readStore('user', id);
  if (!user) return null;

  const initialPassword = Boolean(user?.flags?.initialPassword);
  const mustUpdatePassword = Boolean(user?.flags?.mustUpdatePassword);
  const legalAccepted = Boolean(user?.flags?.legalAccepted);
  const hasIndexer = user.settings?.indexer !== null;
  const hasTransmission = user.settings?.transmission !== null;

  return {
    id: Number(user.id),
    username: String(user.username),
    flags: {
      mustSetup: Boolean(!legalAccepted || initialPassword || !hasIndexer || !hasTransmission),
      initialPassword,
      mustUpdatePassword,
      legalAccepted,
    },
    settings: {
      indexer: normalizeUserIndexerSettings(user.settings?.indexer),
      transmission:
        user.settings?.transmission === null
          ? null
          : {
              host: String(user.settings.transmission?.host || ''),
              port: Number(user.settings.transmission?.port || 0),
              authRequired: Boolean(user.settings.transmission?.authRequired),
              username: String(user.settings.transmission?.username || ''),
              password: decryptSecret(String(user.settings.transmission?.password || '')) || '',
              moviesFolder: String(user.settings.transmission?.moviesFolder || ''),
              seriesFolder: String(user.settings.transmission?.seriesFolder || ''),
            },
      ftp:
        user.settings?.ftp === null
          ? null
          : {
              ...(user.settings.ftp?.protocol !== undefined
                ? {
                    protocol:
                      user.settings.ftp.protocol === 'sftp' ||
                      user.settings.ftp.protocol === 'local'
                        ? user.settings.ftp.protocol
                        : 'ftp',
                  }
                : {}),
              host: String(user.settings.ftp?.host || ''),
              port: Number(user.settings.ftp?.port || 0),
              secure: Boolean(user.settings.ftp?.secure ?? false),
              authRequired: Boolean(user.settings.ftp?.authRequired),
              username:
                user.settings.ftp?.username !== undefined
                  ? String(user.settings.ftp?.username || '')
                  : undefined,
              password:
                user.settings.ftp?.password !== undefined
                  ? decryptSecret(String(user.settings.ftp?.password || '')) || ''
                  : undefined,
              ...(user.settings.ftp?.privateKey !== undefined
                ? {
                    privateKey: decryptSecret(String(user.settings.ftp?.privateKey || '')) || '',
                  }
                : {}),
              ...(user.settings.ftp?.passphrase !== undefined
                ? {
                    passphrase: decryptSecret(String(user.settings.ftp?.passphrase || '')) || '',
                  }
                : {}),
              rootFolder: String(user.settings.ftp?.rootFolder || ''),
              storageLimit:
                user.settings.ftp?.storageLimit === null
                  ? null
                  : Number(user.settings.ftp?.storageLimit || 0),
            },
      language: user.settings?.language === null ? null : String(user.settings.language || null),
      spoilerMode: Boolean(user.settings.spoilerMode || false),
    },
    notifications: {
      discord: normalizeDiscordNotification(user.notifications?.discord),
      web: {
        subscriptions: normalizeWebPushSubscriptions(user.notifications?.web?.subscriptions),
      },
    },
  };
};

export const createUser = (
  username: string,
  forcePassword: string | null = null,
): { user: User; password: string } => {
  return runInTransaction(({ writeStore }) => {
    const { id, password } = createAuth(username, forcePassword);
    const user: User = {
      id: Number(id),
      username,
      flags: {
        mustSetup: true,
        initialPassword: true,
        mustUpdatePassword: false,
        legalAccepted: false,
      },
      settings: {
        indexer: null,
        transmission: null,
        ftp: null,
        language: 'en',
        spoilerMode: false,
      },
      notifications: {
        discord: null,
        web: {
          subscriptions: [],
        },
      },
    };
    writeStore('user', user.id, serializeUser(user));
    return { user, password };
  });
};

export const deleteUser = (id: number) => {
  return runInTransaction(() => {
    db.prepare('DELETE FROM auth_users WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM auth_passkeys WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM kv_store WHERE user_id = ?').run(id);
  });
};

export const updateUser = (user: User) => {
  return runInTransaction(({ writeStore }) => {
    writeStore('user', user.id, serializeUser(user));
  });
};
