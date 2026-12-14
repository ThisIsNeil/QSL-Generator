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
const TELEGRAM_SHARE = 0.45;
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

function versionAtLeast(version, minimum) {
  const parse = (value) =>
    String(value)
      .split('.')
      .map((part) => {
        const n = Number.parseInt(part, 10);
        return Number.isFinite(n) ? n : 0;
      });
  const actual = parse(version);
  const required = parse(minimum);
  const length = Math.max(actual.length, required.length);
  for (let i = 0; i < length; i += 1) {
    const diff = (actual[i] || 0) - (required[i] || 0);
    if (diff !== 0) return diff > 0;
  }
  return true;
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
      !manager ||
      typeof manager.init !== 'function' ||
      typeof manager.getLocation !== 'function'
    ) {
      return null;
    }
    // شیم کتابخانه روی کلاینت‌های قدیمی‌تر از ۸.۰، callback های LocationManager
    // را هرگز صدا نمی‌زند؛ پس همان اول ناموجود اعلامش می‌کنیم تا نوبت به
    // geolocation مرورگر برسد و بودجه تایم‌اوت هدر نرود.
    const version = webApp.version;
    if (typeof version === 'string' && version.trim() !== '' && !versionAtLeast(version, '8.0')) {
      return null;
    }
    return manager;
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
  const rawAccuracy = toNumber(data && (data.accuracy ?? data.horizontal_accuracy));
  const accuracy =
    Number.isFinite(rawAccuracy) && rawAccuracy >= 0 ? rawAccuracy : null;

  return { lat, lon, accuracy, source };
}

/** Telegram path: init (only when needed), then getLocation; settles by timeout if nothing calls back. */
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

    const deniedOrUnavailable = () =>
      manager.isAccessRequested && !manager.isAccessGranted ? 'DENIED' : 'UNAVAILABLE';

    const requestLocation = () => {
      if (settled) return;
      // بعد از init مشخص است سرویس مکان روی این دستگاه نیست؛ getLocation
      // در این حالت پرتاب می‌کند، پس سریع fail شو تا مرورگر فرصت بگیرد.
      if (manager.isLocationAvailable === false) {
        fail(deniedOrUnavailable());
        return;
      }
      try {
        // مستندات دو شکل callback را نشان می‌دهند؛ هر دو را بپذیر.
        manager.getLocation((first, second) => {
          const data = second && typeof second === 'object' ? second : first;
          if (!data) {
            fail(deniedOrUnavailable());
            return;
          }
          try {
            finish(resolve, normalizePosition(data, 'telegram'));
          } catch (err) {
            finish(reject, toLocationError(err));
          }
        });
      } catch {
        fail('INTERRUPTED');
      }
    };

    try {
      // شیم رسمی: اگر manager قبلا init شده باشد، init(callback) برمی‌گردد
      // ولی callback را هرگز صدا نمی‌زند. مستقیم برو سراغ getLocation.
      if (manager.isInited) {
        requestLocation();
      } else {
        manager.init(requestLocation);
      }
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
function fromGeolocation(timeoutMs, { highAccuracy = false, maximumAge = 300000 } = {}) {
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
          enableHighAccuracy: highAccuracy,
          timeout: Math.max(1, Math.round(timeoutMs)),
          maximumAge,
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
    // فاز سریع: دقت پایین (Wi-Fi/شبکه) معمولا در یکی دو ثانیه جواب می‌دهد
    // و برای QTH کارت کافی است؛ GPS سخت‌گیرانه روی دسکتاپ‌های بدون GPS
    // همیشه تا تایم‌اوت کامل منتظر می‌ماند.
    const lowBudget = Math.max(
      MIN_ATTEMPT_MS,
      Math.min(remaining, Math.round(budget * 0.45)),
    );
    try {
      return await fromGeolocation(lowBudget, { highAccuracy: false, maximumAge: 300000 });
    } catch (firstErr) {
      const first = toLocationError(firstErr);
      // فقط تایم‌اوت ارزش تلاش دوم دارد؛ رد شدن مجوز یا نبود سرویس
      // با دقت بالا هم درست نمی‌شود.
      if (first.code !== 'TIMEOUT') throw first;
      const left = budget - (Date.now() - started);
      if (left < 1500) throw first;
      try {
        return await fromGeolocation(Math.max(MIN_ATTEMPT_MS, left), {
          highAccuracy: true,
          maximumAge: 0,
        });
      } catch (err) {
        throw toLocationError(err);
      }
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
