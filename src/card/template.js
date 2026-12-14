// Card renderer: Card object -> complete SVG string.
// No dependencies, no DOM. Pure string assembly so it can run in a worker.
//
// The map panel is a real map image (card.mapImage) graded into the theme,
// and the route on it is the real great circle between the two coordinates,
// projected through the same Mercator frame that mapFit() hands to the map
// renderer. Nothing on this card is decorative.

import { THEMES, PRINT_BASE } from './themes.js';

const SANS = 'Vazirmatn, Tahoma, sans-serif';
const MONO = "'Cascadia Mono','SF Mono','Roboto Mono','DejaVu Sans Mono',Consolas,monospace";

const DEFAULT_TITLE = 'ارتباط رادیوآماتوری';
const DEFAULT_ATTRIB = '© OpenStreetMap contributors · MapLibre GL';

const FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

/* ------------------------------------------------------------------ formats */

const FORMATS = {
  'digital-16x9': {
    key: 'digital-16x9',
    w: 1920,
    h: 1080,
    // ۱.۲۴ به ۱.۱۰ کم شد: کادر نقشه ۱۳٪ بزرگنمایی بیشتر دارد و مارکرها با
    // حاشیه ی امن ۲۹ پیکسل داخل کادر می مانند.
    mapPad: 1.1,
    mapBias: 0.42,
    panel: { x: 88, y: 88, w: 960, h: 768 },
    rail: { x: 1112, y: 88, w: 720 },
    head: { overline: 118, title: 202, rule: 240 },
    block: { a: 292, b: 528, toCall: 74, toMeta: 44, toGrid: 32, rules: [476, 712] },
    chips: { y: 728, h: 104, gap: 28 },
    foot: { rule: 908, label: 940, value: 982 },
    attrib: { x: 88, y: 884 },
    plate: { inset: 24, bottom: 28, h: 124, cols: [400, 256, 256] },
    type: {
      overline: 19, title: 46, label: 20, call: 68, meta: 27, grid: 20,
      chipHead: 21, chipVal: 52, chipTag: 15,
      footLabel: 17, footVal: 29,
      dist: 46, distLabel: 18, distGrid: 21,
      attrib: 15, marker: 18
    }
  },

  'print-a6': {
    key: 'print-a6',
    w: 1748,
    h: 1240,
    mapPad: 1.12,
    mapBias: 0.42,
    panel: { x: 70, y: 236, w: 1608, h: 470 },
    head: { overline: 108, title: 182, rule: 214 },
    blocks: { aX: 1678, bX: 70, top: 742, divider: 874, divTop: 706, divBottom: 988 },
    chips: { y: 892, h: 96, gap: 32 },
    foot: { rule: 1020, label: 1052, value: 1092 },
    attrib: { x: 70, y: 1152 },
    plate: { inset: 24, bottom: 24, h: 96, width: 1080, cols: [420, 330, 330] },
    type: {
      overline: 22, title: 52, label: 25, call: 64, meta: 30, grid: 24,
      chipHead: 26, chipVal: 54, chipTag: 19,
      footLabel: 22, footVal: 32,
      dist: 48, distLabel: 22, distGrid: 25,
      attrib: 21, marker: 22
    }
  }
};

/* ------------------------------------------------------------------ helpers */

// A user key must never resolve an inherited property ('__proto__',
// 'constructor', ...); fall back to the default entry in that case.
const own = (dict, key, fallback) => (Object.hasOwn(dict, key) ? dict[key] : fallback);

const r = (n) => Math.round(n * 100) / 100;

// INTEGRATION.md: never emit U+200C. All user-supplied text goes through these
// helpers before it is written into an SVG text node or attribute.
const stripZwnj = (s) => String(s == null ? '' : s).replace(/\u200C/g, '');

const esc = (s) =>
  stripZwnj(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const fa = (s) =>
  stripZwnj(s)
    .replace(/[0-9]/g, (d) => FA_DIGITS[+d])
    .replace(/\./g, '٫')
    .replace(/,/g, '٬');

function txt(x, y, str, o) {
  if (str == null || str === '') return '';
  const side = o.side || 'right';
  const rtl = o.rtl !== false;
  const anchor = o.center
    ? 'middle'
    : rtl
      ? side === 'left' ? 'end' : 'start'
      : side === 'left' ? 'start' : 'end';
  const a = [
    `x="${r(x)}"`,
    `y="${r(y)}"`,
    `font-family="${o.mono ? MONO : SANS}"`,
    `font-size="${o.size}"`,
    `fill="${o.fill}"`,
    `text-anchor="${anchor}"`,
    `direction="${rtl ? 'rtl' : 'ltr'}"`
  ];
  if (o.weight) a.push(`font-weight="${o.weight}"`);
  if (o.tracking) a.push(`letter-spacing="${o.tracking}"`);
  if (o.opacity != null) a.push(`opacity="${o.opacity}"`);
  return `<text ${a.join(' ')}>${esc(str)}</text>`;
}

// Persian / RTL run anchored on the given side.
const faTxt = (x, y, str, o) => txt(x, y, str, { ...o, rtl: true });
// Latin run, direction ltr.
const ltrTxt = (x, y, str, o) => txt(x, y, str, { ...o, rtl: false });

// کال ساین می تواند فارسی باشد؛ جهت متن بر اساس خود متن تعیین می شود.
const FA_RUN = /[\u0621-\u064A\u067E\u0686\u0698\u06AF]/;
const callTxt = (x, y, str, o) =>
  (FA_RUN.test(String(str || '')) ? faTxt : ltrTxt)(x, y, str, o);

// Crude width estimator used only to truncate runaway user text.
function clipText(str, maxW, size, mono) {
  const s = String(str == null ? '' : str);
  const per = size * (mono ? 0.6 : 0.55);
  const n = Math.max(2, Math.floor(maxW / per));
  if (s.length <= n) return s;
  return s.slice(0, n - 1).trimEnd() + '…';
}

const isNum = (v) => typeof v === 'number' && isFinite(v);

// Number(null) === 0 and Number('') === 0: an empty coordinate is "no point",
// not a marker at (0,0). Everything else that cannot be read as a finite
// number stays NaN so the existing isNum() guards drop the marker.
function numOrNaN(v) {
  if (v == null || (typeof v === 'string' && v.trim() === '')) return NaN;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

// Keep a longitude continuous with a reference longitude (antimeridian safe).
function unwrapLon(lon, ref) {
  let l = lon;
  while (l - ref > 180) l -= 360;
  while (l - ref < -180) l += 360;
  return l;
}

function normStation(s) {
  if (!s || typeof s !== 'object') return null;
  return {
    callsign: String(s.callsign || '').trim().toUpperCase(),
    name: String(s.name || '').trim(),
    qth: String(s.qth || '').trim(),
    grid: String(s.grid || '').trim().toUpperCase(),
    lat: numOrNaN(s.lat),
    lon: numOrNaN(s.lon)
  };
}

/* --------------------------------------------------------- projection / fit */

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;

const mercX = (lon) => (lon + 180) / 360;
const mercY = (lat) => {
  const clamped = Math.max(-85, Math.min(85, lat));
  const s = Math.sin(clamped * D2R);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
};
const unmercX = (x) => x * 360 - 180;
const unmercY = (y) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * R2D;

const MIN_SPAN = 0.00006; // ~ 2 km at Iran latitudes؛ دو ایستگاه نزدیک هم هم جزئیات خیابان را نشان می دهند

// pad ضریب فضای دور محتواست: ۱ یعنی خود جعبه، ۱.۱ یعنی ۱۰٪ بیشتر.
// bias سهم همان فضای اضافه در بالای محتواست (۰.۵ = وسط)؛ با مقدار کمتر از
// نیم، پایین کادر بازتر می ماند تا صفحه فاصله روی مارکر نیفتد. چون فضای
// اضافه بین دو طرف تقسیم می شود، هیچ نقطه ای به لبه نمی چسبد و بزرگنمایی
// بدون بریدن مارکر ممکن می شود.
// `arc` نقطه های مسیر دایره عظیم است؛ جعبه شامل قوس هم می شود تا مسیر روی
// کادر بریده نشود (مسیر بین دو ایستگاه هم عرض، به سمت قطب خم می شود).
function boundsFor(a, b, aspect, pad, bias, arc) {
  const ok = a && b && isNum(a.lat) && isNum(a.lon) && isNum(b.lat) && isNum(b.lon);
  const ax = ok ? mercX(a.lon) : mercX(51.4);
  const ay = ok ? mercY(a.lat) : mercY(35.7);
  // unwrap the second point across the antimeridian so the short way stays short
  let bLon = ok ? b.lon : 59.6;
  if (ok && bLon - a.lon > 180) bLon -= 360;
  if (ok && bLon - a.lon < -180) bLon += 360;
  const bx = mercX(bLon);
  const by = ok ? mercY(b.lat) : mercY(36.3);

  let minX = Math.min(ax, bx);
  let maxX = Math.max(ax, bx);
  let minY = Math.min(ay, by);
  let maxY = Math.max(ay, by);

  for (const p of arc || []) {
    const px = mercX(p.lon);
    const py = mercY(p.lat);
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }

  let dx = Math.max(maxX - minX, MIN_SPAN);
  let dy = Math.max(maxY - minY, MIN_SPAN);
  if (dx / dy < aspect) dx = dy * aspect;
  else dy = dx / aspect;

  const p = isNum(pad) && pad > 1 ? pad : 1.1;
  const slackX = dx * (p - 1);
  const slackY = dy * (p - 1);

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const fy = isNum(bias) ? Math.min(1, Math.max(0, bias)) : 0.42;

  return {
    west: unmercX(cx - dx / 2 - slackX / 2),
    east: unmercX(cx + dx / 2 + slackX / 2),
    north: unmercY(cy - dy / 2 - fy * slackY),
    south: unmercY(cy + dy / 2 + (1 - fy) * slackY)
  };
}

/**
 * Exact map frame the app must render for a given card + template.
 * Feed `bounds` to map.fitBounds(bounds, { padding: 0, animate: false })
 * and render the image at width x height (or any multiple of it).
 */
export function mapFit(card, template) {
  const fmt = own(FORMATS, template, FORMATS['digital-16x9']);
  const { w, h } = fmt.panel;
  const aspect = w / h;
  return {
    template: fmt.key,
    width: w,
    height: h,
    aspect,
    bounds: boundsFor(
      card && card.a,
      card && card.b,
      aspect,
      fmt.mapPad,
      fmt.mapBias,
      arcPoints(card && card.a, card && card.b)
    )
  };
}

function project(lat, lon, fit, panel) {  const b = fit.bounds;
  const x0 = mercX(b.west);
  const x1 = mercX(b.east);
  const y0 = mercY(b.north);
  const y1 = mercY(b.south);
  const fx = (mercX(lon) - x0) / (x1 - x0);
  const fy = (mercY(lat) - y0) / (y1 - y0);
  return { x: panel.x + fx * panel.w, y: panel.y + fy * panel.h };
}

// نمونه های مسیر دایره عظیم با طول جغرافیایی پیوسته. هم قاب کردن نقشه و هم
// کشیدن مسیر روی کارت از همین لیست استفاده می کنند تا دو محاسبه از هم جدا نشوند.
function arcPoints(a, b, n = 48) {
  if (!a || !b || !isNum(a.lat) || !isNum(a.lon) || !isNum(b.lat) || !isNum(b.lon)) return [];
  const path = greatCircle({ lat: a.lat, lon: a.lon }, { lat: b.lat, lon: b.lon }, n);
  // عبور از خط تاریخ: هر نقطه به نقطه ی قبلی نزدیک می ماند، نه پرش ۳۶۰ درجه.
  for (let i = 1; i < path.length; i++) {
    while (path[i].lon - path[i - 1].lon > 180) path[i].lon -= 360;
    while (path[i].lon - path[i - 1].lon < -180) path[i].lon += 360;
  }
  return path;
}

function greatCircle(a, b, n) {
  const p1 = a.lat * D2R;
  const l1 = a.lon * D2R;
  const p2 = b.lat * D2R;
  const l2 = b.lon * D2R;
  const h = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((l2 - l1) / 2) ** 2;
  const d = 2 * Math.asin(Math.min(1, Math.sqrt(h)));
  if (!isFinite(d) || d < 1e-7) return [a, b];
  const out = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const A = Math.sin((1 - f) * d) / Math.sin(d);
    const B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2);
    const y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2);
    const z = A * Math.sin(p1) + B * Math.sin(p2);
    out.push({ lat: Math.atan2(z, Math.hypot(x, y)) * R2D, lon: Math.atan2(y, x) * R2D });
  }
  return out;
}

/* ------------------------------------------------------------------- themes */

function resolveTheme(id, isPrint) {
  const base = own(THEMES, id, THEMES['night-gold']);
  if (!isPrint) return base;
  return { ...base, ...PRINT_BASE, ...(base.print || {}) };
}

function hex01(hex) {
  const h = String(hex).replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return [
    parseInt(full.slice(0, 2), 16) / 255,
    parseInt(full.slice(2, 4), 16) / 255,
    parseInt(full.slice(4, 6), 16) / 255
  ];
}

const mix = (a, b, t) => a + (b - a) * t;

// True duotone: luminance drives a multi-stop ramp from shadow to highlight.
// `gamma` lifts or sinks the midtones: <1 lifts a dark map, >1 tames a light one.
function duotoneFilter(id, shadow, highlight, gamma) {
  const s = hex01(shadow);
  const h = hex01(highlight);
  const stops = 9;
  const g = isNum(gamma) && gamma > 0 ? gamma : 1;
  const ramp = (i) => {
    const out = [];
    for (let k = 0; k < stops; k++) {
      const y = Math.pow(k / (stops - 1), g);
      out.push(r(mix(s[i], h[i], y) * 1000) / 1000);
    }
    return out.join(' ');
  };
  return `<filter id="${id}" color-interpolation-filters="sRGB" x="0" y="0" width="100%" height="100%">
      <feColorMatrix type="matrix" values="0.2126 0.7152 0.0722 0 0  0.2126 0.7152 0.0722 0 0  0.2126 0.7152 0.0722 0 0  0 0 0 0 1"/>
      <feComponentTransfer>
        <feFuncR type="table" tableValues="${ramp(0)}"/>
        <feFuncG type="table" tableValues="${ramp(1)}"/>
        <feFuncB type="table" tableValues="${ramp(2)}"/>
      </feComponentTransfer>
    </filter>`;
}

// Gentle grade: keep the map readable (print, paper) and just warm it.
function softFilter(id, saturate, warm) {
  const s = isNum(saturate) ? saturate : 0.55;
  const w = warm || {};
  return `<filter id="${id}" color-interpolation-filters="sRGB" x="0" y="0" width="100%" height="100%">
      <feColorMatrix type="saturate" values="${s}"/>
      <feComponentTransfer>
        <feFuncR type="linear" slope="1" intercept="${r((w.r || 0) * 100) / 100}"/>
        <feFuncG type="linear" slope="${r((w.g == null ? 1 : w.g) * 100) / 100}" intercept="0"/>
        <feFuncB type="linear" slope="${r((w.b == null ? 1 : w.b) * 100) / 100}" intercept="0"/>
      </feComponentTransfer>
    </filter>`;
}

/* ----------------------------------------------------------------- elements */

function stationBlock(o) {
  const { x, y, w, side, type, tk, st, role } = o;
  const out = [];
  const yCall = y + o.toCall;
  const yMeta = yCall + o.toMeta;
  const yGrid = yMeta + o.toGrid;

  out.push(faTxt(x, y, role, { side, size: type.label, fill: tk.accent, weight: 600, tracking: '0.14em' }));

  const call = st && st.callsign ? st.callsign : '—';
  out.push(
    callTxt(x, yCall, clipText(call, w, type.call, true), {
      side,
      size: type.call,
      fill: tk.ink,
      weight: 500,
      tracking: '0.02em'
    })
  );

  const ident = [st && st.name, st && st.qth].filter(Boolean).join(' · ');
  if (ident) {
    out.push(
      faTxt(x, yMeta, clipText(ident, w, type.meta, false), {
        side,
        size: type.meta,
        fill: tk.inkMuted
      })
    );
  }

  const grid = st && st.grid ? `GRID ${st.grid}` : 'GRID —';
  out.push(
    ltrTxt(x, yGrid, clipText(grid, w, type.grid, true), {
      side,
      size: type.grid,
      fill: tk.inkFaint,
      tracking: '0.14em'
    })
  );

  return out.join('');
}

function chip(o) {
  const { x, y, w, h, tk, type, head, value, tag } = o;
  const pad = Math.round(h * 0.23);
  const headY = y + h * 0.37;
  const valY = y + h * 0.82;

  return [
    `<rect x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" fill="${tk.accentWash}" stroke="${tk.hairline}" stroke-width="1" rx="2"/>`,
    faTxt(x + w - pad, headY, head, { size: type.chipHead, fill: tk.accent, weight: 500, tracking: '0.02em' }),
    ltrTxt(x + pad, headY, tag, { side: 'left', size: type.chipTag, fill: tk.inkFaint, tracking: '0.18em' }),
    ltrTxt(x + w - pad, valY, value, { size: type.chipVal, fill: tk.ink, weight: 500, tracking: '0.03em' })
  ].join('');
}

function ledger(o) {
  const { x, w, rule, labelY, valueY, cells, tk, type } = o;
  const out = [`<path d="M${r(x)} ${r(rule)}H${r(x + w)}" stroke="${tk.hairline}" stroke-width="1"/>`];
  const cw = w / cells.length;

  cells.forEach((c, i) => {
    const edge = x + w - i * cw;
    const cx = i === 0 ? edge : edge - 26;
    if (i > 0) {
      out.push(
        `<path d="M${r(edge)} ${r(rule + 9)}V${r(valueY + 9)}" stroke="${tk.hairlineSoft}" stroke-width="1"/>`
      );
    }
    out.push(faTxt(cx, labelY, c.label, { size: type.footLabel, fill: tk.inkFaint, tracking: '0.1em' }));
    out.push(
      c.rtl
        ? faTxt(cx, valueY, c.value, { size: type.footVal, fill: tk.ink, weight: 500 })
        : ltrTxt(cx, valueY, c.value, { size: type.footVal, fill: tk.ink, weight: 500, tracking: '0.03em' })
    );
  });

  return out.join('');
}

function overlaps(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

// Marker labels move around the point until they clear the panel edge, the
// distance plate and each other. A chip never leaves the panel and never sits
// on its own dot; a candidate that does not fit is skipped instead of being
// squashed against the edge. As a last resort the clamped above-point spot
// is used anyway: the S/R badge must stay visible even over the plate.
function placeLabel(p, tw, th, rect, obstacle, taken) {
  const gap = 22;
  const inset = 12;
  const dot = { x: p.x - 15, y: p.y - 15, w: 30, h: 30 };
  const candidates = [
    { x: p.x - tw / 2, y: p.y - gap - th },
    { x: p.x - tw / 2, y: p.y + gap },
    { x: p.x + gap, y: p.y - th / 2 },
    { x: p.x - gap - tw, y: p.y - th / 2 }
  ];

  const clamp = (c) => ({
    x: Math.min(Math.max(c.x, rect.x + inset), rect.x + rect.w - tw - inset),
    y: Math.min(Math.max(c.y, rect.y + inset), rect.y + rect.h - th - inset),
    w: tw,
    h: th
  });
  const fits = (c) =>
    c.x >= rect.x + inset &&
    c.y >= rect.y + inset &&
    c.x + tw <= rect.x + rect.w - inset &&
    c.y + th <= rect.y + rect.h - inset;
  const clear = (box) => {
    if (obstacle && overlaps(box, obstacle)) return false;
    if (overlaps(box, dot)) return false;
    return !taken.some((t) => overlaps(box, t));
  };

  for (const c of candidates) {
    if (!fits(c)) continue;
    const box = { x: c.x, y: c.y, w: tw, h: th };
    if (clear(box)) return box;
  }
  // تنگنای لبه: چسبیده به لبه امتحان می شود، ولی هیچ وقت بیرون کادر نمی رود.
  for (const c of candidates) {
    const box = clamp(c);
    if (clear(box)) return box;
  }
  // هیچ جای بازی نیست؛ چیپ بالای نقطه (چسبیده به کادر) رسم می شود تا
  // برچسب ایستگاه — مخصوصا S/R پیش‌فرض — هرگز گم نشود.
  return clamp(candidates[0]);
}

function distancePlate(o) {
  const { x, y, w, h, tk, type, distance, gridA, gridB } = o;
  const pad = 26;
  const out = [];
  const cols = o.cols || [400, 256, 256];
  const total = cols.reduce((s, v) => s + v, 0);

  out.push(
    `<rect x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" fill="${tk.plate}" stroke="${tk.plateStroke}" stroke-width="1" rx="2"/>`
  );

  const cells = [
    { label: 'فاصله مستقیم', value: distance == null ? '—' : `${distance} کیلومتر`, size: type.dist, rtl: true },
    { label: 'لوکاتور S', value: gridA || '—', size: type.distGrid, rtl: false },
    { label: 'لوکاتور R', value: gridB || '—', size: type.distGrid, rtl: false }
  ];

  let edge = x + w;
  cells.forEach((c, i) => {
    const cw = (cols[i] / total) * w;
    if (i > 0) {
      out.push(`<path d="M${r(edge)} ${r(y + 16)}V${r(y + h - 16)}" stroke="${tk.hairlineSoft}" stroke-width="1"/>`);
    }
    out.push(faTxt(edge - pad, y + h * 0.34, c.label, { size: type.distLabel, fill: tk.inkFaint, tracking: '0.08em' }));
    out.push(
      c.rtl
        ? faTxt(edge - pad, y + h * 0.83, c.value, { size: c.size, fill: tk.ink, weight: 500, tracking: '-0.01em' })
        : ltrTxt(edge - pad, y + h * 0.83, c.value, { size: c.size, fill: tk.inkMuted, tracking: '0.08em' })
    );
    edge -= cw;
  });

  return out.join('');
}

function mapPanel(o) {
  const { rect, fit, tk, type, card, pa, pb, plate } = o;
  const { x, y, w, h } = rect;
  const out = ['<g clip-path="url(#panelClip)">'];

  if (card.mapImage) {
    const filter = tk.mapGrade === 'soft' ? 'soft' : 'duo';
    out.push(
      `<image x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" preserveAspectRatio="xMidYMid slice" filter="url(#${filter})" href="${esc(card.mapImage)}" xlink:href="${esc(card.mapImage)}"/>`
    );
  } else {
    out.push(`<rect x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" fill="${tk.surfaceAlt}"/>`);
  }

  // تون کردن نقشه با یک لایه رنگ تخت، کنتراست جاده و برچسب را می خورد؛
  // تمی که واقعا بخواهد این کار را بکند مقدار می دهد (بیشتر تم ها صفرند).
  if (tk.mapWashOpacity > 0) {
    out.push(`<rect x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" fill="${tk.mapWash}" opacity="${tk.mapWashOpacity}"/>`);
  }
  // وینیت فقط گوشه ها را کمی می خواباند؛ مرکز کادر دست نمی خورد.
  if (tk.vignetteOpacity > 0) {
    out.push(`<rect x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" fill="url(#vignette)"/>`);
  }
  // scrim فقط نوار پایین را می گیرد تا صفحه فاصله بنشیند، نه نصف نقشه.
  const scrimOpacity = isNum(tk.scrimOpacity) ? tk.scrimOpacity : 0.28;
  if (scrimOpacity > 0) {
    out.push(
      `<rect x="${r(x)}" y="${r(y + h * 0.62)}" width="${r(w)}" height="${r(h * 0.38)}" fill="url(#scrim)"/>`
    );
  }

  /* route + markers, from the real coordinates */
  if (pa && pb) {
    const path = arcPoints(card.a, card.b);
    const pts = path.map((p) => project(p.lat, p.lon, fit, rect));

    const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${r(p.x)} ${r(p.y)}`).join(' ');
    // casing متضاد با رنگ خط: مسیر روی نقشه تیره و روشن هر دو خوانده می شود.
    const casing = tk.routeCasing || 'rgba(255,255,255,0.6)';
    out.push(`<path d="${d}" fill="none" stroke="${casing}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`);
    out.push(`<path d="${d}" fill="none" stroke="${tk.route}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`);

    const mid = pts[Math.floor(pts.length / 2)];
    const obstacle = plate ? { x: plate.x, y: plate.y, w: plate.w, h: plate.h } : null;
    const boxes = [];

    [[pa, card.a, 'S'], [pb, card.b, 'R']].forEach(([p, st, badge]) => {
      out.push(`<circle cx="${r(p.x)}" cy="${r(p.y)}" r="13" fill="none" stroke="${tk.route}" stroke-width="1.2" opacity="0.85"/>`);
      out.push(`<circle cx="${r(p.x)}" cy="${r(p.y)}" r="5" fill="${tk.markerFill}" stroke="${tk.markerStroke}" stroke-width="1.6"/>`);

      const call = (st && st.callsign) || '';
      // پیش‌فرض روی نقشه کارت: S فرستنده و R گیرنده؛ اگر کال‌ساین باشد
      // جایش را می‌گیرد و حرف حذف می‌شود. بی‌فلگ (رفتار قدیم) فقط کال‌ساین.
      const labelText = call || (card.showStationLabels === true ? badge : '');
      if (!labelText) return;
      const label = clipText(labelText, w * 0.42, type.marker, true);
      const tw = label.length * type.marker * 0.6 + 20;
      const th = type.marker + 16;

      const box = placeLabel(p, tw, th, rect, obstacle, boxes);
      if (!box) return;
      boxes.push(box);

      out.push(
        `<rect x="${r(box.x)}" y="${r(box.y)}" width="${r(tw)}" height="${r(th)}" rx="2" fill="${tk.plate}" stroke="${tk.plateStroke}" stroke-width="1"/>`
      );
      out.push(
        callTxt(box.x + tw / 2, box.y + th * 0.7, label, {
          size: type.marker,
          fill: tk.ink,
          tracking: '0.1em',
          center: true
        })
      );
    });

    /* antenna glyph sitting on the great-circle midpoint */
    const g = 15;
    out.push(
      `<g transform="translate(${r(mid.x)} ${r(mid.y)})">` +
        `<circle r="${g}" fill="${tk.plate}" stroke="${tk.plateStroke}" stroke-width="1"/>` +
        `<path d="M0 -10V7 M-7.5 7L0 -2.5L7.5 7" fill="none" stroke="${tk.route}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<circle cy="-11.5" r="1.8" fill="${tk.route}"/>` +
        `</g>`
    );
  }

  out.push('</g>');
  out.push(`<rect x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" fill="none" stroke="${tk.hairline}" stroke-width="1.2"/>`);

  if (plate) out.push(distancePlate({ ...plate, tk, type }));

  return out.join('');
}

/* -------------------------------------------------------------------- build */

export function buildCardSvg(card = {}, opts = {}) {
  const fmt = own(FORMATS, card.template, FORMATS['digital-16x9']);
  const isPrint = fmt.key === 'print-a6';
  const themeId = Object.hasOwn(THEMES, card.theme) ? card.theme : 'night-gold';
  const tk = resolveTheme(themeId, isPrint);
  const type = fmt.type;

  const a = normStation(card.a);
  const b = normStation(card.b);
  const qso = card.qso || {};

  const fit = mapFit({ a, b }, fmt.key);
  const pa = a && isNum(a.lat) && isNum(a.lon) ? project(a.lat, a.lon, fit, fmt.panel) : null;
  const pb =
    b && isNum(b.lat) && isNum(b.lon)
      ? project(b.lat, unwrapLon(b.lon, a && isNum(a.lon) ? a.lon : b.lon), fit, fmt.panel)
      : null;

  const km = Number(card.distanceKm);
  const distance = isNum(km) && km > 0
    ? km < 100
      ? fa(km.toFixed(1))
      : fa(Math.round(km).toLocaleString('en-US'))
    : null;

  const title = clipText(String(card.title || DEFAULT_TITLE).trim() || DEFAULT_TITLE, fmt.key === 'print-a6' ? 1550 : 700, type.title, false);
  const band = fa(String(qso.band || '').trim());
  const mode = fa(String(qso.mode || '').trim().toUpperCase());
  const date = fa(String(qso.dateUTC || '').replace(/-/g, '/'));
  const time = fa(String(qso.timeUTC || ''));
  const rstSent = fa(String(qso.rstSent || '').trim() || '—');
  const rstRecv = fa(String(qso.rstReceived || '').trim() || '—');

  const W = fmt.w;
  const H = fmt.h;

  const defs = `
    <defs>
      <linearGradient id="bg" x1="0.85" y1="0" x2="0.1" y2="1">
        <stop offset="0" stop-color="${tk.bgGlow}"/>
        <stop offset="0.52" stop-color="${tk.bg}"/>
        <stop offset="1" stop-color="${tk.bgDeep}"/>
      </linearGradient>
      <radialGradient id="vignette" cx="0.5" cy="0.46" r="0.78">
        <stop offset="0.58" stop-color="${tk.vignette}" stop-opacity="0"/>
        <stop offset="1" stop-color="${tk.vignette}" stop-opacity="${isNum(tk.vignetteOpacity) ? tk.vignetteOpacity : 0.2}"/>
      </radialGradient>
      <linearGradient id="scrim" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${tk.vignette}" stop-opacity="0"/>
        <stop offset="1" stop-color="${tk.vignette}" stop-opacity="${isNum(tk.scrimOpacity) ? tk.scrimOpacity : 0.28}"/>
      </linearGradient>
      <clipPath id="panelClip">
        <rect x="${fmt.panel.x}" y="${fmt.panel.y}" width="${fmt.panel.w}" height="${fmt.panel.h}"/>
      </clipPath>
      ${duotoneFilter('duo', tk.mapShadow, tk.mapHighlight, tk.mapGamma)}
      ${softFilter('soft', tk.mapSaturate, tk.mapWarm)}
      <filter id="grain" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch"/>
        <feColorMatrix type="saturate" values="0"/>
      </filter>
    </defs>`;

  // The caller may pass bare @font-face CSS or a ready <style> element.
  const fontCss = opts.fontFaceCss ? String(opts.fontFaceCss) : '';
  const styleBlocks = [];
  if (fontCss) {
    styleBlocks.push(fontCss.includes('<style') ? fontCss : `<style><![CDATA[\n${fontCss}\n]]></style>`);
  }
  styleBlocks.push('<style><![CDATA[text{font-kerning:normal;text-rendering:geometricPrecision}]]></style>');

  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`);
  out.push(styleBlocks.join(''));
  out.push(defs);
  out.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="url(#bg)"/>`);

  // دانه فقط روی زمینه ی کارت می نشیند، نه روی نقشه: تصویر نقشه بعد از این
  // رسم می شود و کاملا روی آن را می پوشاند.
  if (tk.grainOpacity > 0) {
    out.push(`<rect x="0" y="0" width="${W}" height="${H}" filter="url(#grain)" opacity="${tk.grainOpacity}"/>`);
  }

  if (!isPrint) {
    const railRight = fmt.rail.x + fmt.rail.w;
    const railLeft = fmt.rail.x;

    /* header */
    out.push(ltrTxt(railRight, fmt.head.overline, 'QSL', { size: type.overline, fill: tk.accent, weight: 500, tracking: '0.5em' }));
    out.push(
      `<path d="M${r(railLeft)} ${r(fmt.head.overline - 6)}H${r(railRight - 96)}" stroke="${tk.hairlineSoft}" stroke-width="1"/>`
    );
    out.push(faTxt(railRight, fmt.head.title, title, { size: type.title, fill: tk.ink, weight: 700, tracking: '-0.01em' }));
    out.push(`<path d="M${r(railLeft)} ${r(fmt.head.rule)}H${r(railRight)}" stroke="${tk.hairline}" stroke-width="1"/>`);

    /* map */
    out.push(
      mapPanel({
        rect: fmt.panel,
        fit,
        tk,
        type,
        card,
        pa,
        pb,
        plate: {
          x: fmt.panel.x + fmt.plate.inset,
          y: fmt.panel.y + fmt.panel.h - fmt.plate.bottom - fmt.plate.h,
          w: fmt.panel.w - fmt.plate.inset * 2,
          h: fmt.plate.h,
          cols: fmt.plate.cols,
          distance,
          gridA: a && a.grid,
          gridB: b && b.grid
        }
      })
    );

    out.push(
      ltrTxt(fmt.attrib.x, fmt.attrib.y, opts.attribution || DEFAULT_ATTRIB, {
        side: 'left',
        size: type.attrib,
        fill: tk.inkFaint,
        tracking: '0.04em',
        opacity: 0.9
      })
    );

    /* stations */
    out.push(
      stationBlock({
        x: railRight,
        y: fmt.block.a,
        w: fmt.rail.w,
        side: 'right',
        type,
        tk,
        st: a,
        role: 'ایستگاه من',
        toCall: fmt.block.toCall,
        toMeta: fmt.block.toMeta,
        toGrid: fmt.block.toGrid
      })
    );
    out.push(
      stationBlock({
        x: railRight,
        y: fmt.block.b,
        w: fmt.rail.w,
        side: 'right',
        type,
        tk,
        st: b,
        role: 'ایستگاه مقابل',
        toCall: fmt.block.toCall,
        toMeta: fmt.block.toMeta,
        toGrid: fmt.block.toGrid
      })
    );
    fmt.block.rules.forEach((y) => {
      out.push(`<path d="M${r(railLeft)} ${r(y)}H${r(railRight)}" stroke="${tk.hairlineSoft}" stroke-width="1"/>`);
    });

    /* signal reports: direction lives in the heading text, never in position */
    const chipW = (fmt.rail.w - fmt.chips.gap) / 2;
    const chipRight = railRight - chipW;
    const chipLeft = railLeft;
    out.push(
      chip({
        x: chipRight,
        y: fmt.chips.y,
        w: chipW,
        h: fmt.chips.h,
        tk,
        type,
        head: 'از من به شما',
        value: rstSent,
        tag: 'RST'
      })
    );
    out.push(
      chip({
        x: chipLeft,
        y: fmt.chips.y,
        w: chipW,
        h: fmt.chips.h,
        tk,
        type,
        head: 'از شما به من',
        value: rstRecv,
        tag: 'RST'
      })
    );

    /* ledger */
    out.push(
      ledger({
        x: fmt.panel.x,
        w: railRight - fmt.panel.x,
        rule: fmt.foot.rule,
        labelY: fmt.foot.label,
        valueY: fmt.foot.value,
        tk,
        type,
        cells: [
          { label: 'ساعت UTC', value: time || '—', rtl: true },
          { label: 'تاریخ', value: date || '—', rtl: true },
          { label: 'باند', value: band || '—', rtl: false },
          { label: 'مود', value: mode || '—', rtl: false }
        ]
      })
    );
  } else {
    /* ------------------------------------------------ print a6, stacked */
    const right = fmt.panel.x + fmt.panel.w;
    const left = fmt.panel.x;

    out.push(ltrTxt(right, fmt.head.overline, 'QSL', { size: type.overline, fill: tk.accent, weight: 500, tracking: '0.5em' }));
    out.push(`<path d="M${r(left)} ${r(fmt.head.overline - 8)}H${r(right - 110)}" stroke="${tk.hairlineSoft}" stroke-width="1"/>`);
    out.push(faTxt(right, fmt.head.title, title, { size: type.title, fill: tk.ink, weight: 700, tracking: '-0.01em' }));
    out.push(`<path d="M${r(left)} ${r(fmt.head.rule)}H${r(right)}" stroke="${tk.hairline}" stroke-width="1"/>`);

    out.push(
      mapPanel({
        rect: fmt.panel,
        fit,
        tk,
        type,
        card,
        pa,
        pb,
        plate: {
          x: right - fmt.plate.inset - fmt.plate.width,
          y: fmt.panel.y + fmt.panel.h - fmt.plate.bottom - fmt.plate.h,
          w: fmt.plate.width,
          h: fmt.plate.h,
          cols: fmt.plate.cols,
          distance,
          gridA: a && a.grid,
          gridB: b && b.grid
        }
      })
    );

    const B = fmt.blocks;
    const bw = (right - left - 120) / 2;

    out.push(
      stationBlock({
        x: B.aX,
        y: B.top,
        w: bw,
        side: 'right',
        type,
        tk,
        st: a,
        role: 'ایستگاه من',
        toCall: 64,
        toMeta: 38,
        toGrid: 30
      })
    );
    out.push(
      stationBlock({
        x: B.bX,
        y: B.top,
        w: bw,
        side: 'left',
        type,
        tk,
        st: b,
        role: 'ایستگاه مقابل',
        toCall: 64,
        toMeta: 38,
        toGrid: 30
      })
    );
    out.push(
      `<path d="M${r(B.divider)} ${r(B.divTop)}V${r(B.divBottom)}" stroke="${tk.hairlineSoft}" stroke-width="1"/>`
    );

    // chips align under their own station column: same width, same edge
    out.push(
      chip({
        x: B.aX - bw,
        y: fmt.chips.y,
        w: bw,
        h: fmt.chips.h,
        tk,
        type,
        head: 'از من به شما',
        value: rstSent,
        tag: 'RST'
      })
    );
    out.push(
      chip({
        x: B.bX,
        y: fmt.chips.y,
        w: bw,
        h: fmt.chips.h,
        tk,
        type,
        head: 'از شما به من',
        value: rstRecv,
        tag: 'RST'
      })
    );

    out.push(
      ledger({
        x: left,
        w: right - left,
        rule: fmt.foot.rule,
        labelY: fmt.foot.label,
        valueY: fmt.foot.value,
        tk,
        type,
        cells: [
          { label: 'ساعت UTC', value: time || '—', rtl: true },
          { label: 'تاریخ', value: date || '—', rtl: true },
          { label: 'باند', value: band || '—', rtl: false },
          { label: 'مود', value: mode || '—', rtl: false }
        ]
      })
    );

    out.push(
      ltrTxt(fmt.attrib.x, fmt.attrib.y, opts.attribution || DEFAULT_ATTRIB, {
        side: 'left',
        size: type.attrib,
        fill: tk.inkFaint,
        tracking: '0.04em',
        opacity: 0.9
      })
    );
  }

  out.push('</svg>');
  return out.join('');
}

export { FORMATS };
