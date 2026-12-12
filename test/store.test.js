/**
 * رفتار ذخیرهسازی: ابر در دسترس است ولی محلی تازه تر است، یا پاک کردن با ذخیره
 * رقابت می کند. هر دو جا قبلاً دادهٔ کهنه برمی گشت.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { loadState, saveState, clearState, STORE_KEY } from '../src/store.js';

function installStorage({ withCloud = true, delay = 0 } = {}) {
  const local = new Map();
  const cloud = new Map();
  const later = (fn) => setTimeout(fn, delay);

  globalThis.window = {
    localStorage: {
      getItem: (key) => (local.has(key) ? local.get(key) : null),
      setItem: (key, value) => local.set(key, String(value)),
      removeItem: (key) => local.delete(key),
    },
    Telegram: withCloud
      ? {
          WebApp: {
            CloudStorage: {
              getItem: (key, cb) => later(() => cb(null, cloud.get(key) ?? null)),
              setItem: (key, value, cb) => later(() => {
                cloud.set(key, value);
                cb(null);
              }),
              removeItem: (key, cb) => later(() => {
                cloud.delete(key);
                cb(null);
              }),
            },
          },
        }
      : undefined,
  };

  return { local, cloud };
}

test('saveState adds a timestamp and prefers the cloud when it succeeds', async () => {
  const { local, cloud } = installStorage();
  const result = await saveState({ title: 'اول' });
  assert.equal(result.source, 'cloud');
  assert.ok(cloud.has(STORE_KEY));
  assert.equal(local.has(STORE_KEY), false);
  const parsed = JSON.parse(cloud.get(STORE_KEY));
  assert.equal(parsed.title, 'اول');
  assert.equal(typeof parsed.savedAt, 'number');
});

test('a newer local copy wins over an older cloud copy', async () => {
  const { local, cloud } = installStorage();
  const now = Date.now();
  cloud.set(STORE_KEY, JSON.stringify({ title: 'کهنه', savedAt: now - 10000 }));
  local.set(STORE_KEY, JSON.stringify({ title: 'تازه', savedAt: now }));

  const result = await loadState();
  assert.equal(result.source, 'local');
  assert.equal(result.data.title, 'تازه');
});

test('an older local copy does not override a newer cloud copy', async () => {
  const { local, cloud } = installStorage();
  const now = Date.now();
  cloud.set(STORE_KEY, JSON.stringify({ title: 'تازه', savedAt: now }));
  local.set(STORE_KEY, JSON.stringify({ title: 'کهنه', savedAt: now - 10000 }));

  const result = await loadState();
  assert.equal(result.source, 'cloud');
  assert.equal(result.data.title, 'تازه');
});

test('clearState awaits cloud removal and clears both copies', async () => {
  const { local, cloud } = installStorage({ delay: 20 });
  cloud.set(STORE_KEY, JSON.stringify({ title: 'قدیمی', savedAt: 1 }));
  local.set(STORE_KEY, JSON.stringify({ title: 'قدیمی', savedAt: 2 }));

  await clearState();
  assert.equal(cloud.has(STORE_KEY), false);
  assert.equal(local.has(STORE_KEY), false);
});

test('a failed cloud removal leaves a clear marker instead of the old card', async () => {
  const { cloud } = installStorage();
  await saveState({ title: 'قدیمی' });
  globalThis.window.Telegram.WebApp.CloudStorage.removeItem = (key, cb) => cb(new Error('failed'));

  await clearState();
  assert.ok(cloud.has(STORE_KEY));
  const result = await loadState();
  assert.equal(result.data, null);
});

test('without a cloud client, loadState reads the local copy', async () => {
  const { local } = installStorage({ withCloud: false });
  local.set(STORE_KEY, JSON.stringify({ title: 'محلی', savedAt: 1 }));
  const result = await loadState();
  assert.equal(result.source, 'local');
  assert.equal(result.data.title, 'محلی');
});
