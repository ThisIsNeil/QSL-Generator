import test from 'node:test';
import assert from 'node:assert/strict';
import { validateInitData } from '../api/validate.mjs';

const TOKEN = '123456:unit-test-token';

/** ساخته کردن initData امضادار با همان الگوریتم رسمی (fixture سازنده). */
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
    .filter(([key]) => key !== 'hash' && key !== 'signature')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');

  const secret = await hmac(enc.encode('WebAppData'), TOKEN);
  params.set('hash', hex(await hmac(secret, dcs)));
  return params.toString();
}

const user = JSON.stringify({ id: 424242, first_name: 'EP5DRB' });

test('valid initData returns the telegram user', async () => {
  const initData = await makeInitData({
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: 'AAG1',
    user,
  });
  const parsed = await validateInitData(initData, TOKEN);
  assert.equal(parsed.id, 424242);
  assert.equal(parsed.first_name, 'EP5DRB');
});

test('wrong token or tampered hash is rejected', async () => {
  const initData = await makeInitData({
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: 'AAG1',
    user,
  });
  assert.equal(await validateInitData(initData, '999:other-token'), null);

  const params = new URLSearchParams(initData);
  params.set('user', JSON.stringify({ id: 1, first_name: 'fake' }));
  assert.equal(await validateInitData(params.toString(), TOKEN), null);
});

test('stale auth_date is rejected', async () => {
  const initData = await makeInitData({
    auth_date: String(Math.floor(Date.now() / 1000) - 100000),
    user,
  });
  assert.equal(await validateInitData(initData, TOKEN), null);
});

test('missing hash or user is rejected', async () => {
  assert.equal(await validateInitData('auth_date=1&user=%7B%7D', TOKEN), null);
  assert.equal(await validateInitData('', TOKEN), null);
  assert.equal(await validateInitData(null, TOKEN), null);
});
