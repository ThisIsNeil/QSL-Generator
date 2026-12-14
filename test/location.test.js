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

test('currentPosition: silent sources settle near the timeout, not timeout + 2 grace', async () => {
  let geoOptions = null;
  stubTelegram({
    init() {
      // Never calls back: an old client or a refused permission screen.
    },
    getLocation() {},
  });
  stubGeolocation({
    getCurrentPosition(_success, _error, options) {
      geoOptions = options;
      // Never calls back either.
    },
  });

  const timeoutMs = 150;
  const started = Date.now();
  await assert.rejects(currentPosition({ timeoutMs }), (err) => {
    assert.ok(err instanceof LocationError);
    assert.equal(err.code, 'TIMEOUT');
    return true;
  });
  const elapsed = Date.now() - started;

  // Budget + one small grace, not the old ~budget + 800 + 800 path.
  assert.ok(
    elapsed < timeoutMs + 800 + 150,
    `expected prompt settlement, waited ${elapsed}ms`,
  );
  // The geolocation attempt must track the real remaining budget, not be
  // floored to the whole 800ms grace window.
  assert.ok(geoOptions, 'geolocation should be attempted after Telegram times out');
  assert.ok(
    geoOptions.timeout <= timeoutMs,
    `geo timeout should stay within the budget, got ${geoOptions.timeout}ms`,
  );
});

test('currentPosition: a silent geolocation alone honours a small timeout', async () => {
  stubGeolocation({
    getCurrentPosition() {
      // No callback: only our hard timeout can settle this.
    },
  });

  const timeoutMs = 150;
  const started = Date.now();
  await assert.rejects(currentPosition({ timeoutMs }), (err) => {
    assert.equal(err.code, 'TIMEOUT');
    return true;
  });
  const elapsed = Date.now() - started;
  assert.ok(elapsed < timeoutMs + 400, `expected ~${timeoutMs}ms, waited ${elapsed}ms`);
});

test('locationSupport: Telegram clients below 8.0 are reported unsupported', () => {
  globalThis.Telegram = {
    WebApp: {
      version: '7.9',
      LocationManager: {
        init(callback) { callback?.(); },
        getLocation(callback) { callback({ latitude: 1, longitude: 2 }); },
      },
    },
  };
  assert.equal(locationSupport().telegram, false);
});

test('currentPosition: already-inited Telegram manager skips init callback wait', async () => {
  const manager = {
    isInited: true,
    isLocationAvailable: true,
    isAccessRequested: true,
    isAccessGranted: true,
    init() {
      // Real shim: when already inited, the callback is never invoked.
    },
    getLocation(callback) {
      callback({ latitude: 35.7, longitude: 51.4, horizontal_accuracy: 25 });
    },
  };
  stubTelegram(manager);

  const fix = await currentPosition({ timeoutMs: 500 });
  assert.equal(fix.source, 'telegram');
  assert.equal(fix.lat, 35.7);
  assert.equal(fix.accuracy, 25);
});

test('currentPosition: Telegram getLocation may use (null, data) callback form', async () => {
  stubTelegram({
    isInited: false,
    isLocationAvailable: true,
    isAccessGranted: true,
    init(callback) { this.isInited = true; callback(); },
    getLocation(callback) {
      callback(null, { latitude: 36.26, longitude: 59.61, horizontal_accuracy: 40 });
    },
  });

  const fix = await currentPosition({ timeoutMs: 500 });
  assert.equal(fix.source, 'telegram');
  assert.equal(fix.lat, 36.26);
  assert.equal(fix.accuracy, 40);
});

test('currentPosition: unavailable Telegram location fails fast to geolocation', async () => {
  let getLocationCalled = false;
  stubTelegram({
    isInited: false,
    isLocationAvailable: false,
    isAccessRequested: false,
    isAccessGranted: false,
    init(callback) { this.isInited = true; callback(); },
    getLocation(callback) {
      getLocationCalled = true;
      callback({ latitude: 1, longitude: 2 });
    },
  });
  stubGeolocation({
    getCurrentPosition(success) {
      success({ coords: { latitude: 35.6892, longitude: 51.389, accuracy: 90 } });
    },
  });

  const fix = await currentPosition({ timeoutMs: 1000 });
  assert.equal(fix.source, 'geolocation');
  assert.equal(fix.lat, 35.6892);
  assert.equal(getLocationCalled, false);
});

test('currentPosition: browser asks low accuracy first, then retries high on timeout', async () => {
  const seenOptions = [];
  stubGeolocation({
    getCurrentPosition(success, error, options) {
      seenOptions.push(options);
      if (seenOptions.length === 1) {
        error({ code: 3, message: 'timeout stub' });
      } else {
        success({ coords: { latitude: 34.64, longitude: 50.88, accuracy: 15 } });
      }
    },
  });

  const fix = await currentPosition({ timeoutMs: 2000 });
  assert.equal(fix.source, 'geolocation');
  assert.equal(fix.lat, 34.64);
  assert.equal(seenOptions[0].enableHighAccuracy, false);
  assert.equal(seenOptions[1].enableHighAccuracy, true);
});
