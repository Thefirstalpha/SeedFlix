import { accessSync, constants, mkdirSync } from 'node:fs';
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
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);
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

export function resetDatabase() {
  db.exec('DELETE FROM kv_store');
  db.exec('DELETE FROM auth_sessions');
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
