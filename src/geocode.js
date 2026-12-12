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
const PHOTON_ENDPOINT = 'https://photon.komoot.io/api/';
const MIN_GAP_MS = 1100;
// هر تلاش بیشتر از این طول بکشد رها می شود؛ در ایران هر دو سرویس ممکن است
// بی پاسخ بمانند و کاربر نباید ده ها ثانیه منتظر بماند.
const ATTEMPT_TIMEOUT_MS = 4500;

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
/** سرویسی که آخرین بار جواب داد؛ دفعه بعد اول امتحان می شود. */
let preferred = 'nominatim';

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

  if (typeof globalThis.fetch !== 'function') {
    throw new GeocodeError('NETWORK', MESSAGES.NETWORK);
  }
  // A missing fetch must not consume the rate-limit window.
  lastCallAt = now;

  // Supersede whatever is still on the wire.
  cancelPending();

  const count = normalizeLimit(limit);
  const order =
    preferred === 'photon'
      ? [PROVIDERS.photon, PROVIDERS.nominatim]
      : [PROVIDERS.nominatim, PROVIDERS.photon];

  let sawEmpty = false;
  let sawRateLimited = false;

  for (const provider of order) {
    // askProvider reports HTTP 429 through this object while still returning
    // null, so the next provider gets a chance and the final error can be
    // distinguished from a plain network failure.
    const outcome = { rateLimited: false };
    const results = await askProvider(provider, text, count, signal, outcome);
    if (outcome.rateLimited) sawRateLimited = true;
    if (results === null) continue; // شبکه، تایم اوت یا 429: سرویس بعدی

    // Only a genuinely parsed, non-timed-out answer may become preferred.
    preferred = provider.id;
    if (results.length === 0) {
      sawEmpty = true;
      continue; // جواب خالی معتبر است؛ سرویس بعدی را هم امتحان کن
    }
    return results;
  }

  if (sawEmpty) {
    throw new GeocodeError('NO_RESULTS', MESSAGES.NO_RESULTS);
  }
  if (sawRateLimited) {
    throw new GeocodeError('RATE_LIMITED', MESSAGES.RATE_LIMITED);
  }
  throw new GeocodeError('NETWORK', MESSAGES.NETWORK);
}

/**
 * A single request to one provider. `null` means this provider did not answer
 * (network error, timeout or HTTP 429) and the next one should be tried. Only
 * a user abort throws. An HTTP 429 is reported via `outcome.rateLimited` so
 * searchPlaces can raise a global RATE_LIMITED if every provider hit it.
 */
async function askProvider(provider, text, count, signal, outcome = {}) {
  const controller = new AbortController();
  const entry = { controller };
  pending = entry;

  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, ATTEMPT_TIMEOUT_MS);

  let onExternalAbort = null;
  if (signal && typeof signal.addEventListener === 'function') {
    onExternalAbort = () => controller.abort();
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const cleanup = () => {
    clearTimeout(timer);
    if (signal && onExternalAbort && typeof signal.removeEventListener === 'function') {
      signal.removeEventListener('abort', onExternalAbort);
    }
    if (pending === entry) pending = null;
  };

  let response;
  try {
    response = await globalThis.fetch(provider.url(text, count), {
      method: 'GET',
      signal: controller.signal,
    });
  } catch (err) {
    cleanup();
    if (timedOut) return null;
    if (isAbortError(err) || controller.signal.aborted) {
      throw new GeocodeError('ABORTED', MESSAGES.ABORTED);
    }
    return null;
  }

  // A response that arrived after the attempt timed out must never be parsed
  // or returned, otherwise searchPlaces could adopt it as `preferred`.
  if (timedOut) {
    cleanup();
    return null;
  }
  if (signal && signal.aborted) {
    cleanup();
    throw new GeocodeError('ABORTED', MESSAGES.ABORTED);
  }

  if (response && response.status === 429) {
    cleanup();
    outcome.rateLimited = true;
    return null;
  }
  if (!response || response.ok === false) {
    cleanup();
    return null;
  }

  let body;
  try {
    body = await response.json();
  } catch (err) {
    cleanup();
    if (timedOut) return null;
    if (signal && signal.aborted) {
      throw new GeocodeError('ABORTED', MESSAGES.ABORTED);
    }
    if (isAbortError(err) || controller.signal.aborted) {
      throw new GeocodeError('ABORTED', MESSAGES.ABORTED);
    }
    return null;
  }

  cleanup();

  // The timeout may also have fired while json() was still pending.
  if (timedOut) return null;
  if (signal && signal.aborted) {
    throw new GeocodeError('ABORTED', MESSAGES.ABORTED);
  }
  if (controller.signal.aborted) {
    throw new GeocodeError('ABORTED', MESSAGES.ABORTED);
  }

  return provider.parse(body);
}

// ---------------------------------------------------------------------------
// سرویس ها
// ---------------------------------------------------------------------------

const PHOTON_KIND = {
  house: 'road',
  street: 'road',
  locality: 'village',
  district: 'region',
  city: 'city',
  town: 'city',
  suburb: 'city',
  neighbourhood: 'city',
  county: 'region',
  state: 'region',
  country: 'country',
};

function photonKind(properties) {
  const type = properties && typeof properties.type === 'string' ? properties.type.toLowerCase() : '';
  if (Object.prototype.hasOwnProperty.call(PHOTON_KIND, type)) return PHOTON_KIND[type];
  if (type === 'village' || type === 'hamlet') return 'village';
  return 'other';
}

/** Photon همان GeoJSON می دهد: features[].geometry.coordinates = [lon, lat]. */
function parsePhoton(body) {
  const features = body && Array.isArray(body.features) ? body.features : null;
  if (!features) return [];

  const out = [];
  features.forEach((feature, index) => {
    const coords = feature && feature.geometry && feature.geometry.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) return;

    const lon = Number(coords[0]);
    const lat = Number(coords[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return;

    const properties = (feature && feature.properties) || {};
    const name = String(
      properties.name || properties.street || properties.city || properties.state || properties.country || '',
    ).trim();
    if (!name) return;

    const detailParts = [];
    for (const key of ['street', 'district', 'city', 'county', 'state', 'country']) {
      const value = properties[key];
      if (typeof value !== 'string') continue;
      const part = value.trim();
      if (!part || part === name || detailParts.includes(part)) continue;
      detailParts.push(part);
    }

    const id =
      properties.osm_id !== undefined && properties.osm_id !== null
        ? `${properties.osm_type || 'node'}/${properties.osm_id}`
        : `photon/${index}`;

    out.push({ id, name, detail: detailParts.join('، '), lat, lon, kind: photonKind(properties) });
  });

  return out;
}

const PROVIDERS = {
  nominatim: {
    id: 'nominatim',
    url(text, limit) {
      const params = new URLSearchParams({
        format: 'jsonv2',
        limit: String(limit),
        'accept-language': 'fa',
        q: text,
      });
      return `${ENDPOINT}?${params.toString()}`;
    },
    parse(body) {
      if (!Array.isArray(body)) return [];
      return body
        .map((feature, index) => mapFeature(feature, index))
        .filter((item) => item !== null && item.name);
    },
  },

  photon: {
    id: 'photon',
    url(text, limit) {
      const params = new URLSearchParams({ q: text, limit: String(limit) });
      return `${PHOTON_ENDPOINT}?${params.toString()}`;
    },
    parse: parsePhoton,
  },
};
