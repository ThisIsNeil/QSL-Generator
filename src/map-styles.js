/**
 * map-styles.js — نگاه های (looks) قابل انتخاب نقشه QSL.
 *
 * هر look یک استایل برداری keyless از OpenFreeMap است (بررسی شده ۲۰۲۶-۱۲-۰۸)
 * به علاوه یک پالت رنگ و تابع `recolor(styleJson)` که رنگ، ضخامت و
 * visibility را در همان JSON بازنویسی می کند. هیچ لایه ای از استایل پایه حذف
 * نمی شود: فقط paint و visibility و اندازه برچسب عوض می شود، تا کش کاشی ها و
 * رفتار MapLibre دست نخورده بماند.
 *
 * قواعد خوانایی که همه look ها رعایت می کنند (مهم ترین بخش این فایل):
 *
 * 1. رنگ پس زمینه همان رنگ خشکی است. OpenMapTiles هیچ پلیگون خشکی ندارد، پس
 *    اگر background از land تیره تر باشد، در زوم کشور خشکی و آب تقریبا یکی
 *    می شوند. آب فقط با پلیگون water رنگ می گیرد.
 * 2. هر look یک خط ساحلی (qsl-coast) دارد؛ حتی وقتی اختلاف روشنایی خشکی و
 *    آب کم است، لبه آب با یک خط نازک دیده می شود.
 * 3. جاده ها با رنگ سراسری و بر اساس `class` واقعی feature رنگ می شوند، نه
 *    فقط بر اساس نام لایه. لایه `highway_major_inner` در استایل dark هم
 *    primary و هم secondary را در خود دارد؛ با match روی class هر کدام رنگ
 *    درست خودشان را می گیرند.
 * 4. زیر جاده های فرعی که casing ندارند یک casing هم رنگ خودشان تزریق می
 *    شود تا در زوم شهر جاده «خط» باشد نه «رگه».
 * 5. برچسب ها بزرگ تر و با halo هم رنگ سطح هستند؛ نام خیابان هم نمایش داده
 *    می شود. برچسب نام فارسی با name:fa اولویت می گیرد.
 */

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

/**
 * رنگ جاده بر اساس class واقعی هر feature. یک لایه می تواند چند class را
 * پوشش بدهد (مثلا highway_major_inner در dark)، پس رنگ داده ای درست تر از
 * رنگ ثابت لایه است.
 */
const roadColors = (t) => [
  'match',
  ['get', 'class'],
  ['motorway', 'motorway_link'],
  t.roads.motorway,
  ['trunk', 'trunk_link', 'primary', 'primary_link'],
  t.roads.major,
  ['secondary', 'secondary_link', 'tertiary', 'tertiary_link'],
  t.roads.secondary,
  ['service', 'track', 'track_grade1', 'track_grade2'],
  t.roads.service,
  ['path', 'pedestrian', 'steps', 'footway', 'cycleway'],
  t.roads.path,
  ['minor', 'street', 'street_limited', 'residential', 'living_street', 'unclassified'],
  t.roads.minor,
  t.roads.minor
];

/** اندازه نام شهرها در زوم های مختلف. کوچک تر از این در شهر خوانده نمی شود. */
const PLACE_SIZE = {
  country: ['interpolate', ['linear'], ['zoom'], 0, 10, 3, 12, 5, 14.5],
  state: ['interpolate', ['linear'], ['zoom'], 3, 9.5, 6, 11.5, 9, 14],
  capital: ['interpolate', ['linear'], ['zoom'], 3, 11, 6, 13.5, 9, 16, 12, 18, 15, 19],
  city: ['interpolate', ['linear'], ['zoom'], 4, 10, 7, 12.5, 10, 14.5, 13, 16.5, 16, 18],
  town: ['interpolate', ['linear'], ['zoom'], 6, 9.5, 9, 11.5, 12, 13.5, 15, 15],
  village: ['interpolate', ['linear'], ['zoom'], 8, 9.5, 11, 11.5, 14, 13],
  suburb: ['interpolate', ['linear'], ['zoom'], 9, 9, 12, 10.5, 15, 12]
};

/** از نام لایه، رده برچسب را حدس می زند؛ نام لایه ها در سه استایل پایه یکی نیست. */
function placeKind(id) {
  const name = id.toLowerCase();
  if (/country/.test(name)) return 'country';
  if (/state|province/.test(name)) return 'state';
  if (/city_large|capital/.test(name)) return 'capital';
  if (/city/.test(name)) return 'city';
  if (/town/.test(name)) return 'town';
  if (/village/.test(name)) return 'village';
  return 'suburb';
}

// ---------------------------------------------------------------------------
// palettes
// ---------------------------------------------------------------------------

/**
 * شب و طلا: زمینه سرمه ای تیره، خط ساحلی و مرز طلایی، جاده های خاکستری طلایی
 * که از خشکی روشن ترند. طلای خالص فقط روی motorway می ماند تا سلسله مراتب
 * جاده خوانده شود.
 */
const NIGHT_GOLD = {
  background: '#1b2531',
  land: '#1b2531',
  water: '#0a1622',
  coast: 'rgba(226,186,106,0.50)',
  park: '#182720',
  residential: '#1e2935',
  pavement: '#212c38',
  building: '#27323f',
  buildingOutline: 'rgba(226,186,106,0.22)',
  buildingOpacity: 0.9,
  showBuildings: true,
  boundary: 'rgba(226,186,106,0.42)',
  dash: null,
  roads: {
    casing: '#0c131b',
    motorway: '#ecc97e',
    major: '#c9a566',
    secondary: '#9d8a5f',
    minor: '#716d5f',
    service: '#57584e',
    path: '#474c45'
  },
  rail: '#525a63',
  label: '#f6efdf',
  labelHalo: '#101821',
  labelStreet: '#ded3bd',
  labelWater: '#a8bfcf',
  rasterOpacity: 0
};

/**
 * کاغذ قدیمی: کرم گرم، آب سبز خاکستری، casing قهوه ای و جاده های روشن تر از
 * خشکی. مرز خط چین است تا از جاده اشتباه گرفته نشود.
 */
const PAPER = {
  background: '#f8f1e2',
  land: '#f8f1e2',
  water: '#a6c6c4',
  coast: 'rgba(94,124,120,0.85)',
  park: '#e2e2c4',
  residential: '#f4ecd9',
  pavement: '#efe6d2',
  building: '#f1e7d3',
  buildingOutline: '#ddcdb2',
  buildingOpacity: 0.7,
  showBuildings: true,
  boundary: 'rgba(112,82,46,0.60)',
  dash: [2.5, 1.8],
  roads: {
    casing: '#c6a878',
    motorway: '#f3d49a',
    major: '#f8e4c0',
    secondary: '#fdf4e2',
    minor: '#fffdf7',
    service: '#f7efdd',
    path: '#e9ddc4'
  },
  rail: '#b7a081',
  label: '#40382a',
  labelHalo: '#f8f1e2',
  labelStreet: '#645740',
  labelWater: '#4d6a70',
  rasterOpacity: 0
};

/** نقشه برجسته: سایه زمین پررنگ، جاده های نازک قهوه ای و برچسب های تیره. */
const RELIEF = {
  background: '#e9e2cf',
  land: '#e9e2cf',
  water: '#a3bfbe',
  coast: 'rgba(96,120,116,0.90)',
  park: '#c8d1b0',
  residential: '#e5ddc8',
  pavement: '#ddd5c0',
  building: '#ded6c2',
  buildingOutline: '#cfc5ae',
  buildingOpacity: 0.6,
  showBuildings: false,
  boundary: 'rgba(110,86,52,0.58)',
  dash: null,
  roads: {
    casing: '#b9a486',
    motorway: '#f0d7a4',
    major: '#f2e1c2',
    secondary: '#f7ecd6',
    minor: '#faf2df',
    service: '#f2e8d3',
    path: '#e2d6bd'
  },
  rail: '#b09a7c',
  label: '#463a2a',
  labelHalo: '#ece5d3',
  labelStreet: '#655640',
  labelWater: '#4c6a6c',
  rasterOpacity: ['interpolate', ['linear'], ['zoom'], 0, 0.55, 6, 0.5, 9, 0.28, 11, 0.12, 12, 0.04, 13, 0]
};

/** خط ساده: سفید مرکب، آب با لایه مرکب رقیق و خط ساحلی، جاده ها خط خاکستری. */
const MONO = {
  background: '#fbfaf6',
  land: '#fbfaf6',
  water: '#e7ebe8',
  coast: '#3a4148',
  park: '#f1f1ea',
  residential: '#faf9f5',
  pavement: '#f4f3ee',
  building: '#f2f1ec',
  buildingOutline: '#e2e0d8',
  buildingOpacity: 0.6,
  showBuildings: false,
  boundary: '#2c3237',
  boundaryOpacity: 0.55,
  dash: [3, 2.2],
  roads: {
    casing: '#b9b6ac',
    motorway: '#6f6a60',
    major: '#9a958a',
    secondary: '#c4bfb3',
    minor: '#e3dfd5',
    service: '#eeebe2',
    path: '#e9e5db'
  },
  rail: '#8a877e',
  label: '#2b3036',
  labelHalo: '#fbfaf6',
  labelStreet: '#5b6066',
  labelWater: '#4c565c',
  rasterOpacity: 0
};

/** روز روشن: نقشه روشن تمیز، آب آبی، جاده سفید با casing خاکستری، برچسب تیره. */
const DAYLIGHT = {
  background: '#f2f4f1',
  land: '#f2f4f1',
  water: '#a8c9de',
  coast: 'rgba(78,124,150,0.90)',
  park: '#d7e7cd',
  residential: '#eef0ed',
  pavement: '#e6e9e6',
  building: '#e7eae7',
  buildingOutline: '#d7dcd9',
  buildingOpacity: 0.8,
  showBuildings: true,
  boundary: 'rgba(150,132,100,0.80)',
  dash: null,
  roads: {
    casing: '#b3bfbe',
    motorway: '#f0b969',
    major: '#f6d7a5',
    secondary: '#ffffff',
    minor: '#ffffff',
    service: '#f8f9f8',
    path: '#e7ebe7'
  },
  rail: '#9aa3a8',
  label: '#18212a',
  labelHalo: '#ffffff',
  labelStreet: '#47525c',
  labelWater: '#3d6377',
  rasterOpacity: 0
};

/** طرح مهندسی (blueprint): زمینه آبی عمیق، خطوط فیروزه ای و ساختمان های ترسیم. */
const BLUEPRINT = {
  background: '#0a2236',
  land: '#0a2236',
  water: '#051827',
  coast: 'rgba(105,214,255,0.85)',
  park: '#0d2b3c',
  residential: '#0b2639',
  pavement: '#0c2c42',
  building: '#0d2c43',
  buildingOutline: 'rgba(105,214,255,0.40)',
  buildingOpacity: 1,
  showBuildings: true,
  boundary: 'rgba(105,214,255,0.55)',
  dash: null,
  roads: {
    casing: '#072033',
    motorway: '#8fe9ff',
    major: '#6bd4f2',
    secondary: '#4fb9dc',
    minor: '#3f9cbb',
    service: '#3586a2',
    path: '#2b6f88'
  },
  rail: 'rgba(130,200,225,0.55)',
  label: '#d8f3ff',
  labelHalo: '#061a2b',
  labelStreet: '#9ed8ee',
  labelWater: '#8fd0ea',
  rasterOpacity: 0
};

/** کاغذ سپیا: کاغذ کهنه، مرکب قهوه ای، آب سبز خاکستری و مرز خط چین. */
const SEPIA = {
  background: '#e9dab8',
  land: '#e9dab8',
  water: '#a2b6a8',
  coast: 'rgba(86,108,94,0.90)',
  park: '#d8c79f',
  residential: '#e3d3ad',
  pavement: '#ddcaa2',
  building: '#e2cea6',
  buildingOutline: '#cdb78d',
  buildingOpacity: 0.8,
  showBuildings: true,
  boundary: 'rgba(96,66,32,0.66)',
  dash: [2.6, 1.9],
  roads: {
    casing: '#9a7b4e',
    motorway: '#f7e4bd',
    major: '#f3dfb4',
    secondary: '#f8ecd0',
    minor: '#fbf1da',
    service: '#f5e8cc',
    path: '#e6d6b4'
  },
  rail: '#9d8460',
  label: '#3f2a12',
  labelHalo: '#ecdcb9',
  labelStreet: '#684c2a',
  labelWater: '#435f55',
  rasterOpacity: 0
};

// ---------------------------------------------------------------------------
// shared engine
// ---------------------------------------------------------------------------

/**
 * برچسب های نقشه فارسی می شوند. openmaptiles برای اکثر شهرها name:fa دارد و
 * استایل گلیف های بازه 1536-1791 (عربی) را سرو می کند، پس shaping هم درست
 * است. اگر name:fa نبود، name و بعد name:en.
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
      ['get', 'name'],
      ['get', 'name:en']
    ];
  }

  return style;
}

/**
 * رنگ آمیزی مشترک همه look ها. پالت t تعیین می کند چه چیزی دیده شود؛
 * بقیه کار (ردیف بندی جاده، اندازه برچسب، خط ساحلی) اینجا انجام می شود.
 */
function recolor(style, t) {
  if (!style || !Array.isArray(style.layers)) return style;
  usePersianLabels(style);

  let waterLayer = null;

  for (const layer of style.layers) {
    const src = sourceLayer(layer);

    switch (layer.type) {
      case 'background':
        paint(layer, { 'background-color': t.background, 'background-opacity': 1 });
        break;

      case 'raster':
        paint(layer, { 'raster-opacity': t.rasterOpacity });
        break;

      case 'hillshade':
        hide(layer);
        break;

      case 'fill-extrusion':
        hide(layer);
        break;

      case 'fill':
        // الگوی پایه (wood / wetland / pedestrian) رنگ پالت را عوض می کند و
        // در استایل آبی یا سپیا لکه سبز می گذارد؛ همه جا رنگ تخت می شود.
        if (layer.paint && layer.paint['fill-pattern']) delete layer.paint['fill-pattern'];

        if (src === 'building') {
          if (!t.showBuildings) {
            hide(layer);
          } else {
            paint(layer, {
              'fill-color': t.building,
              'fill-opacity': t.buildingOpacity,
              'fill-outline-color': t.buildingOutline
            });
          }
        } else if (src === 'water') {
          waterLayer = layer;
          paint(layer, {
            'fill-color': t.water,
            'fill-opacity': 1,
            'fill-outline-color': t.coast
          });
        } else if (src === 'aeroway' || src === 'transportation') {
          // باند فرودگاه و اسکله: سنگفرش روشن، نه آب و نه چمن.
          paint(layer, {
            'fill-color': t.pavement,
            'fill-opacity': 1,
            'fill-outline-color': t.pavement
          });
        } else if (src === 'landcover' || src === 'landuse' || src === 'park') {
          const green = src === 'park' || /wood|grass|park|scrub|forest|meadow|golf|pitch|cemetery|wetland|garden/i.test(layer.id);
          const residential = /residential/i.test(layer.id);
          const fill = green ? t.park : residential ? t.residential || t.land : t.land;
          paint(layer, {
            'fill-color': fill,
            'fill-opacity': 1,
            // بدون این، outline سبز استایل پایه روی پالت آبی و سپیا می ماند.
            'fill-outline-color': fill
          });
        } else {
          paint(layer, {
            'fill-color': t.land,
            'fill-opacity': 1,
            'fill-outline-color': t.land
          });
        }
        break;

      case 'line':
        if (src === 'boundary') {
          paint(layer, {
            'line-color': t.boundary,
            'line-opacity': t.boundaryOpacity != null ? t.boundaryOpacity : 1
          });
          if (t.dash) paint(layer, { 'line-dasharray': t.dash });
        } else if (src === 'waterway') {
          paint(layer, { 'line-color': t.labelWater, 'line-opacity': 0.9 });
        } else if (src === 'aeroway') {
          paint(layer, { 'line-color': t.pavement, 'line-opacity': 0.9 });
        } else if (src === 'park') {
          paint(layer, { 'line-color': t.park, 'line-opacity': 0.9 });
        } else if (isRoadish(layer)) {
          paintRoad(layer, t);
        } else {
          hide(layer);
        }
        break;

      case 'symbol':
        paintSymbol(layer, t);
        break;

      default:
        break;
    }
  }

  addCoast(style, t, waterLayer);
  addCountryRoads(style, t);
  addMinorCasings(style, t);

  return style;
}

/** جاده ها: ریل، اسکله، casing و fill؛ رنگ بر اساس class خود feature. */
function paintRoad(layer, t) {
  const id = layer.id.toLowerCase();

  if (/rail|transit/.test(id)) {
    if (/hatching|dashline/.test(id)) {
      // الگوی خط آهن روی خط اصلی؛ با رنگ یکسان به هم می چسبد و لکه می شود.
      hide(layer);
      return;
    }
    paint(layer, { 'line-color': t.rail, 'line-opacity': 0.6 });
    return;
  }

  if (/pier|ferry/.test(id)) {
    paint(layer, { 'line-color': t.pavement, 'line-opacity': 0.9 });
    return;
  }

  if (/one_?way|arrow/.test(id)) {
    hide(layer);
    return;
  }

  if (/casing/.test(id)) {
    paint(layer, { 'line-color': t.roads.casing, 'line-opacity': 1 });
    return;
  }

  if (/subtle/.test(id)) {
    // خط راهنمای جاده در زوم کم؛ عرض پایه در بعضی استایل ها صفر است، پس
    // یک رمپ کوچک تضمین می کند در نمای کشور هم دیده شود.
    paint(layer, {
      'line-color': roadColors(t),
      'line-width': ['interpolate', ['linear'], ['zoom'], 0, 0.6, 4, 0.9, 6, 1.4, 8, 2.2],
      'line-opacity': 0.9
    });
    return;
  }

  paint(layer, {
    'line-color': roadColors(t),
    'line-opacity': /path|pedestrian|steps/.test(id) ? 0.75 : 1
  });
}

/** برچسب ها: نام مکان، نام خیابان و نام آب؛ بقیه آیکون ها روی کارت حذف. */
function paintSymbol(layer, t) {
  const src = sourceLayer(layer);
  const hasText = Boolean(layer.layout && layer.layout['text-field']);

  if (!hasText || NOISE_SYMBOL.test(layer.id)) {
    hide(layer);
    return;
  }

  if (src === 'place') {
    const kind = placeKind(layer.id);
    if (layer.layout && layer.layout['icon-image']) {
      // استایل dark به آیکون «circle-11» ارجاع می دهد در حالی که sprite
      // کلید «circle_11» دارد؛ همان کلید درست را می گذاریم.
      layout(layer, { 'icon-image': fixBrokenCircleIcon(layer.layout['icon-image']) });
    }
    paint(layer, {
      'text-color': t.label,
      'text-halo-color': t.labelHalo,
      'text-halo-width': 1.6,
      'text-opacity': 1,
      'icon-opacity': 0.9
    });
    layout(layer, { 'text-size': PLACE_SIZE[kind] || PLACE_SIZE.city });
    // استایل dark نام شهر بزرگ را بعد از زوم ۱۲ خاموش می کند؛ روی کارت
    // زوم ۱۳ همان جایی است که نام شهر باید دیده شود.
    if ((kind === 'city' || kind === 'capital') && typeof layer.maxzoom === 'number') {
      layer.maxzoom = Math.max(layer.maxzoom, 18);
    }
    return;
  }

  if (src === 'transportation_name') {
    paint(layer, {
      'text-color': t.labelStreet,
      'text-halo-color': t.labelHalo,
      'text-halo-width': 1.1,
      'text-opacity': 0.95
    });
    layout(layer, {
      'text-size': ['interpolate', ['linear'], ['zoom'], 12, 10.5, 15, 11.5, 18, 13]
    });
    return;
  }

  if (src === 'water_name') {
    paint(layer, {
      'text-color': t.labelWater,
      'text-halo-color': t.labelHalo,
      'text-halo-width': 1.2,
      'text-opacity': 0.95
    });
    layout(layer, {
      'text-size': ['interpolate', ['linear'], ['zoom'], 5, 10.5, 9, 12, 13, 13]
    });
    return;
  }

  hide(layer);
}

/** خط ساحلی نازک بالای آب؛ خشکی و آب را حتی با اختلاف روشنایی کم جدا می کند. */
function addCoast(style, t, waterLayer) {
  if (!t.coast) return;
  if (style.layers.some((layer) => layer.id === 'qsl-coast')) return;

  const source = (waterLayer && waterLayer.source) || 'openmaptiles';
  const at = waterLayer ? style.layers.indexOf(waterLayer) : -1;

  style.layers.splice(at < 0 ? 1 : at + 1, 0, {
    id: 'qsl-coast',
    type: 'line',
    source,
    'source-layer': 'water',
    paint: {
      'line-color': t.coast,
      'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.4, 7, 0.7, 11, 1.0, 15, 1.3],
      'line-opacity': 0.9
    }
  });
}

/**
 * در نمای کشور (z3..z8) استایل liberty عرض motorway را از صفر شروع می کند و
 * تقریبا هیچ جاده ای رسم نمی شود؛ استایل dark هم فقط motorway را نشان می دهد.
 * سه لایه نازک جاده زیر اولین symbol تزریق می شود تا در z5 شبکه اصلی راه ها
 * در هر هفت look دیده شود. از z9 به بعد خاموش می شوند و عرض اصلی استایل
 * برمی گردد.
 */
function addCountryRoads(style, t) {
  if (style.layers.some((layer) => layer.id === 'qsl-road-motorway-low')) return;

  const roadLayer = style.layers.find(
    (layer) => layer.type === 'line' && sourceLayer(layer) === 'transportation'
  );
  const source = (roadLayer && roadLayer.source) || 'openmaptiles';
  const at = style.layers.findIndex((layer) => layer.type === 'symbol');

  const classes = (values) => [
    'all',
    ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false],
    ['match', ['get', 'class'], values, true, false]
  ];

  const layers = [
    {
      id: 'qsl-road-motorway-low',
      type: 'line',
      source,
      'source-layer': 'transportation',
      maxzoom: 9,
      filter: classes(['motorway']),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': t.roads.motorway,
        'line-width': ['interpolate', ['linear'], ['zoom'], 0, 0, 3, 0.5, 5, 1.4, 7, 2.3, 9, 3.2],
        'line-opacity': 1
      }
    },
    {
      id: 'qsl-road-major-low',
      type: 'line',
      source,
      'source-layer': 'transportation',
      maxzoom: 9,
      filter: classes(['trunk', 'primary']),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': t.roads.major,
        'line-width': ['interpolate', ['linear'], ['zoom'], 0, 0, 3, 0.35, 5, 1.0, 7, 1.8, 9, 2.6],
        'line-opacity': 1
      }
    },
    {
      id: 'qsl-road-secondary-low',
      type: 'line',
      source,
      'source-layer': 'transportation',
      maxzoom: 9,
      filter: classes(['secondary', 'tertiary']),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': t.roads.secondary,
        'line-width': ['interpolate', ['linear'], ['zoom'], 0, 0, 4, 0.25, 6, 0.7, 9, 1.6],
        'line-opacity': 1
      }
    }
  ];

  const index = at < 0 ? style.layers.length : at;
  // به ترتیب از بالا به پایین گذاشته می شوند تا motorway بالای بقیه بماند.
  for (const layer of layers) style.layers.splice(index, 0, layer);
}

/**
 * استایل های dark و positron برای خیابان های فرعی casing ندارند و جاده در
 * زوم شهر یک رگه یک پیکسلی است. یک casing هم رنگ و کمی پهن تر زیر همان لایه
 * تزریق می شود. اگر استایل خودش casing دارد (liberty) دست نمی زنیم.
 */
function addMinorCasings(style, t) {
  if (!t.roads || !t.roads.casing) return;

  const additions = [];

  for (const layer of style.layers) {
    if (layer.type !== 'line' || sourceLayer(layer) !== 'transportation') continue;

    const id = layer.id;
    if (/casing|subtle|rail|pier|ferry|path|pedestrian|link/i.test(id)) continue;
    if (!/minor|street|service/i.test(id)) continue;

    const hasCasing = style.layers.some(
      (other) => other.id === `${id}_casing` || other.id === id.replace(/_inner$/, '_casing')
    );
    if (hasCasing) continue;

    const baseWidth = layer.paint && layer.paint['line-width'];
    const width =
      typeof baseWidth === 'number'
        ? baseWidth + 1.5
        : baseWidth
          ? ['+', baseWidth, 1.5]
          : 2.5;

    additions.push({
      before: layer,
      layer: {
        id: `qsl-case-${id}`,
        type: 'line',
        source: layer.source,
        'source-layer': 'transportation',
        minzoom: layer.minzoom,
        filter: layer.filter,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': t.roads.casing,
          'line-width': width,
          'line-opacity': 1
        }
      }
    });
  }

  for (const addition of additions) {
    const index = style.layers.indexOf(addition.before);
    style.layers.splice(index < 0 ? style.layers.length : index, 0, addition.layer);
  }
}

// ---------------------------------------------------------------------------
// looks
// ---------------------------------------------------------------------------

/** شب و طلا: پایه تیره، جاده های خاکستری طلایی، ساحل و مرز طلایی، برچسب روشن. */
export function recolorNightGold(style) {
  return recolor(style, NIGHT_GOLD);
}

/** کاغذ قدیمی: کرم گرم، casing قهوه ای، جاده روشن تر از خشکی، مرز خط چین. */
export function recolorPaper(style) {
  return recolor(style, PAPER);
}

/** نقشه برجسته: سایه نقش برجسته واقعی، جاده نازک، برچسب تیره. */
export function recolorRelief(style) {
  return recolor(style, RELIEF);
}

/** خط ساده: مرکب تیره روی سفید، آب با لایه رقیق و خط ساحلی، جاده های خاکستری. */
export function recolorMono(style) {
  return recolor(style, MONO);
}

/** روز روشن: نقشه روشن و تمیز با آب آبی و جاده های سفید. */
export function recolorDaylight(style) {
  return recolor(style, DAYLIGHT);
}

/** طرح مهندسی: زمینه آبی عمیق با خطوط فیروزه ای. */
export function recolorBlueprint(style) {
  return recolor(style, BLUEPRINT);
}

/** کاغذ سپیا: کاغذ کهنه با مرکب قهوه ای. */
export function recolorSepia(style) {
  return recolor(style, SEPIA);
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
        'hillshade-exaggeration': 0.42,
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
    baseStyleUrl: STYLE_LIBERTY,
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
  },
  {
    id: 'daylight',
    label: 'روز روشن',
    cardTheme: 'paper',
    baseStyleUrl: STYLE_POSITRON,
    recolor: recolorDaylight
  },
  {
    id: 'blueprint',
    label: 'طرح مهندسی',
    cardTheme: 'night-gold',
    baseStyleUrl: STYLE_LIBERTY,
    recolor: recolorBlueprint
  },
  {
    id: 'sepia',
    label: 'کاغذ سپیا',
    cardTheme: 'paper',
    baseStyleUrl: STYLE_LIBERTY,
    recolor: recolorSepia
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
 * accent روی خط و نقطه، halo پشت متن.
 */
const ACCENTS = {
  'night-gold': { accent: '#e2ba6a', halo: '#101821' },
  paper: { accent: '#7a4f2a', halo: '#f8f1e2' },
  relief: { accent: '#6b4423', halo: '#ece5d3' },
  mono: { accent: '#2c3237', halo: '#fbfaf6' },
  daylight: { accent: '#1f6f8b', halo: '#ffffff' },
  blueprint: { accent: '#8fe9ff', halo: '#061a2b' },
  sepia: { accent: '#7a4a22', halo: '#ecdcb9' }
};

export function lookAccent(lookId) {
  return ACCENTS[lookId] || ACCENTS[DEFAULT_LOOK_ID];
}
