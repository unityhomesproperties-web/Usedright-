import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { ensureDatabaseSeeded, resetDatabaseToSeed } from './src/db/seed.ts';
import { db, isDatabaseConfigured, pool } from './src/db/index.ts';
import { sql } from 'drizzle-orm';
import { optionalAuth, requireSuperAdminOrOwner } from './src/middleware/auth.ts';
import { inspectUploadStorageConfig } from './src/server/fileStorage.ts';
import {
  inspectBachsConfiguration,
  inspectOtpHmacConfig,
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
import { editorialRouter } from './src/server/routes/editorial.ts';
import { productUpgradeRouter } from './src/server/routes/productUpgrade.ts';
import { fulfilmentLifecycleRouter } from './src/server/routes/fulfilmentLifecycle.ts';
import { deliveryPricingRouter } from './src/server/routes/deliveryPricing.ts';
import { vendorOperationsRouter } from './src/server/routes/vendorOperations.ts';
import {
  listPublishedArticles,
  listPublishedCategories,
  renderEditorialSsrHtml,
} from './src/server/editorialService.ts';
import {
  attachRealtimeWebSocketServer,
  closeRealtimeWebSocketServer,
} from './src/server/realtimeHub.ts';
import { getLagosDateParts, runDailyBirthdayGreetingSweep } from './src/server/birthdayEngine.ts';
import {
  processWishlistAndLifecycleAlertsSweep,
  processWishlistListingChangedJob,
} from './src/server/wishlistNotifications.ts';
import {
  MAINTENANCE_BYPASS_COOKIE,
  createMaintenanceBypassToken,
  createMaintenanceMiddleware,
  getMaintenanceBypassSecret,
  isMaintenanceModeEnabled,
  verifyBypassSecretInput,
} from './src/server/maintenanceMode.ts';
import { rateLimitMiddleware } from './src/server/rateLimit.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  let viteHtmlTransformer: ((url: string, html: string) => Promise<string>) | null = null;
  app.locals.setViteHtmlTransformer = (fn: (url: string, html: string) => Promise<string>) => {
    viteHtmlTransformer = fn;
  };

  const trustProxyHopsRaw = Number(process.env.TRUST_PROXY_HOPS || (isProductionEnvironment() ? 1 : 0));
  if (Number.isInteger(trustProxyHopsRaw) && trustProxyHopsRaw > 0) {
    app.set('trust proxy', trustProxyHopsRaw);
  }

  const allowedCorsOrigins = String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  const cspDirectives = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "script-src 'self' 'unsafe-inline' https://apis.google.com https://www.gstatic.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    "media-src 'self' data: blob: https:",
    "connect-src 'self' ws: wss: https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com https://firebase.googleapis.com https://sandbox-api.bachs.io https://api.bachs.io",
    "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com",
    "worker-src 'self' blob:",
  ].join('; ');

  app.use((req, res, next) => {
    const isProdEnv = isProductionEnvironment();
    const effectiveCsp = isProdEnv
      ? `${cspDirectives}; frame-ancestors 'none'`
      : cspDirectives;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', effectiveCsp);
    if (isProdEnv) {
      res.setHeader('X-Frame-Options', 'DENY');
    }
    if (isProdEnv || req.secure) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    // Explicit allowlisted CORS only when ALLOWED_ORIGINS is configured
    const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.replace(/\/+$/, '') : '';
    if (reqOrigin && allowedCorsOrigins.length > 0 && allowedCorsOrigins.includes(reqOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  // Mount raw body parser BEFORE express.json() for Bachs & Identity webhook HMAC verification
  app.use('/api/payments/webhook', express.raw({ type: 'application/json', limit: '2mb' }));
  app.use('/api/webhooks/identity', express.raw({ type: 'application/json', limit: '2mb' }));

  // Standard JSON parser for all remaining API routes (skip routes that define custom larger parsers)
  app.use((req, res, next) => {
    if (
      req.originalUrl.startsWith('/api/payments/webhook') ||
      req.originalUrl.startsWith('/api/webhooks/identity') ||
      req.originalUrl.startsWith('/api/chat/attachments') ||
      req.originalUrl.startsWith('/api/verification/liveness/complete')
    ) {
      next();
      return;
    }
    const isMediaUploadRoute =
      req.originalUrl.startsWith('/api/uploads/image') ||
      req.originalUrl.startsWith('/api/profile/avatar') ||
      req.originalUrl.startsWith('/api/vendor/onboarding/documents');
    express.json({ limit: isMediaUploadRoute ? '15mb' : '2mb' })(req, res, next);
  });

  // Public maintenance mode protection (activated strictly when MAINTENANCE_MODE=true)
  const distComingSoonPath = path.join(__dirname, 'dist', 'coming-soon.html');
  const publicComingSoonPath = path.join(__dirname, 'public', 'coming-soon.html');
  const resolveComingSoonPath = () =>
    fs.existsSync(distComingSoonPath) ? distComingSoonPath : publicComingSoonPath;
  app.use(
    createMaintenanceMiddleware(publicComingSoonPath, () =>
      fs.readFileSync(resolveComingSoonPath(), 'utf8')
    )
  );

  app.get('/api/maintenance/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.json({
      ok: true,
      maintenanceMode: isMaintenanceModeEnabled(),
      bypassConfigured: Boolean(getMaintenanceBypassSecret()),
    });
  });

  app.post(
    '/api/maintenance/bypass',
    rateLimitMiddleware({
      keyPrefix: 'maint_bypass',
      maxRequests: 10,
      windowMs: 15 * 60_000,
      message: 'Too many maintenance access attempts. Please wait and try again.',
    }),
    (req, res) => {
      const secret = getMaintenanceBypassSecret();
      if (!secret) {
        res.status(503).json({
          ok: false,
          error: 'Maintenance bypass is not configured on this server.',
        });
        return;
      }
      if (!verifyBypassSecretInput(req.body?.secret, secret)) {
        res.status(403).json({
          ok: false,
          error: 'Invalid access credentials.',
        });
        return;
      }
      const token = createMaintenanceBypassToken(secret);
      res.cookie(MAINTENANCE_BYPASS_COOKIE, token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: isProductionEnvironment(),
        maxAge: 12 * 60 * 60 * 1000,
        path: '/',
      });
      res.status(200).json({ ok: true, bypassed: true });
    }
  );

  app.post('/api/maintenance/logout', (_req, res) => {
    res.clearCookie(MAINTENANCE_BYPASS_COOKIE, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProductionEnvironment(),
      path: '/',
    });
    res.status(200).json({ ok: true, bypassed: false });
  });

  app.get('/api/health', async (_req, res) => {
    try {
      await ensureDatabaseSeeded();
      const bachsInfo = inspectBachsConfiguration();
      const otpInfo = inspectOtpHmacConfig();
      const storageInfo = inspectUploadStorageConfig();
      const { inspectFirebaseAdminConfig } = await import('./src/lib/firebase-admin.ts');
      const { inspectNotificationProviders } = await import('./src/server/notifications/emailSmsProvider.ts');
      res.json({
        ok: true,
        service: 'usedright-marketplace-api',
        environment: resolveAppEnvironment(),
        demoModeAllowed: isDemoModeAllowed(),
        databaseConfigured: isDatabaseConfigured(),
        bachsConfigured: bachsInfo.usableForCurrentEnvironment,
        bachsKeyMode: bachsInfo.keyMode,
        bachsFormatValid: bachsInfo.formatValid,
        bachsWebhookSecretConfigured: bachsInfo.webhookSecretConfigured,
        otpHmacConfigured: otpInfo.status === 'configured_strong',
        otpHmacStatus: otpInfo.status,
        firebaseAdmin: inspectFirebaseAdminConfig(),
        notifications: inspectNotificationProviders(),
        storage: {
          provider: storageInfo.provider,
          persistentConfigured: storageInfo.persistentConfigured,
          objectStorageBucketConfigured: storageInfo.objectStorageBucketConfigured,
          objectStorageActive: storageInfo.objectStorageActive,
          missingObjectStorageVars: storageInfo.missingObjectStorageVars,
          antivirusConfigured: storageInfo.antivirusConfigured,
          antivirusProvider: storageInfo.antivirusProvider,
          signedUrlTtlSeconds: storageInfo.signedUrlTtlSeconds,
        },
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

  app.get('/api/health/ready', async (_req, res) => {
    try {
      if (!isDatabaseConfigured()) {
        res.status(503).json({
          ready: false,
          database: 'unconfigured',
        });
        return;
      }
      await db.execute(sql`SELECT 1`);
      const bachsInfo = inspectBachsConfiguration();
      const otpInfo = inspectOtpHmacConfig();
      res.json({
        ready: true,
        database: 'connected',
        environment: resolveAppEnvironment(),
        bachsConfigured: bachsInfo.usableForCurrentEnvironment,
        otpHmacConfigured: otpInfo.status === 'configured_strong',
      });
    } catch (err) {
      console.error('Readiness probe error:', err);
      res.status(503).json({
        ready: false,
        database: 'unreachable',
      });
    }
  });

  // Scoped marketplace state endpoint: public catalog/config for visitors;
  // orders, chat, holds, and department queues strictly scoped to authenticated session.
  app.get('/api/state', optionalAuth(), async (req, res) => {
    try {
      const snapshot = await buildClientStateSnapshot(req.auth || null);
      const acceptEncoding = String(req.headers['accept-encoding'] || '');
      res.setHeader('Vary', 'Accept-Encoding');
      const payload = JSON.stringify(snapshot);
      if (payload.length >= 1024 && /\bgzip\b/i.test(acceptEncoding)) {
        const compressed = zlib.gzipSync(payload, { level: 6 });
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Content-Length', String(compressed.length));
        res.end(compressed);
        return;
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.send(payload);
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
  app.use('/api', editorialRouter);
  app.use('/api', productUpgradeRouter);
  app.use('/api', fulfilmentLifecycleRouter);
  app.use('/api', deliveryPricingRouter);
  app.use('/api', vendorOperationsRouter);

  app.get('/robots.txt', async (_req, res) => {
    try {
      const { getBrandConfig } = await import('./src/server/brandConfig.ts');
      const brand = await getBrandConfig();
      const base = (brand.canonicalUrl || 'https://urplug.app').replace(/\/+$/, '');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.send(
        [
          'User-agent: *',
          'Allow: /',
          'Allow: /resources',
          'Allow: /sitemap.xml',
          'Disallow: /api/',
          'Disallow: /admin',
          '',
          `Sitemap: ${base}/sitemap.xml`,
          '',
        ].join('\n')
      );
    } catch {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.send('User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: https://urplug.app/sitemap.xml\n');
    }
  });

  app.get('/sitemap.xml', async (_req, res) => {
    try {
      const { loadFullMarketplaceState } = await import('./src/server/repository.ts');
      const [state, editorialCategories, editorialResult] = await Promise.all([
        loadFullMarketplaceState(),
        listPublishedCategories(),
        listPublishedArticles({ limit: 100 }),
      ]);
      const base = (state.brandConfig?.canonicalUrl || 'https://urplug.app').replace(/\/+$/, '');
      const nowIso = new Date().toISOString().slice(0, 10);
      const urls: string[] = [
        `<url><loc>${base}/</loc><lastmod>${nowIso}</lastmod><changefreq>daily</changefreq><priority>1.0</priority></url>`,
        `<url><loc>${base}/resources</loc><lastmod>${nowIso}</lastmod><changefreq>daily</changefreq><priority>0.9</priority></url>`,
      ];
      for (const eCat of editorialCategories) {
        if (eCat.isActive) {
          urls.push(
            `<url><loc>${base}/resources/category/${encodeURIComponent(eCat.slug)}</loc><lastmod>${nowIso}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>`
          );
        }
      }
      for (const art of editorialResult.articles) {
        if (art.status === 'published') {
          const lastmod = (art.updatedAt || art.publishedAt || nowIso).slice(0, 10);
          urls.push(
            `<url><loc>${base}/resources/${encodeURIComponent(art.slug)}</loc><lastmod>${lastmod}</lastmod><changefreq>weekly</changefreq><priority>0.85</priority></url>`
          );
        }
      }
      for (const cat of state.platformConfig?.categories || []) {
        if (cat.enabled) {
          urls.push(
            `<url><loc>${base}/?category=${encodeURIComponent(cat.id)}</loc><lastmod>${nowIso}</lastmod><changefreq>daily</changefreq><priority>0.8</priority></url>`
          );
        }
      }
      for (const item of state.listings || []) {
        if (item.status === 'Active' && (item.stockQuantity ?? 1) > 0) {
          urls.push(
            `<url><loc>${base}/?listing=${encodeURIComponent(item.id)}</loc><lastmod>${nowIso}</lastmod><changefreq>daily</changefreq><priority>0.7</priority></url>`
          );
        }
      }
      const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  ${urls.join('\n  ')}\n</urlset>`;
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.send(xml);
    } catch {
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.send(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>https://urplug.app/</loc><priority>1.0</priority></url>\n</urlset>'
      );
    }
  });

  // Explainer Video Kit & Production Documents download endpoints
  const EXPLAINER_PUBLIC_DIR = path.resolve(__dirname, 'public', 'explainer-media');
  const EXPLAINER_PERSIST_DIR = path.resolve(
    __dirname,
    '.aistudio',
    'artifacts',
    'brain',
    '5caee668-c283-4f69-a07d-c1cbded0f90a',
    'explainer_media',
  );
  const EXPLAINER_FALLBACK_DIR = path.resolve(__dirname, '.aistudio', 'artifacts', 'computer_use');
  const EXPLAINER_DOCS_DIR = path.resolve(
    __dirname,
    '.aistudio',
    'artifacts',
    'brain',
    '5caee668-c283-4f69-a07d-c1cbded0f90a',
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
    for (const candidate of [EXPLAINER_PUBLIC_DIR, EXPLAINER_PERSIST_DIR, EXPLAINER_FALLBACK_DIR]) {
      if (
        fs.existsSync(candidate) &&
        (fs.existsSync(path.join(candidate, 'urplug_walkthrough_ng_pack.zip')) ||
          fs.existsSync(path.join(candidate, 'urplug_walkthrough_6m19s_ng_9x16.mp4')) ||
          fs.existsSync(path.join(candidate, 'urplug_explainer_package.zip')))
      ) {
        return candidate;
      }
    }
    return EXPLAINER_PUBLIC_DIR;
  };

  const resolveExplainerDocPath = (safeName: string): string | null => {
    const p1 = path.join(EXPLAINER_TRACKED_DOCS_DIR, safeName);
    if (fs.existsSync(p1)) return p1;
    const p2 = path.join(EXPLAINER_DOCS_DIR, safeName);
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

  // SSR HTML, SEO metadata, Schema.org JSON-LD, and real 404 status for /resources*
  app.get(['/resources', '/resources/category/:slug', '/resources/:slug'], async (req, res, next) => {
    try {
      const distHtmlPath = path.join(__dirname, 'dist', 'index.html');
      const rootHtmlPath = path.join(__dirname, 'index.html');
      const useDist = process.env.NODE_ENV === 'production' && fs.existsSync(distHtmlPath);
      const templatePath = useDist ? distHtmlPath : rootHtmlPath;
      if (!fs.existsSync(templatePath)) {
        next();
        return;
      }
      const templateHtml = fs.readFileSync(templatePath, 'utf8');
      const ssr = await renderEditorialSsrHtml({
        templateHtml,
        requestPath: req.path,
      });
      const finalHtml = viteHtmlTransformer
        ? await viteHtmlTransformer(req.originalUrl, ssr.html)
        : ssr.html;
      res.status(ssr.status).setHeader('Content-Type', 'text/html; charset=utf-8').send(finalHtml);
    } catch (err) {
      console.error('SSR editorial route error:', err);
      next(err);
    }
  });

  // Global error handler: return sanitized JSON for malformed JSON / oversized payloads / unexpected API errors
  app.use(
    (
      err: any,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      const isApi = req.originalUrl.startsWith('/api/');
      if (err?.type === 'entity.parse.failed') {
        res.status(400).json({ error: 'Malformed JSON request body.' });
        return;
      }
      if (err?.type === 'entity.too.large' || err?.status === 413) {
        res.status(413).json({ error: 'Request payload exceeds the allowed size limit.' });
        return;
      }
      console.error('Unhandled Express error:', err?.message || err);
      if (isApi) {
        const status =
          typeof err?.status === 'number' && err.status >= 400 && err.status < 600
            ? err.status
            : 500;
        const message =
          status >= 500 ? 'Internal server error.' : String(err?.message || 'Request failed.');
        res.status(status).json({ error: message });
        return;
      }
      next(err);
    }
  );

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
    if (typeof app.locals.setViteHtmlTransformer === 'function') {
      app.locals.setViteHtmlTransformer((url: string, html: string) =>
        viteServer.transformIndexHtml(url, html)
      );
    }
    app.use(viteServer.middlewares);
  } else {
    app.use(
      express.static(path.join(__dirname, 'dist'), {
        index: false,
        setHeaders(res, filePath) {
          const normalized = filePath.replace(/\\/g, '/');
          if (normalized.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (/\/assets\/[^/]+-[a-zA-Z0-9_-]{8,}\.(js|css|woff2?)$/i.test(normalized)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (/\.(webp|avif|jpe?g|png|svg|gif|ico)$/i.test(normalized)) {
            res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
          }
        },
      })
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-cache');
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

  registerJobHandler('payout.daily_batch', async (payload) => {
    const { runDailyVendorPayoutBatch } = await import('./src/server/payoutEngine.ts');
    const batchDate = typeof payload?.lagosDate === 'string' ? payload.lagosDate : undefined;
    const stats = await runDailyVendorPayoutBatch({
      batchDate,
      triggeredByUid: 'system',
      dryRun: false,
      includeDemo: false,
      notes: 'Automated daily Africa/Lagos vendor payout batch',
    });
    return stats as unknown as Record<string, unknown>;
  });

  // Enqueue idempotent background lifecycle, wishlist, retention, daily payout, and Africa/Lagos birthday sweeps every 60s
  const schedulerInterval = setInterval(async () => {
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
      await jobQueue.enqueue({
        queueName: 'default',
        jobType: 'payout.daily_batch',
        idempotencyKey: `daily-payout-${lagos.isoDate}`,
        payload: { lagosDate: lagos.isoDate },
        maxAttempts: 3,
      });
      await processJobQueueTick({ queueName: 'default', limit: 20 });
    } catch (err: any) {
      console.warn('Background job queue tick warning:', err?.message || err);
    }
  }, 60_000);
  schedulerInterval.unref();

  let shuttingDown = false;
  const gracefulShutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}; shutting down UrPlug gracefully...`);
    clearInterval(schedulerInterval);
    const forceExitTimer = setTimeout(() => {
      console.error('Forced exit after shutdown timeout.');
      process.exit(1);
    }, 10_000);
    forceExitTimer.unref();
    try {
      await closeRealtimeWebSocketServer();
      await new Promise<void>((resolve) => {
        httpServer.close(() => resolve());
      });
      await pool.end();
      process.exit(0);
    } catch (err) {
      console.error('Error during graceful shutdown:', err);
      process.exit(1);
    }
  };
  process.once('SIGTERM', () => {
    void gracefulShutdown('SIGTERM');
  });
  process.once('SIGINT', () => {
    void gracefulShutdown('SIGINT');
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`UrPlug modular monolith running on http://0.0.0.0:${PORT}`);
  });
}

const isMainEntry =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMainEntry) {
  startServer();
}
