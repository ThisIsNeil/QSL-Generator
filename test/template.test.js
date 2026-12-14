import test from 'node:test';
import assert from 'node:assert/strict';

import { buildCardSvg, mapFit } from '../src/card/template.js';
import { THEMES } from '../src/card/themes.js';

const ZWNJ = '\u200C';

test('prototype keys fall back to the default template and theme', () => {
  for (const key of ['__proto__', 'constructor', 'toString']) {
    const svg = buildCardSvg({ template: key, theme: key });
    assert.ok(svg.startsWith('<svg '), `${key}: expected an SVG`);
    assert.ok(svg.includes('width="1920" height="1080"'), `${key}: default format`);
    assert.ok(svg.includes(THEMES['night-gold'].ink), `${key}: default theme`);
    assert.ok(!svg.includes('undefined') && !svg.includes('NaN'), `${key}: no broken values`);

    const fit = mapFit({}, key);
    assert.equal(fit.template, 'digital-16x9');
    assert.equal(fit.width, 960);
    assert.equal(fit.height, 768);
    assert.ok(Object.values(fit.bounds).every(Number.isFinite));
  }
});

test('valid template and theme keys still resolve', () => {
  const svg = buildCardSvg({ template: 'print-a6', theme: 'paper' });
  assert.ok(svg.includes('width="1748" height="1240"'));
  assert.ok(svg.includes(THEMES.paper.ink));
});

test('U+200C is stripped from every user-supplied string', () => {
  const svg = buildCardSvg({
    title: `تست${ZWNJ}`,
    mapImage: `data:image/png;base64,aaa${ZWNJ}bbb`,
    a: {
      callsign: `A${ZWNJ}B`,
      name: `علی${ZWNJ}`,
      qth: `تهران${ZWNJ}`,
      grid: `LM${ZWNJ}55`,
    },
    b: { callsign: `C${ZWNJ}D` },
    qso: {
      band: `40${ZWNJ}m`,
      mode: `FT${ZWNJ}8`,
      dateUTC: `2024-01-01${ZWNJ}`,
      timeUTC: `12:34${ZWNJ}`,
      rstSent: `5${ZWNJ}99`,
      rstReceived: `599${ZWNJ}`,
    },
  });
  assert.ok(!svg.includes(ZWNJ), 'no ZWNJ anywhere in the SVG');
  assert.ok(svg.includes('>AB</text>'));
  assert.ok(svg.includes('>CD</text>'));
  assert.ok(svg.includes('>۴۰m</text>'));
  assert.ok(svg.includes('>FT۸</text>'));

  const withAttrib = buildCardSvg({}, { attribution: `x${ZWNJ}y` });
  assert.ok(!withAttrib.includes(ZWNJ));
});

test('empty or non-numeric coordinates never produce a (0,0) marker', () => {
  const partial = buildCardSvg({
    a: { callsign: 'A', lat: 35.6892, lon: 51.389 },
    b: { callsign: 'B', lat: null, lon: '' },
  });
  assert.ok(!partial.includes('<circle cx='), 'no markers when a station has no point');
  assert.ok(!partial.includes('cx="0" cy="0"'));

  const empty = buildCardSvg({
    a: { callsign: 'A', lat: undefined, lon: ' ' },
    b: { callsign: 'B', lat: 'abc', lon: null },
  });
  assert.ok(!empty.includes('<circle '));

  const fit = mapFit({
    a: { lat: null, lon: '' },
    b: { lat: undefined, lon: 'nope' },
  });
  assert.ok(Object.values(fit.bounds).every(Number.isFinite));
});

test('valid coordinates still draw both markers', () => {
  const svg = buildCardSvg({
    a: { callsign: 'A', lat: 35.6892, lon: 51.389 },
    b: { callsign: 'B', lat: 36.2605, lon: 59.6168 },
  });
  // two circles per station: the outer ring and the filled dot
  assert.equal((svg.match(/<circle cx=/g) || []).length, 4);
});

test('station labels on the card map default to S/R and yield to callsigns', () => {
  const coords = {
    a: { callsign: 'EP1A', lat: 35.6892, lon: 51.389 },
    b: { callsign: 'EP2B', lat: 36.2605, lon: 59.6168 },
  };

  const withCalls = buildCardSvg({ ...coords, showStationLabels: true });
  assert.ok(withCalls.includes('>EP1A</text>'), 'callsign replaces the S badge');
  assert.ok(withCalls.includes('>EP2B</text>'), 'callsign replaces the R badge');
  assert.ok(!withCalls.includes('S · EP1A'), 'no S prefix next to a callsign');
  assert.ok(!withCalls.includes('R · EP2B'), 'no R prefix next to a callsign');

  const noCall = buildCardSvg({
    a: { lat: 35.6892, lon: 51.389 },
    // شیراز: نقطه جنوبی که قبلا چیپش زیر صفحه فاصله گم می‌شد.
    b: { lat: 29.5918, lon: 52.5837 },
    showStationLabels: true,
  });
  assert.ok(noCall.includes('>S</text>'), 'sender badge S shows without a callsign');
  assert.ok(noCall.includes('>R</text>'), 'receiver badge R shows without a callsign');

  const off = buildCardSvg({ ...coords, showStationLabels: false });
  assert.ok(!off.includes('>S</text>'), 'disabled labels draw no sender badge');
  assert.ok(!off.includes('>R</text>'), 'disabled labels draw no receiver badge');
});

test('band and mode ledger values use Persian digits', () => {
  const svg = buildCardSvg({ qso: { band: '40m', mode: 'ft8' } });
  assert.ok(svg.includes('>۴۰m</text>'));
  assert.ok(svg.includes('>FT۸</text>'));
  assert.ok(!svg.includes('>40m</text>'));
  assert.ok(!svg.includes('>FT8</text>'));

  const decimal = buildCardSvg({ qso: { band: '7.074', mode: 'CW' } });
  assert.ok(decimal.includes('>۷٫۰۷۴</text>'));
});
