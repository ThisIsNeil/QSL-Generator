/**
 * app.js — سیم کشی.
 * وضعیت در یک آبجکت، همه چیز از آن مشتق می شود.
 * هیچ داده ای به سرور نمی رود.
 */

import { haversineKm, formatDistance, maidenhead } from './geo.js';
import { normalizeCallsign, nowUtcParts, formatUtcForCard } from './qso.js';
import {
  createMap,
  setStations,
  fitToStations,
  applyLook,
  snapshotMap,
  warmSnapshot,
  attributionHtml,
  LOOKS,
  defaultLookId,
  MAP_UNAVAILABLE,
} from './map.js';
import { buildCardSvg, mapFit, FORMATS } from './card/template.js';
import { loadFontFaceCss } from './fontface.js';
import { svgToPng, saveBlob } from './raster.js';

const OTHER = { a: 'b', b: 'a' };
const DEFAULT_TITLE = 'ارتباط رادیوآماتوری';

const state = {
  active: 'a',
  lookId: defaultLookId(),
  lookPinned: false,
  theme: 'night-gold',
  themePinned: false,
  template: 'digital-16x9',
  title: '',
  fontCss: '',
  map: null,
  distanceKm: null,
  a: emptyStation(),
  b: emptyStation(),
  qso: { ...nowUtcParts(), band: '20m', mode: 'SSB', rstSent: '59', rstReceived: '59' },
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
function toast(message, tone = 'info') {
  if (!el.toast) return;
  el.toast.textContent = message;
  el.toast.dataset.tone = tone;
  el.toast.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('is-on'), 3200);
}

function setActiveTab(name) {
  document.querySelectorAll('.tab').forEach((tab) => {
    const on = tab.dataset.tab === name;
    tab.classList.toggle('is-active', on);
    tab.setAttribute('aria-selected', String(on));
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
  state.a.callsign = callA;
  state.b.callsign = callB;

  state.qso.dateUTC = read('q-date') || '';
  state.qso.timeUTC = read('q-time') || '';
  state.qso.band = read('q-band');
  state.qso.mode = read('q-mode');
  state.qso.rstSent = read('q-rst-sent').trim();
  state.qso.rstReceived = read('q-rst-received').trim();

  updateDerived();
}

// ---------------------------------------------------------------------------
// پیش نمایش
// ---------------------------------------------------------------------------

let previewToken = 0;
let previewTimer = null;
let lastPreviewUrl = null;
let previewBusy = false;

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
  return {
    title: state.title || DEFAULT_TITLE,
    a: { ...state.a },
    b: { ...state.b },
    qso: {
      ...state.qso,
      dateUTC: when.date ? when.date.replace(/-/g, '/') : '',
      timeUTC: when.time || '',
    },
    theme: state.theme,
    template,
    distanceKm: state.distanceKm,
  };
}

let previewMapCache = { key: '', url: '' };

async function mapImageFor(template, fit, pixelRatio) {
  const key = [
    template,
    state.lookId,
    pixelRatio,
    state.a.lat, state.a.lon,
    state.b.lat, state.b.lon,
  ].join('|');

  // فقط متن عوض شده؟ همان تصویر نقشه دوباره مصرف می شود.
  if (previewMapCache.key === key) return previewMapCache.url;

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

  const { blob } = await svgToPng(svg, {
    width: format.w,
    height: format.h,
    background: state.theme === 'paper' ? '#f7f1e3' : '#0b111a',
  });

  return { blob, svg, format };
}

async function renderPreview() {
  if (!state.map || !bothStationsReady() || previewBusy) return;

  previewBusy = true;
  const token = ++previewToken;

  try {
    if (!state.fontCss) state.fontCss = await loadFontFaceCss();

    // پیش نمایش با کیفیت ۱ کافی است؛ خروجی نهایی ۲ است.
    const { blob } = await drawCard(state.template, 1);
    if (token !== previewToken) return;

    const url = URL.createObjectURL(blob);
    if (lastPreviewUrl) URL.revokeObjectURL(lastPreviewUrl);
    lastPreviewUrl = url;

    el.preview.src = url;
    el.preview.hidden = false;
    el.previewFrame?.classList.add('has-card');
    if (el.previewEmpty) el.previewEmpty.hidden = true;
    if (el.previewFrame) el.previewFrame.dataset.template = state.template;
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
      const which = state.active;
      state[which].lat = event.lngLat.lat;
      state[which].lon = event.lngLat.lng;

      pushStations();

      if (hasPoint(state[OTHER[which]])) {
        state.active = OTHER[which];
        fitToStations(state.map, state.a, state.b).catch(() => {});
      } else {
        state.active = OTHER[which];
        setActivePicker(state.active);
        if (el.hint) {
          el.hint.textContent = `نقطه ایستگاه ${state.active === 'a' ? 'من' : 'مقابل'} ثبت شد. حالا نقطه دیگر را بزنید.`;
        }
      }

      setActivePicker(state.active);
      updateDerived();
      schedulePreview(120);
    });

    // نقشه snapshot را در پس زمینه گرم می کنیم تا اولین پیش نمایش سریع باشد.
    warmSnapshot(state.map, { width: 960, height: 768, pixelRatio: 1 }).catch(() => {});
  } catch (error) {
    console.error(error);
    const unavailable = error?.code === MAP_UNAVAILABLE || error?.message === MAP_UNAVAILABLE;
    if (el.mapwrap) {
      el.mapwrap.innerHTML = `<p class="map__error">${
        unavailable
          ? 'این دستگاه نقشه برداری را پشتیبانی نمی کند. برنامه را در مرورگر به روز تلگرام باز کنید.'
          : 'نقشه بارگذاری نشد. اتصال اینترنت را بررسی کنید.'
      }</p>`;
    }
  }
}

function pushStations() {
  if (!state.map) return;
  setStations(state.map, stationPayload('a'), stationPayload('b'));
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
// خروجی
// ---------------------------------------------------------------------------

let exporting = false;

async function exportCard(template, { share = false } = {}) {
  if (exporting) return;
  if (!state.map) return toast('نقشه آماده نیست', 'error');
  if (!bothStationsReady()) return toast('اول دو ایستگاه را روی نقشه ثبت کنید', 'error');

  exporting = true;
  const label = share ? 'ارسال' : 'ذخیره';
  toast('در حال ساخت کارت...');

  try {
    if (!state.fontCss) state.fontCss = await loadFontFaceCss();

    const { blob } = await drawCard(template, 2);
    const name = `QSL-${state.a.callsign || 'A'}-${state.b.callsign || 'B'}.png`;

    await saveBlob(blob, name);

    if (share) {
      toast('تصویر را نگه دار و برای مخاطب بفرست');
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

// ---------------------------------------------------------------------------
// راه اندازی رابط
// ---------------------------------------------------------------------------

function wireUI() {
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => setActiveTab(tab.dataset.tab));
  });

  document.querySelectorAll('[data-station]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.active = btn.dataset.station;
      setActivePicker(state.active);
      if (el.hint) {
        el.hint.textContent = `روی نقشه بزنید تا نقطه ایستگاه ${
          state.active === 'a' ? 'من' : 'مقابل'
        } ثبت شود.`;
      }
    });
  });

  const form = $('card-form');
  if (form) {
    form.addEventListener('input', () => {
      readForm();
      schedulePreview();
    });
  }

  const lookButtons = Array.from(document.querySelectorAll('[data-look]'));
  const themeButtons = () => Array.from(document.querySelectorAll('[data-theme]'));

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
    }
    setPressed(lookButtons, 'look', lookId);

    const look = LOOKS.find((item) => item.id === lookId);
    if (look?.cardTheme && !state.themePinned) {
      state.theme = look.cardTheme;
      setPressed(themeButtons(), 'theme', state.theme);
    }
  }

  lookButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      selectLook(btn.dataset.look, { pin: true }).then(() => schedulePreview(80));
    });
  });

  themeButtons().forEach((btn) => {
    btn.addEventListener('click', () => {
      state.theme = btn.dataset.theme;
      state.themePinned = true;
      setPressed(themeButtons(), 'theme', state.theme);
      schedulePreview(80);
    });
  });

  const tplButtons = () =>
    Array.from(document.querySelectorAll('.controls [data-template]'));
  tplButtons().forEach((btn) => {
    btn.addEventListener('click', async () => {
      state.template = btn.dataset.template;
      setPressed(tplButtons(), 'template', state.template);
      if (el.previewFrame) el.previewFrame.dataset.template = state.template;

      // کارت چاپی همیشه کاغذی است؛ نقشه تیره وسط کاغذ کرم غلط می شود.
      if (state.template === 'print-a6') {
        const look = LOOKS.find((item) => item.id === state.lookId);
        if (look && look.cardTheme !== 'paper') {
          await selectLook('paper', { silent: true });
          state.lookPinned = false;
        }
      }

      schedulePreview(80);
    });
  });

  el.btnPng?.addEventListener('click', () => exportCard('digital-16x9'));
  el.btnPrint?.addEventListener('click', () => exportCard('print-a6'));
  el.btnShare?.addEventListener('click', () => exportCard('digital-16x9', { share: true }));
}

function fillInitialForm() {
  const set = (id, value) => {
    const node = $(id);
    if (node && value != null) node.value = value;
  };
  set('q-date', state.qso.dateUTC);
  set('q-time', state.qso.timeUTC);
  set('q-band', state.qso.band);
  set('q-mode', state.qso.mode);
  set('q-rst-sent', state.qso.rstSent);
  set('q-rst-received', state.qso.rstReceived);
}

function initTelegram() {
  const wa = window.Telegram?.WebApp;
  if (!wa) return;
  try {
    wa.ready?.();
    wa.expand?.();
    wa.setHeaderColor?.('#0a0f16');
    wa.setBackgroundColor?.('#0a0f16');
  } catch {
    /* بیرون از تلگرام، بی اهمیت */
  }
}

async function main() {
  initTelegram();
  wireUI();
  fillInitialForm();
  updateDerived();
  setActivePicker(state.active);

  const lookButtons = Array.from(document.querySelectorAll('[data-look]'));
  if (lookButtons.length) setPressed(lookButtons, 'look', state.lookId);

  try {
    state.fontCss = await loadFontFaceCss();
  } catch (error) {
    console.error(error);
  }

  await bootMap();
}

main();

// دستگیره تست، فقط با ?debug=1. در استفاده عادی وجود ندارد.
if (new URLSearchParams(location.search).has('debug')) {
  window.__qsl = { state, setPoint, pushStations, updateDerived, schedulePreview, renderPreview };
}
