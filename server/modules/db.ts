import { accessSync, constants, mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config';
import { createUser, getUser } from './user';

ensureDatabaseDirectory();
export const db: DatabaseSync = new DatabaseSync(config.databasePath);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA busy_timeout = 5000');

function ensureDatabaseDirectory(): void {
  const dbDirectory = path.dirname(config.databasePath);
  try {
    mkdirSync(dbDirectory, { recursive: true });
    accessSync(dbDirectory, constants.W_OK);
  } catch (error) {
    throw new Error(
      `Database directory is not writable: ${dbDirectory}. ` +
        `Set SEEDFLIX_DATA_DIR to a writable path.`,
      { cause: error as Error },
    );
  }
}

function ensureAuthSessionsColumns(): void {
  const columns = db.prepare('PRAGMA table_info(auth_sessions)').all() as Array<{ name: string }>;
  const existing = new Set(columns.map((c) => c.name));
  if (!existing.has('last_used_at')) {
    db.exec('ALTER TABLE auth_sessions ADD COLUMN last_used_at TEXT');
  }
  if (!existing.has('expires_at')) {
    db.exec('ALTER TABLE auth_sessions ADD COLUMN expires_at TEXT');
  }
  if (!existing.has('remember_me')) {
    db.exec('ALTER TABLE auth_sessions ADD COLUMN remember_me INTEGER NOT NULL DEFAULT 1');
  }
  if (!existing.has('user_agent')) {
    db.exec('ALTER TABLE auth_sessions ADD COLUMN user_agent TEXT');
  }
  if (!existing.has('ip_address')) {
    db.exec('ALTER TABLE auth_sessions ADD COLUMN ip_address TEXT');
  }
}

export const initDB = () => {
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = NORMAL');
  db.exec(`CREATE TABLE IF NOT EXISTS kv_store (
    namespace TEXT NOT NULL,
    user_id INTEGER NOT NULL,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(namespace, user_id)
)
`);
  db.exec(`CREATE TABLE IF NOT EXISTS auth_sessions (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    token TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_used_at TEXT,
    expires_at TEXT,
    remember_me INTEGER NOT NULL DEFAULT 1,
    user_agent TEXT,
    ip_address TEXT
)`);
  ensureAuthSessionsColumns();
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_auth_sessions_token ON auth_sessions(token)`);
  db.exec(`CREATE TABLE IF NOT EXISTS auth_passkeys (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    public_key TEXT NOT NULL,
    counter INTEGER NOT NULL DEFAULT 0,
    device_type TEXT NOT NULL DEFAULT 'singleDevice',
    backed_up INTEGER NOT NULL DEFAULT 0,
    transports_json TEXT NOT NULL DEFAULT '[]',
    aaguid TEXT,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_used_at TEXT
)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_auth_passkeys_user_id ON auth_passkeys(user_id)`);
  db.exec(`
CREATE TABLE IF NOT EXISTS auth_users (
    user_id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
    username TEXT NOT NULL,
    hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
)
`);
  db.exec(`
CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    type TEXT NOT NULL,
    read INTEGER NOT NULL DEFAULT 0,
    data TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
)
`);
  db.exec(`
CREATE TABLE IF NOT EXISTS indexer_availability (
    id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
    indexer_scope TEXT NOT NULL,
    media_type TEXT NOT NULL,
    tmdb_id INTEGER NOT NULL,
    status TEXT NOT NULL,
    result_count INTEGER NOT NULL DEFAULT 0,
    max_seeders INTEGER,
    qualities_json TEXT NOT NULL DEFAULT '[]',
    languages_json TEXT NOT NULL DEFAULT '[]',
    seasons_json TEXT,
    releases_meta_json TEXT NOT NULL DEFAULT '[]',
    source TEXT NOT NULL DEFAULT 'manual_search',
    title TEXT,
    poster_path TEXT,
    release_year INTEGER,
    vote_average REAL,
    genres_json TEXT,
    last_checked_at TEXT NOT NULL,
    expires_at TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(indexer_scope, media_type, tmdb_id)
)
`);
  db.exec(`
CREATE INDEX IF NOT EXISTS idx_indexer_availability_lookup
    ON indexer_availability(indexer_scope, media_type, tmdb_id)
`);
  db.exec(`
CREATE INDEX IF NOT EXISTS idx_indexer_availability_catalog
    ON indexer_availability(indexer_scope, status, media_type, updated_at)
`);
  db.exec(`
CREATE TABLE IF NOT EXISTS imdb_tmdb_map (
    imdb_id TEXT NOT NULL,
    media_type TEXT NOT NULL,
    tmdb_id INTEGER NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (imdb_id, media_type)
)
`);
  const adminUser = getUser(1);
  if (!adminUser) {
    const existingAuth = db
      .prepare('SELECT user_id FROM auth_users WHERE username = ?')
      .get('admin');
    if (!existingAuth) {
      const { password } = createUser('admin', 'admin');
      console.info(`Admin user created with password: ${password}`);
    }
  }
};

export const readStore = (namespace: string, userId: number): Record<string, any> | null => {
  const row = db
    .prepare('SELECT value FROM kv_store WHERE namespace = ? AND user_id = ?')
    .get(namespace, userId);
  return row ? JSON.parse(String(row.value)) : null;
};
export const readStores = (namespace: string): Record<string, any>[] => {
  const rows = db.prepare('SELECT value FROM kv_store WHERE namespace = ?').all(namespace);
  return rows.map((row: any) => JSON.parse(String(row.value)));
};

export const writeStore = (namespace: string, userId: number, value: Record<string, any>) => {
  db.prepare(
    `
    INSERT INTO kv_store(namespace, user_id, value, updated_at)
    VALUES(?, ?, ?, datetime('now'))
    ON CONFLICT(namespace, user_id)
    DO UPDATE SET value = excluded.value, updated_at = datetime('now')
  `,
  ).run(namespace, userId, JSON.stringify(value));
};

export function runInTransaction(callback: (db: { writeStore: typeof writeStore }) => any) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = callback({
      writeStore: writeStore,
    });
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback failure and rethrow original error.
    }
    throw error;
  }
}

export function listNamespaces(): { namespace: string }[] {
  const rows = db
    .prepare('SELECT DISTINCT namespace, updated_at FROM kv_store GROUP BY namespace')
    .all();
  return rows.map((row: any) => ({ namespace: row.namespace }));
}

export function listUserStoreEntries(
  userId: number,
): { namespace: string; updatedAt: string; sizeBytes: number }[] {
  const rows = db
    .prepare(
      'SELECT namespace, updated_at, LENGTH(value) AS size_bytes FROM kv_store WHERE user_id = ? ORDER BY namespace ASC',
    )
    .all(userId) as Array<{ namespace: string; updated_at: string; size_bytes: number }>;

  return rows.map((row) => ({
    namespace: row.namespace,
    updatedAt: row.updated_at,
    sizeBytes: Number(row.size_bytes) || 0,
  }));
}

export function deleteStore(namespace: string, userId: number): number {
  const info = db
    .prepare('DELETE FROM kv_store WHERE namespace = ? AND user_id = ?')
    .run(namespace, userId);
  return Number(info.changes) || 0;
}

export function resetDatabase() {
  db.exec('DELETE FROM kv_store');
  db.exec('DELETE FROM auth_sessions');
  db.exec('DELETE FROM auth_passkeys');
  db.exec('DELETE FROM auth_users');
  db.exec('DELETE FROM notifications');
  db.exec('DELETE FROM indexer_availability');
  db.exec('DELETE FROM imdb_tmdb_map');
  db.exec(
    "DELETE FROM sqlite_sequence WHERE name IN ('auth_users', 'notifications', 'indexer_availability')",
  );
  const { password } = createUser('admin', 'admin');
  console.info(`Admin user created with password: ${password}`);
}

export type ManagedTableName =
  | 'indexer_availability'
  | 'imdb_tmdb_map'
  | 'kv_store'
  | 'notifications'
  | 'auth_users'
  | 'auth_sessions'
  | 'auth_passkeys';

interface TableSpec {
  columns: string[];
  searchColumns: string[];
  deletable: boolean;
  primaryKey: string | null;
  countSql: string;
  selectSql: string;
  orderBySql: string;
  deleteSql: string | null;
}

const MANAGED_TABLES: Record<ManagedTableName, TableSpec> = {
  indexer_availability: {
    columns: [
      'id',
      'media_type',
      'tmdb_id',
      'title',
      'release_year',
      'status',
      'result_count',
      'max_seeders',
      'qualities_json',
      'languages_json',
      'source',
      'last_checked_at',
    ],
    searchColumns: ['title', 'CAST(tmdb_id AS TEXT)', 'status', 'media_type', 'source'],
    deletable: true,
    primaryKey: 'id',
    countSql: 'SELECT COUNT(*) AS cnt FROM indexer_availability',
    selectSql:
      'SELECT id, media_type, tmdb_id, title, release_year, status, result_count, max_seeders, qualities_json, languages_json, source, last_checked_at FROM indexer_availability',
    orderBySql: 'ORDER BY last_checked_at DESC, id DESC LIMIT ? OFFSET ?',
    deleteSql: 'DELETE FROM indexer_availability WHERE id = ?',
  },
  imdb_tmdb_map: {
    columns: ['imdb_id', 'media_type', 'tmdb_id', 'updated_at'],
    searchColumns: ['imdb_id', 'media_type', 'CAST(tmdb_id AS TEXT)'],
    deletable: true,
    primaryKey: 'imdb_id',
    countSql: 'SELECT COUNT(*) AS cnt FROM imdb_tmdb_map',
    selectSql: 'SELECT imdb_id, media_type, tmdb_id, updated_at FROM imdb_tmdb_map',
    orderBySql: 'ORDER BY updated_at DESC LIMIT ? OFFSET ?',
    deleteSql: 'DELETE FROM imdb_tmdb_map WHERE imdb_id = ?',
  },
  kv_store: {
    columns: ['namespace', 'user_id', 'updated_at'],
    searchColumns: ['namespace', 'CAST(user_id AS TEXT)'],
    deletable: false,
    primaryKey: null,
    countSql: 'SELECT COUNT(*) AS cnt FROM kv_store',
    selectSql: 'SELECT namespace, user_id, updated_at FROM kv_store',
    orderBySql: 'ORDER BY updated_at DESC LIMIT ? OFFSET ?',
    deleteSql: null,
  },
  notifications: {
    columns: ['id', 'user_id', 'title', 'message', 'type', 'read', 'created_at'],
    searchColumns: ['title', 'message', 'type'],
    deletable: true,
    primaryKey: 'id',
    countSql: 'SELECT COUNT(*) AS cnt FROM notifications',
    selectSql: 'SELECT id, user_id, title, message, type, read, created_at FROM notifications',
    orderBySql: 'ORDER BY id DESC LIMIT ? OFFSET ?',
    deleteSql: 'DELETE FROM notifications WHERE id = ?',
  },
  auth_users: {
    columns: ['user_id', 'username', 'updated_at'],
    searchColumns: ['username', 'CAST(user_id AS TEXT)'],
    deletable: false,
    primaryKey: null,
    countSql: 'SELECT COUNT(*) AS cnt FROM auth_users',
    selectSql: 'SELECT user_id, username, updated_at FROM auth_users',
    orderBySql: 'ORDER BY user_id ASC LIMIT ? OFFSET ?',
    deleteSql: null,
  },
  auth_sessions: {
    columns: ['id', 'user_id', 'created_at', 'last_used_at', 'expires_at', 'remember_me'],
    searchColumns: ['id', 'CAST(user_id AS TEXT)'],
    deletable: true,
    primaryKey: 'id',
    countSql: 'SELECT COUNT(*) AS cnt FROM auth_sessions',
    selectSql:
      'SELECT id, user_id, created_at, last_used_at, expires_at, remember_me FROM auth_sessions',
    orderBySql: 'ORDER BY created_at DESC LIMIT ? OFFSET ?',
    deleteSql: 'DELETE FROM auth_sessions WHERE id = ?',
  },
  auth_passkeys: {
    columns: ['id', 'user_id', 'name', 'device_type', 'backed_up', 'created_at', 'last_used_at'],
    searchColumns: ['id', 'name', 'CAST(user_id AS TEXT)'],
    deletable: true,
    primaryKey: 'id',
    countSql: 'SELECT COUNT(*) AS cnt FROM auth_passkeys',
    selectSql:
      'SELECT id, user_id, name, device_type, backed_up, created_at, last_used_at FROM auth_passkeys',
    orderBySql: 'ORDER BY created_at DESC LIMIT ? OFFSET ?',
    deleteSql: 'DELETE FROM auth_passkeys WHERE id = ?',
  },
};

export function isManagedTableName(name: string): name is ManagedTableName {
  return Object.hasOwn(MANAGED_TABLES, name);
}

export function getDatabaseFileSizeBytes(): number {
  let total = 0;
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      total += statSync(`${config.databasePath}${suffix}`).size;
    } catch {
      // File may not exist
    }
  }
  return total;
}

export function getDatabaseOverview() {
  const tableNames = Object.keys(MANAGED_TABLES) as ManagedTableName[];
  const tables = tableNames.map((name) => {
    const spec = MANAGED_TABLES[name];
    const row = db.prepare(spec.countSql).get() as { cnt: number };
    return {
      name,
      rowCount: Number(row?.cnt) || 0,
      deletable: spec.deletable,
      primaryKey: spec.primaryKey,
    };
  });

  return {
    fileSizeBytes: getDatabaseFileSizeBytes(),
    tables,
  };
}

export function browseDatabaseTable(
  table: ManagedTableName,
  options: { page?: number; limit?: number; q?: string } = {},
) {
  const spec = MANAGED_TABLES[table];
  const page = Math.max(1, Number(options.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(options.limit) || 25));
  const offset = (page - 1) * limit;
  const search = String(options.q || '').trim();

  let whereSql = '';
  const params: Array<string | number> = [];
  if (search && spec.searchColumns.length > 0) {
    const likePattern = `%${search}%`;
    const conditions = spec.searchColumns.map((col) => `${col} LIKE ?`).join(' OR ');
    whereSql = `WHERE (${conditions})`;
    for (const _col of spec.searchColumns) {
      params.push(likePattern);
    }
  }

  const countQuery = whereSql ? `${spec.countSql} ${whereSql}` : spec.countSql;
  const countRow = db.prepare(countQuery).get(...params) as { cnt: number };
  const total = Number(countRow?.cnt) || 0;
  const totalPages = Math.max(1, Math.ceil(total / limit));

  const selectQuery = whereSql
    ? `${spec.selectSql} ${whereSql} ${spec.orderBySql}`
    : `${spec.selectSql} ${spec.orderBySql}`;
  const rows = db.prepare(selectQuery).all(...params, limit, offset);

  return {
    table,
    columns: spec.columns,
    deletable: spec.deletable,
    primaryKey: spec.primaryKey,
    rows,
    page,
    limit,
    total,
    totalPages,
  };
}

export function deleteDatabaseRow(table: ManagedTableName, rowId: string): number {
  const spec = MANAGED_TABLES[table];
  if (!spec.deletable || !spec.deleteSql) {
    return 0;
  }
  const info = db.prepare(spec.deleteSql).run(rowId);
  return Number(info.changes) || 0;
}

export function vacuumDatabase(): { fileSizeBytes: number } {
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  db.exec('VACUUM');
  return { fileSizeBytes: getDatabaseFileSizeBytes() };
}

export function checkpointDatabase(): void {
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
}
