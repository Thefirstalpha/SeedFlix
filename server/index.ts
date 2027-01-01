// Point d'entrée principal du backend TypeScript
/// <reference path="./types/express.d.ts" />

import { NextFunction, Request, Response } from 'express';

import compression from 'compression';
import cookieParser from 'cookie-parser';
import { router as authRouter } from './routes/auth';
import { router as wishlistRouter } from './routes/wishlist';
import { router as userRouter } from './routes/user';
import { router as tmdbRouter } from './routes/tmdb';
import { router as transmissionRouter } from './routes/transmission';
import { router as indexerRouter } from './routes/indexer';
import { router as dbRouter } from './routes/db';
import { router as settingsRouter } from './routes/settings';
import { router as ftpRouter } from './routes/ftp';
import { router as notificationRouter } from './routes/notification';
import { router as adminRouter } from './routes/admin';
import { router as eventsRouter } from './routes/events';
import { router as trackersRouter } from './routes/trackers';
import { initDB } from './modules/db';
import { startDownloadWatcher } from './modules/downloadWatcher';
import { startAvailabilityPrefetcher } from './modules/availabilityPrefetcher';
import { config } from './config';
import { ErrorCode } from './modules/errors';

import { Logger } from './logger';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const express = require('express') as typeof import('express');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const clientDistDir = path.resolve(__dirname, '../dist');

initDB();
Logger.init();
startDownloadWatcher();
if (!config.isTest) {
  startAvailabilityPrefetcher();
}

const app: import('express').Express = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((_req, res, next) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  next();
});

app.use(
  compression({
    filter: (req, res) => {
      if (req.path === '/api/events' || req.headers.accept === 'text/event-stream') {
        return false;
      }
      return compression.filter(req, res);
    },
  }),
);

app.use(
  '/assets',
  express.static(path.join(clientDistDir, 'assets'), {
    maxAge: '1y',
    immutable: true,
  }),
);

app.use(
  express.static(clientDistDir, {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('index.html')) {
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  }),
);
app.use((req, res, next) => {
  if (req.path.startsWith('/api')) {
    next();
    return;
  }

  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(clientDistDir, 'index.html'));
});

function resolveCookieSecret(): string {
  const configured = process.env.COOKIE_SECRET?.trim();
  if (configured) {
    return configured;
  }
  if (process.env.NODE_ENV === 'production') {
    console.warn(
      '[Security] COOKIE_SECRET is not set; using an ephemeral random secret. Set COOKIE_SECRET in your environment for persistent signed cookies across restarts.',
    );
  }
  return randomBytes(32).toString('hex');
}

app.use(express.json());
app.use(cookieParser(resolveCookieSecret()));

app.use(Logger.express());

app.get('/api/health', (req, res) => {
  res.json({ ok: true });
});

app.use('/api', authRouter);
app.use('/api', userRouter);
app.use('/api', wishlistRouter);
app.use('/api', tmdbRouter);
app.use('/api', transmissionRouter);
app.use('/api', indexerRouter);
app.use('/api/settings/database', dbRouter);
app.use('/api', settingsRouter);
app.use('/api', ftpRouter);
app.use('/api', notificationRouter);
app.use('/api', adminRouter);
app.use('/api', eventsRouter);
app.use('/api', trackersRouter);

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ErrorCode) {
    console.error(`Error: ${err.message}`);
    res.status(400).json({ error: err.message });
  } else {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

const PORT = process.env.PORT || 4000;
const server = app.listen(PORT, () => {
  console.log(`Serveur backend TS démarré sur le port ${PORT}`);
});
server.on('error', (error) => {
  console.error('Server startup failed:', error);
  process.exitCode = 1;
});
