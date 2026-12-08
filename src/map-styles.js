/**
 * map-styles.js — نگاه های (looks) قابل انتخاب نقشه QSL.
 *
 * هر look یک استایل برداری keyless از OpenFreeMap است (بررسی شده ۲۰۲۶-۱۲-۰۸)
 * به علاوه یک تابع `recolor(styleJson)` که رنگ و visibility را در همان JSON
 * بازنویسی می کند. هیچ لایه ای از استایل پایه حذف نمی شود: فقط paint و
 * visibility و اندازه برچسب عوض می شود، تا کش کاشی ها و رفتار MapLibre
 * دست نخورده بماند.
 *
 * پالت رنگ night-gold و paper از src/card/themes.js خوانده می شود تا
 * پنل نقشه با خود کارت یکی باشد؛ اگر آن فایل نبود یا شکلش عوض شد، پالت
 * پیش فرض همین فایل استفاده می شود.
 */

import * as cardThemes from './card/themes.js';

/** Base style URLs — keyless, verified 2026-12-08 (all HTTP 200, JSON). */
export const STYLE_DARK = 'https://tiles.openfreemap.org/styles/dark';
export const STYLE_POSITRON = 'https://tiles.openfreemap.org/styles/positron';
export const STYLE_LIBERTY = 'https://tiles.openfreemap.org/styles/liberty';

/** استایل دوم؛ اگر استایل پایه یک look جواب نداد خودکار با این یکی دوباره تلاش می شود. */
export const FALLBACK_STYLE_URL = STYLE_POSITRON;

/** AWS Terrain Tiles (terrarium encoding) — keyless، فقط برای جزئیات برجسته نمای relief. */
export const DEM_TILE_TEMPLATE =
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

/** یک کاشی نمونه که قبل از اضافه کردن DEM بررسی می شود (بررسی شده 2026-12-08، 200 image/png). */
export const DEM_PROBE_TILE =
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/6/38/24.png';

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

const sourceLayer = (layer) => layer['source-layer'] || layer.source || '';

/** merge a paint patch into a layer without dropping its existing props. */
function paint(layer, patch) {
  layer.paint = Object.assign({}, layer.paint || {}, patch);
}

/** merge a layout patch (text-size, visibility, ...). */
function layout(layer, patch) {
  layer.layout = Object.assign({}, layer.layout || {}, patch);
}

function hide(layer) {
  layout(layer, { visibility: 'none' });
}

const isRoadish = (layer) => sourceLayer(layer) === 'transportation';

/** symbol layers that are pure noise on a postcard (shields, arrows, POI icons). */
const NOISE_SYMBOL = /shield|oneway|one_way|arrow|poi|transit|shop|airport|aerodrome/i;

/** lines that belong to rail/ferry/pier furniture rather than roads. */
const RAIL_FURNITURE = /railway|rail_|oneway|pier|ferry/i;

/** درختی از مقادیر استایل را می گردد و ارجاع شکسته circle-11 را درست می کند. */
function fixBrokenCircleIcon(value) {
  if (typeof value === 'string') return value === 'circle-11' ? 'circle_11' : value;
  if (Array.isArray(value)) return value.map(fixBrokenCircleIcon);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, inner] of Object.entries(value)) out[key] = fixBrokenCircleIcon(inner);
    return out;
  }
  return value;
}

/** برچسب های place در look شب و طلا کوچک و کم کنتراست می شوند. */
const TINY_PLACE_LABEL = ['interpolate', ['linear'], ['zoom'], 0, 7, 5, 8, 10, 9.5, 14, 11];

// Palettes. cardThemes.MAP_TOKENS is the source of truth for the two card
// themes; the fallbacks keep this module usable on its own.
const NIGHT_GOLD = Object.assign(
  {
    background: '#0b0f14',
    land: '#0e141b',
    water: '#0e1620',
    park: '#111b18',
    boundary: 'rgba(226,186,106,0.22)',
    road: '#1b232d',
    roadMinor: '#161d25',
    label: '#aab6c3',
    labelHalo: '#0b0f14'
  },
  (cardThemes.MAP_TOKENS && cardThemes.MAP_TOKENS['night-gold']) || {}
);

const PAPER = Object.assign(
  {
    background: '#f1e6d2',
    land: '#f7f0e0',
    water: '#a7c0bd',
    park: '#e4ddc6',
    boundary: 'rgba(122,88,48,0.45)',
    road: '#f8f1e3',
    roadMinor: '#efe5d0',
    label: '#5b5444',
    labelHalo: '#f1e6d2'
  },
  (cardThemes.MAP_TOKENS && cardThemes.MAP_TOKENS.paper) || {}
);

// آب کاغذ عمدا سبز خاکستری است، نه کرم تم کارت: روی پنل روشن، آب کرم از
// خشکی قابل تشخیص نیست. بقیه رنگ ها از تم کارت می آیند.
PAPER.water = '#a7c0bd';

const RELIEF = {
  background: '#e9e3d5',
  land: '#e3dcc9',
  water: '#a9c2c0',
  park: '#c9d2b6',
  boundary: 'rgba(122,96,60,0.45)',
  label: '#57493a',
  labelHalo: '#efe9dc'
};

const MONO = {
  background: '#faf9f5',
  ink: '#2c3237'
};

// ---------------------------------------------------------------------------
// looks
// ---------------------------------------------------------------------------

/**
 * برچسب های نقشه فارسی می شوند. openmaptiles برای اکثر شهرها name:fa دارد و
 * استایل گلیف های بازه 1536-1791 (عربی) را سرو می کند، پس shaping هم درست
 * است. اگر name:fa نبود، name:en و بعد name.
 */
export function usePersianLabels(style) {
  if (!style || !Array.isArray(style.layers)) return style;

  for (const layer of style.layers) {
    if (layer.type !== 'symbol' || !layer.layout || !layer.layout['text-field']) continue;
    const src = layer['source-layer'];
    if (src !== 'place' && src !== 'transportation_name' && src !== 'water_name') continue;

    layer.layout['text-field'] = [
      'coalesce',
      ['get', 'name:fa'],
      ['get', 'name:en'],
      ['get', 'name']
    ];
  }

  return style;
}

/** شب و طلا: پایه تیره، جاده تقریبا ناپیدا، مرز طلایی محو، برچسب ریز. */
export function recolorNightGold(style) {
  const t = NIGHT_GOLD;
  usePersianLabels(style);

  for (const layer of style.layers) {
    const src = sourceLayer(layer);

    switch (layer.type) {
      case 'background':
        paint(layer, { 'background-color': t.background, 'background-opacity': 1 });
        break;

      case 'raster':
        // سایه نقش برجسته روز، شبانه لازم نیست.
        paint(layer, { 'raster-opacity': 0 });
        break;

      case 'hillshade':
        hide(layer);
        break;

      case 'fill-extrusion':
        hide(layer);
        break;

      case 'fill':
        if (src === 'building') {
          hide(layer);
        } else if (src === 'water') {
          paint(layer, { 'fill-color': t.water, 'fill-opacity': 1 });
        } else if (src === 'landcover' || src === 'landuse' || src === 'park') {
          const green = src === 'park' || /wood|grass|park|wetland/.test(layer.id);
          paint(layer, { 'fill-color': green ? t.park : t.land, 'fill-opacity': 0.55 });
        } else {
          paint(layer, { 'fill-color': t.land, 'fill-opacity': 0.5 });
        }
        break;

      case 'line':
        if (src === 'boundary') {
          paint(layer, { 'line-color': t.boundary, 'line-opacity': 1, 'line-width': 0.8 });
        } else if (src === 'waterway') {
          paint(layer, { 'line-color': t.water, 'line-opacity': 0.9 });
        } else if (RAIL_FURNITURE.test(layer.id)) {
          hide(layer);
        } else if (isRoadish(layer)) {
          // جاده ها فقط یک رگه محو؛ چیزی که روی کارت دیده شود کال ساین است نه خیابان.
          paint(layer, { 'line-color': t.roadMinor, 'line-opacity': 0.45 });
        } else {
          paint(layer, { 'line-color': t.roadMinor, 'line-opacity': 0.3 });
        }
        break;

      case 'symbol':
        if (layer.layout && layer.layout['icon-image']) {
          // استایل dark به آیکون «circle-11» ارجاع می دهد در حالی که sprite
          // کلید «circle_11» دارد؛ همان کلید درست را می گذاریم.
          layout(layer, { 'icon-image': fixBrokenCircleIcon(layer.layout['icon-image']) });
        }
        if (src === 'place') {
          paint(layer, {
            'text-color': t.label,
            'text-halo-color': t.labelHalo,
            'text-halo-width': 1,
            'text-opacity': 0.85,
            'icon-opacity': 0.8
          });
          layout(layer, { 'text-size': TINY_PLACE_LABEL });
        } else if (src === 'water_name') {
          paint(layer, {
            'text-color': t.label,
            'text-halo-color': t.labelHalo,
            'text-halo-width': 0.8,
            'text-opacity': 0.6
          });
        } else {
          hide(layer);
        }
        break;

      default:
        break;
    }
  }

  return style;
}

/** کاغذ قدیمی: کرم گرم، آب سبز خاکستری، casings قهوه ای، برچسب سپیا، مرز خط چین. */
export function recolorPaper(style) {
  usePersianLabels(style);
  const t = PAPER;

  for (const layer of style.layers) {
    const src = sourceLayer(layer);

    switch (layer.type) {
      case 'background':
        paint(layer, { 'background-color': t.background, 'background-opacity': 1 });
        break;

      case 'raster':
        paint(layer, { 'raster-opacity': 0 });
        break;

      case 'hillshade':
        hide(layer);
        break;

      case 'fill-extrusion':
        hide(layer);
        break;

      case 'fill':
        if (src === 'building') {
          hide(layer);
        } else if (src === 'water') {
          paint(layer, { 'fill-color': t.water, 'fill-opacity': 1 });
        } else if (src === 'landcover' || src === 'landuse' || src === 'park') {
          const green = src === 'park' || /wood|grass|park/.test(layer.id);
          paint(layer, {
            'fill-color': green ? t.park : t.land,
            'fill-opacity': 0.75
          });
        } else {
          paint(layer, { 'fill-color': t.land, 'fill-opacity': 0.6 });
        }
        break;

      case 'line':
        if (src === 'boundary') {
          paint(layer, {
            'line-color': t.boundary,
            'line-opacity': 1,
            'line-width': 0.9,
            'line-dasharray': [2.2, 1.6]
          });
        } else if (src === 'waterway') {
          paint(layer, { 'line-color': '#8fa9a5', 'line-opacity': 0.9 });
        } else if (RAIL_FURNITURE.test(layer.id)) {
          paint(layer, { 'line-color': '#c3ae90', 'line-opacity': 0.6 });
        } else if (isRoadish(layer) && /casing/.test(layer.id)) {
          paint(layer, { 'line-color': '#b08a5f', 'line-opacity': 0.65 });
        } else if (isRoadish(layer)) {
          paint(layer, { 'line-color': t.road, 'line-opacity': 0.95 });
        } else {
          paint(layer, { 'line-color': t.roadMinor, 'line-opacity': 0.7 });
        }
        break;

      case 'symbol':
        if (NOISE_SYMBOL.test(layer.id)) {
          hide(layer);
        } else {
          paint(layer, {
            'text-color': t.label,
            'text-halo-color': t.labelHalo,
            'text-halo-width': 1.2,
            'text-opacity': 0.95
          });
        }
        break;

      default:
        break;
    }
  }

  return style;
}

/** نقشه برجسته: سایه نقش برجسته واقعی، تقریبا بدون برچسب. */
export function recolorRelief(style) {
  usePersianLabels(style);
  const t = RELIEF;

  for (const layer of style.layers) {
    const src = sourceLayer(layer);

    switch (layer.type) {
      case 'background':
        paint(layer, { 'background-color': t.background, 'background-opacity': 1 });
        break;

      case 'raster':
        // Natural Earth shaded relief: پررنگ در زوم کم، محو در زوم نزدیک.
        paint(layer, {
          'raster-opacity': [
            'interpolate',
            ['linear'],
            ['zoom'],
            0, 0.55,
            6, 0.5,
            9, 0.2,
            12, 0
          ]
        });
        break;

      case 'fill-extrusion':
        hide(layer);
        break;

      case 'fill':
        if (src === 'building') {
          hide(layer);
        } else if (src === 'water') {
          paint(layer, { 'fill-color': t.water, 'fill-opacity': 1 });
        } else if (src === 'landcover' || src === 'landuse' || src === 'park') {
          const green = src === 'park' || /wood|grass|park|scrub/.test(layer.id);
          paint(layer, { 'fill-color': green ? t.park : t.land, 'fill-opacity': 0.35 });
        } else {
          paint(layer, { 'fill-color': t.land, 'fill-opacity': 0.3 });
        }
        break;

      case 'line':
        if (src === 'boundary') {
          paint(layer, { 'line-color': t.boundary, 'line-opacity': 1, 'line-width': 0.9 });
        } else if (src === 'waterway') {
          paint(layer, { 'line-color': '#8fb0b0', 'line-opacity': 0.8 });
        } else if (isRoadish(layer) || /rail|aeroway|path/i.test(layer.id)) {
          // جاده ها روی نقشه برجسته فقط شکل زمین را شلوغ می کنند.
          hide(layer);
        } else {
          paint(layer, { 'line-color': t.boundary, 'line-opacity': 0.3 });
        }
        break;

      case 'symbol':
        // فقط نام کشورها می ماند؛ بقیه برچسب ها کنار می روند.
        if (/country/i.test(layer.id)) {
          paint(layer, {
            'text-color': t.label,
            'text-halo-color': t.labelHalo,
            'text-halo-width': 1.4,
            'text-opacity': 0.7
          });
          layout(layer, { 'text-size': ['interpolate', ['linear'], ['zoom'], 0, 9, 6, 11] });
        } else {
          hide(layer);
        }
        break;

      default:
        break;
    }
  }

  // Liberty یک لایه raster برای ne2_shaded دارد؛ positron (استایل جایگزین)
  // فقط source را دارد. اگر لایه نبود، خودمان یکی زیر آب و خشکی می گذاریم.
  const sources = style.sources || {};
  const earthKey = sources.ne2_shaded ? 'ne2_shaded' : sources.natural_earth ? 'natural_earth' : null;
  const hasEarthLayer =
    earthKey !== null &&
    style.layers.some((l) => l.type === 'raster' && l.source === earthKey);

  if (earthKey && !hasEarthLayer) {
    style.layers.splice(1, 0, {
      id: 'qsl-relief-earth',
      type: 'raster',
      source: earthKey,
      paint: {
        'raster-opacity': ['interpolate', ['linear'], ['zoom'], 0, 0.55, 6, 0.5, 9, 0.2, 12, 0]
      }
    });
  }

  return style;
}

/** خط ساده: پس زمینه تقریبا سفید، فقط ساحل، آب و مرز با یک رنگ مرکب. */
export function recolorMono(style) {
  usePersianLabels(style);
  const t = MONO;
  let waterLayer = null;

  for (const layer of style.layers) {
    const src = sourceLayer(layer);

    switch (layer.type) {
      case 'background':
        paint(layer, { 'background-color': t.background, 'background-opacity': 1 });
        break;

      case 'raster':
        paint(layer, { 'raster-opacity': 0 });
        break;

      case 'hillshade':
      case 'fill-extrusion':
        hide(layer);
        break;

      case 'fill':
        if (src === 'water') {
          waterLayer = layer;
          // مرکب رقیق روی سفید: آب هم همان رنگ است، فقط کم رنگ تر.
          paint(layer, { 'fill-color': t.ink, 'fill-opacity': 0.1 });
        } else {
          hide(layer);
        }
        break;

      case 'line':
        if (src === 'boundary') {
          paint(layer, {
            'line-color': t.ink,
            'line-opacity': 0.85,
            'line-width': 0.8,
            'line-dasharray': [3, 2]
          });
        } else if (src === 'waterway') {
          paint(layer, { 'line-color': t.ink, 'line-opacity': 0.8, 'line-width': 0.7 });
        } else {
          hide(layer);
        }
        break;

      case 'symbol':
        hide(layer);
        break;

      default:
        break;
    }
  }

  // خط ساحل: یک لایه line روی همان source-layer آب. MapLibre خط دور پلیگون
  // ها را برای لایه line رسم می کند، پس بدون حذف لایه fill ساحل مرکب می گیریم.
  const coatSource = (waterLayer && waterLayer.source) || 'openmaptiles';
  if (!style.layers.some((l) => l.id === 'qsl-mono-coast')) {
    const waterIndex = style.layers.findIndex((l) => l.id === (waterLayer && waterLayer.id));
    style.layers.splice(waterIndex < 0 ? 1 : waterIndex + 1, 0, {
      id: 'qsl-mono-coast',
      type: 'line',
      source: coatSource,
      'source-layer': 'water',
      paint: {
        'line-color': t.ink,
        'line-opacity': 0.9,
        'line-width': 0.8
      }
    });
  }

  return style;
}

/**
 * لایه hillshade از DEM واقعی (terrarium). جدا از recolor است چون recolor
 * همگام (sync) است و بررسی در دسترس بودن DEM غیرهمگام است.
 */
export function addReliefDem(style) {
  if (!style.sources) style.sources = {};

  if (!style.sources.terrarium) {
    style.sources.terrarium = {
      type: 'raster-dem',
      tiles: [DEM_TILE_TEMPLATE],
      encoding: 'terrarium',
      tileSize: 256,
      maxzoom: 12,
      attribution: 'Terrain: Mapzen / AWS Terrain Tiles'
    };
  }

  if (!style.layers.some((l) => l.id === 'qsl-hillshade')) {
    // زیر raster برجسته و بالای background.
    style.layers.splice(1, 0, {
      id: 'qsl-hillshade',
      type: 'hillshade',
      source: 'terrarium',
      paint: {
        'hillshade-exaggeration': 0.38,
        // در MapLibre 6 این ویژگی numberArray است، نه عدد تنها.
        'hillshade-illumination-direction': [335],
        'hillshade-shadow-color': '#6d6250',
        'hillshade-highlight-color': '#fffdf6',
        'hillshade-accent-color': '#8a7a60'
      }
    });
  }

  return style;
}

/** نگاه ها به ترتیب نمایش در انتخابگر. */
export const LOOKS = [
  {
    id: 'night-gold',
    label: 'شب و طلا',
    cardTheme: 'night-gold',
    baseStyleUrl: STYLE_DARK,
    recolor: recolorNightGold
  },
  {
    id: 'paper',
    label: 'کاغذ قدیمی',
    cardTheme: 'paper',
    baseStyleUrl: STYLE_POSITRON,
    recolor: recolorPaper
  },
  {
    id: 'relief',
    label: 'نقشه برجسته',
    cardTheme: 'paper',
    baseStyleUrl: STYLE_LIBERTY,
    recolor: recolorRelief
  },
  {
    id: 'mono',
    label: 'خط ساده',
    cardTheme: 'paper',
    baseStyleUrl: STYLE_POSITRON,
    recolor: recolorMono
  }
];

export const DEFAULT_LOOK_ID = 'night-gold';

export function defaultLookId() {
  return DEFAULT_LOOK_ID;
}

/** look با شناسه داده شده؛ برای شناسه ناشناس، look پیش فرض. */
export function lookById(lookId) {
  return LOOKS.find((l) => l.id === lookId) || LOOKS[0];
}

/**
 * رنگ تاکید هر look برای خط geodesic و مارکرها.
 * accent روی خط و نقطه، halo پشت متن، و ink رنگ مرکب روی تم روشن.
 */
const ACCENTS = {
  'night-gold': { accent: '#e2ba6a', halo: '#0b0f14' },
  paper: { accent: '#7a4f2a', halo: '#f1e6d2' },
  relief: { accent: '#6b4423', halo: '#efe9dc' },
  mono: { accent: '#2c3237', halo: '#faf9f5' }
};

export function lookAccent(lookId) {
  return ACCENTS[lookId] || ACCENTS[DEFAULT_LOOK_ID];
}
