/**
 * location.js — «موقعیت من»
 *
 * Two optional sources, tried in order:
 *   1. Telegram Mini App LocationManager (Bot API 8.0+).
 *   2. The browser Geolocation API (needs https or localhost).
 *
 * Plain ES module, no dependencies. Never hangs: every path settles within
 * the caller's time budget plus a small grace, even when a native Telegram
 * permission screen never calls back.
 */

const DEFAULT_TIMEOUT_MS = 12000;
const TELEGRAM_SHARE = 0.6;
const MIN_ATTEMPT_MS = 120;
const GRACE_MS = 800;

/** Persian, actionable messages. No U+200C anywhere. */
const MESSAGES = {
  UNSUPPORTED:
    'در این محیط امکان خواندن موقعیت مکانی وجود ندارد. از دکمه جستجوی مکان استفاده کنید.',
  DENIED:
    'دسترسی به موقعیت مکانی داده نشد. از دکمه جستجوی مکان استفاده کنید.',
  UNAVAILABLE:
    'موقعیت مکانی در دسترس نیست. اتصال اینترنت یا GPS را بررسی کنید یا از جستجوی مکان استفاده کنید.',
  TIMEOUT:
    'خواندن موقعیت مکانی طول کشید و انجام نشد. دوباره تلاش کنید یا از جستجوی مکان استفاده کنید.',
  INTERRUPTED:
    'خواندن موقعیت مکانی نیمه کاره ماند. دوباره تلاش کنید یا از جستجوی مکان استفاده کنید.',
};

export class LocationError extends Error {
  /**
   * @param {'UNSUPPORTED'|'DENIED'|'UNAVAILABLE'|'TIMEOUT'|'INTERRUPTED'} code
   * @param {string} message Persian, user facing.
   */
  constructor(code, message) {
    super(message);
    this.name = 'LocationError';
    this.code = code;
  }
}

function toLocationError(err) {
  if (err instanceof LocationError) return err;
  return new LocationError('UNAVAILABLE', MESSAGES.UNAVAILABLE);
}

function positiveNumber(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

/** The Telegram LocationManager, or null when unavailable. Guards every access. */
function telegramLocationManager() {
  try {
    const telegram =
      globalThis.Telegram ??
      (typeof window !== 'undefined' ? window.Telegram : undefined);
    const webApp = telegram && telegram.WebApp;
    const manager = webApp && webApp.LocationManager;
    if (
      manager &&
      typeof manager.init === 'function' &&
      typeof manager.getLocation === 'function'
    ) {
      return manager;
    }
  } catch {
    // Hostile or partial Telegram shim: treat as unavailable.
  }
  return null;
}

function browserGeolocation() {
  try {
    if (typeof navigator === 'undefined') return null;
    const geo = navigator.geolocation;
    if (geo && typeof geo.getCurrentPosition === 'function') return geo;
  } catch {
    // Ignore broken navigator shims.
  }
  return null;
}

function isSecure() {
  if (globalThis.isSecureContext === true) return true;
  try {
    return typeof window !== 'undefined' && window.isSecureContext === true;
  } catch {
    return false;
  }
}

/**
 * Which position sources this runtime exposes.
 * @returns {{ telegram: boolean, geolocation: boolean, secureContext: boolean }}
 */
export function locationSupport() {
  return {
    telegram: telegramLocationManager() !== null,
    geolocation: browserGeolocation() !== null,
    secureContext: isSecure(),
  };
}

function toNumber(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return Number.NaN;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Validate and normalise a raw fix. Non-finite coordinates are rejected;
 * finite but out-of-range values are clamped into the WGS84 domain.
 */
function normalizePosition(data, source) {
  const rawLat = toNumber(data && data.latitude);
  const rawLon = toNumber(data && data.longitude);
  if (!Number.isFinite(rawLat) || !Number.isFinite(rawLon)) {
    throw new LocationError('UNAVAILABLE', MESSAGES.UNAVAILABLE);
  }

  const lat = clamp(rawLat, -90, 90);
  const lon = clamp(rawLon, -180, 180);
  const rawAccuracy = toNumber(data && data.accuracy);
  const accuracy =
    Number.isFinite(rawAccuracy) && rawAccuracy >= 0 ? rawAccuracy : null;

  return { lat, lon, accuracy, source };
}

/** Telegram path: init, then getLocation; settles by timeout if nothing calls back. */
function fromTelegram(manager, timeoutMs) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;

    const finish = (settle, value) => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      settle(value);
    };

    const fail = (code) => finish(reject, new LocationError(code, MESSAGES[code]));

    timer = setTimeout(() => fail('TIMEOUT'), timeoutMs);

    const onLocation = (data) => {
      try {
        finish(resolve, normalizePosition(data, 'telegram'));
      } catch (err) {
        finish(reject, toLocationError(err));
      }
    };

    try {
      manager.init(() => {
        if (settled) return;
        try {
          manager.getLocation(onLocation);
        } catch {
          fail('INTERRUPTED');
        }
      });
    } catch {
      fail('INTERRUPTED');
    }
  });
}

function geolocationErrorCode(err) {
  const code = err && err.code;
  if (code === 1) return 'DENIED'; // PERMISSION_DENIED
  if (code === 2) return 'UNAVAILABLE'; // POSITION_UNAVAILABLE
  if (code === 3) return 'TIMEOUT'; // TIMEOUT
  return 'UNAVAILABLE';
}

/** Browser path: wraps getCurrentPosition with our own hard timeout too. */
function fromGeolocation(timeoutMs) {
  const geo = browserGeolocation();
  return new Promise((resolve, reject) => {
    if (!geo) {
      reject(new LocationError('UNSUPPORTED', MESSAGES.UNSUPPORTED));
      return;
    }

    let settled = false;
    let timer = null;

    const finish = (settle, value) => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      settle(value);
    };

    // Hard bound for this attempt only. The single overall grace lives in
    // currentPosition, so it is never added on top of another grace here.
    timer = setTimeout(
      () => finish(reject, new LocationError('TIMEOUT', MESSAGES.TIMEOUT)),
      Math.max(1, Math.round(timeoutMs)),
    );

    try {
      geo.getCurrentPosition(
        (position) => {
          try {
            const coords = position && position.coords ? position.coords : position;
            finish(resolve, normalizePosition(coords, 'geolocation'));
          } catch (err) {
            finish(reject, toLocationError(err));
          }
        },
        (err) => {
          const code = geolocationErrorCode(err);
          finish(reject, new LocationError(code, MESSAGES[code]));
        },
        {
          enableHighAccuracy: true,
          timeout: Math.max(1, Math.round(timeoutMs)),
          maximumAge: 60000,
        },
      );
    } catch {
      finish(reject, new LocationError('UNAVAILABLE', MESSAGES.UNAVAILABLE));
    }
  });
}

/**
 * Current position from Telegram first, then the browser, whichever works.
 *
 * Always settles within `timeoutMs` plus a small grace.
 * @param {{ timeoutMs?: number }} [options]
 * @returns {Promise<{ lat: number, lon: number, accuracy: number|null,
 *   source: 'telegram'|'geolocation' }>}
 * @throws {LocationError} code UNSUPPORTED | DENIED | UNAVAILABLE | TIMEOUT | INTERRUPTED
 */
async function acquirePosition(budget, started, support) {
  let telegramError = null;

  if (support.telegram) {
    const manager = telegramLocationManager();
    if (manager) {
      // Give Telegram the first share of the budget; older clients never answer.
      const telegramBudget = Math.max(
        MIN_ATTEMPT_MS,
        Math.min(budget, Math.round(budget * TELEGRAM_SHARE)),
      );
      try {
        return await fromTelegram(manager, telegramBudget);
      } catch (err) {
        telegramError = toLocationError(err);
      }
    }
  }

  if (support.geolocation) {
    const remaining = budget - (Date.now() - started);
    // Never floor the last attempt above the real remaining budget: only the
    // small per-attempt minimum applies, not the whole grace window.
    const geoBudget = Math.max(MIN_ATTEMPT_MS, Math.min(remaining, budget));
    try {
      return await fromGeolocation(geoBudget);
    } catch (err) {
      throw toLocationError(err);
    }
  }

  throw telegramError ?? new LocationError('UNSUPPORTED', MESSAGES.UNSUPPORTED);
}

export async function currentPosition({ timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const budget = positiveNumber(timeoutMs, DEFAULT_TIMEOUT_MS);
  const started = Date.now();
  const support = locationSupport();

  if (!support.telegram && !support.geolocation) {
    throw new LocationError('UNSUPPORTED', MESSAGES.UNSUPPORTED);
  }

  // One grace for the whole operation. Individual attempts have hard bounds,
  // so this is only a safety net for unusually slow runtimes.
  let deadlineTimer = null;
  const deadline = new Promise((_, reject) => {
    deadlineTimer = setTimeout(
      () => reject(new LocationError('TIMEOUT', MESSAGES.TIMEOUT)),
      budget + GRACE_MS,
    );
  });

  try {
    return await Promise.race([acquirePosition(budget, started, support), deadline]);
  } finally {
    if (deadlineTimer !== null) clearTimeout(deadlineTimer);
  }
}
