/**
 * qso.js — normalization and validation for callsigns, grids, RST reports,
 * bands/modes and UTC presentation.
 *
 * Plain ES module: no dependencies, runs in the browser and in Node.
 */

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/** Phone (voice) modes: RST is two digits, read + signal. */
const PHONE_MODES = new Set(['SSB', 'USB', 'LSB', 'AM', 'FM', 'PHONE', 'VOICE']);

/** CW and digital modes: RST is three digits, read + signal + tone. */
const DIGITAL_MODES = new Set([
  'CW',
  'FT8',
  'FT4',
  'RTTY',
  'JT65',
  'JT9',
  'JS8',
  'MFSK',
  'OLIVIA',
  'WSPR',
]);

const GRID4 = /^[A-R]{2}[0-9]{2}$/;
const GRID6 = /^[A-R]{2}[0-9]{2}[A-X]{2}$/;

const RST_TWO = /^[1-5][1-9]$/;
const RST_THREE = /^[1-5][1-9][1-9]$/;

function persianToAscii(s) {
  return String(s).replace(/[۰-۹]/g, (ch) => String(PERSIAN_DIGITS.indexOf(ch)));
}

/** Digits only, left-padded to width (truncating from the left beyond width). */
function digitsOfWidth(value, width) {
  const ascii = persianToAscii(value).replace(/[^0-9]/g, '');
  return ascii.padStart(width, '0').slice(-width);
}

function modeKind(mode) {
  if (typeof mode !== 'string') return 'any';
  const m = mode.trim().toUpperCase();
  if (!m) return 'any';
  if (PHONE_MODES.has(m)) return 'phone';
  if (DIGITAL_MODES.has(m) || m.startsWith('PSK')) return 'digital';
  return 'any';
}

/**
 * Normalize a callsign for storage/display.
 *
 * Rule: remove all whitespace (including internal), uppercase, and allow only
 * A-Z, 0-9, '/' and '-'. Portable suffixes such as 'EP2X/P' survive intact.
 * Whitespace is removed rather than collapsed because operators routinely type
 * 'ep2 x' when they mean 'EP2X'. Anything that still contains a character
 * outside the allowed set, or has no letter/digit at all, returns ''.
 */
export function normalizeCallsign(s) {
  if (typeof s !== 'string') return '';
  const compact = s.replace(/\s+/g, '').toUpperCase();
  if (!compact) return '';
  if (!/^[A-Z0-9/-]+$/.test(compact)) return '';
  if (!/[A-Z0-9]/.test(compact)) return '';
  return compact;
}

/**
 * Normalize a Maidenhead grid square: uppercase, trimmed, whitespace removed.
 * Returns '' unless the result is a valid 4- or 6-character locator.
 */
export function normalizeGrid(s) {
  if (typeof s !== 'string') return '';
  const grid = s.replace(/\s+/g, '').toUpperCase();
  if (GRID4.test(grid) || GRID6.test(grid)) return grid;
  return '';
}

/**
 * True when rst is a syntactically valid report for the given mode:
 * - CW and digital modes: 3 digits, R 1-5, S 1-9, T 1-9 (e.g. 599)
 * - phone modes: 2 digits, R 1-5, S 1-9 (e.g. 59)
 * - unknown or empty mode: either form is accepted
 */
export function isValidRst(mode, rst) {
  if (typeof rst !== 'string') return false;
  const value = rst.trim();
  if (!value) return false;

  switch (modeKind(mode)) {
    case 'digital':
      return RST_THREE.test(value);
    case 'phone':
      return RST_TWO.test(value);
    default:
      return RST_TWO.test(value) || RST_THREE.test(value);
  }
}

/**
 * Parse a valid RST report into its parts.
 * Returns { r, s, t?, canonical } or null when invalid for the mode.
 * `canonical` is the trimmed digit string actually entered.
 */
export function parseRst(mode, rst) {
  if (!isValidRst(mode, rst)) return null;
  const value = rst.trim();
  const report = {
    r: Number(value[0]),
    s: Number(value[1]),
  };
  if (value.length === 3) report.t = Number(value[2]);
  report.canonical = value;
  return report;
}

/**
 * Current UTC date and time as { dateUTC: 'YYYY-MM-DD', timeUTC: 'HH:MM' }.
 * Uses getUTC* only, so the machine's local timezone never leaks in.
 * `now` is an optional epoch-millisecond override for tests.
 */
export function nowUtcParts(now = Date.now()) {
  const d = new Date(now);
  if (Number.isNaN(d.getTime())) {
    throw new RangeError(`invalid timestamp: ${String(now)}`);
  }
  return {
    dateUTC: `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`,
    timeUTC: `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`,
  };
}

function pad2(n) {
  return String(Math.trunc(n)).padStart(2, '0');
}

/** Band names in the order the UI should present them. */
export function bands() {
  return ['160m', '80m', '40m', '30m', '20m', '17m', '15m', '12m', '10m', '6m', '2m', '70cm'];
}

/** Supported mode names in the order the UI should present them. */
export function modes() {
  return ['SSB', 'CW', 'FM', 'AM', 'FT8', 'FT4', 'RTTY', 'PSK31', 'JS8'];
}

let timeFormatter;
let dateFormatter;
let formattersReady = false;

function ensureFormatters() {
  if (formattersReady) return;
  formattersReady = true;
  if (typeof Intl === 'undefined' || typeof Intl.DateTimeFormat !== 'function') return;
  try {
    timeFormatter = new Intl.DateTimeFormat('fa-IR', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: 'UTC',
    });
    dateFormatter = new Intl.DateTimeFormat('fa-IR', {
      calendar: 'persian',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: 'UTC',
    });
  } catch {
    timeFormatter = undefined;
    dateFormatter = undefined;
  }
}

function partsToMap(parts) {
  const map = {};
  for (const part of parts) {
    if (part && part.type) map[part.type] = part.value;
  }
  return map;
}

/**
 * Persian-digit UTC strings for the card.
 *
 * Input: qso with `dateUTC` ('YYYY-MM-DD') and `timeUTC` ('HH:MM'), both UTC.
 * Output: { time: '۲۳:۴۵', date: '۱۴۰۵-۰۹-۲۸' }.
 *
 * Dates go through ICU's fa-IR calendar (Jalali on normal ICU builds). If that
 * formatter is unavailable, the Gregorian ISO date is kept and only the digits
 * are converted. Either way the result is Persian digits.
 */
export function formatUtcForCard(qso) {
  const dateUTC = qso && typeof qso.dateUTC === 'string' ? qso.dateUTC.trim() : '';
  const timeUTC = qso && typeof qso.timeUTC === 'string' ? qso.timeUTC.trim() : '';

  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateUTC) || !/^\d{2}:\d{2}$/.test(timeUTC)) {
    return { time: '', date: '' };
  }

  let time = timeUTC;
  let date = dateUTC;

  ensureFormatters();

  const instant = new Date(`${dateUTC}T${timeUTC}:00Z`);
  if (!Number.isNaN(instant.getTime())) {
    if (timeFormatter) {
      try {
        const map = partsToMap(timeFormatter.formatToParts(instant));
        const hour = digitsOfWidth(map.hour, 2);
        const minute = digitsOfWidth(map.minute, 2);
        if (map.hour !== undefined && map.minute !== undefined) {
          time = `${hour}:${minute}`;
        }
      } catch {
        // keep the ISO-derived time string
      }
    }

    if (dateFormatter) {
      try {
        const map = partsToMap(dateFormatter.formatToParts(instant));
        if (map.year !== undefined && map.month !== undefined && map.day !== undefined) {
          const year = digitsOfWidth(map.year, 4);
          const month = digitsOfWidth(map.month, 2);
          const day = digitsOfWidth(map.day, 2);
          date = `${year}-${month}-${day}`;
        }
      } catch {
        // keep the Gregorian ISO date string
      }
    }
  }

  return {
    time: toPersianDigits(time),
    date: toPersianDigits(date),
  };
}

function toPersianDigits(s) {
  return String(s).replace(/[0-9]/g, (d) => PERSIAN_DIGITS[Number(d)]);
}
