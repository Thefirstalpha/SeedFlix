import { Client, FileInfo } from 'basic-ftp';
import SftpClient from 'ssh2-sftp-client';
import { spawn } from 'node:child_process';
import { constants as fsConstants, createReadStream, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { FtpSettings, StorageProtocol } from '../../common/settings';
import { getUser, updateUser } from './user';

export interface StorageFileInfo {
  name: string;
  type: number; // 1=file, 2=directory, 3=symlink, 0=unknown
  size: number;
  rawModifiedAt: string;
  isDirectory: boolean;
  isFile: boolean;
  isSymbolicLink: boolean;
}

class ByteLimitTransform extends Transform {
  private bytesWritten = 0;
  constructor(private maxBytes: number) {
    super();
  }

  _transform(
    chunk: Buffer,
    _encoding: string,
    callback: (error?: Error | null, data?: any) => void,
  ) {
    if (this.bytesWritten >= this.maxBytes) {
      callback(null, null);
      this.push(null);
      return;
    }
    const remaining = this.maxBytes - this.bytesWritten;
    if (chunk.length <= remaining) {
      this.bytesWritten += chunk.length;
      callback(null, chunk);
      if (this.bytesWritten >= this.maxBytes) {
        this.push(null);
      }
    } else {
      const slice = chunk.subarray(0, remaining);
      this.bytesWritten += slice.length;
      callback(null, slice);
      this.push(null);
    }
  }
}

function getProtocol(settings: FtpSettings): StorageProtocol {
  if (settings.protocol === 'sftp' || settings.protocol === 'local') {
    return settings.protocol;
  }
  return 'ftp';
}

// ─── Configuration ───────────────────────────────────────────────────────────

export async function configureFtp(userId: number, settings: FtpSettings) {
  const user = getUser(userId);
  if (!user) {
    throw new Error('User not found');
  }
  user.settings.ftp = settings;
  updateUser(user);
}

export function getFtpSettings(userId: number): FtpSettings {
  const user = getUser(userId);
  if (!user) throw new Error('User not found');
  if (!user.settings.ftp) throw new Error('FTP non configuré');
  return user.settings.ftp;
}

// ─── FTP client helper ───────────────────────────────────────────────────────

async function createFtpClient(settings: FtpSettings): Promise<Client> {
  const client = new Client();
  client.ftp.verbose = false;
  await client.access({
    host: settings.host,
    port: settings.port || 21,
    user: settings.authRequired ? settings.username || '' : 'anonymous',
    password: settings.authRequired ? settings.password || '' : 'anonymous@',
    secure: settings.secure ?? false,
  });
  return client;
}

async function withFtpClient<T>(
  settings: FtpSettings,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  const client = await createFtpClient(settings);
  try {
    return await fn(client);
  } finally {
    client.close();
  }
}

// ─── SFTP client helper ──────────────────────────────────────────────────────

type SftpConnectOptions = Parameters<SftpClient['connect']>[0];
type SftpFileInfo = Awaited<ReturnType<SftpClient['list']>>[number];

const SAFE_HOST_REGEX = /^[a-zA-Z0-9._:\-[\]]+$/;
const DEFAULT_FFMPEG_BIN = '/usr/bin/ffmpeg';

function sanitizeConnectionHost(rawHost: string): string {
  const host = (rawHost || '').trim();
  if (!host || !SAFE_HOST_REGEX.test(host)) {
    throw new Error('Hôte invalide');
  }
  return host;
}

function sanitizeConnectionPort(rawPort: number | undefined, fallback: number): number {
  const port = rawPort === undefined || rawPort === null ? fallback : Math.trunc(Number(rawPort));
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Port invalide');
  }
  return port;
}

async function createSftpClient(settings: FtpSettings): Promise<SftpClient> {
  const client = new SftpClient();
  const connectConfig: SftpConnectOptions = {
    host: sanitizeConnectionHost(settings.host),
    port: sanitizeConnectionPort(settings.port, 22),
    username: settings.username || '',
  };
  if (settings.privateKey && settings.privateKey.trim().length > 0) {
    connectConfig.privateKey = settings.privateKey;
    if (settings.passphrase) {
      connectConfig.passphrase = settings.passphrase;
    }
  } else if (settings.password) {
    connectConfig.password = settings.password;
  }
  await client.connect(connectConfig);
  return client;
}

async function withSftpClient<T>(
  settings: FtpSettings,
  fn: (client: SftpClient) => Promise<T>,
): Promise<T> {
  const client = await createSftpClient(settings);
  try {
    return await fn(client);
  } finally {
    await client.end().catch(() => {});
  }
}

function mapSftpFileInfo(item: SftpFileInfo): StorageFileInfo {
  const isDirectory = item.type === 'd';
  const isFile = item.type === '-';
  const isSymbolicLink = item.type === 'l';
  let type = 0;
  if (isDirectory) type = 2;
  else if (isFile) type = 1;
  else if (isSymbolicLink) type = 3;

  return {
    name: item.name,
    type,
    size: item.size ?? 0,
    rawModifiedAt: item.modifyTime ? new Date(item.modifyTime).toISOString() : '',
    isDirectory,
    isFile,
    isSymbolicLink,
  };
}

function joinRemotePosix(base: string, name: string): string {
  return base.endsWith('/') ? `${base}${name}` : `${base}/${name}`;
}

// ─── Local filesystem helpers ────────────────────────────────────────────────

function isWithinRoot(rootDir: string, candidate: string): boolean {
  const normalizedRoot = path.resolve(rootDir);
  const normalizedCandidate = path.resolve(candidate);
  const rootPrefix = normalizedRoot.endsWith(path.sep)
    ? normalizedRoot
    : `${normalizedRoot}${path.sep}`;
  return normalizedCandidate === normalizedRoot || normalizedCandidate.startsWith(rootPrefix);
}

function sanitizeLocalRootDir(rawRootInput: string): string {
  const rawRoot = (rawRootInput || '').trim();
  if (!rawRoot) {
    throw new Error('Dossier racine local non configuré');
  }
  if (rawRoot.includes('\0') || rawRoot.split(/[/\\]/).includes('..')) {
    throw new Error('Accès refusé : chemin racine invalide');
  }
  const rootDir = path.resolve(rawRoot);
  const allowedBase = process.env.LOCAL_STORAGE_BASE
    ? path.resolve(process.env.LOCAL_STORAGE_BASE)
    : path.parse(rootDir).root;
  if (!isWithinRoot(allowedBase, rootDir)) {
    throw new Error('Accès refusé : chemin en dehors du dossier autorisé');
  }
  return rootDir;
}

function resolveLocalPath(
  settings: FtpSettings,
  requestedPath: string,
): { rootDir: string; targetPath: string } {
  const rootDir = sanitizeLocalRootDir(settings.rootFolder || '');
  const trimmed = (requestedPath || '').trim();
  if (trimmed.includes('\0')) {
    throw new Error('Accès refusé : chemin invalide');
  }

  let targetPath: string;
  if (!trimmed || trimmed === '/' || trimmed === '.') {
    targetPath = rootDir;
  } else {
    const resolvedDirect = path.resolve(trimmed);
    if (isWithinRoot(rootDir, resolvedDirect)) {
      targetPath = resolvedDirect;
    } else {
      const stripped = trimmed.replace(/^[/\\]+/, '');
      targetPath = path.resolve(rootDir, stripped);
    }
  }

  if (!isWithinRoot(rootDir, targetPath)) {
    throw new Error('Accès refusé : chemin en dehors du dossier racine');
  }

  return { rootDir, targetPath };
}

async function testLocalDirectory(settings: FtpSettings): Promise<{ ok: boolean; error?: string }> {
  try {
    const rootDir = sanitizeLocalRootDir(settings.rootFolder || '');
    const stat = await fs.stat(rootDir);
    if (!stat.isDirectory()) {
      return { ok: false, error: "Le chemin spécifié n'est pas un dossier." };
    }
    await fs.access(rootDir, fsConstants.R_OK);
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err.message };
  }
}

async function listLocalDirectory(
  settings: FtpSettings,
  remotePath: string,
): Promise<StorageFileInfo[]> {
  const { targetPath } = resolveLocalPath(settings, remotePath);
  const entries = await fs.readdir(targetPath, { withFileTypes: true });
  const results: StorageFileInfo[] = [];

  for (const entry of entries) {
    const fullPath = path.join(targetPath, entry.name);
    const isSymbolicLink = entry.isSymbolicLink();
    let isDirectory = entry.isDirectory();
    let isFile = entry.isFile();
    let size = 0;
    let rawModifiedAt = '';

    try {
      const stat = await fs.stat(fullPath);
      isDirectory = stat.isDirectory();
      isFile = stat.isFile();
      size = isDirectory ? 0 : stat.size;
      rawModifiedAt = stat.mtime.toISOString();
    } catch {
      try {
        const lstat = await fs.lstat(fullPath);
        size = lstat.size;
        rawModifiedAt = lstat.mtime.toISOString();
      } catch {
        // Ignore inaccessible entry metadata
      }
    }

    let type = 0;
    if (isDirectory) type = 2;
    else if (isFile) type = 1;
    else if (isSymbolicLink) type = 3;

    results.push({
      name: entry.name,
      type,
      size,
      rawModifiedAt,
      isDirectory,
      isFile,
      isSymbolicLink,
    });
  }

  return results;
}

async function sumLocalDir(dirPath: string): Promise<number> {
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  let total = 0;
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      total += await sumLocalDir(fullPath);
    } else if (entry.isFile()) {
      try {
        const stat = await fs.stat(fullPath);
        total += stat.size;
      } catch {
        // Ignore unreadable file
      }
    }
  }
  return total;
}

function pipeReadStreamToDest(readStream: Readable, dest: Writable): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      dest.removeListener('close', onDestClose);
      if (err) reject(err);
      else resolve();
    };

    const onDestClose = () => {
      try {
        readStream.destroy();
      } catch {
        // ignore
      }
      finish();
    };

    dest.once('close', onDestClose);

    readStream.on('error', (err: Error) => {
      if (dest.destroyed || (dest as any).closed || dest.writableEnded) {
        finish();
        return;
      }
      finish(err);
    });

    dest.on('error', (err: Error) => {
      try {
        readStream.destroy();
      } catch {
        // ignore
      }
      if (dest.destroyed || (dest as any).closed || dest.writableEnded) {
        finish();
        return;
      }
      finish(err);
    });

    readStream.on('end', () => finish());
    readStream.on('close', () => finish());

    readStream.pipe(dest);
  });
}

// ─── Operations ──────────────────────────────────────────────────────────────

/** Teste la connexion avec des settings fournis directement (non sauvegardés). */
export async function testFtpConnectionWithSettings(
  settings: FtpSettings,
): Promise<{ ok: boolean; error?: string }> {
  const protocol = getProtocol(settings);

  if (protocol === 'local') {
    return testLocalDirectory(settings);
  }

  if (protocol === 'sftp') {
    let client: SftpClient;
    try {
      client = await createSftpClient(settings);
    } catch (err: any) {
      return { ok: false, error: err.message };
    }
    try {
      await client.list(settings.rootFolder || '/');
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err.message };
    } finally {
      await client.end().catch(() => {});
    }
  }

  const client = await createFtpClient(settings).catch((err: any) => {
    throw err;
  });
  try {
    await client.list(settings.rootFolder || '/');
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err.message };
  } finally {
    client.close();
  }
}

/** Teste la connexion avec la configuration enregistrée. */
export async function testFtpConnection(userId: number): Promise<{ ok: boolean; error?: string }> {
  try {
    const settings = getFtpSettings(userId);
    const protocol = getProtocol(settings);

    if (protocol === 'local') {
      return await testLocalDirectory(settings);
    }

    if (protocol === 'sftp') {
      await withSftpClient(settings, async (client) => {
        await client.list(settings.rootFolder || '/');
      });
      return { ok: true };
    }

    await withFtpClient(settings, async (client) => {
      await client.list(settings.rootFolder || '/');
    });
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err.message };
  }
}

/** Liste le contenu d'un répertoire. */
export async function listDirectory(
  userId: number,
  remotePath: string,
): Promise<(FileInfo | StorageFileInfo)[]> {
  const settings = getFtpSettings(userId);
  const protocol = getProtocol(settings);

  if (protocol === 'local') {
    return listLocalDirectory(settings, remotePath);
  }

  if (protocol === 'sftp') {
    return withSftpClient(settings, async (client) => {
      const items = await client.list(remotePath);
      return items.map(mapSftpFileInfo);
    });
  }

  return withFtpClient(settings, (client) => client.list(remotePath));
}

/** Crée un répertoire (récursif). */
export async function makeDirectory(userId: number, remotePath: string): Promise<void> {
  const settings = getFtpSettings(userId);
  const protocol = getProtocol(settings);

  if (protocol === 'local') {
    const { targetPath } = resolveLocalPath(settings, remotePath);
    await fs.mkdir(targetPath, { recursive: true });
    return;
  }

  if (protocol === 'sftp') {
    await withSftpClient(settings, async (client) => {
      await client.mkdir(remotePath, true);
    });
    return;
  }

  await withFtpClient(settings, (client) => client.ensureDir(remotePath));
}

/** Supprime un fichier. */
export async function removeFile(userId: number, remotePath: string): Promise<void> {
  const settings = getFtpSettings(userId);
  const protocol = getProtocol(settings);

  if (protocol === 'local') {
    const { targetPath } = resolveLocalPath(settings, remotePath);
    await fs.unlink(targetPath);
    return;
  }

  if (protocol === 'sftp') {
    await withSftpClient(settings, async (client) => {
      await client.delete(remotePath);
    });
    return;
  }

  await withFtpClient(settings, (client) => client.remove(remotePath));
}

/** Supprime un répertoire (récursif). */
export async function removeDirectory(userId: number, remotePath: string): Promise<void> {
  const settings = getFtpSettings(userId);
  const protocol = getProtocol(settings);

  if (protocol === 'local') {
    const { rootDir, targetPath } = resolveLocalPath(settings, remotePath);
    if (targetPath === rootDir) {
      throw new Error('Impossible de supprimer le dossier racine');
    }
    await fs.rm(targetPath, { recursive: true, force: true });
    return;
  }

  if (protocol === 'sftp') {
    await withSftpClient(settings, async (client) => {
      await client.rmdir(remotePath, true);
    });
    return;
  }

  await withFtpClient(settings, (client) => client.removeDir(remotePath));
}

/** Supprime plusieurs éléments en réutilisant une seule connexion. */
export async function removeBatch(
  userId: number,
  items: { path: string; isDirectory: boolean }[],
): Promise<{ failed: { path: string; error: string }[] }> {
  const settings = getFtpSettings(userId);
  const protocol = getProtocol(settings);
  const failed: { path: string; error: string }[] = [];

  if (protocol === 'local') {
    for (const item of items) {
      try {
        const { rootDir, targetPath } = resolveLocalPath(settings, item.path);
        if (item.isDirectory) {
          if (targetPath === rootDir) {
            throw new Error('Impossible de supprimer le dossier racine');
          }
          await fs.rm(targetPath, { recursive: true, force: true });
        } else {
          await fs.unlink(targetPath);
        }
      } catch (err: any) {
        failed.push({ path: item.path, error: err.message });
      }
    }
    return { failed };
  }

  if (protocol === 'sftp') {
    await withSftpClient(settings, async (client) => {
      for (const item of items) {
        try {
          if (item.isDirectory) {
            await client.rmdir(item.path, true);
          } else {
            await client.delete(item.path);
          }
        } catch (err: any) {
          failed.push({ path: item.path, error: err.message });
        }
      }
    });
    return { failed };
  }

  await withFtpClient(settings, async (client) => {
    for (const item of items) {
      try {
        if (item.isDirectory) {
          await client.removeDir(item.path);
        } else {
          await client.remove(item.path);
        }
      } catch (err: any) {
        failed.push({ path: item.path, error: err.message });
      }
    }
  });
  return { failed };
}

/** Renomme ou déplace un élément. */
export async function rename(userId: number, oldPath: string, newPath: string): Promise<void> {
  const settings = getFtpSettings(userId);
  const protocol = getProtocol(settings);

  if (protocol === 'local') {
    const { targetPath: oldTarget } = resolveLocalPath(settings, oldPath);
    const { targetPath: newTarget } = resolveLocalPath(settings, newPath);
    await fs.rename(oldTarget, newTarget);
    return;
  }

  if (protocol === 'sftp') {
    await withSftpClient(settings, async (client) => {
      await client.rename(oldPath, newPath);
    });
    return;
  }

  await withFtpClient(settings, (client) => client.rename(oldPath, newPath));
}

/** Déplace plusieurs éléments vers un dossier destination en réutilisant une seule connexion. */
export async function moveBatch(
  userId: number,
  sourcePaths: string[],
  destinationDir: string,
): Promise<{ failed: { path: string; error: string }[] }> {
  const settings = getFtpSettings(userId);
  const protocol = getProtocol(settings);
  const failed: { path: string; error: string }[] = [];

  if (protocol === 'local') {
    const { targetPath: destTarget } = resolveLocalPath(settings, destinationDir);
    for (const src of sourcePaths) {
      try {
        const { targetPath: srcTarget } = resolveLocalPath(settings, src);
        const target = path.join(destTarget, path.basename(srcTarget));
        resolveLocalPath(settings, target);
        await fs.rename(srcTarget, target);
      } catch (err: any) {
        failed.push({ path: src, error: err.message });
      }
    }
    return { failed };
  }

  const dest = destinationDir.endsWith('/') ? destinationDir : `${destinationDir}/`;

  if (protocol === 'sftp') {
    await withSftpClient(settings, async (client) => {
      for (const src of sourcePaths) {
        const basename = src.split('/').findLast(Boolean) ?? src;
        const target = `${dest}${basename}`;
        try {
          await client.rename(src, target);
        } catch (err: any) {
          failed.push({ path: src, error: err.message });
        }
      }
    });
    return { failed };
  }

  await withFtpClient(settings, async (client) => {
    for (const src of sourcePaths) {
      const basename = src.split('/').findLast(Boolean) ?? src;
      const target = `${dest}${basename}`;
      try {
        await client.rename(src, target);
      } catch (err: any) {
        failed.push({ path: src, error: err.message });
      }
    }
  });
  return { failed };
}

/** Retourne la taille d'un fichier en octets. */
export async function getFileSize(userId: number, remotePath: string): Promise<number> {
  const settings = getFtpSettings(userId);
  const protocol = getProtocol(settings);

  if (protocol === 'local') {
    const { targetPath } = resolveLocalPath(settings, remotePath);
    const stat = await fs.stat(targetPath);
    return stat.size;
  }

  if (protocol === 'sftp') {
    return withSftpClient(settings, async (client) => {
      const stat = await client.stat(remotePath);
      return stat.size;
    });
  }

  return withFtpClient(settings, (client) => client.size(remotePath));
}

/** Retourne la date de modification d'un fichier. */
export async function getLastModified(userId: number, remotePath: string): Promise<Date> {
  const settings = getFtpSettings(userId);
  const protocol = getProtocol(settings);

  if (protocol === 'local') {
    const { targetPath } = resolveLocalPath(settings, remotePath);
    const stat = await fs.stat(targetPath);
    return stat.mtime;
  }

  if (protocol === 'sftp') {
    return withSftpClient(settings, async (client) => {
      const stat = await client.stat(remotePath);
      return new Date(stat.modifyTime);
    });
  }

  return withFtpClient(settings, (client) => client.lastMod(remotePath));
}

/** Télécharge un fichier vers un stream de sortie (avec support de l'offset startAt et de la limitation maxBytes). */
export async function downloadToStream(
  userId: number,
  remotePath: string,
  dest: Writable,
  startAt = 0,
  maxBytes?: number,
): Promise<void> {
  const settings = getFtpSettings(userId);
  const protocol = getProtocol(settings);

  if (protocol === 'local') {
    const { targetPath } = resolveLocalPath(settings, remotePath);
    const streamOptions: { start?: number; end?: number } = { start: startAt };
    if (maxBytes !== undefined && maxBytes > 0) {
      streamOptions.end = startAt + maxBytes - 1;
    }
    const readStream = createReadStream(targetPath, streamOptions);
    await pipeReadStreamToDest(readStream, dest);
    return;
  }

  if (protocol === 'sftp') {
    await withSftpClient(settings, async (client) => {
      const streamOptions: { start?: number; end?: number } = {};
      if (startAt > 0) streamOptions.start = startAt;
      if (maxBytes !== undefined && maxBytes > 0) {
        streamOptions.end = startAt + maxBytes - 1;
      }
      const readStream = client.createReadStream(remotePath, streamOptions);
      await pipeReadStreamToDest(readStream, dest);
    });
    return;
  }

  await withFtpClient(settings, async (client) => {
    const onClose = () => {
      try {
        client.close();
      } catch {
        // ignore
      }
    };
    dest.once('close', onClose);

    try {
      if (maxBytes !== undefined && maxBytes > 0) {
        const limiter = new ByteLimitTransform(maxBytes);
        limiter.pipe(dest, { end: true });
        await client.downloadTo(limiter, remotePath, startAt);
      } else {
        await client.downloadTo(dest, remotePath, startAt);
      }
    } catch (err: any) {
      if (dest.destroyed || (dest as any).closed || dest.writableEnded) {
        return;
      }
      throw err;
    } finally {
      dest.removeListener('close', onClose);
    }
  });
}

function buildFfmpegArgs(
  inputSource: string,
  startTime: number,
  forceTranscode: boolean,
): string[] {
  const ffmpegArgs: string[] = [
    '-loglevel',
    'error',
    '-analyzeduration',
    '100M',
    '-probesize',
    '50M',
  ];

  if (startTime > 0) {
    ffmpegArgs.push('-ss', String(startTime));
  }

  ffmpegArgs.push('-i', inputSource, '-map', '0:v:0?', '-map', '0:a:0?', '-sn');

  if (forceTranscode) {
    ffmpegArgs.push(
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-tune',
      'zerolatency',
      '-crf',
      '23',
    );
  } else {
    ffmpegArgs.push('-c:v', 'copy');
  }

  ffmpegArgs.push(
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-ac',
    '2',
    '-f',
    'mp4',
    '-movflags',
    'frag_keyframe+empty_moov+default_base_moof',
    'pipe:1',
  );

  return ffmpegArgs;
}

/** Transcode ou remuxe un flux multimédia vers MP4 fragmenté à la volée via FFmpeg. */
export async function transcodeToStream(
  userId: number,
  remotePath: string,
  dest: Writable,
  options?: { startTime?: number; forceTranscode?: boolean },
): Promise<void> {
  const settings = getFtpSettings(userId);
  const protocol = getProtocol(settings);
  const startTime = options?.startTime && options.startTime > 0 ? options.startTime : 0;
  const forceTranscode = Boolean(options?.forceTranscode);

  const isLocal = protocol === 'local';
  const inputSource = isLocal
    ? `file:${resolveLocalPath(settings, remotePath).targetPath}`
    : 'pipe:0';
  const ffmpegArgs = buildFfmpegArgs(inputSource, startTime, forceTranscode);
  const ffmpegBin = process.env.FFMPEG_PATH?.trim() || DEFAULT_FFMPEG_BIN;

  const ffmpeg = spawn(ffmpegBin, ffmpegArgs, {
    stdio: [isLocal ? 'ignore' : 'pipe', 'pipe', 'pipe'] as ['ignore' | 'pipe', 'pipe', 'pipe'],
  });

  ffmpeg.stdout?.pipe(dest);

  let ffmpegErr = '';
  ffmpeg.stderr?.on('data', (d) => {
    ffmpegErr += d.toString();
  });

  const cleanup = () => {
    try {
      if (!ffmpeg.killed) ffmpeg.kill('SIGKILL');
    } catch {
      // ignore
    }
  };

  dest.once('close', cleanup);
  dest.once('error', cleanup);

  if (isLocal) {
    await new Promise<void>((resolve, reject) => {
      ffmpeg.on('error', (err) => {
        cleanup();
        if (dest.destroyed || (dest as any).closed || dest.writableEnded) {
          resolve();
          return;
        }
        reject(new Error(`Transcode error: ${ffmpegErr || err.message}`));
      });
      ffmpeg.on('close', (code) => {
        if (code === 0 || dest.destroyed || (dest as any).closed || dest.writableEnded) {
          resolve();
          return;
        }
        reject(new Error(`Transcode error: ${ffmpegErr || `ffmpeg exited with code ${code}`}`));
      });
    });
    return;
  }

  try {
    if (protocol === 'sftp') {
      await withSftpClient(settings, async (client) => {
        const readStream = client.createReadStream(remotePath);
        await pipeReadStreamToDest(readStream, ffmpeg.stdin!);
      });
    } else {
      await withFtpClient(settings, async (client) => {
        const onClientClose = () => {
          try {
            client.close();
          } catch {
            // ignore
          }
        };
        dest.once('close', onClientClose);
        try {
          await client.downloadTo(ffmpeg.stdin!, remotePath);
        } finally {
          dest.removeListener('close', onClientClose);
        }
      });
    }
  } catch (err: any) {
    cleanup();
    if (!dest.destroyed && !(dest as any).closed && !dest.writableEnded) {
      throw new Error(`Transcode error: ${ffmpegErr || err.message}`);
    }
  }
}

/** Upload depuis un stream vers un chemin de stockage. */
export async function uploadFromStream(
  userId: number,
  source: Readable,
  remotePath: string,
): Promise<void> {
  const settings = getFtpSettings(userId);
  const protocol = getProtocol(settings);

  if (protocol === 'local') {
    const { targetPath } = resolveLocalPath(settings, remotePath);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    const writeStream = createWriteStream(targetPath);
    await pipeline(source, writeStream);
    return;
  }

  if (protocol === 'sftp') {
    await withSftpClient(settings, async (client) => {
      await client.put(source, remotePath);
    });
    return;
  }

  await withFtpClient(settings, (client) => client.uploadFrom(source, remotePath));
}

/** Retourne l'utilisation disque du dossier racine (en octets). */
export async function getStorageUsage(
  userId: number,
): Promise<{ used: number; limit: number | null }> {
  const settings = getFtpSettings(userId);
  const protocol = getProtocol(settings);
  const limit =
    settings.storageLimit !== null ? (settings.storageLimit ?? 0) * 1024 * 1024 * 1024 : null;

  if (protocol === 'local') {
    const { rootDir } = resolveLocalPath(settings, '/');
    const used = await sumLocalDir(rootDir);
    return { used, limit };
  }

  const rootFolder = settings.rootFolder || '/';

  if (protocol === 'sftp') {
    async function sumSftpDir(client: SftpClient, dirPath: string): Promise<number> {
      const items = await client.list(dirPath);
      let total = 0;
      for (const item of items) {
        if (item.type === 'l') continue;
        if (item.type === 'd') {
          total += await sumSftpDir(client, joinRemotePosix(dirPath, item.name));
        } else {
          total += item.size ?? 0;
        }
      }
      return total;
    }

    const used = await withSftpClient(settings, (client) => sumSftpDir(client, rootFolder));
    return { used, limit };
  }

  async function sumFtpDir(client: Client, dirPath: string): Promise<number> {
    const items = await client.list(dirPath);
    let total = 0;
    for (const item of items) {
      if (item.isDirectory) {
        total += await sumFtpDir(client, `${dirPath}/${item.name}`);
      } else {
        total += item.size ?? 0;
      }
    }
    return total;
  }

  const used = await withFtpClient(settings, (client) => sumFtpDir(client, rootFolder));
  return { used, limit };
}
