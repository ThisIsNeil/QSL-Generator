/**
 * app.js — سیم کشی.
 * وضعیت در یک آبجکت، همه چیز از آن مشتق می شود.
 * هیچ داده ای به سرور نمی رود.
 */

import { haversineKm, formatDistance, maidenhead, toPersianDigits } from './geo.js';
import { normalizeCallsign, nowUtcParts, formatUtcForCard } from './qso.js';
import { currentPosition, locationSupport, LocationError } from './location.js';
import { searchPlaces, cancelPending, GeocodeError } from './geocode.js';
import {
  createMap,
  setStations,
  fitToStations,
  applyLook,
  snapshotMap,
  warmSnapshot,
  setStationDragHandler,
  resizeMap,
  focusPoint,
  setStreetNames,
  setStationLabelsVisible,
  currentLookId,
  attributionHtml,
  LOOKS,
  defaultLookId,
  MAP_UNAVAILABLE,
} from './map.js';
import { buildCardSvg, mapFit, FORMATS } from './card/template.js';
import { THEMES, PRINT_BASE } from './card/themes.js';
import { loadFontFaceCss } from './fontface.js';
import { svgToPng, saveBlob } from './raster.js?v=5';
import { loadState, saveState, clearState } from './store.js';

const OTHER = { a: 'b', b: 'a' };
const DEFAULT_TITLE = 'ارتباط رادیوآماتوری';

const state = {
  active: 'a',
  lookId: defaultLookId(),
  lookPinned: false,
  theme: 'night-gold',
  themePinned: false,
  // آخرین باندی که فرم دیده؛ فقط هنگام ورود به PMR مود را FM می کنیم.
  lastPmrBand: null,
  template: 'digital-16x9',
  title: '',
  fontCss: '',
  map: null,
  showStreetNames: true,
  showStationLabels: true,
  distanceKm: null,
  a: emptyStation(),
  b: emptyStation(),
  qso: { ...nowUtcParts(), band: '', mode: '', network: 'شریان', channel: '1', rstSent: '59', rstReceived: '59' },
};

function emptyStation() {
  return { callsign: '', name: '', qth: '', lat: null, lon: null, grid: '' };
}

const $ = (id) => document.getElementById(id);

const el = {
  map: $('map'),
  mapwrap: document.querySelector('.mapwrap'),
  hint: $('map-hint'),
  statusA: $('status-a'),
  statusB: $('status-b'),
  statusDistance: $('status-distance'),
  preview: $('card-preview'),
  previewEmpty: $('preview-empty'),
  previewFrame: $('preview-frame'),
  toast: $('toast'),
  btnPng: $('btn-png'),
  btnPrint: $('btn-print'),
  btnShare: $('btn-share'),
};

// ---------------------------------------------------------------------------
// کمکی ها
// ---------------------------------------------------------------------------

let toastTimer = null;
function toast(message, tone = 'info', duration = 3200) {
  if (!el.toast) return;
  el.toast.textContent = message;
  el.toast.dataset.tone = tone;
  el.toast.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('is-on'), duration);
}

function setActiveTab(name) {
  document.querySelectorAll('.tab').forEach((tab) => {
    const on = tab.dataset.tab === name;
    tab.classList.toggle('is-active', on);
    tab.setAttribute('aria-selected', String(on));
    // roving tabindex: فقط تب_active در ترتیب Tab، بقیه با کلیدهای جهت دار.
    tab.tabIndex = on ? 0 : -1;
  });
  document.querySelectorAll('.view').forEach((view) => {
    const on = view.id === `panel-${name}`;
    view.classList.toggle('is-active', on);
    view.hidden = !on;
  });
  // پنل نقشه که پنهان بوده، ابعادش صفر شده؛ بعد از نمایش باید اندازه بگیرد.
  if (name === 'map') state.map?.resize?.();
}

function setPressed(group, key, value) {
  group.forEach((btn) => {
    const on = btn.dataset[key] === value;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-pressed', String(on));
  });
}

function coordsLabel(station) {
  if (station.lat == null || station.lon == null) return '—';
  const lat = `${Math.abs(station.lat).toFixed(3)}°${station.lat >= 0 ? 'N' : 'S'}`;
  const lon = `${Math.abs(station.lon).toFixed(3)}°${station.lon >= 0 ? 'E' : 'W'}`;
  return `${lat} ${lon}`;
}

function hasPoint(station) {
  return Number.isFinite(station.lat) && Number.isFinite(station.lon);
}

function bothStationsReady() {
  return hasPoint(state.a) && hasPoint(state.b);
}

// ---------------------------------------------------------------------------
// اشتقاق ها
// ---------------------------------------------------------------------------

function updateDerived() {
  for (const key of ['a', 'b']) {
    const station = state[key];
    station.grid = hasPoint(station) ? maidenhead(station.lat, station.lon) : '';
    const gridEl = $(`${key}-grid`);
    if (gridEl) gridEl.textContent = station.grid || '—';
    const coordsEl = $(`${key}-coords`);
    if (coordsEl) coordsEl.textContent = coordsLabel(station);
  }

  state.distanceKm =
    hasPoint(state.a) && hasPoint(state.b)
      ? haversineKm(state.a, state.b)
      : null;

  if (el.statusA) el.statusA.textContent = state.a.callsign || '----';
  if (el.statusB) el.statusB.textContent = state.b.callsign || '----';
  if (el.statusDistance) {
    el.statusDistance.textContent =
      state.distanceKm == null ? '--' : formatDistance(state.distanceKm);
  }

  // نوار ایستگاه فعال: مختصات و لوکاتور همان ایستگاهی که کلیک بعدی می نشیند.
  const active = state[state.active];
  const activeGrid = $('active-grid');
  const activeCoords = $('active-coords');
  if (activeGrid) {
    activeGrid.textContent = active.grid || '—';
    activeGrid.classList.toggle('is-empty', !active.grid);
  }
  if (activeCoords) {
    activeCoords.textContent = coordsLabel(active);
    activeCoords.classList.toggle('is-empty', !hasPoint(active));
  }

  document.querySelectorAll('[data-station]').forEach((btn) => {
    btn.classList.toggle('has-point', hasPoint(state[btn.dataset.station]));
  });

  // نقشه snapshot باید بعد از عوض شدن مختصات از نو ساخته شود؛ کش با کلید
  // مختصات کار می کند، پس اینجا کاری لازم نیست.
}

function readForm() {
  const read = (id) => ($(id) ? $(id).value : '');

  state.title = read('card-title').trim();
  state.a.name = read('a-name').trim();
  state.a.qth = read('a-qth').trim();
  state.b.name = read('b-name').trim();
  state.b.qth = read('b-qth').trim();

  const callA = normalizeCallsign(read('a-callsign'));
  const callB = normalizeCallsign(read('b-callsign'));
  const callsignsChanged = callA !== state.a.callsign || callB !== state.b.callsign;
  state.a.callsign = callA;
  state.b.callsign = callB;
  // برچسب مارکر زنده و عکس نقشهٔ کارت هم کال ساین را نشان می دهند؛ بدون این،
  // متن SVG بهروز میشد ولی نقشه کال ساین کهنه نگه میداشت.
  if (callsignsChanged) pushStations();

  state.qso.dateUTC = read('q-date') || '';
  state.qso.timeUTC = read('q-time') || '';
  state.qso.band = read('q-band');
  state.qso.mode = read('q-mode');
  state.qso.rstSent = read('q-rst-sent').trim();
  state.qso.rstReceived = read('q-rst-received').trim();
  state.qso.network = read('q-net').trim() || 'شریان';
  state.qso.channel = read('q-ch') || '1';

  syncPmrFields();
  updateDerived();
}

/** شبکه و کانال فقط وقتی باند «بی سیم 443MHz» انتخاب شده معنی دارند. */
function syncPmrFields() {
  const pmr = $('pmr-fields');
  if (!pmr) return;
  const on = state.qso.band === 'pmr';
  const previousBand = state.lastPmrBand;
  const modeSelect = $('q-mode');
  // گزینهٔ «-» همیشه قابل انتخاب است؛ فقط هنگام ورود به بی سیم پیش فرض FM است.
  const blankMode = modeSelect?.querySelector('option[value=""]');
  if (blankMode) blankMode.disabled = false;

  pmr.hidden = !on;
  state.lastPmrBand = state.qso.band;
  if (!on) return;

  // فقط لحظهٔ ورود به PMR پیش فرض FM می گذاریم؛ بعد از آن مود دست کاربر است.
  if (previousBand !== 'pmr') {
    if (modeSelect) {
      modeSelect.value = 'FM';
      state.qso.mode = 'FM';
    }
  }

  const net = $('q-net');
  const ch = $('q-ch');
  if (net && !net.value) net.value = state.qso.network || 'شریان';
  if (ch && !ch.value) ch.value = state.qso.channel || '1';
}

// ---------------------------------------------------------------------------
// ذخیره و بازیابی کارت
// ---------------------------------------------------------------------------

const SAVE_DEBOUNCE = 800;
let saveTimer = null;

/** فقط همان چیزی که برای بازسازی کارت لازم است؛ نقشه و فونت و تصویر نه. */
function cardPayload() {
  const station = (value) => ({
    callsign: value.callsign || '',
    name: value.name || '',
    qth: value.qth || '',
    lat: Number.isFinite(value.lat) ? value.lat : null,
    lon: Number.isFinite(value.lon) ? value.lon : null,
  });

  return {
    title: state.title,
    theme: state.theme,
    themePinned: state.themePinned,
    lookId: state.lookId,
    lookPinned: state.lookPinned,
    template: state.template,
    showStreetNames: state.showStreetNames,
    showStationLabels: state.showStationLabels,
    a: station(state.a),
    b: station(state.b),
    qso: {
      dateUTC: state.qso.dateUTC,
      timeUTC: state.qso.timeUTC,
      band: state.qso.band,
      mode: state.qso.mode,
      rstSent: state.qso.rstSent,
      rstReceived: state.qso.rstReceived,
      network: state.qso.network,
      channel: state.qso.channel,
    },
  };
}

function scheduleSave(delay = SAVE_DEBOUNCE) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveState(cardPayload()).catch(() => {});
  }, delay);
}

function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

function cleanNumber(value, min, max) {
  let num;
  if (typeof value === 'number') num = value;
  else if (typeof value === 'string' && value.trim()) num = Number(value);
  else return null;

  if (!Number.isFinite(num) || num < min || num > max) return null;
  return num;
}

function cleanStation(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const lat = cleanNumber(src.lat, -90, 90);
  const lon = cleanNumber(src.lon, -180, 180);
  const point = lat != null && lon != null;

  return {
    callsign: normalizeCallsign(cleanText(src.callsign, 16)),
    name: cleanText(src.name, 40),
    qth: cleanText(src.qth, 60),
    // یک نقطه فقط وقتی معتبر است که هر دو مختصات در بازه باشند.
    lat: point ? lat : null,
    lon: point ? lon : null,
    grid: '',
  };
}

/** مقدار ذخیره شده فقط وقتی قبول است که یکی از گزینه های همان select باشد. */
function cleanOption(id, value, fallback) {
  const node = $(id);
  const text = cleanText(value, 32);
  if (!node || !node.options || !text) return fallback;
  const valid = Array.from(node.options).some((option) => option.value === text);
  return valid ? text : fallback;
}

function cleanTheme(value, fallback) {
  const text = cleanText(value, 32);
  const valid = themeButtons().some((btn) => btn.dataset.theme === text);
  return valid ? text : fallback;
}

function cleanLook(value, fallback) {
  const text = cleanText(value, 32);
  return LOOKS.some((look) => look.id === text) ? text : fallback;
}

function cleanTemplate(value, fallback) {
  const text = cleanText(value, 32);
  // '__proto__' و 'constructor' هم truthyاند؛ فقط کلیدهای خود قالب معتبرند.
  return Object.hasOwn(FORMATS, text) ? text : fallback;
}

function sanitizeState(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const qso = src.qso && typeof src.qso === 'object' ? src.qso : {};

  const dateUTC = /^\d{4}-\d{2}-\d{2}$/.test(cleanText(qso.dateUTC, 10))
    ? cleanText(qso.dateUTC, 10)
    : state.qso.dateUTC;
  const timeUTC = /^\d{2}:\d{2}$/.test(cleanText(qso.timeUTC, 5))
    ? cleanText(qso.timeUTC, 5)
    : state.qso.timeUTC;

  return {
    title: cleanText(src.title, 40),
    theme: cleanTheme(src.theme, state.theme),
    themePinned:
      typeof src.themePinned === 'boolean' ? src.themePinned : state.themePinned,
    lookId: cleanLook(src.lookId, state.lookId),
    lookPinned:
      typeof src.lookPinned === 'boolean' ? src.lookPinned : state.lookPinned,
    template: cleanTemplate(src.template, state.template),
    showStreetNames:
      typeof src.showStreetNames === 'boolean' ? src.showStreetNames : state.showStreetNames,
    showStationLabels:
      typeof src.showStationLabels === 'boolean' ? src.showStationLabels : state.showStationLabels,
    a: cleanStation(src.a),
    b: cleanStation(src.b),
    qso: {
      dateUTC,
      timeUTC,
      band: cleanOption('q-band', qso.band, state.qso.band),
      mode: cleanOption('q-mode', qso.mode, state.qso.mode),
      rstSent: cleanText(qso.rstSent, 3) || state.qso.rstSent,
      rstReceived: cleanText(qso.rstReceived, 3) || state.qso.rstReceived,
      network: cleanText(qso.network, 24) || state.qso.network,
      channel: cleanOption('q-ch', qso.channel, state.qso.channel),
    },
  };
}

/** state را از داده پاک شده پر می کند؛ خروجی sanitizeState. */
function applyRestored(clean) {
  state.title = clean.title;
  state.a = clean.a;
  state.b = clean.b;
  state.qso = { ...state.qso, ...clean.qso };
  state.template = clean.template;
  state.showStreetNames = clean.showStreetNames;
  state.showStationLabels = clean.showStationLabels;
  // قبل از selectLook می آید تا تمی که کاربر صریحاً انتخاب کرده عوض نشود.
  state.themePinned = clean.themePinned;
  state.lookPinned = clean.lookPinned;

  // ایستگاهی که نقطه ندارد فعال می شود تا جریان عادی همان را بخواهد.
  const aReady = hasPoint(state.a);
  const bReady = hasPoint(state.b);
  state.active = aReady && !bReady ? 'b' : 'a';
}

async function restoreCard() {
  const result = await loadState();
  if (!result?.data) return false;

  const clean = sanitizeState(result.data);
  applyRestored(clean);

  // ظاهر نقشه اول، بعد تم کارت؛ selectLook ممکن است تم را از look بگیرد.
  try {
    await selectLook(clean.lookId, { silent: true });
  } catch (error) {
    console.error(error);
  }
  state.theme = clean.theme;
  setPressed(themeButtons(), 'theme', state.theme);
  setPressed(tplButtons(), 'template', state.template);
  if (el.previewFrame) el.previewFrame.dataset.template = state.template;

  fillInitialForm();
  const streetToggle = $('opt-street-names');
  if (streetToggle) streetToggle.checked = state.showStreetNames;
  const stationToggle = $('opt-station-labels');
  if (stationToggle) stationToggle.checked = state.showStationLabels;

  pushStations();
  updateDerived();
  setActivePicker(state.active);
  setStreetNames(state.map, state.showStreetNames);
  setStationLabelsVisible(state.map, state.showStationLabels);
  schedulePreview(120);

  const aReady = hasPoint(state.a);
  const bReady = hasPoint(state.b);
  if (aReady && bReady) {
    if (state.map) fitToStations(state.map, state.a, state.b).catch(() => {});
    setHint('هر دو ایستگاه بازیابی شد. مارکر را بکش تا نقطه را دقیق کنی.');
  } else if (aReady || bReady) {
    // یک نقطه نگه داشته می شود؛ نقطه دوم را جریان عادی می پرسد.
    const other = aReady ? 'b' : 'a';
    setHint(`یک ایستگاه بازیابی شد. حالا نقطه ایستگاه ${stationName(other)} را ثبت کن.`);
  }

  return true;
}

/** پرسش تایید؛ داخل تلگرام نسخه بومی، بیرون از آن confirm مرورگر. */
function askConfirm(text) {
  const wa = window.Telegram?.WebApp;
  if (typeof wa?.showConfirm === 'function') {
    return new Promise((resolve) => {
      let settled = false;
      const settle = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(Boolean(ok));
      };
      // برخی کلاینتها callback را صدا نمیزنند؛ بدون مهلت، دکمه پاک کردن میماند.
      const timer = setTimeout(() => settle(false), 6000);
      try {
        wa.showConfirm(text, settle);
      } catch {
        settle(window.confirm(text));
      }
    });
  }
  return Promise.resolve(window.confirm(text));
}

/** پاک کردن ذخیره و برگشت کل کارت به حالت اول؛ وگرنه اولین تغییر دوباره ذخیره می کند. */
async function resetCard() {
  // اول timer را متوقف کن: ذخیرهای که حین await clearing اجرا شود، داده قدیمی
  // را دوباره می نویسد و پاک کردن بی اثر می شود.
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  await clearState();

  state.title = '';
  state.a = emptyStation();
  state.b = emptyStation();
  state.active = 'a';
  state.qso = {
    ...nowUtcParts(),
    band: '',
    mode: '',
    network: 'شریان',
    channel: '1',
    rstSent: '59',
    rstReceived: '59',
  };
  state.template = 'digital-16x9';
  state.theme = 'night-gold';
  state.lookId = defaultLookId();
  state.lookPinned = false;
  state.themePinned = false;
  state.lastPmrBand = null;
  state.showStreetNames = true;
  state.showStationLabels = true;

  // رندر در پرواز نباید بعد از پاک شدن، کارت قدیمی را دوباره روی صفحه بگذارد.
  previewToken += 1;
  previewQueued = false;
  if (lastPreviewUrl) {
    URL.revokeObjectURL(lastPreviewUrl);
    lastPreviewUrl = null;
  }

  if (state.map) {
    try {
      await applyLook(state.map, state.lookId);
    } catch (error) {
      console.error(error);
    }
  }
  setStreetNames(state.map, true);
  setStationLabelsVisible(state.map, true);
  setPressed(lookButtons(), 'look', state.lookId);
  setPressed(themeButtons(), 'theme', state.theme);
  setPressed(tplButtons(), 'template', state.template);
  if (el.previewFrame) el.previewFrame.dataset.template = state.template;

  const streetToggle = $('opt-street-names');
  if (streetToggle) streetToggle.checked = true;
  const stationToggle = $('opt-station-labels');
  if (stationToggle) stationToggle.checked = true;

  fillInitialForm();
  pushStations();
  updateDerived();
  setActivePicker('a');
  setHint('ایستگاه «من» را ثبت کن: روی نقشه بزن، یا از جستجو و موقعیت من استفاده کن.');
  previewMapCache = { key: '', url: '' };
  schedulePreview(80);
}

// ---------------------------------------------------------------------------
// پیش نمایش
// ---------------------------------------------------------------------------

let previewToken = 0;
let previewTimer = null;
let lastPreviewUrl = null;
let previewBusy = false;
let previewQueued = false;

function schedulePreview(delay = 380) {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => {
    renderPreview().catch((error) => {
      console.error(error);
      toast('ساخت پیش نمایش ناموفق بود', 'error');
    });
  }, delay);
}

function cardModel(template) {
  // تاریخ روی کارت شمسی است؛ برچسب ISO میلادی روی کارت معنی ندارد.
  const when = formatUtcForCard(state.qso);
  const isPmr = state.qso.band === 'pmr';

  return {
    title: state.title || DEFAULT_TITLE,
    a: { ...state.a },
    b: { ...state.b },
    qso: {
      ...state.qso,
      dateUTC: when.date ? when.date.replace(/-/g, '/') : '',
      timeUTC: when.time || '',
      // بی سیم 443MHz باند نیست، مجموعه ای از کانال ها روی یک شبکه است. عدد و
      // واحد با LRI/PDI ایزوله می شوند تا در متن جابه جا نشوند و «بیسیم» سمت
      // چپ بماند.
      band: isPmr ? 'بیسیم \u2066443MHz\u2069' : state.qso.band,
      mode: isPmr
        ? `${state.qso.network || 'شریان'} · CH ${toPersianDigits(state.qso.channel || '1')}`
        : state.qso.mode,
    },
    theme: state.theme,
    template,
    distanceKm: state.distanceKm,
    showStationLabels: state.showStationLabels,
  };
}

let previewMapCache = { key: '', url: '' };

async function mapImageFor(template, fit, pixelRatio) {
  // استایلی که واقعا روی نقشه اعمال شده، نه استایلی که در حال تعویض است.
  const appliedLook = currentLookId(state.map) || state.lookId;
  const key = [
    template,
    appliedLook,
    pixelRatio,
    state.showStreetNames ? 'st' : 'nost',
    state.showStationLabels ? 'sl' : 'nosl',
    state.a.lat, state.a.lon, state.a.callsign,
    state.b.lat, state.b.lon, state.b.callsign,
  ].join('|');

  // فقط متن عوض شده؟ همان تصویر نقشه دوباره مصرف می شود.
  if (previewMapCache.key === key) return previewMapCache.url;
  // بدون نقشه (CDN/WebGL دردسترس نیست) کارت هم باید ساخته شود.
  if (!state.map) {
    previewMapCache = { key, url: '' };
    return '';
  }

  const url = await snapshotMap(state.map, {
    width: fit.width,
    height: fit.height,
    bounds: fit.bounds,
    pixelRatio,
  });

  previewMapCache = { key, url };
  return url;
}

async function drawCard(template, pixelRatio) {
  const card = cardModel(template);
  const fit = mapFit(card, template);
  const format = FORMATS[template];

  const mapImage = await mapImageFor(template, fit, pixelRatio);

  const svg = buildCardSvg(
    { ...card, mapImage },
    { fontFaceCss: state.fontCss, attribution: attributionHtml(state.map) },
  );

  // رنگ زمینه ی canvas فقط برای لبه های نیمه شفاف است؛ از خود تم می آید تا
  // تم های تازه هم حاشیه ی سفید یا سیاه نگیرند.
  const paper = template === 'print-a6';
  const background = paper ? PRINT_BASE.bg : (THEMES[state.theme]?.bg || THEMES['night-gold'].bg);

  const { blob } = await svgToPng(svg, {
    width: format.w,
    height: format.h,
    background,
  });

  return { blob, svg, format };
}

async function renderPreview() {
  // بدون نقشه هم کارت قابل ساخت است؛ پنل نقشه فقط تصویر ندارد.

  // با نبود یک ایستگاه (مثلا بعد از بازنشانی) کارت قبلی نباید روی صفحه بماند.
  if (!bothStationsReady()) {
    if (el.preview) el.preview.hidden = true;
    el.previewFrame?.classList.remove('has-card');
    if (el.previewEmpty) el.previewEmpty.hidden = false;
    return;
  }

  // درخواستی که وسط یک رندر می رسد باید بعد از آن تکرار شود. قبلا همین جا
  // بی صدا دور ریخته می شد و اگر کاربر چک باکس نام معابر را وسط رندر عوض
  // می کرد، کارت با حالت قبلی روی صفحه می ماند.
  if (previewBusy) {
    previewQueued = true;
    return;
  }

  previewBusy = true;

  try {
    do {
      previewQueued = false;
      const token = ++previewToken;

      if (!state.fontCss) state.fontCss = await loadFontFaceCss();

      // پیش‌نمایش از همان اول با کیفیت بالا (۲ برابر) ساخته می‌شود تا
      // عکس کارت مستقیم قابل استفاده باشد و نیازی به شیت ذخیره نباشد.
      const { blob } = await drawCard(state.template, 2);
      if (token !== previewToken) continue;

      const url = URL.createObjectURL(blob);
      if (lastPreviewUrl) URL.revokeObjectURL(lastPreviewUrl);
      lastPreviewUrl = url;

      el.preview.src = url;
      el.preview.hidden = false;
      el.previewFrame?.classList.add('has-card');
      if (el.previewEmpty) el.previewEmpty.hidden = true;
      if (el.previewFrame) el.previewFrame.dataset.template = state.template;
    } while (previewQueued);
  } finally {
    previewBusy = false;
  }
}

// ---------------------------------------------------------------------------
// نقشه
// ---------------------------------------------------------------------------

async function bootMap() {
  if (!el.map) return;

  try {
    state.map = await createMap({ container: el.map, lookId: state.lookId });

    state.map.on('click', (event) => {
      placePoint(state.active, event.lngLat.lat, event.lngLat.lng, { from: 'tap' });
    });

    setStationDragHandler(state.map, (key, lat, lon) => {
      state[key].lat = lat;
      state[key].lon = lon;
      state.active = key;
      pushStations();
      updateDerived();
      setActivePicker(key);
      schedulePreview(120);
      scheduleSave();
    });

    setStreetNames(state.map, state.showStreetNames);
    setStationLabelsVisible(state.map, state.showStationLabels);

    // گرم‌کردن نقشه snapshot یک نقشه دوم ۱۹۲۰×۱۰۸۰ می‌سازد و اگر همین اولِ
    // کار اجرا شود با نقشه اصلی روی دانلود کاشی و CPU می‌جنگد و هر دو کند
    // می‌شوند. می‌گذاریم برای وقت خالی مرورگر بعد از idle شدن نقشه اصلی؛
    // اولین پیش‌نمایش هم اگر زودتر رسید خودش اسلات را می‌سازد.
    const warmUp = () => {
      warmSnapshot(state.map, { width: 1920, height: 1080, pixelRatio: 2 }).catch(() => {});
    };
    if (typeof requestIdleCallback === 'function') {
      const scheduleWarm = () => requestIdleCallback(warmUp, { timeout: 5000 });
      if (state.map.loaded?.()) scheduleWarm();
      else state.map.once('idle', scheduleWarm);
    } else {
      setTimeout(warmUp, 3000);
    }
  } catch (error) {
    console.error(error);
    const unavailable = error?.code === MAP_UNAVAILABLE || error?.message === MAP_UNAVAILABLE;
    if (el.mapwrap) {
      el.mapwrap.innerHTML = `<p class="map__error">${
        unavailable
          ? 'نقشه در دسترس نیست. می توانید با «اینجام» یا جستجو نقطه بزنید و کارت بسازید.'
          : 'نقشه بارگذاری نشد. اتصال اینترنت را بررسی کنید؛ با جستجو یا موقعیت هم می شود کارت ساخت.'
      }</p>`;
    }
  }
}

function pushStations() {
  if (!state.map) return;
  setStations(state.map, stationPayload('a'), stationPayload('b'));
}

function setHint(text) {
  if (el.hint) el.hint.textContent = text;
}

function stationName(key) {
  return key === 'a' ? 'من' : 'مقابل';
}

/** هر سه مسیر نقطه گذاری (لمس نقشه، GPS، جستجو) از همین جا رد می شوند. */
function placePoint(key, lat, lon, { from = 'tap', focus = false } = {}) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

  const wasBoth = hasPoint(state.a) && hasPoint(state.b);

  state[key].lat = lat;
  state[key].lon = lon;
  pushStations();

  const other = OTHER[key];
  const otherHasPoint = hasPoint(state[other]);
  const both = hasPoint(state.a) && hasPoint(state.b);

  if (both) {
    // فقط بار اولی که هر دو نقطه کامل می شوند نقشه قاب می شود. بعد از آن
    // کاربر خودش نقشه را جابه جا یا زوم کرده؛ جابه جا کردن خودکار دوربین
    // فقط سبب می شود نقطه ای را که نشانه گرفته گم کند.
    if (!wasBoth) fitToStations(state.map, state.a, state.b).catch(() => {});
    setHint('هر دو ایستگاه ثبت شد. مارکر را بکش تا نقطه را دقیق کنی.');
  } else {
    // وقتی نقطه دوم هنوز نیست، دوربین روی نقطه همین ایستگاه برود تا کاربر ببیندش.
    if (focus) focusPoint(state.map, lat, lon, 10);
    setHint(`نقطه ایستگاه ${stationName(key)} ثبت شد. حالا ایستگاه ${stationName(other)} را ثبت کن.`);
  }

  state.active = other;
  setActivePicker(state.active);
  updateDerived();
  schedulePreview(from === 'tap' ? 120 : 60);
  scheduleSave();
}

function setPoint(key, lat, lon) {
  state[key].lat = lat;
  state[key].lon = lon;
  pushStations();
  updateDerived();
}


function stationPayload(key) {
  const station = state[key];
  return hasPoint(station)
    ? { lat: station.lat, lon: station.lon, callsign: station.callsign || '' }
    : null;
}

function setActivePicker(which) {
  document.querySelectorAll('[data-station]').forEach((btn) => {
    const on = btn.dataset.station === which;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-pressed', String(on));
  });
}

// ---------------------------------------------------------------------------
// موقعیت من
// ---------------------------------------------------------------------------

function wireLocation() {
  const btn = $('btn-my-location');
  if (!btn) return;

  const support = locationSupport();
  if (!support.telegram && !support.geolocation) {
    btn.disabled = true;
    btn.title = 'این دستگاه موقعیت مکانی نمی دهد';
    return;
  }

  btn.addEventListener('click', async () => {
    if (btn.classList.contains('is-busy')) return;
    btn.classList.add('is-busy');
    btn.setAttribute('aria-busy', 'true');

    try {
      const pos = await currentPosition({ timeoutMs: 12000 });
      placePoint(state.active, pos.lat, pos.lon, { from: 'gps', focus: true });
      if (pos.accuracy) {
        setHint(`موقعیت ثبت شد، دقت حدود ${Math.round(pos.accuracy)} متر. مارکر را بکش تا دقیق تر شود.`);
      }
    } catch (error) {
      const message = error instanceof LocationError ? error.message : 'خواندن موقعیت مکانی ممکن نشد.';
      toast(message, 'error');
      setHint('موقعیت خوانده نشد. از جستجوی مکان یا لمس نقشه استفاده کن.');
    } finally {
      btn.classList.remove('is-busy');
      btn.setAttribute('aria-busy', 'false');
    }
  });
}

// ---------------------------------------------------------------------------
// جستجوی مکان
// ---------------------------------------------------------------------------

function wireSearch() {
  const sheet = $('search-sheet');
  const input = $('place-search');
  const results = $('search-results');
  const openBtn = $('btn-open-search');
  const closeBtn = $('btn-close-search');
  const scrim = $('search-scrim');
  if (!sheet || !input || !results) return;

  let timer = null;
  let hideTimer = null;
  let controller = null;
  let query = '';

  function open() {
    // بستن قبلی با تأخیر ۲۶۰ms نباید شیت تازه بازشده را پنهان کند.
    clearTimeout(hideTimer);
    sheet.hidden = false;
    requestAnimationFrame(() => sheet.classList.add('is-open'));
    openBtn?.setAttribute('aria-expanded', 'true');
    setTimeout(() => input.focus(), 80);
  }

  function close() {
    sheet.classList.remove('is-open');
    openBtn?.setAttribute('aria-expanded', 'false');
    cancelPending();
    controller?.abort();
    controller = null;
    input.value = '';
    query = '';
    results.dataset.query = '';
    results.textContent = '';
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      // اگر در این فاصله دوباره باز شده، نباید پنهان شود.
      if (!sheet.classList.contains('is-open')) sheet.hidden = true;
    }, 260);
  }

  function message(text, cls) {
    results.textContent = '';
    const li = document.createElement('li');
    li.className = cls;
    li.textContent = text;
    results.appendChild(li);
  }

  function render(items) {
    results.textContent = '';
    if (!items.length) return message('مکانی با این نام پیدا نشد.', 'place__empty');

    items.forEach((item, index) => {
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'place';
      // قرارداد INTEGRATION.md: هر نتیجه با data-index به آرایه نتایج وصل است.
      button.dataset.index = String(index);

      const name = document.createElement('span');
      name.className = 'place__name';
      name.textContent = item.name;

      const detail = document.createElement('span');
      detail.className = 'place__detail';
      detail.textContent = item.detail || '';

      button.append(name, detail);
      button.addEventListener('click', () => {
        placePoint(state.active, item.lat, item.lon, { from: 'search', focus: true });
        close();
        toast(`«${item.name}» ثبت شد`);
      });

      li.appendChild(button);
      results.appendChild(li);
    });
    return undefined;
  }

  async function run(nextQuery) {
    // عبارت این درخواست را در متغیر محلی نگه می داریم؛ متغیر مشترک query ممکن
    // است توسط درخواست بعدی عوض شود و نتیجه کهنه را معتبر جلوه دهد.
    const text = nextQuery.trim();
    query = text;
    if (text.length < 2) {
      results.textContent = '';
      return;
    }

    message('در حال جستجو...', 'place__empty');
    controller?.abort();
    controller = new AbortController();

    try {
      const items = await searchPlaces(text, { signal: controller.signal });
      if (results.dataset.query !== text) return;
      render(items);
    } catch (error) {
      if (error instanceof GeocodeError && error.code === 'ABORTED') return;
      // Nominatim یک درخواست در ثانیه؛ اگر به سقف خوردیم یک بار بعد از مکث دوباره می زنیم.
      if (error instanceof GeocodeError && error.code === 'RATE_LIMITED') {
        setTimeout(() => {
          if (results.dataset.query === text) run(text);
        }, 1250);
        return;
      }
      const text = 'جستجوی مکان جواب نداد. روی نقشه بزن، یا «اینجام» را بزن.';
      message(text, 'place__error');
    }
  }

  input.addEventListener('input', () => {
    results.dataset.query = input.value.trim();
    clearTimeout(timer);
    timer = setTimeout(() => run(input.value), 1100);
  });

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      clearTimeout(timer);
      run(input.value);
    }
  });

  openBtn?.addEventListener('click', open);
  closeBtn?.addEventListener('click', close);
  scrim?.addEventListener('click', close);
}


// ---------------------------------------------------------------------------
// خروجی
// ---------------------------------------------------------------------------

let exporting = false;

async function exportCard(template, { share = false } = {}) {
  if (exporting) return;
  if (!bothStationsReady()) return toast('اول دو ایستگاه را روی نقشه ثبت کنید', 'error');

  exporting = true;
  const label = share ? 'ارسال' : 'ذخیره';
  // ساخت کارت/اسنپ‌شات نقشه چند ثانیه طول می کشد؛ پیام پیشرفت باید تا
  // پایان عملیات (یا جایگزین شدن با پیام نتیجه) روی صفحه بماند.
  toast('در حال ساخت کارت...', 'info', 30000);

  try {
    if (!state.fontCss) state.fontCss = await loadFontFaceCss();

    // برای ارسال به تلگرام ۱ برابر کافی است و آپلود سریع‌تر و مطمئن‌تر
    // می‌شود؛ تلگرام خودش عکس را فشرده می‌کند. ذخیره/چاپ ۲ برابر می‌ماند.
    let { blob } = await drawCard(template, share ? 1 : 2);
    if (!share && blob.size > 9 * 1024 * 1024) {
      blob = (await drawCard(template, 1)).blob;
    }
    const name = `QSL-${state.a.callsign || 'A'}-${state.b.callsign || 'B'}.png`;

    // اگر قرار بود از یک مسیر دیگر (مثل ارسال به بات) ذخیره شود، شیت نشان نمی دهیم.
    let sent = { ok: false, reason: '' };
    if (share) sent = await sendCardToBot(blob, name);
    if (sent.ok) {
      // پیام موفق طولانی می ماند؛ کاربر معمولا به چت نگاه می کند و toast کوتاه را از دست می دهد.
      toast('کارت در چت بات فرستاده شد؛ از همان جا فروارد کنید', 'info', 8000);
      // Mini App بسته شود تا کاربر مستقیم چتِ بات و کارتِ رسیده را ببیند.
      setTimeout(() => {
        try {
          window.Telegram?.WebApp?.close?.();
        } catch (error) {
          console.error('بستن Mini App ناموفق بود', error);
        }
      }, 3000);
      return;
    }

    await saveBlob(blob, name);

    if (share) {
      toast(sent.reason ? `ارسال خودکار نشد (${sent.reason})؛ تصویر ذخیره شد` : 'تصویر را نگه دار و برای مخاطب بفرست', sent.reason ? 'error' : 'info', 8000);
    } else {
      toast(`کارت ${label} شد`);
    }
  } catch (error) {
    console.error(error);
    toast('ساخت کارت ناموفق بود. یک بار دیگر امتحان کنید.', 'error');
  } finally {
    exporting = false;
  }
}

/**
 * کارت را به Worker می فرستد تا بات با sendPhoto آن را در چت کاربر بگذارد.
 * خطای شبکه/سرور تا ۳ بار با مکث کوتاه دوباره تلاش می شود تا کاربر
 * مجبور نباشد دکمه را چند بار بزند. خطای قطعی (احراز هویت، فرم، حجم)
 * فوری برمی گردد. خارج تلگرام reason مناسب برمی گردد تا مسیر ذخیره
 * فایل با پیام درست جایگزین شود.
 */
async function sendCardToBot(blob, name) {
  const wa = window.Telegram?.WebApp;
  if (!wa?.initData) return { ok: false, reason: 'خارج تلگرام' };

  const MAX_ATTEMPTS = 3;
  let lastReason = 'خطای شبکه';

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const fd = new FormData();
      fd.append('photo', blob, name);
      fd.append('initData', wa.initData);
      const res = await fetch('/qsl/api/send', {
        method: 'POST',
        body: fd,
        signal: controller.signal,
      });
      const data = await res.json().catch(() => null);
      if (data?.ok) return { ok: true, reason: '' };

      lastReason = data?.error || `HTTP ${res.status}`;
      console.error('sendCardToBot:', res.status, data);
      // خطاهای قطعی با تکرار درست نمی شوند.
      if (res.status === 400 || res.status === 401 || res.status === 413) break;
    } catch (error) {
      console.error(error);
      lastReason = 'خطای شبکه';
    } finally {
      clearTimeout(timer);
    }

    if (attempt < MAX_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, 700 * attempt));
    }
  }

  return { ok: false, reason: lastReason };
}

// ---------------------------------------------------------------------------
// راه اندازی رابط
// ---------------------------------------------------------------------------

const lookButtons = () => Array.from(document.querySelectorAll('[data-look]'));
const themeButtons = () => Array.from(document.querySelectorAll('[data-theme]'));
const tplButtons = () => Array.from(document.querySelectorAll('.controls [data-template]'));

// یک نقطه انتخاب برای استایل نقشه؛ theme و look با هم هماهنگ می مانند.
async function selectLook(lookId, { pin = false, silent = false } = {}) {
  if (!lookId) return;
  if (pin) state.lookPinned = true;

  if (lookId !== state.lookId) {
    state.lookId = lookId;
    try {
      await applyLook(state.map, lookId);
    } catch (error) {
      if (!silent) {
        console.error(error);
        toast('استایل نقشه عوض نشد', 'error');
      }
    }
    // استایل تازه visibility نام معابر را به حالت پایه برمی گرداند؛ حالت
    // چک باکس باید بعد از هر تعویض look دوباره حاکم شود.
    setStreetNames(state.map, state.showStreetNames);
  }
  setPressed(lookButtons(), 'look', lookId);

  const look = LOOKS.find((item) => item.id === lookId);
  if (look?.cardTheme && !state.themePinned) {
    state.theme = look.cardTheme;
    setPressed(themeButtons(), 'theme', state.theme);
  }
}

/**
 * ردیف های افقی (تم کارت و استایل نقشه) با کشیدن ماوس و چرخ ماوس هم اسکرول می شوند،
 * نه فقط با لمس؛ وگرنه روی دسکتاپ دکمه های بیرون از کادر دسترسی ندارند.
 */
function wireScrollRows() {
  document.querySelectorAll('.seg--scroll, .seg--looks').forEach((row) => {
    row.addEventListener(
      'wheel',
      (event) => {
        if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
        if (row.scrollWidth - row.clientWidth <= 0) return;
        const rtl = getComputedStyle(row).direction === 'rtl';
        const next = row.scrollLeft + (rtl ? -event.deltaY : event.deltaY);
        if (next === row.scrollLeft) return;
        event.preventDefault();
        row.scrollLeft = next;
      },
      { passive: false },
    );

    let startX = 0;
    let startLeft = 0;
    let dragging = false;
    let moved = false;

    row.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'touch' || event.button !== 0) return;
      startX = event.clientX;
      startLeft = row.scrollLeft;
      dragging = true;
      moved = false;
    });

    row.addEventListener('pointermove', (event) => {
      if (!dragging) return;
      const dx = event.clientX - startX;
      if (!moved) {
        if (Math.abs(dx) < 6) return;
        moved = true;
        row.classList.add('is-dragging');
        row.setPointerCapture?.(event.pointerId);
      }
      row.scrollLeft = startLeft - dx;
    });

    const endDrag = () => {
      dragging = false;
      row.classList.remove('is-dragging');
    };
    row.addEventListener('pointerup', endDrag);
    row.addEventListener('pointercancel', endDrag);

    // بعد از کشیدن، کلیک نباید دکمه ای را انتخاب کند.
    row.addEventListener(
      'click',
      (event) => {
        if (!moved) return;
        moved = false;
        event.preventDefault();
        event.stopPropagation();
      },
      true,
    );
  });
}

function wireUI() {
  const tabs = Array.from(document.querySelectorAll('.tab'));
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => setActiveTab(tab.dataset.tab));
    tab.addEventListener('keydown', (event) => {
      const rtl = document.documentElement.dir === 'rtl';
      const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
      const backward = rtl ? 'ArrowRight' : 'ArrowLeft';
      let next = null;
      const current = tabs.indexOf(tab);
      if (event.key === forward) next = (current + 1) % tabs.length;
      else if (event.key === backward) next = (current - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = tabs.length - 1;
      if (next == null) return;
      event.preventDefault();
      tabs[next].focus();
      setActiveTab(tabs[next].dataset.tab);
    });
  });

  document.querySelectorAll('[data-station]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.active = btn.dataset.station;
      setActivePicker(state.active);
      updateDerived();
      setHint(`روی نقشه بزن، «اینجام» را بزن یا مکان را جستجو کن تا نقطه ایستگاه ${stationName(state.active)} ثبت شود.`);
    });
  });

  wireLocation();
  wireSearch();
  wireScrollRows();

  const streetToggle = $('opt-street-names');
  if (streetToggle) {
    streetToggle.checked = state.showStreetNames;
    streetToggle.addEventListener('change', () => {
      state.showStreetNames = streetToggle.checked;
      setStreetNames(state.map, state.showStreetNames);
      schedulePreview(80);
      scheduleSave();
    });
  }

  const stationToggle = $('opt-station-labels');
  if (stationToggle) {
    stationToggle.checked = state.showStationLabels;
    stationToggle.addEventListener('change', () => {
      state.showStationLabels = stationToggle.checked;
      setStationLabelsVisible(state.map, state.showStationLabels);
      schedulePreview(80);
      scheduleSave();
    });
  }

  window.addEventListener('resize', () => resizeMap(state.map));
  window.addEventListener('orientationchange', () => setTimeout(() => resizeMap(state.map), 250));

  const form = $('card-form');
  if (form) {
    form.addEventListener('input', () => {
      readForm();
      schedulePreview();
      scheduleSave();
    });
  }

  const resetBtn = $('btn-reset');
  if (resetBtn) {
    resetBtn.addEventListener('click', async () => {
      const ok = await askConfirm('همه اطلاعات کارت پاک شود و از نو شروع کنیم؟');
      if (!ok) return;
      await resetCard();
      toast('اطلاعات پاک شد');
    });
  }

  lookButtons().forEach((btn) => {
    btn.addEventListener('click', () => {
      // تم از استایل نقشه مشتق می شود؛ ذخیره باید بعد از اتمام selectLook باشد
      // وگرنه look تازه با theme کهنه ذخیره می شود.
      selectLook(btn.dataset.look, { pin: true }).then(() => {
        schedulePreview(80);
        scheduleSave();
      });
    });
  });

  themeButtons().forEach((btn) => {
    btn.addEventListener('click', () => {
      state.theme = btn.dataset.theme;
      state.themePinned = true;
      setPressed(themeButtons(), 'theme', state.theme);
      schedulePreview(80);
      scheduleSave();
    });
  });

  tplButtons().forEach((btn) => {
    btn.addEventListener('click', async () => {
      state.template = btn.dataset.template;
      setPressed(tplButtons(), 'template', state.template);
      if (el.previewFrame) el.previewFrame.dataset.template = state.template;
      // نقشه کارت از همان استایلی می آید که کاربر در تب نقشه انتخاب کرده؛
      // قالب چاپی دیگر استایل را عوض نمی کند.
      schedulePreview(80);
      scheduleSave();
    });
  });

  // دکمه «ذخیره تصویر» و «ارسال» از قالب انتخابشده تبعیت می کنند؛ چاپ همیشه A6 است.
  el.btnPng?.addEventListener('click', () => exportCard(state.template));
  el.btnPrint?.addEventListener('click', () => exportCard('print-a6'));
  el.btnShare?.addEventListener('click', () => exportCard(state.template, { share: true }));
}

function fillInitialForm() {
  const set = (id, value) => {
    const node = $(id);
    if (node && value != null) node.value = value;
  };
  set('card-title', state.title);
  set('a-callsign', state.a.callsign);
  set('a-name', state.a.name);
  set('a-qth', state.a.qth);
  set('b-callsign', state.b.callsign);
  set('b-name', state.b.name);
  set('b-qth', state.b.qth);
  set('q-date', state.qso.dateUTC);
  set('q-time', state.qso.timeUTC);
  set('q-band', state.qso.band);
  set('q-mode', state.qso.mode);
  set('q-rst-sent', state.qso.rstSent);
  set('q-rst-received', state.qso.rstReceived);
  set('q-net', state.qso.network);
  set('q-ch', state.qso.channel);
  // مقدار بازیابی شده دست نخورده بماند؛ FM فقط هنگام ورود تازه به PMR پیش فرض است.
  state.lastPmrBand = state.qso.band;
  syncPmrFields();
}

function initTelegram() {
  const wa = window.Telegram?.WebApp;
  if (!wa) return;
  // هر فراخوانی جداگانه: اگر expand در کلاینت قدیمی پرتاب کند، رنگهاยัง تنظیم شوند.
  for (const call of [
    () => wa.ready?.(),
    () => wa.expand?.(),
    () => wa.setHeaderColor?.('#0a0f16'),
    () => wa.setBackgroundColor?.('#0a0f16'),
  ]) {
    try {
      call();
    } catch {
      /* بیرون از تلگرام یا کلاینت ناقص، بی اهمیت */
    }
  }
}

async function main() {
  initTelegram();
  wireUI();
  fillInitialForm();
  updateDerived();
  setActivePicker(state.active);

  const looks = lookButtons();
  if (looks.length) setPressed(looks, 'look', state.lookId);

  // فونت کارت و نقشه موازی لود می‌شوند؛ فونت فقط برای متن کارت لازم است
  // و نباید ساخت نقشه (دانلود کتابخانه + استایل + کاشی) را عقب بیندازد.
  const fontPromise = loadFontFaceCss()
    .then((css) => {
      state.fontCss = css;
    })
    .catch((error) => {
      console.error(error);
    });

  await bootMap();
  await fontPromise;

  // بازیابی بعد از آماده شدن نقشه، تا مارکرها و snapshot از همان اول درست باشند.
  try {
    await restoreCard();
  } catch (error) {
    console.error(error);
  }
}

main();

// دستگیره تست، فقط با ?debug=1. در استفاده عادی وجود ندارد.
if (new URLSearchParams(location.search).has('debug')) {
  window.__qsl = { state, setPoint, pushStations, updateDerived, schedulePreview, renderPreview };
}
