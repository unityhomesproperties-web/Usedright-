import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveRealtimeWsUrl } from './realtimeUrl.ts';

const PROD_LOC = { protocol: 'https:', host: 'urplug.app' };
const DEV_LOC = { protocol: 'http:', host: '127.0.0.1:3000' };

test('falls back to same-host /ws when VITE_WS_URL is unset or blank', () => {
  assert.equal(resolveRealtimeWsUrl(undefined, DEV_LOC), 'ws://127.0.0.1:3000/ws');
  assert.equal(resolveRealtimeWsUrl('', PROD_LOC), 'wss://urplug.app/ws');
  assert.equal(
    resolveRealtimeWsUrl('   ', PROD_LOC, 'wst_abc123'),
    'wss://urplug.app/ws?ticket=wst_abc123'
  );
});

test('uses configured VITE_WS_URL in production and appends only wst_* tickets', () => {
  assert.equal(
    resolveRealtimeWsUrl('wss://api.urplug.app/ws', PROD_LOC),
    'wss://api.urplug.app/ws'
  );
  assert.equal(
    resolveRealtimeWsUrl('wss://api.urplug.app/ws/', PROD_LOC, 'wst_ticket_99'),
    'wss://api.urplug.app/ws?ticket=wst_ticket_99'
  );
  assert.equal(
    resolveRealtimeWsUrl('wss://api.urplug.app', PROD_LOC, 'wst_bare'),
    'wss://api.urplug.app/ws?ticket=wst_bare'
  );
});

test('normalizes http/https schemes to ws/wss and strips any stray query tokens', () => {
  assert.equal(
    resolveRealtimeWsUrl('https://api.urplug.app/ws?token=leak#frag', PROD_LOC),
    'wss://api.urplug.app/ws'
  );
  assert.equal(
    resolveRealtimeWsUrl('http://localhost:3000/ws', DEV_LOC, 'wst_ok'),
    'ws://localhost:3000/ws?ticket=wst_ok'
  );
});

test('rejects non-wst_ tokens in query string and malformed configured URLs', () => {
  assert.equal(
    resolveRealtimeWsUrl('wss://api.urplug.app/ws', PROD_LOC, 'ur_session_secret'),
    'wss://api.urplug.app/ws'
  );
  assert.equal(
    resolveRealtimeWsUrl('not a valid url', PROD_LOC, 'wst_safe'),
    'wss://urplug.app/ws?ticket=wst_safe'
  );
  assert.equal(resolveRealtimeWsUrl('javascript:alert(1)', PROD_LOC), 'wss://urplug.app/ws');
});
