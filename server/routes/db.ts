import { Router } from 'express';
import { config } from '../config';
import { authentication, withAdmin } from '../modules/auth';
import {
  browseDatabaseTable,
  checkpointDatabase,
  deleteDatabaseRow,
  deleteStore,
  getDatabaseOverview,
  isManagedTableName,
  listNamespaces,
  listUserStoreEntries,
  readStore,
  vacuumDatabase,
  writeStore,
} from '../modules/db';
import { messages } from '../modules/i18n';

const router = Router();
router.use(authentication);
router.use(withAdmin);

router.get('/', async (_req, res) => {
  res.json({ namespaces: listNamespaces() });
});

router.get('/overview', async (_req, res) => {
  res.json({ ok: true, ...getDatabaseOverview() });
});

router.get('/tables/:table', async (req, res) => {
  const table = String(req.params.table || '').trim();
  if (!isManagedTableName(table)) {
    res.status(400).json({ error: 'Invalid table name' });
    return;
  }
  const page = Number(req.query.page) || 1;
  const limit = Number(req.query.limit) || 25;
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  res.json({ ok: true, ...browseDatabaseTable(table, { page, limit, q }) });
});

router.delete('/tables/:table/:id', async (req, res) => {
  const table = String(req.params.table || '').trim();
  const rowId = String(req.params.id || '').trim();
  if (!isManagedTableName(table) || !rowId) {
    res.status(400).json({ error: 'Invalid table or row id' });
    return;
  }
  const deleted = deleteDatabaseRow(table, rowId);
  res.json({ ok: true, deleted });
});

router.post('/vacuum', async (_req, res) => {
  const result = vacuumDatabase();
  res.json({ ok: true, ...result });
});

router.get('/export', async (_req, res) => {
  checkpointDatabase();
  const timestamp = new Date().toISOString().slice(0, 10);
  res.download(config.databasePath, `seedflix-backup-${timestamp}.db`);
});

router.get('/user-entries/:userid', async (req, res) => {
  const userId = Number(req.params.userid);
  if (Number.isNaN(userId)) {
    res.status(400).json({ error: messages.settings.failedLoadSettings });
    return;
  }
  res.json({ ok: true, entries: listUserStoreEntries(userId) });
});

router.delete('/:userid/:namespace', async (req, res) => {
  const namespace = String(req.params.namespace || '').trim();
  const userId = Number(req.params.userid);
  if (!namespace || Number.isNaN(userId)) {
    res.status(400).json({ error: messages.settings.failedUpdateSettings });
    return;
  }
  const deleted = deleteStore(namespace, userId);
  res.json({ ok: true, deleted });
});

router.get('/:userid/:namespace', async (req, res) => {
  const namespace = String(req.params.namespace || '').trim();
  const userId = Number(req.params.userid);
  if (!namespace || Number.isNaN(userId)) {
    res.status(400).json({ error: messages.settings.failedLoadSettings });
    return;
  }

  const entry = readStore(namespace, userId);
  if (!entry) {
    res.status(404).json({ error: messages.settings.failedLoadSettings });
    return;
  }

  res.json(entry);
});

router.put('/:userid/:namespace', async (req, res) => {
  const namespace = String(req.params.namespace || '').trim();
  const userId = Number(req.params.userid);
  const rawValue = String(req.body?.value || '');

  if (!namespace || !rawValue.trim()) {
    res.status(400).json({ error: messages.settings.failedUpdateSettings });
    return;
  }

  const value = JSON.parse(rawValue);

  const updatedEntry = writeStore(namespace, userId, value);
  res.json(updatedEntry);
});

export { router };
