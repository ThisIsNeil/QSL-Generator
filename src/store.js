/**
 * store.js — نگهداری داده کارت بین بازدیدها، بدون سرور.
 *
 * اولویت با CloudStorage تلگرام است (همگام بین دستگاه ها، بدون بک اند) و
 * localStorage جایگزین آن است. هیچ تابعی خطا را به بیرون پرتاب نمی کند؛
 * اگر هیچ کدام نبود برنامه بی صدا با حافظه خالی کار می کند.
 */

export const STORE_KEY = 'qsl.card.v1';

/** کلاینت تلگرام گاهی callback را صدا نمی زند؛ بعد از این مدت رها می کنیم. */
const CLOUD_TIMEOUT_MS = 1500;

/** سقف CloudStorage برابر 4096 بایت است؛ با حاشیه امن 4000. */
const MAX_BYTES = 4000;

function runtime() {
  return typeof window === 'undefined' ? null : window;
}

function cloudStorage() {
  try {
    const storage = runtime()?.Telegram?.WebApp?.CloudStorage;
    if (storage && typeof storage.getItem === 'function') return storage;
  } catch {
    /* بیرون از تلگرام یا کلاینت ناقص */
  }
  return null;
}

function localArea() {
  try {
    const area = runtime()?.localStorage;
    // دسترسی می تواند پرتاب کند؛ همین جا معلوم می شود.
    if (area) return area;
  } catch {
    /* حالت خصوصی یا مسدود */
  }
  return null;
}

export function storeSupport() {
  let local = false;
  const area = localArea();
  if (area) {
    try {
      const probe = '__qsl_probe__';
      area.setItem(probe, '1');
      area.removeItem(probe);
      local = true;
    } catch {
      local = false;
    }
  }
  return { cloud: Boolean(cloudStorage()), local };
}

/**
 * تمام عملیات خواندن/نوشتن پشت سر هم صف می شوند تا حذف ابر با ذخیرهٔ در پرواز
 * تداخل نکند و بارگذاری وسط نوشتن، دادهٔ نیمه نوشته نشده نخواند.
 */
let queue = Promise.resolve();
function serialize(task) {
  const run = () => task();
  const result = queue.then(run, run);
  queue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

/** هر نسخهٔ ذخیره شده برچسب زمان می گیرد تا نسخه های قدیمی و تازه مقایسه شوند. */
function savedAt(data) {
  const value = data && data.savedAt;
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** نشانگر پاک شدن: وقتی حذف ابر ناموفق شد، به جای دادهٔ کهنه نوشته می شود. */
const isCleared = (data) => Boolean(data && data.cleared === true);

function byteLength(text) {
  try {
    return new TextEncoder().encode(text).length;
  } catch {
    return text.length * 2;
  }
}

/**
 * یک متد CloudStorage را با مهلت صدا می زند.
 * نتیجه همیشه آبجکت است و هیچ گاه reject نمی شود.
 */
function cloudCall(method, ...args) {
  const storage = cloudStorage();
  if (!storage || typeof storage[method] !== 'function') {
    return Promise.resolve({ ok: false, value: null });
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok, value: value == null ? null : value });
    };

    const timer = setTimeout(() => finish(false, null), CLOUD_TIMEOUT_MS);

    try {
      storage[method](...args, (error, value) => finish(!error, value));
    } catch {
      finish(false, null);
    }
  });
}

function readLocal() {
  const area = localArea();
  if (!area) return null;
  try {
    const raw = area.getItem(STORE_KEY);
    return typeof raw === 'string' ? raw : null;
  } catch {
    return null;
  }
}

function writeLocal(raw) {
  const area = localArea();
  if (!area) return false;
  try {
    area.setItem(STORE_KEY, raw);
    return true;
  } catch {
    return false;
  }
}

function removeLocal() {
  const area = localArea();
  if (!area) return;
  try {
    area.removeItem(STORE_KEY);
  } catch {
    /* بی اهمیت */
  }
}

/**
 * JSON را می خواند. فقط آبجکت ساده قبول است؛ بقیه خراب حساب می شوند.
 */
function parse(raw) {
  if (typeof raw !== 'string' || !raw) return { data: null, corrupt: false };

  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    return { data: null, corrupt: true };
  }

  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { data: null, corrupt: true };
  }
  return { data: value, corrupt: false };
}

async function loadStateNow() {
  try {
    let fromCloud = null;
    if (cloudStorage()) {
      const res = await cloudCall('getItem', STORE_KEY);
      fromCloud = parse(res.ok ? res.value : null);
      // داده خراب در ابر را پاک می کنیم تا بار بعد دوباره خوانده نشود.
      if (fromCloud.corrupt) await cloudCall('removeItem', STORE_KEY);
      else if (isCleared(fromCloud.data)) fromCloud = null;
    }

    let fromLocal = parse(readLocal());
    if (fromLocal.corrupt) removeLocal();
    else if (isCleared(fromLocal.data)) fromLocal = null;

    // اگر نوشتن ابر timeout شده باشد، تازه ترین نسخه فقط محلی است. بدون مقایسهٔ
    // برچسب زمان، بار بعدی نسخهٔ قدیمی ابر دوباره حاکم می شد.
    if (fromCloud?.data && fromLocal.data) {
      return savedAt(fromLocal.data) > savedAt(fromCloud.data)
        ? { data: fromLocal.data, source: 'local' }
        : { data: fromCloud.data, source: 'cloud' };
    }
    if (fromCloud?.data) return { data: fromCloud.data, source: 'cloud' };
    if (fromLocal.data) return { data: fromLocal.data, source: 'local' };
  } catch {
    /* هر خطای پیش بینی نشده: حافظه خالی */
  }

  return { data: null, source: null };
}

export function loadState() {
  return serialize(loadStateNow);
}

async function saveStateNow(data) {
  try {
    const raw = JSON.stringify({ ...data, savedAt: Date.now() });
    if (typeof raw !== 'string') return { source: 'none' };

    // بالای سقف ابر، بی صدا فقط محلی ذخیره می شود.
    if (byteLength(raw) > MAX_BYTES) {
      return { source: writeLocal(raw) ? 'local' : 'none' };
    }

    if (cloudStorage()) {
      const res = await cloudCall('setItem', STORE_KEY, raw);
      if (res.ok) {
        removeLocal(); // نسخه کهنه محلی بماند، بار بعد اشتباه خوانده می شود.
        return { source: 'cloud' };
      }
    }

    return { source: writeLocal(raw) ? 'local' : 'none' };
  } catch {
    return { source: 'none' };
  }
}

export function saveState(data) {
  return serialize(() => saveStateNow(data));
}

async function clearStateNow() {
  try {
    if (cloudStorage()) {
      // منتظر می مانیم تا حذف ابر با ذخیرهٔ بعدی تداخل نکند.
      const removed = await cloudCall('removeItem', STORE_KEY);
      if (!removed.ok) {
        // حذف ناموفق نباید باعث برگشت کارت کهنه در بار بعدی شود؛ نشانگر پاک
        // شدن را می نویسیم تا loadState آن را «بدون داده» بداند.
        await cloudCall('setItem', STORE_KEY, JSON.stringify({ cleared: true, savedAt: Date.now() }));
      }
    }
  } catch {
    /* بی اهمیت */
  }
  removeLocal();
}

export function clearState() {
  return serialize(clearStateNow);
}
