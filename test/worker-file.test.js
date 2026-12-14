import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../api/index.mjs';

const TOKEN = '123456:unit-test-token';
const user = JSON.stringify({ id: 424242, first_name: 'EP5DRB' });

async function makeInitData(fields) {
  const enc = new TextEncoder();
  const hmac = async (keyBytes, data) => {
    const key = await crypto.subtle.importKey(
      'raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
    );
    return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
  };
  const hex = (bytes) => Buffer.from(bytes).toString('hex');

  const params = new URLSearchParams(fields);
  const dcs = [...params.entries()]
    .filter(([key]) => key !== 'hash')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');

  const secret = await hmac(enc.encode('WebAppData'), TOKEN);
  params.set('hash', hex(await hmac(secret, dcs)));
  return params.toString();
}

function fakeKv() {
  const store = new Map();
  return {
    async put(key, value, options = {}) {
      store.set(key, { value, metadata: options.metadata || null });
    },
    async getWithMetadata(key) {
      const hit = store.get(key);
      return hit ? { value: hit.value, metadata: hit.metadata } : { value: null, metadata: null };
    },
  };
}

const env = () => ({
  QSL_BOT_TOKEN: TOKEN,
  WEBHOOK_SECRET: 'hook-secret',
  QSL_FILES: fakeKv(),
});

async function storeRequest(envObj, initData) {
  const fd = new FormData();
  fd.append('photo', new Blob(['PNGDATA'], { type: 'image/png' }), 'QSL-A-B.png');
  fd.append('initData', initData);
  return worker.fetch(
    new Request('https://ep5drb.ir/qsl/api/store', {
      method: 'POST',
      body: fd,
      headers: { origin: 'https://ep5drb.ir' },
    }),
    envObj
  );
}

test('store keeps the file in KV and file endpoint serves it for downloadFile', async () => {
  const envObj = env();
  const initData = await makeInitData({
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: 'AAG1',
    user,
  });

  const stored = await storeRequest(envObj, initData);
  assert.equal(stored.status, 200);
  const data = await stored.json();
  assert.equal(data.ok, true);
  assert.match(data.url, /^https:\/\/ep5drb\.ir\/qsl\/api\/file\/[a-f0-9]{32}$/);

  const file = await worker.fetch(new Request(data.url), envObj);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('content-type'), 'image/png');
  assert.match(file.headers.get('content-disposition') || '', /attachment; filename="QSL-A-B\.png"/);
  assert.equal(file.headers.get('access-control-allow-origin'), 'https://web.telegram.org');
  assert.equal(await file.text(), 'PNGDATA');
});

test('store rejects bad initData and file endpoint 404s unknown ids', async () => {
  const envObj = env();

  const rejected = await storeRequest(envObj, 'auth_date=1&user=%7B%7D&hash=deadbeef');
  assert.equal(rejected.status, 401);
  assert.equal((await rejected.json()).error, 'auth_failed');

  const missing = await worker.fetch(
    new Request('https://ep5drb.ir/qsl/api/file/00000000000000000000000000000000'),
    envObj
  );
  assert.equal(missing.status, 404);
});
