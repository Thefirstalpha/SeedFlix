import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { initDB, resetDatabase } from '../../../server/modules/db';
import {
  configureFtp,
  downloadToStream,
  getFileSize,
  getFtpSettings,
  getLastModified,
  getStorageUsage,
  listDirectory,
  makeDirectory,
  moveBatch,
  removeBatch,
  removeDirectory,
  removeFile,
  rename,
  testFtpConnection,
  testFtpConnectionWithSettings,
  transcodeToStream,
  uploadFromStream,
} from '../../../server/modules/ftp';
import { createUser, updateUser } from '../../../server/modules/user';
import { FtpSettings } from '../../../common/settings';

let mockAccessReject = false;
let mockListReject = false;
let mockDownloadToReject = false;
let mockRemoveRejectPaths = new Set<string>();
let mockRenameRejectPaths = new Set<string>();

let mockSftpConnectReject = false;
let mockSftpListReject = false;
let mockSftpReadReject = false;
let mockSftpRemoveRejectPaths = new Set<string>();
let mockSftpRenameRejectPaths = new Set<string>();
let lastSftpConnectConfig: any = null;
let lastSftpReadOptions: any = null;

let mockSpawnExitCode = 0;

class MockSpawnProcess extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new EventEmitter();
  kill = vi.fn();
  killed = false;
}

const mockSpawnProcess = new MockSpawnProcess();

vi.mock('node:child_process', () => ({
  spawn: vi.fn().mockImplementation((_cmd: string, args: string[]) => {
    mockSpawnProcess.removeAllListeners();
    mockSpawnProcess.stdin = new PassThrough();
    mockSpawnProcess.stdout = new PassThrough();
    mockSpawnProcess.stderr = new EventEmitter();
    mockSpawnProcess.kill = vi.fn();
    mockSpawnProcess.killed = false;
    // For local file input (not pipe:0), emit close on next tick
    if (!args.includes('pipe:0')) {
      setTimeout(() => {
        if (mockSpawnExitCode !== 0) {
          mockSpawnProcess.stderr.emit('data', Buffer.from('local ffmpeg error'));
        }
        mockSpawnProcess.emit('close', mockSpawnExitCode);
      }, 5);
    }
    return mockSpawnProcess;
  }),
}));

vi.mock('ssh2-sftp-client', () => {
  class MockSftpClient {
    connect = vi.fn().mockImplementation(async (cfg: any) => {
      lastSftpConnectConfig = cfg;
      if (mockSftpConnectReject) {
        throw new Error('SFTP auth failed');
      }
    });
    list = vi.fn().mockImplementation(async (remotePath: string) => {
      if (mockSftpListReject) {
        throw new Error('SFTP list failed');
      }
      if (remotePath && remotePath.includes('series_folder')) {
        return [{ name: 'ep1.mkv', type: '-', size: 2048, modifyTime: 1704067200000 }];
      }
      return [
        { name: 'movie.mkv', type: '-', size: 4096, modifyTime: 1704067200000 },
        { name: 'series_folder', type: 'd', size: 0, modifyTime: 1704067200000 },
        { name: 'link.mkv', type: 'l', size: 0, modifyTime: 1704067200000 },
      ];
    });
    mkdir = vi.fn().mockResolvedValue('ok');
    delete = vi.fn().mockImplementation(async (p: string) => {
      if (mockSftpRemoveRejectPaths.has(p)) {
        throw new Error(`Cannot delete ${p}`);
      }
      return 'ok';
    });
    rmdir = vi.fn().mockImplementation(async (p: string) => {
      if (mockSftpRemoveRejectPaths.has(p)) {
        throw new Error(`Cannot rmdir ${p}`);
      }
      return 'ok';
    });
    rename = vi.fn().mockImplementation(async (from: string) => {
      if (mockSftpRenameRejectPaths.has(from)) {
        throw new Error(`Cannot rename ${from}`);
      }
      return 'ok';
    });
    stat = vi.fn().mockResolvedValue({
      size: 4096,
      modifyTime: 1704067200000,
    });
    createReadStream = vi.fn().mockImplementation((_p: string, opts?: any) => {
      lastSftpReadOptions = opts;
      if (mockSftpReadReject) {
        const s = new Readable({
          read() {
            this.destroy(new Error('SFTP read failed'));
          },
        });
        return s;
      }
      return Readable.from([Buffer.from('sftp-chunk-data')]);
    });
    put = vi.fn().mockResolvedValue('ok');
    end = vi.fn().mockResolvedValue(true);
  }
  return { default: MockSftpClient };
});

vi.mock('basic-ftp', () => {
  class MockClient {
    ftp = { verbose: false };
    access = vi.fn().mockImplementation(async () => {
      if (mockAccessReject) {
        throw new Error('Access denied');
      }
    });
    list = vi.fn().mockImplementation(async (remotePath?: string) => {
      if (mockListReject) {
        throw new Error('List failed');
      }
      if (remotePath && remotePath.includes('series_folder')) {
        return [{ name: 'episode.mkv', isDirectory: false, size: 524288 }];
      }
      return [
        { name: 'movie.mkv', isDirectory: false, size: 1048576 },
        { name: 'series_folder', isDirectory: true, size: 0 },
      ];
    });
    ensureDir = vi.fn().mockResolvedValue(undefined);
    remove = vi.fn().mockImplementation(async (p: string) => {
      if (mockRemoveRejectPaths.has(p)) {
        throw new Error(`Cannot remove ${p}`);
      }
    });
    removeDir = vi.fn().mockImplementation(async (p: string) => {
      if (mockRemoveRejectPaths.has(p)) {
        throw new Error(`Cannot remove dir ${p}`);
      }
    });
    rename = vi.fn().mockImplementation(async (from: string) => {
      if (mockRenameRejectPaths.has(from)) {
        throw new Error(`Cannot rename ${from}`);
      }
    });
    size = vi.fn().mockResolvedValue(1048576);
    lastMod = vi.fn().mockResolvedValue(new Date('2024-01-01T00:00:00.000Z'));
    downloadTo = vi.fn().mockImplementation(async (dest: any) => {
      if (mockDownloadToReject) {
        throw new Error('Download failed');
      }
      if (dest && typeof dest.write === 'function') {
        dest.write(Buffer.from('video-data-chunk'));
      }
    });
    uploadFrom = vi.fn().mockResolvedValue(undefined);
    close = vi.fn();
  }
  return { Client: MockClient };
});

describe('ftp module', () => {
  let userId: number;
  const sampleFtpSettings: FtpSettings = {
    host: 'ftp.example.com',
    port: 21,
    secure: false,
    authRequired: true,
    username: 'ftp_user',
    password: 'ftp_password',
    rootFolder: '/downloads',
    storageLimit: 50,
  };

  beforeAll(() => {
    initDB();
  });

  beforeEach(() => {
    resetDatabase();
    vi.clearAllMocks();
    mockAccessReject = false;
    mockListReject = false;
    mockDownloadToReject = false;
    mockRemoveRejectPaths = new Set();
    mockRenameRejectPaths = new Set();
    mockSftpConnectReject = false;
    mockSftpListReject = false;
    mockSftpReadReject = false;
    mockSftpRemoveRejectPaths = new Set();
    mockSftpRenameRejectPaths = new Set();
    lastSftpConnectConfig = null;
    lastSftpReadOptions = null;
    mockSpawnExitCode = 0;

    const { user } = createUser('ftpUser');
    userId = user.id;
  });

  describe('Configuration & Settings', () => {
    it('should throw error when getFtpSettings is called on non-existent user', () => {
      expect(() => getFtpSettings(999999)).toThrow('User not found');
    });

    it('should throw error when configureFtp is called on non-existent user', async () => {
      await expect(configureFtp(999999, sampleFtpSettings)).rejects.toThrow('User not found');
    });

    it('should throw error when getFtpSettings is called on unconfigured user', () => {
      expect(() => getFtpSettings(userId)).toThrow('FTP non configuré');
    });

    it('should configure and retrieve FTP settings for a user', async () => {
      await configureFtp(userId, sampleFtpSettings);
      const settings = getFtpSettings(userId);
      expect(settings).toEqual(sampleFtpSettings);
    });
  });

  describe('FTP Operations & Connection Tests', () => {
    beforeEach(() => {
      const user = createUser('userConfiguredFtp').user;
      userId = user.id;
      user.settings.ftp = sampleFtpSettings;
      updateUser(user);
    });

    it('should test FTP connection with anonymous settings and return ok', async () => {
      const anonSettings: FtpSettings = {
        host: 'ftp.anon.com',
        port: 21,
        secure: true,
        authRequired: false,
        username: '',
        password: '',
        rootFolder: '',
        storageLimit: null,
      };
      const result = await testFtpConnectionWithSettings(anonSettings);
      expect(result).toEqual({ ok: true });
    });

    it('should handle access failure during testFtpConnectionWithSettings', async () => {
      mockAccessReject = true;
      await expect(testFtpConnectionWithSettings(sampleFtpSettings)).rejects.toThrow(
        'Access denied',
      );
    });

    it('should handle list failure during testFtpConnectionWithSettings', async () => {
      mockListReject = true;
      const result = await testFtpConnectionWithSettings(sampleFtpSettings);
      expect(result.ok).toBe(false);
      expect(result.error).toBe('List failed');
    });

    it('should test FTP connection for configured user and handle failure', async () => {
      const success = await testFtpConnection(userId);
      expect(success).toEqual({ ok: true });

      mockListReject = true;
      const failure = await testFtpConnection(userId);
      expect(failure.ok).toBe(false);
      expect(failure.error).toBe('List failed');
    });

    it('should list directory contents', async () => {
      const items = await listDirectory(userId, '/downloads');
      expect(items).toHaveLength(2);
      expect(items[0].name).toBe('movie.mkv');
    });

    it('should create directory with makeDirectory', async () => {
      await expect(makeDirectory(userId, '/downloads/new_folder')).resolves.not.toThrow();
    });

    it('should remove file and directory', async () => {
      await expect(removeFile(userId, '/downloads/movie.mkv')).resolves.not.toThrow();
      await expect(removeDirectory(userId, '/downloads/series_folder')).resolves.not.toThrow();
    });

    it('should rename file or folder', async () => {
      await expect(
        rename(userId, '/downloads/old.mkv', '/downloads/new.mkv'),
      ).resolves.not.toThrow();
    });

    it('should execute batch removals and track failed items', async () => {
      mockRemoveRejectPaths.add('/downloads/fail.mkv');
      mockRemoveRejectPaths.add('/downloads/fail_dir');

      const result = await removeBatch(userId, [
        { path: '/downloads/f1.mkv', isDirectory: false },
        { path: '/downloads/dir1', isDirectory: true },
        { path: '/downloads/fail.mkv', isDirectory: false },
        { path: '/downloads/fail_dir', isDirectory: true },
      ]);

      expect(result.failed).toHaveLength(2);
      expect(result.failed[0].path).toBe('/downloads/fail.mkv');
      expect(result.failed[1].path).toBe('/downloads/fail_dir');
    });

    it('should execute batch moves with and without trailing slash on destination', async () => {
      mockRenameRejectPaths.add('/downloads/fail.mkv');

      const result1 = await moveBatch(
        userId,
        ['/downloads/f1.mkv', '/downloads/fail.mkv'],
        '/archive/',
      );
      expect(result1.failed).toHaveLength(1);
      expect(result1.failed[0].path).toBe('/downloads/fail.mkv');

      const result2 = await moveBatch(userId, ['/downloads/f2.mkv'], '/archive');
      expect(result2.failed).toHaveLength(0);
    });

    it('should get file size and last modified date', async () => {
      const size = await getFileSize(userId, '/downloads/movie.mkv');
      expect(size).toBe(1048576);

      const lastMod = await getLastModified(userId, '/downloads/movie.mkv');
      expect(lastMod).toEqual(new Date('2024-01-01T00:00:00.000Z'));
    });

    it('should calculate storage usage with rootFolder and storageLimit', async () => {
      const storage = await getStorageUsage(userId);
      expect(storage.limit).toBe(50 * 1024 * 1024 * 1024);
      expect(storage.used).toBe(1048576 + 524288);
    });

    it('should calculate storage usage when storageLimit is null and rootFolder is default', async () => {
      const user = createUser('userUnlimitedFtp').user;
      user.settings.ftp = {
        host: 'ftp.example.com',
        port: 21,
        secure: false,
        authRequired: false,
        username: '',
        password: '',
        rootFolder: '',
        storageLimit: null,
      };
      updateUser(user);

      const storage = await getStorageUsage(user.id);
      expect(storage.limit).toBeNull();
      expect(storage.used).toBeDefined();
    });

    it('should upload from stream to remote path', async () => {
      const source = new PassThrough();
      source.end(Buffer.from('sample upload data'));

      await expect(uploadFromStream(userId, source, '/uploads/test.txt')).resolves.not.toThrow();
    });

    it('should download to stream without maxBytes and handle dest close event', async () => {
      const pass = new PassThrough();
      await downloadToStream(userId, '/downloads/movie.mkv', pass, 0);

      // Verify dest close handler
      pass.emit('close');
    });

    it('should download to stream with maxBytes (ByteLimitTransform)', async () => {
      const pass = new PassThrough();
      let receivedBytes = 0;
      pass.on('data', (chunk) => {
        receivedBytes += chunk.length;
      });

      await downloadToStream(userId, '/downloads/movie.mkv', pass, 0, 5);
      expect(receivedBytes).toBeLessThanOrEqual(5);
    });

    it('should ignore errors in downloadToStream when dest is already destroyed or ended', async () => {
      mockDownloadToReject = true;
      const pass = new PassThrough();
      pass.destroy();

      await expect(
        downloadToStream(userId, '/downloads/movie.mkv', pass, 0),
      ).resolves.not.toThrow();
    });

    it('should rethrow error in downloadToStream when dest is active', async () => {
      mockDownloadToReject = true;
      const pass = new PassThrough();

      await expect(
        downloadToStream(userId, '/downloads/movie.mkv', pass, 0),
      ).rejects.toThrow('Download failed');
    });

    it('should transcode to stream with startTime and forceTranscode', async () => {
      const dest = new PassThrough();
      await expect(
        transcodeToStream(userId, '/downloads/movie.mkv', dest, {
          startTime: 30,
          forceTranscode: true,
        }),
      ).resolves.not.toThrow();

      // Trigger cleanup handlers
      dest.emit('close');
      dest.emit('error', new Error('stream error'));
    });

    it('should transcode to stream without startTime and copy mode', async () => {
      const dest = new PassThrough();
      await expect(
        transcodeToStream(userId, '/downloads/movie.mkv', dest, {
          startTime: 0,
          forceTranscode: false,
        }),
      ).resolves.not.toThrow();
    });

    it('should handle transcode failure when downloadTo fails', async () => {
      mockDownloadToReject = true;
      const dest = new PassThrough();

      // Send stderr data from ffmpeg
      mockSpawnProcess.stderr.emit('data', Buffer.from('ffmpeg codec error'));

      await expect(
        transcodeToStream(userId, '/downloads/movie.mkv', dest),
      ).rejects.toThrow('Transcode error');
    });
  });

  describe('SFTP Operations', () => {
    const sampleSftpSettings: FtpSettings = {
      protocol: 'sftp',
      host: 'sftp.example.com',
      port: 22,
      secure: false,
      authRequired: true,
      username: 'sftp_user',
      password: 'sftp_password',
      rootFolder: '/data',
      storageLimit: 100,
    };

    beforeEach(() => {
      const user = createUser('userConfiguredSftp').user;
      userId = user.id;
      user.settings.ftp = sampleSftpSettings;
      updateUser(user);
    });

    it('should test SFTP connection with password and with private key + passphrase', async () => {
      const okRes = await testFtpConnectionWithSettings(sampleSftpSettings);
      expect(okRes).toEqual({ ok: true });
      expect(lastSftpConnectConfig).toMatchObject({
        host: 'sftp.example.com',
        port: 22,
        username: 'sftp_user',
        password: 'sftp_password',
      });

      const keySettings: FtpSettings = {
        ...sampleSftpSettings,
        password: undefined,
        privateKey: '-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----',
        passphrase: 'secret',
      };
      const keyRes = await testFtpConnectionWithSettings(keySettings);
      expect(keyRes).toEqual({ ok: true });
      expect(lastSftpConnectConfig.privateKey).toContain('OPENSSH PRIVATE KEY');
      expect(lastSftpConnectConfig.passphrase).toBe('secret');
    });

    it('should handle SFTP connection and list errors', async () => {
      mockSftpConnectReject = true;
      const failConnect = await testFtpConnectionWithSettings(sampleSftpSettings);
      expect(failConnect).toEqual({ ok: false, error: 'SFTP auth failed' });

      mockSftpConnectReject = false;
      mockSftpListReject = true;
      const failList = await testFtpConnection(userId);
      expect(failList).toEqual({ ok: false, error: 'SFTP list failed' });
    });

    it('should list, mkdir, remove, rename, batch delete/move, stat and compute storage over SFTP', async () => {
      const items = await listDirectory(userId, '/data');
      expect(items).toHaveLength(3);
      expect(items[0]).toMatchObject({ name: 'movie.mkv', isFile: true, isDirectory: false, type: 1 });
      expect(items[1]).toMatchObject({ name: 'series_folder', isDirectory: true, type: 2 });
      expect(items[2]).toMatchObject({ name: 'link.mkv', isSymbolicLink: true, type: 3 });

      await expect(makeDirectory(userId, '/data/new')).resolves.not.toThrow();
      await expect(removeFile(userId, '/data/movie.mkv')).resolves.not.toThrow();
      await expect(removeDirectory(userId, '/data/series_folder')).resolves.not.toThrow();
      await expect(rename(userId, '/data/a.mkv', '/data/b.mkv')).resolves.not.toThrow();

      mockSftpRemoveRejectPaths.add('/data/bad.mkv');
      const batchDel = await removeBatch(userId, [
        { path: '/data/ok.mkv', isDirectory: false },
        { path: '/data/dir', isDirectory: true },
        { path: '/data/bad.mkv', isDirectory: false },
      ]);
      expect(batchDel.failed).toHaveLength(1);
      expect(batchDel.failed[0].path).toBe('/data/bad.mkv');

      mockSftpRenameRejectPaths.add('/data/fail.mkv');
      const batchMove = await moveBatch(userId, ['/data/ok.mkv', '/data/fail.mkv'], '/archive');
      expect(batchMove.failed).toHaveLength(1);

      expect(await getFileSize(userId, '/data/movie.mkv')).toBe(4096);
      expect(await getLastModified(userId, '/data/movie.mkv')).toEqual(new Date(1704067200000));

      const usage = await getStorageUsage(userId);
      expect(usage.used).toBe(4096 + 2048);
      expect(usage.limit).toBe(100 * 1024 * 1024 * 1024);
    });

    it('should download, upload and transcode streams over SFTP', async () => {
      const dest = new PassThrough();
      const chunks: Buffer[] = [];
      dest.on('data', (c) => chunks.push(c));

      await downloadToStream(userId, '/data/movie.mkv', dest, 10, 50);
      expect(lastSftpReadOptions).toEqual({ start: 10, end: 59 });
      expect(Buffer.concat(chunks).toString()).toBe('sftp-chunk-data');

      const uploadSrc = Readable.from([Buffer.from('upload-payload')]);
      await expect(uploadFromStream(userId, uploadSrc, '/data/up.txt')).resolves.not.toThrow();

      const transcodeDest = new PassThrough();
      await expect(transcodeToStream(userId, '/data/movie.mkv', transcodeDest)).resolves.not.toThrow();

      mockSftpReadReject = true;
      const errDest = new PassThrough();
      await expect(downloadToStream(userId, '/data/movie.mkv', errDest)).rejects.toThrow(
        'SFTP read failed',
      );
    });
  });

  describe('Local Storage Operations', () => {
    let tempRoot: string;

    beforeEach(async () => {
      tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'seedflix-local-test-'));
      await fs.writeFile(path.join(tempRoot, 'hello.txt'), '0123456789abcdef');
      await fs.mkdir(path.join(tempRoot, 'sub'));
      await fs.writeFile(path.join(tempRoot, 'sub', 'nested.bin'), Buffer.alloc(128, 1));

      const user = createUser('userConfiguredLocal').user;
      userId = user.id;
      user.settings.ftp = {
        protocol: 'local',
        host: '',
        port: 0,
        secure: false,
        authRequired: false,
        username: undefined,
        password: undefined,
        rootFolder: tempRoot,
        storageLimit: 10,
      };
      updateUser(user);
    });

    afterEach(async () => {
      if (tempRoot) {
        await fs.rm(tempRoot, { recursive: true, force: true });
      }
    });

    it('should test local directory connection and reject invalid paths', async () => {
      expect(await testFtpConnection(userId)).toEqual({ ok: true });

      const missing = await testFtpConnectionWithSettings({
        protocol: 'local',
        host: '',
        port: 0,
        secure: false,
        authRequired: false,
        username: undefined,
        password: undefined,
        rootFolder: path.join(tempRoot, 'does-not-exist'),
        storageLimit: null,
      });
      expect(missing.ok).toBe(false);

      const notADir = await testFtpConnectionWithSettings({
        protocol: 'local',
        host: '',
        port: 0,
        secure: false,
        authRequired: false,
        username: undefined,
        password: undefined,
        rootFolder: path.join(tempRoot, 'hello.txt'),
        storageLimit: null,
      });
      expect(notADir.ok).toBe(false);
    });

    it('should list, mkdir, rename, move, delete and calculate storage on local filesystem', async () => {
      const items = await listDirectory(userId, tempRoot);
      const names = items.map((i) => i.name).sort();
      expect(names).toEqual(['hello.txt', 'sub']);

      await makeDirectory(userId, path.join(tempRoot, 'created', 'deep'));
      const subItems = await listDirectory(userId, path.join(tempRoot, 'created'));
      expect(subItems.map((i) => i.name)).toEqual(['deep']);

      expect(await getFileSize(userId, path.join(tempRoot, 'hello.txt'))).toBe(16);
      const lastMod = await getLastModified(userId, path.join(tempRoot, 'hello.txt'));
      expect(lastMod).toBeInstanceOf(Date);

      const usage = await getStorageUsage(userId);
      expect(usage.used).toBe(16 + 128);
      expect(usage.limit).toBe(10 * 1024 * 1024 * 1024);

      await rename(userId, path.join(tempRoot, 'hello.txt'), path.join(tempRoot, 'renamed.txt'));
      const moveRes = await moveBatch(userId, [path.join(tempRoot, 'renamed.txt')], path.join(tempRoot, 'sub'));
      expect(moveRes.failed).toHaveLength(0);

      const delRes = await removeBatch(userId, [
        { path: path.join(tempRoot, 'sub', 'renamed.txt'), isDirectory: false },
        { path: path.join(tempRoot, 'created'), isDirectory: true },
      ]);
      expect(delRes.failed).toHaveLength(0);

      await expect(removeDirectory(userId, tempRoot)).rejects.toThrow(
        'Impossible de supprimer le dossier racine',
      );
    });

    it('should stream byte ranges, upload files and transcode local files', async () => {
      const dest = new PassThrough();
      const chunks: Buffer[] = [];
      dest.on('data', (c) => chunks.push(c));

      await downloadToStream(userId, path.join(tempRoot, 'hello.txt'), dest, 4, 6);
      expect(Buffer.concat(chunks).toString()).toBe('456789');

      const uploadSrc = Readable.from([Buffer.from('uploaded-local-content')]);
      await uploadFromStream(userId, uploadSrc, path.join(tempRoot, 'up', 'file.txt'));
      const written = await fs.readFile(path.join(tempRoot, 'up', 'file.txt'), 'utf-8');
      expect(written).toBe('uploaded-local-content');

      const transcodeDest = new PassThrough();
      await expect(
        transcodeToStream(userId, path.join(tempRoot, 'hello.txt'), transcodeDest, { startTime: 10 }),
      ).resolves.not.toThrow();

      const transcodeErrDest = new PassThrough();
      await expect(
        transcodeToStream(userId, path.join(tempRoot, 'missing-file.mkv'), transcodeErrDest),
      ).rejects.toThrow('Transcode error');
    });

    it('should block path traversal outside local rootFolder', async () => {
      await expect(listDirectory(userId, '../../etc')).rejects.toThrow(
        'Accès refusé : chemin en dehors du dossier racine',
      );
      await expect(removeFile(userId, '../outside.txt')).rejects.toThrow(
        'Accès refusé : chemin en dehors du dossier racine',
      );
      await expect(listDirectory(userId, 'bad\0path')).rejects.toThrow(
        'Accès refusé : chemin invalide',
      );
    });

    it('should reject invalid SFTP host/port and invalid local rootFolder configurations', async () => {
      const badHost = await testFtpConnectionWithSettings({
        protocol: 'sftp',
        host: 'invalid host;rm -rf /',
        port: 22,
        secure: false,
        authRequired: true,
        username: 'u',
        password: 'p',
        rootFolder: '/',
        storageLimit: null,
      });
      expect(badHost.ok).toBe(false);
      expect(badHost.error).toContain('Hôte invalide');

      const badPort = await testFtpConnectionWithSettings({
        protocol: 'sftp',
        host: 'sftp.example.com',
        port: 70000,
        secure: false,
        authRequired: true,
        username: 'u',
        password: 'p',
        rootFolder: '/',
        storageLimit: null,
      });
      expect(badPort.ok).toBe(false);
      expect(badPort.error).toContain('Port invalide');

      const emptyRoot = await testFtpConnectionWithSettings({
        protocol: 'local',
        host: '',
        port: 0,
        secure: false,
        authRequired: false,
        username: undefined,
        password: undefined,
        rootFolder: '',
        storageLimit: null,
      });
      expect(emptyRoot.ok).toBe(false);
      expect(emptyRoot.error).toContain('Dossier racine local non configuré');

      const traversalRoot = await testFtpConnectionWithSettings({
        protocol: 'local',
        host: '',
        port: 0,
        secure: false,
        authRequired: false,
        username: undefined,
        password: undefined,
        rootFolder: '/data/../etc',
        storageLimit: null,
      });
      expect(traversalRoot.ok).toBe(false);
      expect(traversalRoot.error).toContain('chemin racine invalide');

      const prevBase = process.env.LOCAL_STORAGE_BASE;
      process.env.LOCAL_STORAGE_BASE = path.join(tempRoot, 'sub');
      try {
        const outsideBase = await testFtpConnectionWithSettings({
          protocol: 'local',
          host: '',
          port: 0,
          secure: false,
          authRequired: false,
          username: undefined,
          password: undefined,
          rootFolder: tempRoot,
          storageLimit: null,
        });
        expect(outsideBase.ok).toBe(false);
        expect(outsideBase.error).toContain('en dehors du dossier autorisé');
      } finally {
        if (prevBase === undefined) {
          delete process.env.LOCAL_STORAGE_BASE;
        } else {
          process.env.LOCAL_STORAGE_BASE = prevBase;
        }
      }
    });
  });
});
