/**
 * geo.js — distance, bearing and Maidenhead locator math.
 *
 * Plain ES module: no dependencies, runs in the browser and in Node.
 * All coordinates are WGS84 degrees; distances are kilometres.
 */

/** WGS84 mean Earth radius in km (IUGG). */
export const EARTH_RADIUS_KM = 6371.0088;

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWX';
const LOWER = UPPER.toLowerCase();

const toRad = (deg) => (deg * Math.PI) / 180;
const toDeg = (rad) => (rad * 180) / Math.PI;

function assertFinite(name, value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RangeError(`${name} must be a finite number, got ${String(value)}`);
  }
}

function assertLatLon(lat, lon) {
  assertFinite('lat', lat);
  assertFinite('lon', lon);
  if (lat < -90 || lat > 90) {
    throw new RangeError(`lat must be within -90..90, got ${lat}`);
  }
  if (lon < -180 || lon > 180) {
    throw new RangeError(`lon must be within -180..180, got ${lon}`);
  }
}

function assertPoint(name, p) {
  if (p === null || typeof p !== 'object') {
    throw new RangeError(`${name} must be an object like { lat, lon }`);
  }
  assertLatLon(p.lat, p.lon);
}

/**
 * Great-circle distance between two { lat, lon } points, in kilometres.
 * Haversine formula on the WGS84 mean radius; no rounding.
 */
export function haversineKm(a, b) {
  assertPoint('a', a);
  assertPoint('b', b);

  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLat = lat2 - lat1;
  const dLon = toRad(b.lon - a.lon);

  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
  const clamped = Math.min(1, Math.max(0, h));
  const c = 2 * Math.atan2(Math.sqrt(clamped), Math.sqrt(1 - clamped));

  return EARTH_RADIUS_KM * c;
}

/**
 * Initial great-circle bearing from a to b, in degrees, normalised to 0..360.
 * A zero-length path (identical points) is defined as bearing 0.
 */
export function bearingDeg(a, b) {
  assertPoint('a', a);
  assertPoint('b', b);

  // Identical points have no direction; define it as due north (0).
  if (a.lat === b.lat && a.lon === b.lon) return 0;

  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLon = toRad(b.lon - a.lon);

  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);

  // atan2(0, 0) is 0, so coincident poles also fall back to 0 cleanly.
  const deg = toDeg(Math.atan2(y, x));
  return (deg + 360) % 360;
}

/**
 * Maidenhead locator for a latitude/longitude pair.
 *
 * precision must be 2, 4, 6 or 8 characters (default 6, e.g. 'LM55qq').
 * Field letters are uppercase, subsquare letters lowercase, as is
 * conventional. Throws RangeError on invalid coordinates or precision.
 */
export function maidenhead(lat, lon, precision = 6) {
  assertLatLon(lat, lon);
  if (precision !== 2 && precision !== 4 && precision !== 6 && precision !== 8) {
    throw new RangeError(`precision must be 2, 4, 6 or 8, got ${String(precision)}`);
  }

  // 180 and 90 sit exactly on the upper cell boundary; nudge inward so the
  // field/square indexes stay inside 0..17 instead of spilling past the grid.
  const lonAdj = Math.min(lon, 180 - 1e-9);
  const latAdj = Math.min(lat, 90 - 1e-9);

  const shiftedLon = lonAdj + 180; // 0..360
  const shiftedLat = latAdj + 90; // 0..180

  const lonField = Math.floor(shiftedLon / 20); // 0..17
  const latField = Math.floor(shiftedLat / 10); // 0..17

  let out = UPPER[lonField] + UPPER[latField];
  if (precision === 2) return out;

  const lonAfterField = shiftedLon - lonField * 20; // 0..20
  const latAfterField = shiftedLat - latField * 10; // 0..10

  const lonSquare = Math.floor(lonAfterField / 2); // 0..9
  const latSquare = Math.floor(latAfterField / 1); // 0..9
  out += String(lonSquare) + String(latSquare);
  if (precision === 4) return out;

  const lonAfterSquare = lonAfterField - lonSquare * 2; // 0..2
  const latAfterSquare = latAfterField - latSquare * 1; // 0..1

  const lonSub = Math.floor(lonAfterSquare * 12); // 0..23
  const latSub = Math.floor(latAfterSquare * 24); // 0..23
  out += LOWER[lonSub] + LOWER[latSub];
  if (precision === 6) return out;

  const lonAfterSub = lonAfterSquare * 12 - lonSub; // 0..1
  const latAfterSub = latAfterSquare * 24 - latSub; // 0..1
  out += String(Math.floor(lonAfterSub * 10)) + String(Math.floor(latAfterSub * 10));
  return out;
}

/**
 * Human-readable distance for the card, in Persian digits.
 * Values under 100 km keep one decimal (dropping a trailing '.0'),
 * values of 100 km or more are rounded to whole kilometres.
 */
export function formatDistance(km) {
  assertFinite('km', km);
  const n = Math.abs(km);

  let text;
  if (n < 100) {
    text = n.toFixed(1);
    if (text.endsWith('.0')) text = text.slice(0, -2);
  } else {
    text = String(Math.round(n));
  }

  return toPersianDigits(text);
}

/** Convert every ASCII digit in s to its Persian equivalent; other chars pass through. */
export function toPersianDigits(s) {
  if (s === null || s === undefined) return '';
  return String(s).replace(/[0-9]/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

/** Zero-pad a whole number to two characters: 9 -> '09', 12 -> '12'. */
export function pad2(n) {
  assertFinite('n', n);
  const whole = Math.trunc(n);
  const sign = whole < 0 ? '-' : '';
  return sign + String(Math.abs(whole)).padStart(2, '0');
}
