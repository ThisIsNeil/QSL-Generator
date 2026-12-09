/**
 * geocode.js — «جستجوی مکان»
 *
 * Keyless Nominatim search, used politely:
 *   - at most one network call per 1100 ms (hard minimum, throws instead of
 *     silently queueing);
 *   - a newer call aborts the request still in flight;
 *   - no custom headers, so the browser can send its own CORS request.
 *
 * Plain ES module, no dependencies.
 */

const ENDPOINT = 'https://nominatim.openstreetmap.org/search';
const MIN_GAP_MS = 1100;

const MESSAGES = {
  EMPTY: 'برای جستجو حداقل دو حرف بنویسید.',
  NETWORK: 'جستجوی مکان انجام نشد. اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.',
  RATE_LIMITED: 'جستجوها بیش از حد پشت سر هم بودند. یک لحظه صبر کنید و دوباره تلاش کنید.',
  NO_RESULTS: 'مکانی با این نام پیدا نشد. املا یا نام شهر بزرگتر را امتحان کنید.',
  ABORTED: 'جستجوی مکان لغو شد.',
};

export class GeocodeError extends Error {
  /**
   * @param {'EMPTY'|'NETWORK'|'RATE_LIMITED'|'NO_RESULTS'|'ABORTED'} code
   * @param {string} message Persian, user facing.
   */
  constructor(code, message) {
    super(message);
    this.name = 'GeocodeError';
    this.code = code;
  }
}

/** Timestamp of the last network call (ms). */
let lastCallAt = 0;
/** The request still in flight, so a newer search can supersede it. */
let pending = null;

/** Abort the request currently in flight, if any. */
export function cancelPending() {
  const entry = pending;
  pending = null;
  if (entry) entry.controller.abort();
}

function isAbortError(err) {
  return Boolean(
    err && (err.name === 'AbortError' || err.code === 'ABORT_ERR' || err.code === 20),
  );
}

const KIND_BY_TYPE = {
  // Cities and their parts.
  city: 'city',
  town: 'city',
  municipality: 'city',
  borough: 'city',
  suburb: 'city',
  quarter: 'city',
  neighbourhood: 'city',
  // Small settlements.
  village: 'village',
  hamlet: 'village',
  isolated_dwelling: 'village',
  locality: 'village',
  // Administrative areas.
  state: 'region',
  province: 'region',
  region: 'region',
  county: 'region',
  state_district: 'region',
  district: 'region',
  administrative: 'region',
  // Country.
  country: 'country',
  // Streets.
  road: 'road',
  street: 'road',
  residential: 'road',
  pedestrian: 'road',
  footway: 'road',
  path: 'road',
  highway: 'road',
  motorway: 'road',
  trunk: 'road',
  primary: 'road',
  secondary: 'road',
  tertiary: 'road',
  service: 'road',
  track: 'road',
};

function kindOf(feature) {
  const candidates = [
    feature && feature.addresstype,
    feature && feature.type,
    feature && feature.class,
  ];
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    const key = candidate.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(KIND_BY_TYPE, key)) {
      return KIND_BY_TYPE[key];
    }
  }
  return 'other';
}

const DIGITS_ONLY = /^[0-9]+$/;

/**
 * Split a Nominatim display_name into a short name and the remaining detail.
 * Postal-code chunks (pure digits) are dropped; the feature's own name wins.
 */
function splitDisplayName(feature, fallback) {
  const display =
    typeof (feature && feature.display_name) === 'string'
      ? feature.display_name
      : '';
  const chunks = display
    .split(/[,،]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .filter((part) => !DIGITS_ONLY.test(part));

  const ownName =
    feature && typeof feature.name === 'string' ? feature.name.trim() : '';

  const name = ownName || chunks[0] || fallback;
  const detailChunks = chunks.filter((part) => part !== name);

  return { name, detail: detailChunks.join('، ') };
}

function mapFeature(feature, index) {
  const lat = Number(feature && feature.lat);
  const lon = Number(feature && feature.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;

  const { name, detail } = splitDisplayName(
    feature,
    typeof (feature && feature.display_name) === 'string'
      ? feature.display_name.trim()
      : '',
  );

  const rawId =
    feature && feature.place_id !== undefined && feature.place_id !== null
      ? feature.place_id
      : null;
  const id =
    rawId !== null
      ? String(rawId)
      : `${(feature && feature.osm_type) || 'feature'}/${
          (feature && feature.osm_id) ?? index
        }`;

  return { id, name, detail, lat, lon, kind: kindOf(feature || {}) };
}

function normalizeLimit(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 6;
  return Math.min(20, Math.max(1, Math.trunc(value)));
}

/**
 * Search places through Nominatim.
 *
 * @param {string} query
 * @param {{ limit?: number, signal?: AbortSignal }} [options]
 * @returns {Promise<Array<{ id: string, name: string, detail: string,
 *   lat: number, lon: number,
 *   kind: 'city'|'region'|'country'|'village'|'road'|'other' }>>}
 * @throws {GeocodeError} code EMPTY | NETWORK | RATE_LIMITED | NO_RESULTS | ABORTED
 */
export async function searchPlaces(query, { limit = 6, signal } = {}) {
  const text = typeof query === 'string' ? query.trim() : '';
  if (text.length < 2) {
    throw new GeocodeError('EMPTY', MESSAGES.EMPTY);
  }
  if (signal && signal.aborted) {
    throw new GeocodeError('ABORTED', MESSAGES.ABORTED);
  }

  const now = Date.now();
  if (now - lastCallAt < MIN_GAP_MS) {
    throw new GeocodeError('RATE_LIMITED', MESSAGES.RATE_LIMITED);
  }
  lastCallAt = now;

  if (typeof globalThis.fetch !== 'function') {
    throw new GeocodeError('NETWORK', MESSAGES.NETWORK);
  }

  // Supersede whatever is still on the wire.
  cancelPending();

  const controller = new AbortController();
  const entry = { controller };
  pending = entry;

  let onExternalAbort = null;
  if (signal && typeof signal.addEventListener === 'function') {
    onExternalAbort = () => controller.abort();
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const cleanup = () => {
    if (signal && onExternalAbort && typeof signal.removeEventListener === 'function') {
      signal.removeEventListener('abort', onExternalAbort);
    }
    if (pending === entry) pending = null;
  };

  const params = new URLSearchParams({
    format: 'jsonv2',
    limit: String(normalizeLimit(limit)),
    'accept-language': 'fa',
    q: text,
  });
  const url = `${ENDPOINT}?${params.toString()}`;

  let response;
  try {
    response = await globalThis.fetch(url, {
      method: 'GET',
      signal: controller.signal,
    });
  } catch (err) {
    cleanup();
    if (isAbortError(err) || controller.signal.aborted) {
      throw new GeocodeError('ABORTED', MESSAGES.ABORTED);
    }
    throw new GeocodeError('NETWORK', MESSAGES.NETWORK);
  }

  if (response && response.status === 429) {
    cleanup();
    throw new GeocodeError('RATE_LIMITED', MESSAGES.RATE_LIMITED);
  }
  if (!response || response.ok === false) {
    cleanup();
    throw new GeocodeError('NETWORK', MESSAGES.NETWORK);
  }

  let body;
  try {
    body = await response.json();
  } catch (err) {
    cleanup();
    if (controller.signal.aborted) {
      throw new GeocodeError('ABORTED', MESSAGES.ABORTED);
    }
    throw new GeocodeError('NETWORK', MESSAGES.NETWORK);
  }

  cleanup();

  if (controller.signal.aborted) {
    throw new GeocodeError('ABORTED', MESSAGES.ABORTED);
  }
  if (!Array.isArray(body)) {
    throw new GeocodeError('NETWORK', MESSAGES.NETWORK);
  }

  const results = body
    .map((feature, index) => mapFeature(feature, index))
    .filter((item) => item !== null && item.name);

  if (results.length === 0) {
    throw new GeocodeError('NO_RESULTS', MESSAGES.NO_RESULTS);
  }
  return results;
}
