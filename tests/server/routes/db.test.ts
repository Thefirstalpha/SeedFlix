import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { initDB, readStore, resetDatabase, writeStore } from '../../../server/modules/db';
import { recordAvailabilityFromResults } from '../../../server/modules/availabilityCache';
import { router as dbRouter } from '../../../server/routes/db';
import { createSessionCookie, createTestApp } from './testApp';

describe('Route: /api/settings/database', () => {
  const app = createTestApp(dbRouter, '/api/settings/database');

  beforeAll(() => {
    initDB();
  });

  beforeEach(() => {
    resetDatabase();
  });

  it('should list database namespaces for admin', async () => {
    writeStore('ns1', 1, { a: 1 });
    const adminCookie = createSessionCookie(1);

    const res = await request(app)
      .get('/api/settings/database')
      .set('Cookie', adminCookie);

    expect(res.status).toBe(200);
    expect(res.body.namespaces).toBeDefined();
  });

  it('should read store entry by userId and namespace', async () => {
    writeStore('config_test', 1, { enabled: true });
    const adminCookie = createSessionCookie(1);

    const res = await request(app)
      .get('/api/settings/database/1/config_test')
      .set('Cookie', adminCookie);

    expect(res.status).toBe(200);
    expect(res.body.enabled).toBe(true);
  });

  it('should return 404 when reading non-existing entry', async () => {
    const adminCookie = createSessionCookie(1);

    const res = await request(app)
      .get('/api/settings/database/1/non_existing')
      .set('Cookie', adminCookie);

    expect(res.status).toBe(404);
  });

  it('should update store entry by userId and namespace', async () => {
    const adminCookie = createSessionCookie(1);

    const res = await request(app)
      .put('/api/settings/database/1/test_ns')
      .set('Cookie', adminCookie)
      .send({ value: JSON.stringify({ updated: true, version: 2 }) });

    expect(res.status).toBe(200);
    expect(readStore('test_ns', 1)).toEqual({ updated: true, version: 2 });
  });

  it('should return database overview, browse/search tables, delete row, vacuum, and export', async () => {
    const adminCookie = createSessionCookie(1);
    recordAvailabilityFromResults({
      indexerUrl: 'https://idx.test',
      mediaType: 'movie',
      tmdbId: 550,
      results: [
        {
          title: 'Fight.Club.1999.1080p',
          link: 'https://idx/1',
          guid: 'g-550',
          quality: '1080p',
          seeders: 10,
        },
      ],
      source: 'manual_search',
      tmdbMeta: { title: 'Fight Club', releaseYear: 1999 },
    });

    const overviewRes = await request(app)
      .get('/api/settings/database/overview')
      .set('Cookie', adminCookie);
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.ok).toBe(true);
    expect(overviewRes.body.fileSizeBytes).toBeGreaterThan(0);
    const availTable = overviewRes.body.tables.find(
      (t: { name: string }) => t.name === 'indexer_availability',
    );
    expect(availTable?.rowCount).toBe(1);

    const invalidTableRes = await request(app)
      .get('/api/settings/database/tables/sqlite_master')
      .set('Cookie', adminCookie);
    expect(invalidTableRes.status).toBe(400);

    const browseRes = await request(app)
      .get('/api/settings/database/tables/indexer_availability?q=Fight')
      .set('Cookie', adminCookie);
    expect(browseRes.status).toBe(200);
    expect(browseRes.body.total).toBe(1);
    expect(browseRes.body.rows[0].title).toBe('Fight Club');

    const rowId = browseRes.body.rows[0].id;
    const delRes = await request(app)
      .delete(`/api/settings/database/tables/indexer_availability/${rowId}`)
      .set('Cookie', adminCookie);
    expect(delRes.status).toBe(200);
    expect(delRes.body.deleted).toBe(1);

    const vacuumRes = await request(app)
      .post('/api/settings/database/vacuum')
      .set('Cookie', adminCookie);
    expect(vacuumRes.status).toBe(200);
    expect(vacuumRes.body.fileSizeBytes).toBeGreaterThan(0);

    const exportRes = await request(app)
      .get('/api/settings/database/export')
      .set('Cookie', adminCookie);
    expect(exportRes.status).toBe(200);
  });

  it('should list user KV entries and delete a KV entry', async () => {
    const adminCookie = createSessionCookie(1);
    writeStore('kv_alpha', 1, { foo: 'bar' });

    const entriesRes = await request(app)
      .get('/api/settings/database/user-entries/1')
      .set('Cookie', adminCookie);
    expect(entriesRes.status).toBe(200);
    expect(entriesRes.body.ok).toBe(true);
    expect(entriesRes.body.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          namespace: 'kv_alpha',
          sizeBytes: expect.any(Number),
        }),
      ]),
    );

    const delRes = await request(app)
      .delete('/api/settings/database/1/kv_alpha')
      .set('Cookie', adminCookie);
    expect(delRes.status).toBe(200);
    expect(delRes.body.deleted).toBe(1);
    expect(readStore('kv_alpha', 1)).toBeNull();
  });
});

