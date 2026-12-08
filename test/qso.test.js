import test from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeCallsign,
  normalizeGrid,
  isValidRst,
  parseRst,
  nowUtcParts,
  bands,
  modes,
  formatUtcForCard,
} from '../src/qso.js';

test('normalizeCallsign: trims, uppercases and keeps portable suffixes', () => {
  assert.equal(normalizeCallsign(' ep2x/p '), 'EP2X/P');
  assert.equal(normalizeCallsign('ep2x/p'), 'EP2X/P');
  assert.equal(normalizeCallsign('EP2X/P'), 'EP2X/P');
  assert.equal(normalizeCallsign('ep2x-7'), 'EP2X-7');
});

test('normalizeCallsign: internal whitespace is removed, not collapsed', () => {
  // Documented rule: operators often type 'ep2 x' meaning 'EP2X', so all
  // whitespace is stripped before validating the character set.
  assert.equal(normalizeCallsign('ep2 x'), 'EP2X');
  assert.equal(normalizeCallsign('  ep2   x  '), 'EP2X');
});

test('normalizeCallsign: rejects non-Latin and illegal characters', () => {
  assert.equal(normalizeCallsign('سلام'), '');
  assert.equal(normalizeCallsign('EP2X!'), '');
  assert.equal(normalizeCallsign('EP2X@HOME'), '');
  assert.equal(normalizeCallsign('///'), '');
  assert.equal(normalizeCallsign('   '), '');
  assert.equal(normalizeCallsign(''), '');
  assert.equal(normalizeCallsign(null), '');
  assert.equal(normalizeCallsign(42), '');
});

test('normalizeGrid: accepts 4 and 6 char locators, uppercases', () => {
  assert.equal(normalizeGrid('lm55qq'), 'LM55QQ');
  assert.equal(normalizeGrid(' LM55QQ '), 'LM55QQ');
  assert.equal(normalizeGrid('lm55'), 'LM55');
  assert.equal(normalizeGrid('IO91wm'), 'IO91WM');
});

test('normalizeGrid: whitespace inside is removed', () => {
  assert.equal(normalizeGrid('lm 55 qq'), 'LM55QQ');
});

test('normalizeGrid: rejects invalid locators', () => {
  assert.equal(normalizeGrid('lm5'), '');
  assert.equal(normalizeGrid('lm555'), '');
  assert.equal(normalizeGrid('SM55QQ'), ''); // S is outside A-R fields
  assert.equal(normalizeGrid('lm55zz'), ''); // z is outside a-x subsquares
  assert.equal(normalizeGrid('LM5AQQ'), '');
  assert.equal(normalizeGrid(''), '');
  assert.equal(normalizeGrid(null), '');
});

test('isValidRst: CW and digital modes require three valid digits', () => {
  assert.equal(isValidRst('CW', '599'), true);
  assert.equal(isValidRst('CW', '59'), false);
  assert.equal(isValidRst('CW', '699'), false);
  assert.equal(isValidRst('CW', '5999'), false);
  assert.equal(isValidRst('FT8', '599'), true);
  assert.equal(isValidRst('FT8', '-59'), false);
  assert.equal(isValidRst('RTTY', '579'), true);
  assert.equal(isValidRst('PSK31', '599'), true);
  assert.equal(isValidRst('JS8', '559'), true);
  assert.equal(isValidRst('MFSK', '449'), true);
  assert.equal(isValidRst('cw', ' 599 '), true);
});

test('isValidRst: phone modes require two valid digits', () => {
  assert.equal(isValidRst('SSB', '59'), true);
  assert.equal(isValidRst('SSB', '599'), false);
  assert.equal(isValidRst('USB', '57'), true);
  assert.equal(isValidRst('LSB', '59'), true);
  assert.equal(isValidRst('AM', '59'), true);
  assert.equal(isValidRst('FM', '59'), true);
  assert.equal(isValidRst('SSB', '09'), false);
  assert.equal(isValidRst('SSB', '95'), false);
});

test('isValidRst: unknown or empty mode accepts two or three digits', () => {
  assert.equal(isValidRst('', '59'), true);
  assert.equal(isValidRst('', '579'), true);
  assert.equal(isValidRst('', '5'), false);
  assert.equal(isValidRst('', '5999'), false);
  assert.equal(isValidRst(undefined, '59'), true);
  assert.equal(isValidRst('SOMETHING', '579'), true);
});

test('parseRst: splits R, S and optional T', () => {
  assert.deepEqual(parseRst('CW', '599'), {
    r: 5,
    s: 9,
    t: 9,
    canonical: '599',
  });

  const phone = parseRst('SSB', ' 59 ');
  assert.deepEqual(phone, { r: 5, s: 9, canonical: '59' });
  assert.equal('t' in phone, false);

  assert.deepEqual(parseRst('', '579'), { r: 5, s: 7, t: 9, canonical: '579' });
});

test('parseRst: returns null for invalid reports', () => {
  assert.equal(parseRst('CW', '59'), null);
  assert.equal(parseRst('SSB', '599'), null);
  assert.equal(parseRst('CW', 'abc'), null);
  assert.equal(parseRst('CW', ''), null);
  assert.equal(parseRst('CW', null), null);
});

test('nowUtcParts: shape is YYYY-MM-DD and HH:MM', () => {
  const parts = nowUtcParts();
  assert.match(parts.dateUTC, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(parts.timeUTC, /^\d{2}:\d{2}$/);
  assert.deepEqual(Object.keys(parts).sort(), ['dateUTC', 'timeUTC']);
});

test('nowUtcParts: uses UTC, not local time', () => {
  // 2026-12-08T23:45:00Z — a fixed epoch keeps the assertion timezone-free.
  const parts = nowUtcParts(Date.UTC(2026, 11, 8, 23, 45, 0));
  assert.deepEqual(parts, { dateUTC: '2026-12-08', timeUTC: '23:45' });

  const epoch = nowUtcParts(0);
  assert.deepEqual(epoch, { dateUTC: '1970-01-01', timeUTC: '00:00' });
});

test('bands: ordered list for the UI', () => {
  assert.deepEqual(bands(), [
    '160m', '80m', '40m', '30m', '20m', '17m',
    '15m', '12m', '10m', '6m', '2m', '70cm',
  ]);
});

test('modes: ordered list for the UI', () => {
  assert.deepEqual(modes(), ['SSB', 'CW', 'FM', 'AM', 'FT8', 'FT4', 'RTTY', 'PSK31', 'JS8']);
});

test('formatUtcForCard: converts UTC to Jalali date and Persian digits', () => {
  const out = formatUtcForCard({ dateUTC: '2026-12-08', timeUTC: '23:45' });
  assert.equal(out.time, '۲۳:۴۵');
  assert.equal(out.date, '۱۴۰۵-۰۹-۱۷');
  assert.match(out.time, /^[۰-۹]{2}:[۰-۹]{2}$/);
  assert.match(out.date, /^[۰-۹]{4}-[۰-۹]{2}-[۰-۹]{2}$/);
});

test('formatUtcForCard: handles midnight and single-digit ICU parts', () => {
  const out = formatUtcForCard({ dateUTC: '2026-01-01', timeUTC: '00:00' });
  assert.equal(out.time, '۰۰:۰۰');
  assert.match(out.date, /^[۰-۹]{4}-[۰-۹]{2}-[۰-۹]{2}$/);
});

test('formatUtcForCard: empty result for incomplete input', () => {
  assert.deepEqual(formatUtcForCard({ dateUTC: '2026-12-08' }), { time: '', date: '' });
  assert.deepEqual(formatUtcForCard({}), { time: '', date: '' });
  assert.deepEqual(formatUtcForCard(null), { time: '', date: '' });
  assert.deepEqual(
    formatUtcForCard({ dateUTC: '08/12/2026', timeUTC: '23:45' }),
    { time: '', date: '' },
  );
});
