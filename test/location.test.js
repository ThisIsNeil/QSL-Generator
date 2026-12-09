import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  locationSupport,
  currentPosition,
  LocationError,
} from '../src/location.js';

const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

function stubGeolocation(geolocation) {
  Object.defineProperty(globalThis, 'navigator', {
    value: { geolocation },
    configurable: true,
  });
}

function stubTelegram(manager) {
  globalThis.Telegram = { WebApp: { LocationManager: manager } };
}

afterEach(() => {
  delete globalThis.Telegram;
  if (navigatorDescriptor) {
    Object.defineProperty(globalThis, 'navigator', navigatorDescriptor);
  } else {
    delete globalThis.navigator;
  }
});

test('locationSupport: no Telegram and no geolocation are reported false', () => {
  const support = locationSupport();
  assert.equal(support.telegram, false);
  assert.equal(support.geolocation, false);
  assert.equal(typeof support.secureContext, 'boolean');
});

test('currentPosition: rejects UNSUPPORTED when neither source exists', async () => {
  await assert.rejects(currentPosition(), (err) => {
    assert.ok(err instanceof LocationError);
    assert.equal(err.code, 'UNSUPPORTED');
    assert.match(err.message, /جستجوی مکان/);
    return true;
  });
});

test('currentPosition: maps geolocation error codes to actionable messages', async () => {
  const cases = [
    [1, 'DENIED', 'دسترسی به موقعیت مکانی داده نشد'],
    [2, 'UNAVAILABLE', 'در دسترس نیست'],
    [3, 'TIMEOUT', 'طول کشید'],
  ];

  for (const [rawCode, expectedCode, expectedMessage] of cases) {
    stubGeolocation({
      getCurrentPosition(_success, error) {
        error({ code: rawCode, message: 'stub' });
      },
    });

    await assert.rejects(currentPosition(), (err) => {
      assert.ok(err instanceof LocationError, `expected LocationError for ${rawCode}`);
      assert.equal(err.code, expectedCode);
      assert.ok(
        err.message.includes(expectedMessage),
        `message for ${expectedCode} should mention ${expectedMessage}, got ${err.message}`,
      );
      return true;
    });
  }
});

test('currentPosition: geolocation success returns numbers and source', async () => {
  stubGeolocation({
    getCurrentPosition(success) {
      success({
        coords: { latitude: 35.6892, longitude: 51.389, accuracy: 12.5 },
      });
    },
  });

  const fix = await currentPosition({ timeoutMs: 500 });
  assert.equal(fix.source, 'geolocation');
  assert.equal(fix.lat, 35.6892);
  assert.equal(fix.lon, 51.389);
  assert.equal(fix.accuracy, 12.5);
});

test('currentPosition: NaN coordinates are rejected as UNAVAILABLE', async () => {
  stubGeolocation({
    getCurrentPosition(success) {
      success({ coords: { latitude: Number.NaN, longitude: 51.389 } });
    },
  });

  await assert.rejects(currentPosition({ timeoutMs: 500 }), (err) => {
    assert.equal(err.code, 'UNAVAILABLE');
    return true;
  });
});

test('currentPosition: Telegram success uses the native fix', async () => {
  stubTelegram({
    init(callback) {
      callback();
    },
    getLocation(callback) {
      callback({ latitude: 36.2605, longitude: 59.6168, accuracy: 30 });
    },
  });

  const fix = await currentPosition({ timeoutMs: 500 });
  assert.equal(fix.source, 'telegram');
  assert.equal(fix.lat, 36.2605);
  assert.equal(fix.lon, 59.6168);
  assert.equal(fix.accuracy, 30);
});

test('currentPosition: a silent Telegram manager settles by timeout', async () => {
  stubTelegram({
    init() {
      // Older clients or a refused permission screen: the callback never comes.
    },
    getLocation() {},
  });

  const started = Date.now();
  await assert.rejects(currentPosition({ timeoutMs: 150 }), (err) => {
    assert.ok(err instanceof LocationError);
    assert.equal(err.code, 'TIMEOUT');
    return true;
  });
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 2000, `expected a prompt timeout, waited ${elapsed}ms`);
});
