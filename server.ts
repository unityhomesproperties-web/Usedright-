import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { ensureDatabaseSeeded, resetDatabaseToSeed } from './src/db/seed.ts';
import { isDatabaseConfigured } from './src/db/index.ts';
import { optionalAuth, requireSuperAdminOrOwner } from './src/middleware/auth.ts';
import {
  inspectOtpHmacConfig,
  inspectPaystackConfiguration,
  isDemoModeAllowed,
  isProductionEnvironment,
  resolveAppEnvironment,
} from './src/server/environment.ts';
import { jobQueue, processJobQueueTick, registerJobHandler } from './src/server/jobQueue.ts';
import {
  buildClientStateSnapshot,
  runMarketplaceLifecycleSweeper,
} from './src/server/repository.ts';
import { authRouter } from './src/server/routes/auth.ts';
import { adminControlCentreRouter } from './src/server/routes/adminControlCentre.ts';
import { campaignsRouter } from './src/server/routes/campaigns.ts';
import { ordersDeliveryRouter } from './src/server/routes/ordersDelivery.ts';
import { paymentsFinanceRouter } from './src/server/routes/paymentsFinance.ts';
import { platformAdminRouter } from './src/server/routes/platformAdmin.ts';
import { supportDisputesRouter } from './src/server/routes/supportDisputes.ts';
import { vendorsCatalogueRouter } from './src/server/routes/vendorsCatalogue.ts';
import { verificationOnboardingRouter } from './src/server/routes/verificationOnboarding.ts';
import { wishlistsNotificationsRouter } from './src/server/routes/wishlistsNotifications.ts';
import { legalDocumentsRouter } from './src/server/routes/legalDocuments.ts';
import { starterPacksRouter } from './src/server/routes/starterPacks.ts';
import { returnsRouter } from './src/server/routes/returns.ts';
import { customiseRouter } from './src/server/routes/customise.ts';
import { attachRealtimeWebSocketServer } from './src/server/realtimeHub.ts';
import { getLagosDateParts, runDailyBirthdayGreetingSweep } from './src/server/birthdayEngine.ts';
import {
  processWishlistAndLifecycleAlertsSweep,
  processWishlistListingChangedJob,
} from './src/server/wishlistNotifications.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

export function createApp() {
  const app = express();

  // Mount raw body parser BEFORE express.json() for Paystack & Identity webhook HMAC verification
  app.use('/api/payments/webhook', express.raw({ type: 'application/json', limit: '2mb' }));
  app.use('/api/webhooks/identity', express.raw({ type: 'application/json', limit: '2mb' }));

  // Standard JSON parser for all remaining API routes
  app.use((req, res, next) => {
    if (
      req.originalUrl === '/api/payments/webhook' ||
      req.originalUrl.startsWith('/api/webhooks/identity')
    ) {
      next();
      return;
    }
    express.json({ limit: '2mb' })(req, res, next);
  });

  app.get('/api/health', async (_req, res) => {
    try {
      await ensureDatabaseSeeded();
      const paystackInfo = inspectPaystackConfiguration();
      const otpInfo = inspectOtpHmacConfig();
      res.json({
        ok: true,
        service: 'usedright-marketplace-api',
        environment: resolveAppEnvironment(),
        demoModeAllowed: isDemoModeAllowed(),
        databaseConfigured: isDatabaseConfigured(),
        paystackConfigured: paystackInfo.usableForCurrentEnvironment,
        paystackKeyMode: paystackInfo.keyMode,
        paystackFormatValid: paystackInfo.formatValid,
        otpHmacConfigured: otpInfo.status === 'configured_strong',
        otpHmacStatus: otpInfo.status,
      });
    } catch (err) {
      console.error('Health check error:', err);
      res.status(503).json({
        ok: false,
        service: 'usedright-marketplace-api',
        error: 'Marketplace service initializing.',
      });
    }
  });

  // Scoped marketplace state endpoint: public catalog/config for visitors;
  // orders, chat, holds, and department queues strictly scoped to authenticated session.
  app.get('/api/state', optionalAuth(), async (req, res) => {
    try {
      const snapshot = await buildClientStateSnapshot(req.auth || null);
      res.json(snapshot);
    } catch (err) {
      console.error('Load state snapshot error:', err);
      res.status(500).json({ error: 'Unable to load marketplace state.' });
    }
  });

  // Protected demo reset (non-production preview only, requires Super Admin / Platform Owner)
  app.post('/api/state/reset', requireSuperAdminOrOwner(), async (_req, res) => {
    if (isProductionEnvironment() || !isDemoModeAllowed()) {
      res.status(403).json({ error: 'Database reset is disabled in production.' });
      return;
    }
    try {
      await resetDatabaseToSeed();
      res.json({ ok: true });
    } catch (err) {
      console.error('State reset error:', err);
      res.status(500).json({ error: 'Unable to reset demo database.' });
    }
  });

  // Modular Monolith API Domains
  app.use('/api/auth', authRouter);
  app.use('/api', vendorsCatalogueRouter);
  app.use('/api', ordersDeliveryRouter);
  app.use('/api', paymentsFinanceRouter);
  app.use('/api', supportDisputesRouter);
  app.use('/api', platformAdminRouter);
  app.use('/api', wishlistsNotificationsRouter);
  app.use('/api', verificationOnboardingRouter);
  app.use('/api', campaignsRouter);
  app.use('/api', adminControlCentreRouter);
  app.use('/api', legalDocumentsRouter);
  app.use('/api', starterPacksRouter);
  app.use('/api', returnsRouter);
  app.use('/api', customiseRouter);

  // Explainer Video Kit & Production Documents download endpoints
  const EXPLAINER_PERSIST_DIR = path.resolve(
    __dirname,
    '.aistudio',
    'artifacts',
    'brain',
    '8538326f-cc54-4405-a67f-40b8ab4eaa87',
    'explainer_media',
  );
  const EXPLAINER_FALLBACK_DIR = path.resolve(__dirname, '.aistudio', 'artifacts', 'computer_use');
  const EXPLAINER_DOCS_DIR = path.resolve(
    __dirname,
    '.aistudio',
    'artifacts',
    'brain',
    '8538326f-cc54-4405-a67f-40b8ab4eaa87',
  );
  const EXPLAINER_TRACKED_DOCS_DIR = path.resolve(__dirname, 'docs', 'explainer-video');
  const ALLOWED_DOCS = new Set([
    'feature_truth_audit.md',
    'voiceover_script.md',
    'production_notes.md',
  ]);
  const ALLOWED_ZIPS = new Set([
    'urplug_walkthrough_ng_pack.zip',
    'urplug_walkthrough_us_pack.zip',
    'urplug_3d_ad_9x16_pack.zip',
    'urplug_3d_ad_16x9_pack.zip',
    'urplug_explainer_package.zip',
    'urplug_explainer_main_cuts.zip',
    'urplug_explainer_feature_clips.zip',
  ]);

  const resolveExplainerMediaDir = (): string => {
    if (
      fs.existsSync(EXPLAINER_PERSIST_DIR) &&
      (fs.existsSync(path.join(EXPLAINER_PERSIST_DIR, 'urplug_walkthrough_ng_pack.zip')) ||
        fs.existsSync(path.join(EXPLAINER_PERSIST_DIR, 'urplug_explainer_package.zip')))
    ) {
      return EXPLAINER_PERSIST_DIR;
    }
    return EXPLAINER_FALLBACK_DIR;
  };

  const resolveExplainerDocPath = (safeName: string): string | null => {
    const p1 = path.join(EXPLAINER_DOCS_DIR, safeName);
    if (fs.existsSync(p1)) return p1;
    const p2 = path.join(EXPLAINER_TRACKED_DOCS_DIR, safeName);
    if (fs.existsSync(p2)) return p2;
    return null;
  };

  const streamAttachment = (
    res: express.Response,
    filePath: string,
    downloadName: string,
    contentType: string,
  ) => {
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Requested file not found.' });
      return;
    }
    const stat = fs.statSync(filePath);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, Content-Length');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    fs.createReadStream(filePath).pipe(res);
  };

  const streamVideoMedia = (
    req: express.Request,
    res: express.Response,
    filePath: string,
    filename: string,
  ) => {
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Requested file not found.' });
      return;
    }
    const stat = fs.statSync(filePath);
    const total = stat.size;
    const forceDownload = req.query.download === '1';
    const disposition = forceDownload ? `attachment; filename="${filename}"` : `inline; filename="${filename}"`;
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Disposition', disposition);
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, Content-Length, Content-Range');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');

    const range = req.headers.range;
    if (range && !forceDownload) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (match) {
        const start = match[1] ? parseInt(match[1], 10) : 0;
        const end = match[2] ? Math.min(parseInt(match[2], 10), total - 1) : total - 1;
        if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
          res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
          return;
        }
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', String(end - start + 1));
        fs.createReadStream(filePath, { start, end }).pipe(res);
        return;
      }
    }

    res.setHeader('Content-Length', String(total));
    fs.createReadStream(filePath).pipe(res);
  };

  app.get('/api/explainer-media/manifest', (_req, res) => {
    const mediaDir = resolveExplainerMediaDir();
    const packs = Array.from(ALLOWED_ZIPS)
      .filter((name) => fs.existsSync(path.join(mediaDir, name)))
      .map((name) => ({
        name,
        sizeBytes: fs.statSync(path.join(mediaDir, name)).size,
        url: `/api/explainer-media/zip/${encodeURIComponent(name)}`,
      }));
    const primaryZip = packs[0] || null;
    const videos = fs.existsSync(mediaDir)
      ? fs
          .readdirSync(mediaDir)
          .filter((name) => name.endsWith('.mp4'))
          .sort()
          .map((name) => ({
            name,
            sizeBytes: fs.statSync(path.join(mediaDir, name)).size,
            url: `/api/explainer-media/video/${encodeURIComponent(name)}`,
          }))
      : [];
    const docs = Array.from(ALLOWED_DOCS)
      .map((name) => {
        const docPath = resolveExplainerDocPath(name);
        return docPath
          ? {
              name,
              sizeBytes: fs.statSync(docPath).size,
              url: `/api/explainer-media/doc/${encodeURIComponent(name)}`,
            }
          : null;
      })
      .filter((item): item is { name: string; sizeBytes: number; url: string } => item !== null);
    res.json({
      zip: primaryZip,
      packs,
      videos,
      docs,
    });
  });

  app.get('/api/explainer-media/zip', (_req, res) => {
    const mediaDir = resolveExplainerMediaDir();
    const candidate = ['urplug_walkthrough_ng_pack.zip', 'urplug_explainer_package.zip'].find((f) =>
      fs.existsSync(path.join(mediaDir, f)),
    );
    const zipName = candidate || 'urplug_walkthrough_ng_pack.zip';
    streamAttachment(res, path.join(mediaDir, zipName), zipName, 'application/zip');
  });

  app.get('/api/explainer-media/zip/:pack', (req, res) => {
    const safeName = path.basename(req.params.pack || '');
    if (!ALLOWED_ZIPS.has(safeName)) {
      res.status(400).json({ error: 'Invalid archive filename.' });
      return;
    }
    const zipPath = path.join(resolveExplainerMediaDir(), safeName);
    streamAttachment(res, zipPath, safeName, 'application/zip');
  });

  app.get('/api/explainer-media/video/:filename', (req, res) => {
    const safeName = path.basename(req.params.filename || '');
    if (!/^[a-z0-9_]+\.mp4$/i.test(safeName)) {
      res.status(400).json({ error: 'Invalid video filename.' });
      return;
    }
    const targetPath = path.join(resolveExplainerMediaDir(), safeName);
    streamVideoMedia(req, res, targetPath, safeName);
  });

  app.get('/api/explainer-media/doc/:filename', (req, res) => {
    const safeName = path.basename(req.params.filename || '');
    if (!ALLOWED_DOCS.has(safeName)) {
      res.status(400).json({ error: 'Invalid document filename.' });
      return;
    }
    const targetPath = resolveExplainerDocPath(safeName);
    if (!targetPath) {
      res.status(404).json({ error: 'Requested file not found.' });
      return;
    }
    streamAttachment(res, targetPath, safeName, 'text/markdown; charset=utf-8');
  });

  // API JSON 404 fallback
  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}

export async function startServer() {
  const app = createApp();
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.join(__dirname, 'dist'));
  const httpServer = http.createServer(app);
  attachRealtimeWebSocketServer(httpServer);

  if (!isProd) {
    const vite = await import('vite');
    const viteServer = await vite.createServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(viteServer.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  }

  // Register PostgreSQL-backed background job handlers
  registerJobHandler('lifecycle.sweeper', async () => {
    const stats = await runMarketplaceLifecycleSweeper();
    return stats as unknown as Record<string, unknown>;
  });

  registerJobHandler('wishlist.listing_changed', async (payload) => {
    const stats = await processWishlistListingChangedJob(payload as any);
    return stats as unknown as Record<string, unknown>;
  });

  registerJobHandler('wishlist.sweeper', async () => {
    const stats = await processWishlistAndLifecycleAlertsSweep();
    return stats as unknown as Record<string, unknown>;
  });

  registerJobHandler('birthday.daily_greetings', async () => {
    const stats = await runDailyBirthdayGreetingSweep({ dryRun: false });
    return stats as unknown as Record<string, unknown>;
  });

  registerJobHandler('identity.retention_cleanup', async () => {
    const { runIdentityRetentionCleanup } = await import('./src/server/identityVerification.ts');
    const stats = await runIdentityRetentionCleanup();
    return stats as unknown as Record<string, unknown>;
  });

  // Enqueue idempotent background lifecycle, wishlist, retention, and Africa/Lagos daily birthday sweeps every 60s
  setInterval(async () => {
    try {
      const minuteBucket = Math.floor(Date.now() / 60_000);
      const lagos = getLagosDateParts();
      await jobQueue.enqueue({
        queueName: 'default',
        jobType: 'lifecycle.sweeper',
        idempotencyKey: `lifecycle-sweeper-${minuteBucket}`,
        payload: { scheduledAt: new Date().toISOString() },
        maxAttempts: 3,
      });
      await jobQueue.enqueue({
        queueName: 'default',
        jobType: 'wishlist.sweeper',
        idempotencyKey: `wishlist-sweeper-${minuteBucket}`,
        payload: { scheduledAt: new Date().toISOString() },
        maxAttempts: 3,
      });
      await jobQueue.enqueue({
        queueName: 'default',
        jobType: 'birthday.daily_greetings',
        idempotencyKey: `bday-${lagos.isoDate}`,
        payload: { lagosDate: lagos.isoDate },
        maxAttempts: 3,
      });
      await jobQueue.enqueue({
        queueName: 'default',
        jobType: 'identity.retention_cleanup',
        idempotencyKey: `id-retention-${lagos.isoDate}`,
        payload: { lagosDate: lagos.isoDate },
        maxAttempts: 3,
      });
      await processJobQueueTick({ queueName: 'default', limit: 20 });
    } catch (err: any) {
      console.warn('Background job queue tick warning:', err?.message || err);
    }
  }, 60_000).unref();

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`UrPlug modular monolith running on http://0.0.0.0:${PORT}`);
  });
}

const isMainEntry =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMainEntry) {
  startServer();
}
