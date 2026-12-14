/**
 * map.js — نقشه MapLibre برای کارت QSL.
 *
 * MapLibre GL JS نسخه پین شده 6.21.0، self-host در src/vendor/:
 *   maplibre-gl.mjs + maplibre-gl-worker.mjs + maplibre-gl.css
 * (دانلود از npm: dist پکیج maplibre-gl). CDN (مثلا jsDelivr) روی برخی
 * شبکه ها از جمله ایران در دسترس نیست، پس کتابخانه باید از خود سایت سرو
 * شود؛ worker خودش را از کنار mjs با import.meta.url پیدا می کند.
 * این بیلد default export ندارد، پس namespace import می شود.
 * بدون package.json، بدون build step.
 *
 * استایل ها از src/map-styles.js می آیند (OpenFreeMap، keyless). این فایل
 * فقط مسئول چرخه حیات نقشه است: ساخت، عوض کردن look، ایستگاه ها، خروجی PNG.
 *
 * نکته مهم MapLibre: `setStyle` لایه های غیر استایل (مارکرهای HTML و لایه
 * های خودمان) را پاک می کند. پس بعد از هر تغییر استایل، ایستگاه ها دوباره
 * اضافه می شوند — هم در applyLook و هم در setStations.
 */

import {
  LOOKS,
  DEFAULT_LOOK_ID,
  FALLBACK_STYLE_URL,
  STYLE_LIBERTY,
  DEM_PROBE_TILE,
  lookById,
  lookAccent,
  addReliefDem,
  defaultLookId
} from './map-styles.js';
import { addPatternImages } from './map-patterns.js';

export { LOOKS, defaultLookId };

/** نسخه پین شده MapLibre؛ src/vendor همین نسخه را دارد. */
export const MAPLIBRE_VERSION = '6.21.0';

/** مسیرهای کتابخانه self-host؛ نسبت به این فایل حل می شوند تا زیر هر مسیری کار کنند. */
const VENDOR_BASE = new URL('./vendor/', import.meta.url);
const LIB_CSS_URL = new URL('maplibre-gl.css', VENDOR_BASE).href;

/** کد خطای type شده برای حالتی که WebGL بالا نمی آید یا نقشه ساخته نمی شود. */
export const MAP_UNAVAILABLE = 'MAP_UNAVAILABLE';

/** خط اعتبارنامه پیش فرض وقتی استایل خودش attribution ندارد (OpenFreeMap اینطور است). */
const DEFAULT_ATTRIBUTION = '© OpenStreetMap contributors · OpenFreeMap © OpenMapTiles';

const DEFAULT_CENTER = [51.4, 35.7]; // ایران
const DEFAULT_ZOOM = 5;

const LINE_SOURCE = 'qsl-stations-line';
const POINT_SOURCE = 'qsl-stations-points';
const LINE_HALO_LAYER = 'qsl-line-halo';
const LINE_LAYER = 'qsl-line';
const DOT_LAYER = 'qsl-station-dot';
const LABEL_LAYER = 'qsl-station-label';

const SNAPSHOT_MAX_SIDE = 2048;
const SNAPSHOT_MAX_PIXEL_RATIO = 2;
const SNAPSHOT_MAX_CANVAS_SIDE = 4096;

const LABEL_FONT = ['Noto Sans Regular'];

/** قطر نقطه مارکر زنده؛ نیم آن افست مارکر را روی جغرافیا نگه می دارد. */
const MARKER_DOT_SIZE = 11;

/** نوع خطای قابل تشخیص برای لایه UI. */
export class MapUnavailableError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = 'MapUnavailableError';
    this.code = MAP_UNAVAILABLE;
    if (cause) this.cause = cause;
  }
}

/**
 * کتابخانه MapLibre تنها وقتی بارگذاری می شود که واقعاً نقشه لازم باشد.
 * ایمپورت استاتیک قبلی باعث می شد اگر CDN بسته باشد، کل app.js (و بقیه کارت)
 * حتی قبل از اجرا نشود. با ایمپورت پویا، ثابت ها و LOOKS بدون کتابخانه هم
 * در دسترس اند و خطا قابل تشخیص است.
 */
const MAPLIBRE_ESM_URL = new URL('maplibre-gl.mjs', VENDOR_BASE).href;
let maplibregl = null;
let libPromise = null;

async function ensureLib() {
  if (maplibregl) return maplibregl;
  if (!libPromise) {
    libPromise = import(MAPLIBRE_ESM_URL)
      .then((module) => {
        // بیلد ESM پکیج default export ندارد؛ namespace همان چیزی است که
        // قبلاً با import * می گرفتیم.
        maplibregl =
          module && !module.Map && module.default && module.default.Map
            ? module.default
            : module;
        return maplibregl;
      })
      .catch((cause) => {
        // شکست شبکه موقتی است؛ تلاش بعدی createMap دوباره ایمپورت کند.
        libPromise = null;
        throw new MapUnavailableError(
          'کتابخانه نقشه بارگذاری نشد. اتصال شبکه را بررسی کنید و دوباره تلاش کنید.',
          cause
        );
      });
  }
  return libPromise;
}

/** وضعیت داخلی هر نقشه؛ بیرون از ماپ نگه داشته می شود تا API تمیز بماند. */
const state = new WeakMap();

// ---------------------------------------------------------------------------
// بررسی WebGL
// ---------------------------------------------------------------------------

function probeWebGL() {
  // MapLibre 6 فقط webgl2 می خواهد؛ همان را می سنجیم.
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    const usable = Boolean(gl);
    if (gl && typeof gl.getExtension === 'function') {
      // هر probe یک کانتکست WebGL می گیرد؛ بدون آزادسازی، تلاش های مکرر
      // createMap در مرورگرهای محدودکننده تعداد کانتکست را تمام می کند.
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose && typeof lose.loseContext === 'function') lose.loseContext();
    }
    return usable;
  } catch {
    return false;
  }
}

function assertWebGLUsable() {
  // maplibregl.supported() تا نسخه 4 وجود داشت و در 5 حذف شد؛ اگر بود از آن
  // استفاده می کنیم، وگرنه خودمان کانتکست webgl2 را امتحان می کنیم.
  let usable;
  if (maplibregl && typeof maplibregl.supported === 'function') {
    try {
      usable = maplibregl.supported();
    } catch {
      usable = true;
    }
  } else {
    usable = probeWebGL();
  }

  if (!usable) {
    throw new MapUnavailableError(
      'مرورگر یا webview این دستگاه از WebGL پشتیبانی نمی کند. نقشه در دسترس نیست ولی بقیه کارت کار می کند.'
    );
  }
}

// ---------------------------------------------------------------------------
// استایل: واکشی، fallback، رنگ آمیزی
// ---------------------------------------------------------------------------

const styleCache = new Map();

/**
 * استایل خام را واکشی و کش می کند. یک کپی تازه برمی گرداند تا recolor روی
 * کش دست نزند.
 */
async function fetchStyleJson(url) {
  if (!styleCache.has(url)) {
    const request = (async () => {
      const response = await fetch(url, { mode: 'cors' });
      if (!response.ok) {
        throw new Error(`${url} -> HTTP ${response.status}`);
      }
      return response.json();
    })();
    styleCache.set(url, request);
  }

  try {
    const json = await styleCache.get(url);
    return JSON.parse(JSON.stringify(json));
  } catch (error) {
    styleCache.delete(url);
    throw error;
  }
}

/** آیا DEM terrarium جواب می دهد؟ موفقیت کش می شود، شکست موقتی نه. */
let demProbe = null;

function demAvailable() {
  if (!demProbe) {
    // اگر S3 کند یا بی جواب باشد، ظاهر relief نباید معطل بماند.
    const controller =
      typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 2500) : null;

    const probe = fetch(DEM_PROBE_TILE, {
      mode: 'cors',
      signal: controller ? controller.signal : undefined
    })
      .then(async (response) => {
        const type = response.headers.get('content-type') || '';
        const ok = response.ok && type.includes('image/png');
        if (response.body && response.body.cancel) {
          try {
            await response.body.cancel();
          } catch {
            /* بدنه را نمی خواهیم */
          }
        }
        return ok;
      })
      .catch(() => false)
      .finally(() => {
        if (timer !== null) clearTimeout(timer);
      })
      .then((ok) => {
        // قطع شدن / تایم اوت / خطای موقتی نباید برای همیشه relief را بدون DEM
        // نگه دارد؛ فقط نتیجه موفقیت کش می شود و تلاش بعدی دوباره probe می کند.
        if (!ok && demProbe === probe) demProbe = null;
        return ok;
      });

    demProbe = probe;
  }
  return demProbe;
}

/**
 * تصویرهای الگوی look را روی نقشه می گذارد. setStyle همه تصویرها را پاک
 * می کند؛ پس بعد از هر بار که استایل تازه load شد این تابع صدا زده می شود.
 */
function syncLookImages(map, lookId) {
  try {
    addPatternImages(map, lookById(lookId));
  } catch (error) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('[map] pattern image skipped:', error && error.message);
    }
  }
}

/**
 * استایل آماده یک look. اگر استایل پایه جواب نداد، خودکار با استایل دوم
 * دوباره تلاش می شود. برای look هایی که پایه شان positron است، استایل دوم
 * liberty است تا fallback واقعا یک مسیر دیگر باشد، نه همان فایل.
 */
async function loadLookStyle(look) {
  const fallbackUrl =
    look.baseStyleUrl === FALLBACK_STYLE_URL ? STYLE_LIBERTY : FALLBACK_STYLE_URL;

  const candidates = [look.baseStyleUrl, fallbackUrl].filter(
    (url, index, all) => url && all.indexOf(url) === index
  );

  // بررسی DEM موازی با واکشی استایل انجام می شود تا relief کند نشود.
  const wantsDem = Boolean(look.dem || look.id === 'relief');
  const demPromise = wantsDem ? demAvailable() : null;
  const failures = [];

  for (const url of candidates) {
    try {
      const style = await fetchStyleJson(url);
      const recolored = look.recolor(style);

      if (wantsDem && (await demPromise)) {
        addReliefDem(recolored);
      }

      return {
        style: recolored,
        url,
        fellBack: url !== look.baseStyleUrl
      };
    } catch (error) {
      failures.push(error);
    }
  }

  throw new MapUnavailableError(
    'استایل نقشه دانلود نشد. اتصال شبکه را بررسی کنید و دوباره تلاش کنید.',
    failures[0]
  );
}

// ---------------------------------------------------------------------------
// CSS کمک های بصری
// ---------------------------------------------------------------------------

const MARKER_CSS = `
.qsl-map-marker {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  pointer-events: none;
  direction: ltr;
}
.qsl-map-marker__dot {
  flex: 0 0 auto;
  width: ${MARKER_DOT_SIZE}px;
  height: ${MARKER_DOT_SIZE}px;
  border-radius: 50%;
  background: var(--qsl-accent, #e2ba6a);
  box-shadow: 0 0 0 2px var(--qsl-halo, #0b0f14), 0 0 10px var(--qsl-accent, #e2ba6a);
}
.qsl-map-marker__call {
  font: 600 10.5px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
  letter-spacing: 0.08em;
  color: var(--qsl-accent, #e2ba6a);
  background: var(--qsl-halo, #0b0f14);
  padding: 2px 4px;
  border-radius: 3px;
  white-space: nowrap;
}
`;

function ensureVisualCss() {
  if (typeof document === 'undefined' || !document.head) return;

  // بدون CSS رسمی، مارکرهای HTML جای درست نمی نشینند. لینک head در
  // index.html هم هست و زودتر لود می‌شود؛ با پسوند چک می‌کنیم تا تکراری
  // اضافه نشود (href در HTML نسبی است ولی LIB_CSS_URL مطلق).
  if (!document.querySelector('link[href$="vendor/maplibre-gl.css"]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = LIB_CSS_URL;
    link.crossOrigin = 'anonymous';
    link.dataset.qslMaplibre = 'true';
    document.head.appendChild(link);
  }

  if (!document.getElementById('qsl-map-style')) {
    const style = document.createElement('style');
    style.id = 'qsl-map-style';
    // ساختار DOM خود MapLibre به این دو قاعده وابسته است. اگر CSS کتابخانه
    // دیر برسد یا لود نشود، کانتینر بوم ارتفاع صفر می گیرد و نقشه ناپدید می شود.
    style.textContent = `
      /* CSS خود MapLibre با .maplibregl-map { position: relative } می آید و
         بعد از استایل اپ لود می شود؛ با id جبران می کنیم تا کادر پر شود. */
      #map { position: absolute; inset: 0; }
      #map .maplibregl-canvas-container, .qsl-map .maplibregl-canvas-container {
        position: absolute; inset: 0; height: 100%; width: 100%;
      }
      #map .maplibregl-canvas { width: 100%; height: 100%; }
      ${MARKER_CSS}`;
    document.head.appendChild(style);
  }
}

// ---------------------------------------------------------------------------
// geodesic
// ---------------------------------------------------------------------------

const toRad = (deg) => (deg * Math.PI) / 180;
const toDeg = (rad) => (rad * 180) / Math.PI;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function assertStation(name, station) {
  if (!station || typeof station !== 'object') {
    throw new TypeError(`${name} must be an object like { lat, lon, callsign }`);
  }
  for (const key of ['lat', 'lon']) {
    const value = station[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new RangeError(`${name}.${key} must be a finite number`);
    }
  }
  if (station.lat < -90 || station.lat > 90) {
    throw new RangeError(`${name}.lat must be within -90..90`);
  }
  if (station.lon < -180 || station.lon > 180) {
    throw new RangeError(`${name}.lon must be within -180..180`);
  }
}

/**
 * مسیر دایره بزرگ بین دو ایستگاه، با `segments` نقطه میانی.
 * از slerp روی بردارهای سه بعدی استفاده می کند، پس مسیر روی کره واقعا
 * خمیده است، نه خط راست بین دو lng/lat. طول جغرافیایی هر نقطه نسبت به
 * نقطه قبلی باز می شود تا مسیر از خط تاریخ به درستی رد شود.
 */
function greatCirclePath(a, b, segments = 64) {
  const lat1 = toRad(a.lat);
  const lon1 = toRad(a.lon);
  const lat2 = toRad(b.lat);
  const lon2 = toRad(b.lon);

  const v1 = [
    Math.cos(lat1) * Math.cos(lon1),
    Math.cos(lat1) * Math.sin(lon1),
    Math.sin(lat1)
  ];
  const v2 = [
    Math.cos(lat2) * Math.cos(lon2),
    Math.cos(lat2) * Math.sin(lon2),
    Math.sin(lat2)
  ];

  const dot = clamp(v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2], -1, 1);
  const omega = Math.acos(dot);
  const sinOmega = Math.sin(omega);

  const path = [];
  let previousLon = a.lon;

  for (let i = 0; i <= segments; i += 1) {
    const t = i / segments;

    let lat;
    let lon;

    if (omega < 1e-9) {
      // دو نقطه روی هم: خط معنی ندارد، همان نقطه تکرار می شود.
      lat = a.lat + (b.lat - a.lat) * t;
      lon = a.lon + (b.lon - a.lon) * t;
    } else {
      const s1 = Math.sin((1 - t) * omega) / sinOmega;
      const s2 = Math.sin(t * omega) / sinOmega;
      const x = s1 * v1[0] + s2 * v2[0];
      const y = s1 * v1[1] + s2 * v2[1];
      const z = s1 * v1[2] + s2 * v2[2];
      lat = toDeg(Math.asin(clamp(z, -1, 1)));
      lon = toDeg(Math.atan2(y, x));
    }

    if (i === 0) {
      lon = a.lon;
    } else if (i === segments) {
      lon = b.lon;
    }

    // باز کردن طول جغرافیایی تا جهش ۳۶۰ درجه ای روی نقشه ایجاد نشود.
    let unwrapped = lon;
    while (unwrapped - previousLon > 180) unwrapped -= 360;
    while (unwrapped - previousLon < -180) unwrapped += 360;

    path.push([unwrapped, lat]);
    previousLon = unwrapped;
  }

  return path;
}

function lineFeature(path) {
  return {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: path },
    properties: {}
  };
}

function pointFeatures(path, stations, showLabels = true) {
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: path[0] },
        properties: { callsign: markerLabelText('a', stations.a.callsign, showLabels), role: 'a' }
      },
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: path[path.length - 1] },
        properties: { callsign: markerLabelText('b', stations.b.callsign, showLabels), role: 'b' }
      }
    ]
  };
}

// ---------------------------------------------------------------------------
// event helpers
// ---------------------------------------------------------------------------

/**
 * منتظر یک رویداد با تایم اوت. اگر fallbackEvent داده شود، آن هم تایم اوت را
 * کوتاه می کند. resolve همیشه انجام می شود؛ رشته دلیل را برمی گرداند.
 */
function waitForEvent(target, event, timeoutMs, fallbackEvent) {
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;

    function finish(reason) {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      target.off(event, onEvent);
      if (fallbackEvent) target.off(fallbackEvent, onFallback);
      resolve(reason);
    }

    function onEvent() {
      finish(event);
    }

    function onFallback() {
      finish(fallbackEvent);
    }

    timer = setTimeout(() => finish('timeout'), timeoutMs);
    target.once(event, onEvent);
    if (fallbackEvent) target.once(fallbackEvent, onFallback);
  });
}

/**
 * منتظر آماده شدن استایل. فقط به رویداد style.load تکیه نمی کنیم: در
 * webview های کند (یا وقتی رندرر مشغول است) رویداد می تواند دیر برسد، پس
 * isStyleLoaded را هم می پرسیم. resolve همیشه انجام می شود؛ رشته دلیل
 * برمی گردد.
 */
function waitForStyle(map, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    let interval = null;
    let timeout = null;

    const finish = (reason) => {
      if (settled) return;
      settled = true;
      if (interval !== null) clearInterval(interval);
      if (timeout !== null) clearTimeout(timeout);
      map.off('style.load', onLoad);
      resolve(reason);
    };

    const onLoad = () => finish('event');

    const check = () => {
      try {
        if (typeof map.isStyleLoaded === 'function' && map.isStyleLoaded()) finish('ready');
      } catch {
        /* استایل در حال تعویض است */
      }
    };

    map.on('style.load', onLoad);
    interval = setInterval(check, 120);
    timeout = setTimeout(() => finish('timeout'), timeoutMs);

    if (typeof map.isStyleLoaded === 'function' && map.isStyleLoaded()) {
      finish('ready');
    }
  });
}

// ---------------------------------------------------------------------------
// لایه های ایستگاه
// ---------------------------------------------------------------------------

function syncStationLayers(map, st, options = {}) {
  try {
    applyStationLayers(map, st, options);
  } catch (error) {
    // لحظه ای که استایل در حال عوض شدن است addLayer خطا می دهد؛ یک بار
    // بعد از idle دوباره تلاش می کنیم تا لایه ها گم نشوند.
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('[map] station layers deferred:', error && error.message);
    }
    if (!st.deferred) {
      st.deferred = true;
      map.once('idle', () => {
        st.deferred = false;
        try {
          applyStationLayers(map, st, options);
        } catch {
          /* اگر باز هم نشد، applyLook بعدی دوباره اضافه می کند */
        }
      });
    }
  }
}

function applyStationLayers(map, st, { labels = false } = {}) {
  const { accent, halo } = lookAccent(st.lookId);
  const path = st.path;

  if (Array.isArray(path) && path.length >= 2) {
    const data = lineFeature(path);

    if (map.getSource(LINE_SOURCE)) {
      map.getSource(LINE_SOURCE).setData(data);
    } else {
      map.addSource(LINE_SOURCE, { type: 'geojson', data });
    }

    // هاله زیر خط: خط طلایی/سپیا را از نقشه جدا می کند.
    if (!map.getLayer(LINE_HALO_LAYER)) {
      map.addLayer({
        id: LINE_HALO_LAYER,
        type: 'line',
        source: LINE_SOURCE,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': halo,
          'line-width': 7,
          'line-opacity': 0.45,
          'line-blur': 0.5
        }
      });
    }

    if (!map.getLayer(LINE_LAYER)) {
      map.addLayer({
        id: LINE_LAYER,
        type: 'line',
        source: LINE_SOURCE,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': accent,
          'line-width': 2.4,
          'line-opacity': 0.95
        }
      });
    }
  }

  if (!labels || !Array.isArray(path) || path.length < 2 || !st.a || !st.b) return;

  const pointData = pointFeatures(path, st, st.showStationLabels !== false);

  if (map.getSource(POINT_SOURCE)) {
    map.getSource(POINT_SOURCE).setData(pointData);
  } else {
    map.addSource(POINT_SOURCE, { type: 'geojson', data: pointData });
  }

  if (!map.getLayer(DOT_LAYER)) {
    map.addLayer({
      id: DOT_LAYER,
      type: 'circle',
      source: POINT_SOURCE,
      paint: {
        'circle-radius': 6,
        'circle-color': accent,
        'circle-stroke-color': halo,
        'circle-stroke-width': 2
      }
    });
  }

  if (!map.getLayer(LABEL_LAYER)) {
    map.addLayer({
      id: LABEL_LAYER,
      type: 'symbol',
      source: POINT_SOURCE,
      layout: {
        'text-field': ['get', 'callsign'],
        'text-font': LABEL_FONT,
        'text-size': 13,
        'text-anchor': 'bottom',
        'text-offset': [0, -1.1],
        'text-allow-overlap': true,
        'text-ignore-placement': true
      },
      paint: {
        'text-color': accent,
        'text-halo-color': halo,
        'text-halo-width': 1.6
      }
    });
  }
}

function applyThemeVars(map, lookId) {
  const container = map.getContainer();
  if (!container || !container.style) return;
  const { accent, halo } = lookAccent(lookId);
  container.style.setProperty('--qsl-accent', accent);
  container.style.setProperty('--qsl-halo', halo);
}

/** متن برچسب مارکر: فقط با «مشخص‌کردن ایستگاه‌ها»؛ پیش‌فرض S/R و کال‌ساین جای حرف را می‌گیرد. */
function markerLabelText(key, callsign, showLabels) {
  if (!showLabels) return '';
  const call = (callsign || '').trim();
  return call || (key === 'a' ? 'S' : 'R');
}

function markerElement(callsign, key = 'a', showLabels = true) {
  const element = document.createElement('div');
  element.className = 'qsl-map-marker';
  const label = markerLabelText(key, callsign, showLabels);
  // کال ساین فارسی هم پذیرفته است؛ جهت برچسب را از خود متن می گیریم.
  element.style.direction = /[\u0621-\u064A\u067E\u0686\u0698\u06AF]/.test(label)
    ? 'rtl'
    : 'ltr';

  const dot = document.createElement('span');
  dot.className = 'qsl-map-marker__dot';

  const call = document.createElement('span');
  call.className = 'qsl-map-marker__call';
  call.textContent = label;

  // مثل کارت (src/card/template.js): برچسب بالای نقطه و نقطه دقیقاً روی
  // مختصات. ترتیب DOM در ستون flex تعیین می کند کدام بالاست.
  element.append(call, dot);
  element.setAttribute('role', 'img');
  element.setAttribute('aria-label', label || 'station');
  return element;
}

function syncMarkers(map, st) {
  for (const key of ['a', 'b']) {
    const station = st[key];
    const existing = st.markers[key];

    // ایستگاه پاک شد (مثلا بازنشانی کارت)؛ مارکر قدیمی نباید روی نقشه بماند.
    if (!station) {
      if (existing) {
        existing.remove();
        st.markers[key] = null;
      }
      continue;
    }

    if (existing) {
      existing.setLngLat([station.lon, station.lat]);
      const call = existing.getElement().querySelector('.qsl-map-marker__call');
      if (call) call.textContent = markerLabelText(key, station.callsign, st.showStationLabels !== false);
      continue;
    }

    const marker = new maplibregl.Marker({
      element: markerElement(station.callsign, key, st.showStationLabels !== false),
      // anchor=bottom یعنی لبه پایین المان (پایین نقطه آخر) روی نقطه است؛
      // نیم قطر نقطه را پایین می آوریم تا مرکز نقطه دقیقاً روی مختصات بنشیند
      // و برچسب بالای آن بماند.
      anchor: 'bottom',
      offset: [0, MARKER_DOT_SIZE / 2],
      draggable: true
    })
      .setLngLat([station.lon, station.lat])
      .addTo(map);

    // جابه جایی مارکر با انگشت، راه دوم اصلاح نقطه است.
    marker.on('dragend', () => {
      const ll = marker.getLngLat();
      const handler = st.dragHandler || st.pendingDragHandler;
      if (typeof handler === 'function') {
        handler(key, ll.lat, ll.lng);
      }
    });

    st.markers[key] = marker;
  }
}

// ---------------------------------------------------------------------------
// constructed API
// ---------------------------------------------------------------------------

/**
 * نقشه را می سازد. اگر WebGL نباشد یا استایل دانلود نشود،
 * MapUnavailableError با code === 'MAP_UNAVAILABLE' پرتاب می شود.
 */
export async function createMap({ container, lookId, center, zoom } = {}) {
  if (!container) throw new TypeError('createMap: container is required');

  const look = lookById(lookId);

  // کتابخانه و استایل مستقل از هم دانلود می‌شوند؛ سریال گرفتنشان روی شبکه
  // کند (موبایل/ایران) چند ثانیه به ظاهر شدن نقشه اضافه می‌کرد.
  const [, styleResult] = await Promise.all([ensureLib(), loadLookStyle(look)]);
  assertWebGLUsable();
  ensureVisualCss();

  const { style, url, fellBack } = styleResult;

  let map;
  try {
    map = new maplibregl.Map({
      container,
      style,
      center: Array.isArray(center) ? center : DEFAULT_CENTER,
      zoom: typeof zoom === 'number' && Number.isFinite(zoom) ? zoom : DEFAULT_ZOOM,
      minZoom: 1,
      maxZoom: 18,
      // کاشی‌ها بی‌درنگ دیده شوند؛ fade پیش‌فرض ۳۰۰ms نقشه را کندتر نشان می‌دهد.
      fadeDuration: 0,
      attributionControl: { compact: true }
    });
  } catch (error) {
    throw new MapUnavailableError(
      'نقشه ساخته نشد: WebGL در این مرورگر بالا نیامد. بقیه کارت بدون نقشه کار می کند.',
      error
    );
  }

  const st = {
    lookId: look.id,
    styleJson: style,
    styleUrl: url,
    fellBack,
    a: null,
    b: null,
    path: null,
    showStationLabels: true,
    markers: { a: null, b: null },
    queue: Promise.resolve()
  };
  state.set(map, st);

  applyThemeVars(map, look.id);

  const how = await waitForStyle(map, 20000);
  if (how === 'timeout') {
    destroyMap(map);
    throw new MapUnavailableError(
      'استایل نقشه در زمان مقرر آماده نشد. اتصال شبکه را بررسی کنید و دوباره تلاش کنید.'
    );
  }

  syncLookImages(map, look.id);
  return map;
}

/**
 * look را عوض می کند و لایه های ایستگاه را دوباره اضافه می کند.
 * فراخوانی های همزمان پشت سر هم صف می شوند.
 */
export async function applyLook(map, lookId) {
  const st = state.get(map);
  if (!st) throw new TypeError('applyLook: map was not created by createMap()');

  const look = lookById(lookId);

  const run = async () => {
    const { style, url, fellBack } = await loadLookStyle(look);

    st.lookId = look.id;
    st.styleJson = style;
    st.styleUrl = url;
    st.fellBack = fellBack;

    // مهم: اول setStyle، بعد انتظار. اگر قبل از setStyle صبر کنیم،
    // isStyleLoaded هنوز برای استایل قبلی true است و زودتر برمی گردیم.
    map.setStyle(style, { diff: false });
    await waitForStyle(map, 15000);

    syncLookImages(map, look.id);
    applyThemeVars(map, look.id);
    // setStyle همه چیز به جز مارکرهای HTML را پاک کرده است.
    syncStationLayers(map, st, { labels: false });
    syncMarkers(map, st);
  };

  st.queue = st.queue.then(run, run);
  return st.queue;
}

/** دو ایستگاه را با کال ساین و مسیر دایره بزرگ می نشاند. */
export function setStations(map, a, b) {
  const st = state.get(map);
  if (!st) throw new TypeError('setStations: map was not created by createMap()');

  // یک ایستگاه ممکن است هنوز ثبت نشده باشد؛ همان حالت عادی اولین کلیک است.
  if (a != null) assertStation('a', a);
  if (b != null) assertStation('b', b);

  st.a = a ? { lat: a.lat, lon: a.lon, callsign: a.callsign || '' } : null;
  st.b = b ? { lat: b.lat, lon: b.lon, callsign: b.callsign || '' } : null;
  st.path = st.a && st.b ? greatCirclePath(st.a, st.b, 64) : null;

  syncMarkers(map, st);
  syncStationLayers(map, st, { labels: false });
}

/**
 * نقشه را طوری جا می دهد که هر دو ایستگاه با حاشیه سخاوتمندانه دیده شوند.
 */
export async function fitToStations(map, a, b) {
  const st = state.get(map);
  if (!st) throw new TypeError('fitToStations: map was not created by createMap()');

  const pointA = a || st.a;
  const pointB = b || st.b;

  if (!pointA || !pointB) {
    throw new TypeError('fitToStations: two stations are required');
  }

  assertStation('a', pointA);
  assertStation('b', pointB);

  fitPath(map, greatCirclePath(pointA, pointB, 64));
}

function longitudeSpan(points) {
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const [lon] of points) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
  }
  return maxLon - minLon;
}

function fitPath(map, path) {
  // عبور از خط تاریخ: جابه جایی طول های مثبت (lon-360) گاهی کادر را کوچک
  // می کند، ولی در مسیر قطبی می تواند همان کادر را به نیمکره اشتباه ببرد.
  // هر دو حالت را می سنجیم و فقط وقتی جابه جایی واقعاً مفید است آن را می گیریم.
  let points = path;
  const originalSpan = longitudeSpan(path);
  if (originalSpan > 180) {
    const shifted = path.map(([lon, lat]) => [lon > 0 ? lon - 360 : lon, lat]);
    if (longitudeSpan(shifted) < originalSpan) points = shifted;
  }

  const bounds = new maplibregl.LngLatBounds();
  for (const [lon, lat] of points) bounds.extend([lon, lat]);

  const element = map.getContainer();
  const width = (element && element.clientWidth) || 640;
  const height = (element && element.clientHeight) || 400;
  const pad = Math.max(22, Math.round(Math.min(width, height) * 0.07));

  map.fitBounds(bounds, {
    padding: {
      top: pad,
      bottom: pad,
      left: Math.round(pad * 1.25),
      right: Math.round(pad * 1.25)
    },
    animate: false,
    bearing: 0,
    pitch: 0,
    maxZoom: 9
  });
}

// ---------------------------------------------------------------------------
// snapshot
// ---------------------------------------------------------------------------

// در MapLibre یک tile بردار 512 پیکسل است؛ اندازه دنیا در zoom z برابر
// 512 * 2^z پیکسل است. کارت (src/card/template.js، mapFit) همان bounds را
// خودش حساب می کند، پس snapshot باید دقیقا با همان محدوده رندر شود تا
// مارکرهای SVG روی جغرافیای درست بنشینند.
const WORLD_TILE = 512;

const mercX = (lon) => (lon + 180) / 360;

function mercY(lat) {
  const s = Math.sin((lat * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
}

/** معکوس mercY: مقدار 0..1 به عرض جغرافیایی برمی گردد. */
function latFromMercY(y) {
  return (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
}

/**
 * دوربین ثبتی که کادر bounds را دقیقا روی width×height می نشاند.
 * zoom از عرض حساب می شود (طبق قرارداد کارت)؛ اگر نسبت تصویر با bounds
 * نخواند، خطای عمودی گزارش می شود، نه پدینگ یواشکی.
 */
function cameraForBounds(bounds, size) {
  for (const key of ['west', 'south', 'east', 'north']) {
    const value = bounds && bounds[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new TypeError(`snapshotMap: bounds.${key} must be a finite number`);
    }
  }

  let west = bounds.west;
  let east = bounds.east;
  // عبور از خط تاریخ: کادر از غرب به شرق باید مثبت باشد.
  if (east < west) east += 360;

  const dx = mercX(east) - mercX(west);
  const dy = mercY(bounds.south) - mercY(bounds.north);

  if (!(dx > 0) || !(dy > 0)) {
    throw new RangeError('snapshotMap: bounds must have a positive area');
  }

  const zoom = Math.log2(size.width / (WORLD_TILE * dx));
  const projectedHeight = dy * 2 ** zoom * WORLD_TILE;
  const mismatch = Math.abs(projectedHeight - size.height);

  if (mismatch > 1.5 && typeof console !== 'undefined' && console.warn) {
    console.warn(
      `[map] snapshot bounds aspect mismatch: ${mismatch.toFixed(1)}px ` +
        `(projected ${projectedHeight.toFixed(1)} vs ${size.height})`
    );
  }

  if (zoom < 0 || zoom > 24) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn(`[map] snapshot zoom ${zoom.toFixed(2)} clamped to 0..24`);
    }
  }

  const midLon = (west + east) / 2;
  const centerLon = ((((midLon + 180) % 360) + 360) % 360) - 180;
  const centerLat = latFromMercY((mercY(bounds.north) + mercY(bounds.south)) / 2);

  return {
    center: [centerLon, centerLat],
    zoom: clamp(zoom, 0, 24),
    mismatch
  };
}

function normaliseSize(width, height) {
  const check = (name, value) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new RangeError(`snapshotMap: ${name} must be a finite number`);
    }
    if (value < 16 || value > 16384) {
      throw new RangeError(`snapshotMap: ${name} is out of range (16..16384), got ${value}`);
    }
  };

  check('width', width);
  check('height', height);

  let w = Math.round(width);
  let h = Math.round(height);
  const longest = Math.max(w, h);

  if (longest > SNAPSHOT_MAX_SIDE) {
    const scale = SNAPSHOT_MAX_SIDE / longest;
    w = Math.max(16, Math.round(w * scale));
    h = Math.max(16, Math.round(h * scale));
  }

  return { width: w, height: h };
}

function normalisePixelRatio(pixelRatio, longestSide) {
  const value = typeof pixelRatio === 'number' && Number.isFinite(pixelRatio) ? pixelRatio : 1;
  // MapLibre 6 خودش pixelRatio را برای جا شدن در maxCanvasSize پایین می آورد؛
  // ما همان سقف را از قبل حساب می کنیم تا خروجی غافلگیرکننده نباشد.
  const fit = Math.max(1, Math.floor(SNAPSHOT_MAX_CANVAS_SIDE / longestSide));
  return clamp(Math.min(value, fit), 1, SNAPSHOT_MAX_PIXEL_RATIO);
}

const snapshotSlots = new Map();

// اسلات ها فقط با pixelRatio کلید می خورند: دو عکس همزمان (مثلاً پیش نمایش
// و ذخیره) همان نقشه را جابه جا می کنند و camera/setStyle/toDataURL شان
// درهم می رود. تمام عملیات عکس پشت یک زنجیره promise می رود.
let snapshotQueue = Promise.resolve();

/**
 * کف زوم نام معابر روی نقشه snapshot.
 *
 * استایل liberty و positron نام معابر را از زوم ۱۵ و ۱۵.۵ نشان می دهند، اما
 * کارت یک جفت شهری را حدود زوم ۱۳.۵ تا ۱۴.۵ رندر می کند (و برای جفت
 * بین شهری نزدیک زوم ۱۲). نتیجه این بود که با چک باکس روشن هم روی کارت
 * هیچ نام معبری نمی آمد. استایل dark کف زوم ندارد و نام آزادراه ها را تا
 * زوم کشور هم می نوشت. پس روی snapshot همه لایه های نام معابر یک کف واحد
 * می گیرند: کارت شهری نام معبر دارد، کارت کشوری شلوغ نمی شود. نقشه زنده
 * دست نمی خورد.
 */
const SNAPSHOT_STREET_MIN_ZOOM = 11.5;

/**
 * حالت نام معابر را روی نقشه snapshot اعمال می کند.
 *
 * نقشه snapshot یک بار ساخته و برای همه کارت ها دوباره استفاده می شود، پس
 * visibility ای که setStreetNames در st.styleJson می نویسد هرگز به آن نمی
 * رسید؛ عکس کارت با روشن یا خاموش بودن چک باکس یکی بود. visibility و کف
 * زوم هر بار از استایل ذخیره شده خوانده و روی همان نقشه گذاشته می شود.
 */
function syncStreetNameLayers(map, st) {
  const layers = st && st.styleJson && st.styleJson.layers;
  if (!Array.isArray(layers)) return;

  for (const layer of layers) {
    if (layer['source-layer'] !== 'transportation_name') continue;
    const current = map.getLayer(layer.id);
    if (!current) continue;

    const visible = !layer.layout || layer.layout.visibility !== 'none';
    const maxzoom = typeof layer.maxzoom === 'number' ? layer.maxzoom : 24;

    try {
      map.setLayoutProperty(layer.id, 'visibility', visible ? 'visible' : 'none');
      // مقایسه با minzoom فعلی از setLayerZoomRange تکراری در هر عکس
      // جلوگیری می کند.
      if (current.minzoom !== SNAPSHOT_STREET_MIN_ZOOM) {
        map.setLayerZoomRange(layer.id, SNAPSHOT_STREET_MIN_ZOOM, maxzoom);
      }
    } catch {
      /* لایه در حال بازسازی است */
    }
  }
}

function destroySlot(ratio) {
  const slot = snapshotSlots.get(ratio);
  if (!slot) return;
  snapshotSlots.delete(ratio);
  state.delete(slot.temp);
  try {
    slot.temp.remove();
  } catch {
    /* نقشه موقت، خطای پاک شدن مهم نیست */
  }
  slot.host.remove();
}

/** نقشه snapshot را می بندد؛ در خروج از صفحه صدا زده می شود. */
export function disposeSnapshots() {
  for (const ratio of Array.from(snapshotSlots.keys())) destroySlot(ratio);
}

function createSnapshotSlot(ratio, size, st) {
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  // نقشه snapshot باید در viewport باشد: مرورگر رندر عنصر دور از کادر را
  // throttle می کند و انتظار idle از 200ms به 2s می رسد. پس روی صفحه است،
  // پشت همه چیز و عملا نامرئی.
  host.style.cssText = [
    'position:fixed',
    'left:0',
    'top:0',
    'pointer-events:none',
    'z-index:-1',
    'opacity:0.004',
    `width:${size.width}px`,
    `height:${size.height}px`
  ].join(';');
  document.body.appendChild(host);

  const temp = new maplibregl.Map({
    container: host,
    style: JSON.parse(JSON.stringify(st.styleJson)),
    center: DEFAULT_CENTER,
    zoom: DEFAULT_ZOOM,
    // دوربین snapshot نباید با محدوده zoom نقشه تعاملی کلمپ شود.
    minZoom: 0,
    maxZoom: 24,
    pixelRatio: ratio,
    // در MapLibre 6 این گزینه از سطح Map برداشته شده و به ویژگی های
    // کانتکست WebGL منتقل شده؛ بدون آن toDataURL در WKWebView خالی است.
    canvasContextAttributes: { preserveDrawingBuffer: true },
    interactive: false,
    fadeDuration: 0,
    attributionControl: false,
    maxCanvasSize: [SNAPSHOT_MAX_CANVAS_SIDE, SNAPSHOT_MAX_CANVAS_SIDE]
  });

  const tempState = {
    lookId: st.lookId,
    styleJson: st.styleJson,
    styleUrl: st.styleUrl,
    a: null,
    b: null,
    path: null,
    showStationLabels: true,
    markers: { a: null, b: null },
    queue: Promise.resolve()
  };
  state.set(temp, tempState);

  const slot = { host, temp, tempState, width: size.width, height: size.height, ratio, busy: false };
  // گرم کردن و عکس گرفتن هر دو باید منتظر همان بارگذاری استایل بمانند؛
  // گرم کننده ممکن است اسلات را قبل از آماده شدن در کش گذاشته باشد.
  slot.ready = waitForStyle(temp, 20000);
  snapshotSlots.set(ratio, slot);
  return slot;
}

/**
 * نقشه snapshot را از قبل می سازد تا اولین پیش نمایش تاخیر ساخت را
 * تجربه نکند. بدون گرفتن عکس، فقط گرم کردن.
 */
export async function warmSnapshot(map, { width = 960, height = 768, pixelRatio = 1 } = {}) {
  const st = state.get(map);
  if (!st || typeof document === 'undefined') return;
  const size = normaliseSize(width, height);
  const ratio = normalisePixelRatio(pixelRatio, Math.max(size.width, size.height));
  if (snapshotSlots.has(ratio)) return;

  try {
    const slot = createSnapshotSlot(ratio, size, st);
    const ready = await slot.ready;
    // تایم اوت یعنی نقشه معیوب است؛ کش نگه داشتن آن، اولین عکس را خراب
    // می کند. اسلات را می بندیم تا درخواست بعدی از صفر بسازد.
    // اگر عکسی در حال استفاده از اسلات است، گرم کننده نباید آن را ببندد.
    if (ready === 'timeout' && snapshotSlots.get(ratio) === slot && !slot.busy) {
      destroySlot(ratio);
    }
  } catch {
    if (snapshotSlots.get(ratio) === slot && !slot.busy) destroySlot(ratio);
  }
}

/**
 * خروجی PNG با ابعاد درخواستی.
 *
 * نقشه snapshot یک بار ساخته و بعد دوباره استفاده می شود: ساختن MapLibre
 * از صفر (کانتکست WebGL، اسپرایت، گلیف) چند ثانیه است و اگر هر بار تکرار
 * شود پیش نمایش روی موبایل کند می شود. پس هر pixelRatio یک نقشه دائمی
 * پنهان دارد که فقط جابه جا و resize می شود.
 *
 * عرض/بلندای خروجی با pixelRatio ضرب می شود، اما هرگز از 4096 پیکسل در
 * ضلع بزرگ تر رد نمی شود (سقف canvas در MapLibre 6). برای A6 چاپی
 * (1748×1240) همان pixelRatio=1 کافی و تیز است.
 *
 * اگر bounds داده شود ({west,south,east,north}، همان mapFit کارت) نقشه
 * دقیقا با همان کادر و بدون پدینگ رندر می شود تا مارکرهای SVG روی جغرافیای
 * درست بنشینند؛ ناسازگاری نسبت تصویر فقط warn می شود، پدینگ نمی شود.
 */
async function snapshotMapInternal(map, { width, height, bounds, pixelRatio } = {}) {
  const st = state.get(map);
  if (!st) throw new TypeError('snapshotMap: map was not created by createMap()');
  if (typeof document === 'undefined') {
    throw new Error('snapshotMap: this function needs a browser DOM');
  }

  const size = normaliseSize(width, height);
  const ratio = normalisePixelRatio(pixelRatio, Math.max(size.width, size.height));
  // با bounds، دوربین دقیقا همان کادر کارت است؛ بی bounds، رفتار قبلی.
  const camera = bounds ? cameraForBounds(bounds, size) : null;

  ensureVisualCss();

  let slot = snapshotSlots.get(ratio);
  if (slot) slot.busy = true;

  try {
    if (!slot) {
      slot = createSnapshotSlot(ratio, size, st);
      slot.busy = true;
      const ready = await slot.ready;
      if (ready === 'timeout') {
        throw new Error('snapshotMap: style did not load in time');
      }
    } else {
      // ممکن است اسلات توسط warmSnapshot در کش گذاشته شده و هنوز استایل
      // آن بار نشده باشد؛ قبل از جابه جای دوربین صبر می کنیم.
      const ready = await slot.ready;
      if (ready === 'timeout') {
        destroySlot(ratio);
        slot = createSnapshotSlot(ratio, size, st);
        const fresh = await slot.ready;
        if (fresh === 'timeout') {
          throw new Error('snapshotMap: style did not load in time');
        }
      }
      if (slot.width !== size.width || slot.height !== size.height) {
        slot.width = size.width;
        slot.height = size.height;
        slot.host.style.width = `${size.width}px`;
        slot.host.style.height = `${size.height}px`;
        slot.temp.resize();
        await waitForEvent(slot.temp, 'idle', 3000);
      }
      if (slot.tempState.lookId !== st.lookId) {
        slot.tempState.lookId = st.lookId;
        slot.tempState.styleJson = st.styleJson;
        slot.tempState.styleUrl = st.styleUrl;
        const loaded = waitForEvent(slot.temp, 'style.load', 20000);
        slot.temp.setStyle(JSON.parse(JSON.stringify(st.styleJson)));
        await loaded;
        await waitForStyle(slot.temp, 20000);
      }
    }

    const { temp, tempState } = slot;
    syncLookImages(temp, tempState.lookId);
    tempState.a = st.a;
    tempState.b = st.b;
    tempState.path = st.path;
    tempState.showStationLabels = st.showStationLabels !== false;

    if (camera) {
      temp.jumpTo({ center: camera.center, zoom: camera.zoom, bearing: 0, pitch: 0 });
    } else if (tempState.path && tempState.path.length >= 2) {
      fitPath(temp, tempState.path);
    } else {
      temp.jumpTo({
        center: map.getCenter(),
        zoom: map.getZoom(),
        bearing: 0,
        pitch: 0
      });
    }

    // بعد از jumpTo تا لایه ها با ترنسفورم نهایی چیده شوند.
    syncStreetNameLayers(temp, st);
    syncStationLayers(temp, tempState, { labels: true });

    const idle = await waitForEvent(temp, 'idle', 6000);
    if (idle === 'timeout') {
      // idle گاهی هرگز نمی آید (کاشی گم شده)؛ یک رندر کافی است.
      temp.triggerRepaint();
      await waitForEvent(temp, 'render', 2500);
    }

    const canvas = temp.getCanvas();
    if (!canvas || canvas.width < 2 || canvas.height < 2) {
      throw new Error('snapshotMap: map canvas is empty');
    }

    try {
      return canvas.toDataURL('image/png');
    } catch (error) {
      throw new Error('snapshotMap: canvas could not be exported as PNG', { cause: error });
    }
  } catch (error) {
    // نقشه معیوب را دور می ریزیم تا درخواست بعدی از صفر بسازد.
    destroySlot(ratio);
    throw error;
  } finally {
    if (slot) slot.busy = false;
  }
}

/**
 * امضای صادراتی همان است؛ تنها تمام عملیات پشت یک صف سریال می رود.
 */
export function snapshotMap(map, { width, height, bounds, pixelRatio } = {}) {
  const run = () =>
    snapshotMapInternal(map, { width, height, bounds, pixelRatio });
  // حتی اگر یک عکس خطا دهد، صف نباید گیر کند: خطای بعدی هم همان run را اجرا
  // می کند و فراخوان بعدی promise تازه ای می گیرد.
  snapshotQueue = snapshotQueue.then(run, run);
  return snapshotQueue;
}

// ---------------------------------------------------------------------------
// lifecycle + attribution
// ---------------------------------------------------------------------------

export function destroyMap(map) {
  if (!map) return;
  const st = state.get(map);

  if (st) {
    for (const key of ['a', 'b']) {
      const marker = st.markers[key];
      if (marker) {
        try {
          marker.remove();
        } catch {
          /* ignore */
        }
      }
    }
  }

  state.delete(map);

  try {
    map.remove();
  } catch {
    /* ignore */
  }
}

const HTML_ENTITIES = {
  amp: '&', copy: '©', nbsp: ' ', lt: '<', gt: '>', quot: '"', apos: "'",
};

function plainText(html) {
  return String(html)
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, code) => {
      if (code[0] !== '#') {
        return Object.hasOwn(HTML_ENTITIES, code.toLowerCase())
          ? HTML_ENTITIES[code.toLowerCase()]
          : whole;
      }
      const hex = code[1]?.toLowerCase() === 'x';
      const value = parseInt(hex ? code.slice(2) : code.slice(1), hex ? 16 : 10);
      return Number.isFinite(value) && value > 0 && value <= 0x10ffff
        ? String.fromCodePoint(value)
        : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * خط اعتبارنامه نقشه برای کارت. اگر استایل خودش attribution داشته باشد،
 * همان (به صورت متن ساده) برگردانده می شود؛ وگرنه متن پیش فرض OpenFreeMap.
 * متن ساده است چون مستقیم داخل SVG می نشیند.
 */
export function attributionHtml(map) {
  const st = map ? state.get(map) : null;
  const sources = (st && st.styleJson && st.styleJson.sources) || {};
  const parts = [];

  for (const source of Object.values(sources)) {
    const value = source && source.attribution;
    if (typeof value !== 'string' || !value.trim()) continue;
    const text = plainText(value);
    if (text && !parts.includes(text)) parts.push(text);
  }

  return parts.length ? parts.join(' · ') : DEFAULT_ATTRIBUTION;
}

// ---------------------------------------------------------------------------
// internal hooks for the app
// ---------------------------------------------------------------------------

/** آیا استایل fallback استفاده شد؟ برای نمایش هشدار کوچک در UI. */
export function usedFallbackStyle(map) {
  const st = state.get(map);
  return Boolean(st && st.fellBack);
}

/** شناسه look فعلی. */
export function currentLookId(map) {
  const st = state.get(map);
  return st ? st.lookId : DEFAULT_LOOK_ID;
}

// ---------------------------------------------------------------------------
// تعامل نقطه گذاری
// ---------------------------------------------------------------------------

/** callback: (key, lat, lon) وقتی کاربر مارکر را با انگشت جابه جا می کند. */
export function setStationDragHandler(map, handler) {
  const st = state.get(map);
  if (!st) return;
  st.dragHandler = typeof handler === 'function' ? handler : null;
}

/** بعد از تغییر چیدمان یا چرخش دستگاه، نقشه باید ابعاد تازه بگیرد. */
export function resizeMap(map) {
  if (!map) return;
  try {
    map.resize();
  } catch {
    /* نقشه در حال ساخت است */
  }
}

/** بردن دوربین روی یک نقطه؛ برای GPS و نتیجه جستجو. */
export function focusPoint(map, lat, lon, zoom = 11) {
  if (!map) return;
  try {
    map.easeTo({ center: [lon, lat], zoom, bearing: 0, pitch: 0, duration: 600 });
  } catch {
    map.jumpTo({ center: [lon, lat], zoom, bearing: 0, pitch: 0 });
  }
}

/** مشخص‌کردن ایستگاه‌ها روی نقشه: پیشوند A/B کنار برچسب مارکرها و لیبل عکس کارت. */
export function setStationLabelsVisible(map, on) {
  if (!map) return;
  const st = state.get(map);
  if (!st) return;
  st.showStationLabels = on !== false;
  syncMarkers(map, st);
}

/** نام معابر: روی نقشه زنده و در خروجی کارت، هر دو. */
export function setStreetNames(map, on) {
  if (!map) return;
  const visible = on !== false;
  const st = state.get(map);

  // استایل ذخیره شده را هم عوض می کنیم تا نقشه snapshot همین حالت را بگیرد.
  if (st && st.styleJson && Array.isArray(st.styleJson.layers)) {
    for (const layer of st.styleJson.layers) {
      if (layer['source-layer'] !== 'transportation_name') continue;
      layer.layout = { ...(layer.layout || {}), visibility: visible ? 'visible' : 'none' };
    }
  }

  let live = [];
  try {
    live = map.getStyle().layers || [];
  } catch {
    live = [];
  }
  for (const layer of live) {
    if (layer['source-layer'] !== 'transportation_name') continue;
    try {
      map.setLayoutProperty(layer.id, 'visibility', visible ? 'visible' : 'none');
    } catch {
      /* لایه در حال بازسازی است */
    }
  }
}
