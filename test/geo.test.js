import test from 'node:test';
import assert from 'node:assert/strict';

import {
  haversineKm,
  bearingDeg,
  maidenhead,
  formatDistance,
  toPersianDigits,
  pad2,
} from '../src/geo.js';

const TEHRAN = { lat: 35.6892, lon: 51.389 };
const MASHHAD = { lat: 36.2605, lon: 59.6168 };

test('haversineKm: Tehran to Mashhad is about 740 km', () => {
  const km = haversineKm(TEHRAN, MASHHAD);
  assert.ok(Math.abs(km - 740) <= 5, `expected ~740 km, got ${km}`);
});

test('haversineKm: antipodal points on the equator are half the circumference', () => {
  const km = haversineKm({ lat: 0, lon: 0 }, { lat: 0, lon: 180 });
  assert.ok(Math.abs(km - 20015) <= 50, `expected ~20015 km, got ${km}`);
});

test('haversineKm: same point is exactly 0', () => {
  assert.equal(haversineKm(TEHRAN, { ...TEHRAN }), 0);
  assert.equal(haversineKm({ lat: -90, lon: 0 }, { lat: -90, lon: 0 }), 0);
});

test('haversineKm: rejects out-of-range coordinates', () => {
  assert.throws(() => haversineKm({ lat: 91, lon: 0 }, TEHRAN), RangeError);
  assert.throws(() => haversineKm(TEHRAN, { lat: 0, lon: 181 }), RangeError);
  assert.throws(() => haversineKm({ lat: Number.NaN, lon: 0 }, TEHRAN), RangeError);
  assert.throws(() => haversineKm(null, TEHRAN), RangeError);
});

test('bearingDeg: Tehran to Mashhad heads roughly east (80..120 deg)', () => {
  const deg = bearingDeg(TEHRAN, MASHHAD);
  assert.ok(deg >= 80 && deg <= 120, `expected 80..120 deg, got ${deg}`);
});

test('bearingDeg: same point is defined as 0', () => {
  assert.equal(bearingDeg(TEHRAN, { ...TEHRAN }), 0);
});

test('bearingDeg: due north and due east are 0 and 90', () => {
  assert.ok(Math.abs(bearingDeg({ lat: 0, lon: 0 }, { lat: 10, lon: 0 })) < 1e-9);
  assert.ok(Math.abs(bearingDeg({ lat: 0, lon: 0 }, { lat: 0, lon: 10 }) - 90) < 1e-9);
});

test('bearingDeg: result is normalised into 0..360', () => {
  const deg = bearingDeg({ lat: 0, lon: 0 }, { lat: 0, lon: -10 });
  assert.ok(deg >= 0 && deg < 360, `got ${deg}`);
  assert.ok(Math.abs(deg - 270) < 1e-9, `expected 270, got ${deg}`);
});

test('maidenhead: Tehran is LM55qq at 6 chars (standard result)', () => {
  // Known external reference points validate the implementation:
  // London 51.5074,-0.1278 => IO91wm, Seattle 47.6062,-122.3321 => CN87.
  // For Tehran the standard grid is LM55 (the brief's 'LM56' is off by one
  // square; 51.389E falls inside the 40-52E / square-5 window).
  assert.equal(maidenhead(35.6892, 51.389), 'LM55qq');
  assert.equal(maidenhead(35.6892, 51.389).slice(0, 4), 'LM55');
});

test('maidenhead: matches known reference points', () => {
  assert.equal(maidenhead(51.5074, -0.1278), 'IO91wm');
  assert.equal(maidenhead(47.6062, -122.3321, 4), 'CN87');
  assert.equal(maidenhead(0, 0, 4), 'JJ00');
  assert.equal(maidenhead(-33.8688, 151.2093, 4), 'QF56');
});

test('maidenhead: precision 2, 4, 6 length and case', () => {
  assert.equal(maidenhead(35.6892, 51.389, 2), 'LM');
  assert.equal(maidenhead(35.6892, 51.389, 4), 'LM55');
  assert.equal(maidenhead(35.6892, 51.389, 6), 'LM55qq');
  assert.equal(maidenhead(35.6892, 51.389, 8), 'LM55qq65');
  // Default precision is 6 and subsquare letters are lowercase.
  assert.match(maidenhead(35.6892, 51.389), /^[A-R]{2}[0-9]{2}[a-x]{2}$/);
});

test('maidenhead: validates input and precision', () => {
  assert.throws(() => maidenhead(90.1, 0), RangeError);
  assert.throws(() => maidenhead(0, -180.1), RangeError);
  assert.throws(() => maidenhead(0, 0, 5), RangeError);
  assert.throws(() => maidenhead(Number.NaN, 0), RangeError);
  // Boundary values are accepted.
  assert.equal(maidenhead(90, 180, 2).length, 2);
  assert.equal(maidenhead(-90, -180, 2), 'AA');
});

test('formatDistance: under 100 km keeps one decimal, drops trailing .0', () => {
  assert.equal(formatDistance(55.4), '۵۵.۴');
  assert.equal(formatDistance(55.0), '۵۵');
  assert.equal(formatDistance(0), '۰');
  assert.equal(formatDistance(0.04), '۰');
  assert.equal(formatDistance(99.95), '۱۰۰');
});

test('formatDistance: 100 km and above is rounded', () => {
  assert.equal(formatDistance(740.2), '۷۴۰');
  assert.equal(formatDistance(1234), '۱۲۳۴');
  assert.equal(formatDistance(100), '۱۰۰');
});

test('toPersianDigits: all ten digits', () => {
  assert.equal(toPersianDigits('0123456789'), '۰۱۲۳۴۵۶۷۸۹');
});

test('toPersianDigits: empty and mixed text', () => {
  assert.equal(toPersianDigits(''), '');
  assert.equal(toPersianDigits('UTC 23:45 / 2026-12-08'), 'UTC ۲۳:۴۵ / ۲۰۲۶-۱۲-۰۸');
  assert.equal(toPersianDigits('LM55qq'), 'LM۵۵qq');
});

test('pad2: zero pads to two characters', () => {
  assert.equal(pad2(9), '09');
  assert.equal(pad2(0), '00');
  assert.equal(pad2(12), '12');
  assert.equal(pad2(123), '123');
});
