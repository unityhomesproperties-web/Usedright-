import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import {
  createMaintenanceBypassToken,
  isAlwaysAllowedPath,
  isPublicMarketplaceApiPath,
  verifyBypassSecretInput,
  verifyMaintenanceBypassToken,
} from './maintenanceMode.ts';

const TEST_SECRET = crypto.randomBytes(32).toString('hex');

test('maintenance bypass tokens verify validly, reject tampering, and expire cleanly', () => {
  const now = Date.now();
  const token = createMaintenanceBypassToken(TEST_SECRET, now, 60_000);
  assert.equal(verifyMaintenanceBypassToken(token, TEST_SECRET, now), true);
  assert.equal(verifyMaintenanceBypassToken(token, TEST_SECRET, now + 61_000), false);
  assert.equal(verifyMaintenanceBypassToken(`${token}x`, TEST_SECRET, now), false);
  assert.equal(verifyMaintenanceBypassToken(token, 'different-secret-value-at-least-24-chars', now), false);
  assert.equal(verifyBypassSecretInput(TEST_SECRET, TEST_SECRET), true);
  assert.equal(verifyBypassSecretInput('wrong-secret', TEST_SECRET), false);
  assert.equal(verifyBypassSecretInput(TEST_SECRET, null), false);
});

test('health checks, webhooks, and Coming Soon assets remain always allowed', () => {
  assert.equal(isAlwaysAllowedPath('/api/health'), true);
  assert.equal(isAlwaysAllowedPath('/api/health/ready'), true);
  assert.equal(isAlwaysAllowedPath('/api/payments/webhook'), true);
  assert.equal(isAlwaysAllowedPath('/api/webhooks/identity'), true);
  assert.equal(isAlwaysAllowedPath('/coming-soon.html'), true);
  assert.equal(isAlwaysAllowedPath('/assets/urplug-logo.png'), true);
  assert.equal(isAlwaysAllowedPath('/products'), false);
  assert.equal(isAlwaysAllowedPath('/checkout'), false);
  assert.equal(isAlwaysAllowedPath('/admin'), false);
});

test('public marketplace API prefixes are classified accurately for maintenance gating', () => {
  assert.equal(isPublicMarketplaceApiPath('/api/state'), true);
  assert.equal(isPublicMarketplaceApiPath('/api/vendors/search'), true);
  assert.equal(isPublicMarketplaceApiPath('/api/catalogue/categories-schema'), true);
  assert.equal(isPublicMarketplaceApiPath('/api/resources/some-guide'), true);
  assert.equal(isPublicMarketplaceApiPath('/api/preorder/fee-policy'), true);
  assert.equal(isPublicMarketplaceApiPath('/api/legal/documents'), true);
  assert.equal(isPublicMarketplaceApiPath('/api/payments/webhook'), false);
  assert.equal(isPublicMarketplaceApiPath('/api/auth/login'), false);
});

test('Express server enforces Coming Soon on public routes, suppresses robots/sitemap, keeps health/webhooks open, and supports signed bypass cookie', async () => {
  const prevMaint = process.env.MAINTENANCE_MODE;
  const prevSecret = process.env.MAINTENANCE_BYPASS_SECRET;
  process.env.MAINTENANCE_MODE = 'true';
  process.env.MAINTENANCE_BYPASS_SECRET = TEST_SECRET;

  const { createApp } = await import('../../server.ts');
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const base = `http://127.0.0.1:${address.port}`;

  try {
    // 1. Direct navigation to public marketplace routes returns 503 Coming Soon + noindex
    for (const route of [
      '/',
      '/products',
      '/product/iphone-15-pro',
      '/categories',
      '/vendors',
      '/vendor/tech-hub',
      '/cart',
      '/checkout',
      '/login',
      '/register',
      '/account',
      '/orders',
      '/admin',
      '/resources',
      '/resources/buying-guide',
      '/?admin=true',
    ]) {
      const res = await fetch(`${base}${route}`);
      const body = await res.text();
      assert.equal(res.status, 503, `Expected 503 on ${route}`);
      assert.match(body, /Something better is coming\./, `Expected Coming Soon copy on ${route}`);
      assert.match(body, /Know Exactly What You’re Buying\./);
      assert.match(res.headers.get('x-robots-tag') || '', /noindex,\s*nofollow/i);
    }

    // 2. robots.txt and sitemap.xml suppress indexing
    const robotsRes = await fetch(`${base}/robots.txt`);
    const robotsText = await robotsRes.text();
    assert.equal(robotsRes.status, 200);
    assert.match(robotsText, /Disallow:\s*\//);
    assert.doesNotMatch(robotsText, /sitemap/i);

    const sitemapRes = await fetch(`${base}/sitemap.xml`);
    const sitemapText = await sitemapRes.text();
    assert.equal(sitemapRes.status, 200);
    assert.doesNotMatch(sitemapText, /<url>/);

    // 3. Unauthenticated public marketplace data APIs are blocked (503)
    const stateRes = await fetch(`${base}/api/state`);
    assert.equal(stateRes.status, 503);
    const stateJson = (await stateRes.json()) as { maintenance?: boolean };
    assert.equal(stateJson.maintenance, true);

    const catRes = await fetch(`${base}/api/catalogue/search?q=iphone`);
    assert.equal(catRes.status, 503);

    // 4. Infrastructure health check remains open (200)
    const readyRes = await fetch(`${base}/api/health/ready`);
    assert.equal(readyRes.status, 200);

    // 5. Webhook remains reachable (not 503 maintenance HTML; returns 503 missing secret or 401 invalid signature JSON)
    const whRes = await fetch(`${base}/api/payments/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const whJson = (await whRes.json()) as { error?: string; maintenance?: boolean };
    assert.equal(whJson.maintenance, undefined);
    assert.ok(whRes.status === 401 || whRes.status === 503);

    // 6. Spoofed session cookie or Bearer header CANNOT bypass maintenance mode
    const spoofedCookieRes = await fetch(`${base}/api/state`, {
      headers: { Cookie: 'urplug_sid=ur_fake_spoofed_session' },
    });
    assert.equal(spoofedCookieRes.status, 503);
    const spoofedBearerRes = await fetch(`${base}/products`, {
      headers: { Authorization: 'Bearer fake-token-long-enough-to-fool-prefix' },
    });
    assert.equal(spoofedBearerRes.status, 503);

    // 7. Wrong bypass secret rejected; valid secret issues HttpOnly cookie
    const badBypass = await fetch(`${base}/api/maintenance/bypass`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: 'wrong' }),
    });
    assert.equal(badBypass.status, 403);

    const goodBypass = await fetch(`${base}/api/maintenance/bypass`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: TEST_SECRET }),
    });
    assert.equal(goodBypass.status, 200);
    const setCookie = goodBypass.headers.get('set-cookie') || '';
    assert.match(setCookie, /urplug_maint_bypass=/);
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Lax/i);

    const bypassPair = setCookie.split(';')[0];
    const bypassedStateRes = await fetch(`${base}/api/state`, {
      headers: { Cookie: bypassPair },
    });
    assert.notEqual(bypassedStateRes.status, 503, 'Signed bypass cookie should pass maintenance gating');

    const logoutRes = await fetch(`${base}/api/maintenance/logout`, {
      method: 'POST',
      headers: { Cookie: bypassPair },
    });
    assert.equal(logoutRes.status, 200);
    assert.match(logoutRes.headers.get('set-cookie') || '', /urplug_maint_bypass=;/);

    // 8. Static Coming Soon HTML contains zero forbidden staging/demo/form elements
    const html = fs.readFileSync(path.join(process.cwd(), 'public', 'coming-soon.html'), 'utf8');
    assert.doesNotMatch(html, /staging\.urplug\.app/i);
    assert.doesNotMatch(html, /<form\b/i);
    assert.doesNotMatch(html, /@usedright\.demo/i);
    assert.match(html, /\/assets\/urplug-logo\.png/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (prevMaint === undefined) delete process.env.MAINTENANCE_MODE;
    else process.env.MAINTENANCE_MODE = prevMaint;
    if (prevSecret === undefined) delete process.env.MAINTENANCE_BYPASS_SECRET;
    else process.env.MAINTENANCE_BYPASS_SECRET = prevSecret;
  }
});
