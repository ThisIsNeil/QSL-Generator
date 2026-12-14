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
    secondary: '#6f7a86',
    minor: '#59636e',
    service: '#4a545e',
    path: '#3f4852'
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
// SnazzyMaps + QGIS palettes
// ---------------------------------------------------------------------------

/** Fill in the token fields the palette helper leaves to defaults. */
function extendedPalette(t) {
  return {
    background: t.land,
    park: t.land,
    residential: t.land,
    pavement: t.land,
    building: t.land,
    buildingOutline: t.land,
    buildingOpacity: 0.7,
    showBuildings: false,
    boundary: t.coast,
    dash: null,
    rasterOpacity: 0,
    rail: t.roads.secondary,
    labelHalo: t.land,
    labelStreet: t.label,
    labelWater: t.water,
    ...t
  };
}

// --- SnazzyMaps (palette extracted from each style's Google Maps JSON) ---

/** ARRRRF: warm paper land, pale cyan water, white streets. */
const ARRRRF = extendedPalette({
  land: '#efebe2',
  water: '#a5d7e0',
  coast: 'rgba(0,176,190,0.70)',
  park: '#bad294',
  residential: '#ece7de',
  pavement: '#e6e2d9',
  building: '#e3dfd5',
  buildingOutline: '#d4cfc4',
  showBuildings: true,
  boundary: 'rgba(0,160,172,0.38)',
  roads: {
    casing: '#d8d4ca',
    motorway: '#ffffff',
    major: '#ffffff',
    secondary: '#f7f7f7',
    minor: '#fbfbfb',
    service: '#f3f3f3',
    path: '#e8e8e8'
  },
  rail: '#c2bfb7',
  label: '#4a4a4a',
  labelStreet: '#8a8a8a',
  labelWater: '#3e7e88'
});

/** Midnight Commander: deep navy land, black water and Tron-teal edges. */
const MIDNIGHT_COMMANDER = extendedPalette({
  land: '#08304b',
  water: '#021019',
  coast: 'rgba(42,138,153,0.80)',
  park: '#0c4152',
  residential: '#0a344f',
  pavement: '#0b3d56',
  building: '#0c4152',
  buildingOutline: 'rgba(20,75,83,0.85)',
  buildingOpacity: 0.9,
  boundary: 'rgba(20,75,83,0.90)',
  roads: {
    casing: '#0b434f',
    motorway: '#0b434f',
    major: '#0a3d51',
    secondary: '#0d4758',
    minor: '#0a3646',
    service: '#093141',
    path: '#082f3d'
  },
  rail: '#146474',
  label: '#ffffff',
  labelHalo: '#000000',
  labelStreet: '#d7f2f5',
  labelWater: '#7bb7c2'
});

/** Xemeneies Pou: pale grey canvas with orange roads and orange place labels. */
const XEMENEIES_POU = extendedPalette({
  land: '#f4f4f4',
  water: '#dfe5e8',
  coast: 'rgba(201,183,166,0.90)',
  park: '#f3dbc8',
  residential: '#f2f0ee',
  pavement: '#ede7e2',
  building: '#f0e7df',
  buildingOutline: '#e3d5ca',
  showBuildings: true,
  boundary: 'rgba(243,146,71,0.60)',
  roads: {
    casing: '#f3dbc8',
    motorway: '#f39247',
    major: '#ff6f00',
    secondary: '#f6a55c',
    minor: '#f3dbc8',
    service: '#f5e4d6',
    path: '#f3dbc8'
  },
  rail: '#d6c4b5',
  label: '#c96c25',
  labelStreet: '#6a6a6a',
  labelWater: '#7b8c99'
});

/** AI Map: dark blue land, electric blue roads and black water. */
const AI_MAP = extendedPalette({
  land: '#134678',
  water: '#222222',
  coast: 'rgba(0,133,231,0.90)',
  park: '#0c2f52',
  residential: '#11416e',
  pavement: '#124575',
  building: '#175492',
  buildingOutline: 'rgba(0,133,231,0.45)',
  boundary: 'rgba(0,133,231,0.80)',
  roads: {
    casing: '#0b2c4e',
    motorway: '#0085e7',
    major: '#0076cf',
    secondary: '#175492',
    minor: '#123c61',
    service: '#0f3355',
    path: '#0d2d4c'
  },
  rail: '#175492',
  label: '#ffffff',
  labelHalo: '#000000',
  labelStreet: '#9fd0ff',
  labelWater: '#8a9aa8'
});

/** gz map: pale mint land and teal water with white roads. */
const GZ_MAP = extendedPalette({
  land: '#e0efef',
  water: '#7dcdcd',
  coast: 'rgba(78,159,159,0.90)',
  park: '#c0e8e8',
  residential: '#dcecec',
  pavement: '#d5e9e9',
  building: '#cbe3e3',
  buildingOutline: '#b6d7d7',
  showBuildings: true,
  boundary: 'rgba(179,214,214,0.90)',
  roads: {
    casing: '#c9e3e3',
    motorway: '#ffffff',
    major: '#f7ffff',
    secondary: '#ffffff',
    minor: '#f4fbfb',
    service: '#eff8f8',
    path: '#e6f4f4'
  },
  rail: '#4a7c7c',
  label: '#2f4f4f',
  labelStreet: '#5e7a7a',
  labelWater: '#2f6f6f'
});

/** Blue Track: near-black navy with a cyan motorway track. */
const BLUE_TRACK = extendedPalette({
  land: '#082536',
  water: '#041520',
  coast: 'rgba(18,225,228,0.55)',
  park: '#0c3344',
  residential: '#0a2a3d',
  pavement: '#0b2d40',
  building: '#0c3145',
  buildingOutline: 'rgba(18,225,228,0.25)',
  boundary: 'rgba(18,225,228,0.35)',
  roads: {
    casing: '#061a26',
    motorway: '#12e1e4',
    major: '#0f9db0',
    secondary: '#0b5f72',
    minor: '#083d4e',
    service: '#073241',
    path: '#062c39'
  },
  rail: '#0a4a5c',
  label: '#cfe9ee',
  labelHalo: '#041520',
  labelStreet: '#9ccbd5',
  labelWater: '#7ab8c8'
});

/** Harsh Bandra: clean minimal light map, muted rail and water. */
const HARSH_BANDRA = extendedPalette({
  land: '#f2f2ef',
  water: '#b7d9e6',
  coast: 'rgba(127,166,184,0.90)',
  park: '#cfe8c4',
  residential: '#efefec',
  pavement: '#e9e9e6',
  building: '#e7e7e2',
  buildingOutline: '#d9d9d4',
  showBuildings: true,
  boundary: 'rgba(216,216,216,0.95)',
  roads: {
    casing: '#d0d4d6',
    motorway: '#f6d365',
    major: '#fbe7b0',
    secondary: '#ffffff',
    minor: '#ffffff',
    service: '#f7f7f5',
    path: '#e8ebe8'
  },
  rail: '#aeaeae',
  label: '#5c5c5c',
  labelStreet: '#8a8a8a',
  labelWater: '#7fa6b8'
});

/** Le Mans: light grey land, sky-blue roads and racing-red labels. */
const LE_MANS = extendedPalette({
  land: '#e6e5e4',
  water: '#b7dce8',
  coast: 'rgba(101,168,196,0.90)',
  park: '#a7e095',
  residential: '#e3e1df',
  pavement: '#dedcd9',
  building: '#dcd9d7',
  buildingOutline: '#cfcbc8',
  showBuildings: true,
  boundary: 'rgba(206,66,45,0.45)',
  roads: {
    casing: '#ffffff',
    motorway: '#4b97b8',
    major: '#65a8c4',
    secondary: '#7bb6cd',
    minor: '#93c3d6',
    service: '#a3ccdb',
    path: '#cfe2e8'
  },
  rail: '#8f9fa4',
  label: '#ce422d',
  labelHalo: '#ffffff',
  labelStreet: '#ce422d',
  labelWater: '#4386a3'
});

/** nueva rojea: grayscale city with red labels, grey water and brick parks. */
const NUEVA_ROJEA = extendedPalette({
  land: '#ededed',
  water: '#434343',
  coast: 'rgba(67,67,67,0.85)',
  park: '#b74a4a',
  residential: '#e8e8e8',
  pavement: '#e2e2e2',
  building: '#e0e0e0',
  buildingOutline: '#cfcfcf',
  buildingOpacity: 0.8,
  showBuildings: true,
  boundary: 'rgba(0,0,0,0.55)',
  roads: {
    casing: '#9e9e9e',
    motorway: '#6e6e6e',
    major: '#858585',
    secondary: '#b0b0b0',
    minor: '#ffffff',
    service: '#f7f7f7',
    path: '#d9d9d9'
  },
  rail: '#8a8a8a',
  label: '#c91616',
  labelHalo: '#ffffff',
  labelStreet: '#db4a4a',
  labelWater: '#f2f2f2'
});

/** THIS ONE TO USE: navy land, coral roads and peach water. */
const CORAL_SUNSET = extendedPalette({
  land: '#2b3f57',
  water: '#f3b191',
  coast: 'rgba(245,95,119,0.85)',
  park: '#6c5b7b',
  residential: '#304660',
  pavement: '#344b66',
  building: '#6c5b7b',
  buildingOutline: 'rgba(245,95,119,0.40)',
  buildingOpacity: 0.75,
  boundary: 'rgba(255,255,255,0.60)',
  roads: {
    casing: '#223247',
    motorway: '#f55f77',
    major: '#f55f77',
    secondary: '#e5586f',
    minor: '#d24f66',
    service: '#b8475d',
    path: '#a03f54'
  },
  rail: '#6c5b7b',
  label: '#ffffff',
  labelHalo: '#2b3f57',
  labelStreet: '#ffe3e6',
  labelWater: '#5c2c2c'
});

/** Generic gmap: the familiar pale Google map with yellow highways. */
const GENERIC_GMAP = extendedPalette({
  land: '#f5f5f2',
  water: '#aadaff',
  coast: 'rgba(74,122,155,0.85)',
  park: '#c5e8c5',
  residential: '#f2f2ef',
  pavement: '#eeeeeb',
  building: '#e8e8e3',
  buildingOutline: '#dadad5',
  showBuildings: true,
  boundary: 'rgba(184,184,184,0.95)',
  roads: {
    casing: '#d5d5d2',
    motorway: '#ffd866',
    major: '#ffe082',
    secondary: '#ffffff',
    minor: '#ffffff',
    service: '#f8f8f6',
    path: '#e9e9e6'
  },
  rail: '#b5b5b5',
  label: '#3c4043',
  labelStreet: '#5f6368',
  labelWater: '#4a7a9b'
});

/** Kane Map Style: pale grey land, blue water and red highways. */
const KANE_MAP = extendedPalette({
  land: '#f2f2f2',
  water: '#6fb1c8',
  coast: 'rgba(36,55,70,0.75)',
  park: '#dcece8',
  residential: '#eeeeee',
  pavement: '#e9e9e9',
  building: '#e6e6e6',
  buildingOutline: '#d7d7d7',
  showBuildings: true,
  boundary: 'rgba(36,55,70,0.55)',
  roads: {
    casing: '#d4d4d4',
    motorway: '#cf112c',
    major: '#a6a6a6',
    secondary: '#bdbdbd',
    minor: '#d6d6d6',
    service: '#e2e2e2',
    path: '#e8e8e8'
  },
  rail: '#9a9a9a',
  label: '#243746',
  labelHalo: '#ffffff',
  labelStreet: '#44576a',
  labelWater: '#244b5e'
});

/** Elevation: monochrome terrain with an orange highway accent. */
const ELEVATION = extendedPalette({
  land: '#e3e1dc',
  water: '#cfd3d4',
  coast: 'rgba(107,117,120,0.85)',
  park: '#c9cebc',
  residential: '#dedcd7',
  pavement: '#d8d6d1',
  building: '#dad8d3',
  buildingOutline: '#cbc8c2',
  boundary: 'rgba(86,83,77,0.55)',
  roads: {
    casing: '#c4c1ba',
    motorway: '#ffaa00',
    major: '#d9b25c',
    secondary: '#c9c7c2',
    minor: '#d6d4cf',
    service: '#e0ded9',
    path: '#cfcdc7'
  },
  rail: '#b3b0aa',
  label: '#2e2d2b',
  labelHalo: '#f5f3ee',
  labelStreet: '#56534d',
  labelWater: '#6b7578'
});

// --- QGIS styles (patterns simulate the polygon fills from the QML files) ---

/** Digital Rain: black screen with bright green code columns on land. */
const QGIS_DIGITAL_RAIN = extendedPalette({
  land: '#020b04',
  water: '#000000',
  coast: 'rgba(37,255,0,0.70)',
  park: '#03140a',
  residential: '#020d05',
  pavement: '#031008',
  building: '#04170a',
  boundary: 'rgba(37,255,0,0.45)',
  roads: {
    casing: '#02140a',
    motorway: '#25ff00',
    major: '#00d84a',
    secondary: '#00a33a',
    minor: '#006b28',
    service: '#00461c',
    path: '#003314'
  },
  rail: '#0a5a1e',
  label: '#b6ffb0',
  labelHalo: '#000000',
  labelStreet: '#5dff5d',
  labelWater: '#2f9a3c',
  pattern: { kind: 'digital-rain', imageId: 'qsl-pat-qgis-digital-rain', target: 'land' }
});

/** Zebra: diagonal ink hatching over white land. */
const QGIS_ZEBRA = extendedPalette({
  land: '#ffffff',
  water: '#f8f6fb',
  coast: 'rgba(17,17,17,0.95)',
  park: '#f2edf5',
  residential: '#ffffff',
  pavement: '#fafafa',
  building: '#eeeeee',
  boundary: 'rgba(17,17,17,0.65)',
  coastWidth: 1.5,
  roads: {
    casing: '#111111',
    motorway: '#8d5a99',
    major: '#5e3b66',
    secondary: '#333333',
    minor: '#555555',
    service: '#777777',
    path: '#999999'
  },
  rail: '#8d5a99',
  label: '#111111',
  labelHalo: '#ffffff',
  labelStreet: '#333333',
  labelWater: '#6b4f73',
  pattern: { kind: 'zebra', imageId: 'qsl-pat-qgis-zebra', target: 'land' }
});

/** Qlimt: white background with a tile of red, yellow, blue and grey patches. */
const QGIS_QLIMT = extendedPalette({
  land: '#ffffff',
  water: '#ffffff',
  coast: 'rgba(50,55,150,0.90)',
  park: '#e5ce9c',
  residential: '#ffffff',
  pavement: '#ffffff',
  building: '#e5ce9c',
  boundary: 'rgba(50,55,150,0.65)',
  roads: {
    casing: '#ffffff',
    motorway: '#323796',
    major: '#ca2222',
    secondary: '#ab933c',
    minor: '#a5aaa0',
    service: '#e5ce9c',
    path: '#d9d3c2'
  },
  rail: '#a5aaa0',
  label: '#323796',
  labelHalo: '#ffffff',
  labelStreet: '#5a5f9e',
  labelWater: '#6b7f9c',
  pattern: { kind: 'qlimt', imageId: 'qsl-pat-qgis-qlimt', target: 'land' }
});

/** Qartoon: pastel land and pink water with thick black cartoon outlines. */
const QGIS_QARTOON = extendedPalette({
  land: '#e6f1f5',
  water: '#f19aa5',
  coast: 'rgba(17,17,17,0.95)',
  park: '#d5ecdf',
  residential: '#e9f0f4',
  pavement: '#f1f5f7',
  building: '#ffffff',
  buildingOutline: '#111111',
  buildingOpacity: 0.85,
  showBuildings: true,
  boundary: 'rgba(17,17,17,0.80)',
  coastWidth: 2,
  roads: {
    casing: '#111111',
    motorway: '#ffffff',
    major: '#ffffff',
    secondary: '#ffffff',
    minor: '#f4f4f4',
    service: '#f4f4f4',
    path: '#eaeaea'
  },
  rail: '#111111',
  label: '#111111',
  labelHalo: '#ffffff',
  labelStreet: '#222222',
  labelWater: '#6d3540',
  pattern: { kind: 'qartoon', imageId: 'qsl-pat-qgis-qartoon', target: 'land' }
});

/** Pencilish: cream paper with fine graphite grain on land. */
const QGIS_PENCILISH = extendedPalette({
  land: '#f4efe6',
  water: '#e7e0d2',
  coast: 'rgba(43,43,43,0.85)',
  park: '#eee8dc',
  residential: '#f2ece2',
  pavement: '#efe9df',
  building: '#ebe4d8',
  boundary: 'rgba(35,35,35,0.55)',
  roads: {
    casing: '#b9b2a5',
    motorway: '#5a554d',
    major: '#7b7469',
    secondary: '#a39b8e',
    minor: '#c9c2b5',
    service: '#d7d0c3',
    path: '#ded7ca'
  },
  rail: '#9b9488',
  label: '#2d2b27',
  labelHalo: '#f4efe6',
  labelStreet: '#5e5a52',
  labelWater: '#6f675a',
  pattern: { kind: 'pencilish', imageId: 'qsl-pat-qgis-pencilish', target: 'land' }
});

/** Kenya Olympic Kit: mint, maroon and orange hexagon tiling on land. */
const QGIS_KENYA_KIT = extendedPalette({
  land: '#ffffff',
  water: '#ffffff',
  coast: 'rgba(35,35,35,0.85)',
  park: '#e6f0e9',
  residential: '#ffffff',
  pavement: '#ffffff',
  building: '#eeeeee',
  boundary: 'rgba(35,35,35,0.65)',
  roads: {
    casing: '#ffffff',
    motorway: '#ae5259',
    major: '#fd916c',
    secondary: '#c97f6a',
    minor: '#d9b9ae',
    service: '#ead9d2',
    path: '#f2eae6'
  },
  rail: '#acd5b9',
  label: '#232323',
  labelHalo: '#ffffff',
  labelStreet: '#4b4b4b',
  labelWater: '#4b6f7a',
  pattern: { kind: 'kenya-kit', imageId: 'qsl-pat-qgis-kenya-kit', target: 'land' }
});

/** Dormido markers: concentric black and white circles on cream land. */
const QGIS_DORMIDO = extendedPalette({
  land: '#f4efe6',
  water: '#ece5d8',
  coast: 'rgba(17,17,17,0.85)',
  park: '#eee8dc',
  residential: '#f4efe6',
  pavement: '#f0eae0',
  building: '#ece5d9',
  boundary: 'rgba(35,35,35,0.55)',
  roads: {
    casing: '#c4bdb0',
    motorway: '#111111',
    major: '#333333',
    secondary: '#666666',
    minor: '#999999',
    service: '#b3b3b3',
    path: '#cccccc'
  },
  rail: '#8c8579',
  label: '#1f1f1f',
  labelHalo: '#f4efe6',
  labelStreet: '#55514a',
  labelWater: '#6b6458',
  pattern: { kind: 'dormido', imageId: 'qsl-pat-qgis-dormido', target: 'land' }
});

/** Clock: repeated clock faces on pale blue-grey land with red accents. */
const QGIS_CLOCK = extendedPalette({
  land: '#eef2f7',
  water: '#ffffff',
  coast: 'rgba(35,35,35,0.85)',
  park: '#e4eaf0',
  residential: '#eef2f7',
  pavement: '#e9eef4',
  building: '#e4e9ef',
  buildingOutline: '#d2d8e1',
  showBuildings: true,
  boundary: 'rgba(35,35,35,0.55)',
  roads: {
    casing: '#232323',
    motorway: '#e72323',
    major: '#4a4a4a',
    secondary: '#777777',
    minor: '#999999',
    service: '#b5b5b5',
    path: '#d0d0d0'
  },
  rail: '#7c7c7c',
  label: '#1b1b1b',
  labelHalo: '#ffffff',
  labelStreet: '#4a4a4a',
  labelWater: '#5a7a99',
  pattern: { kind: 'clock', imageId: 'qsl-pat-qgis-clock', target: 'land' }
});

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
  const landPattern = Boolean(t.pattern && t.pattern.target === 'land');
  const waterPattern = Boolean(t.pattern && t.pattern.target === 'water');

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
          if (!t.showBuildings || landPattern) {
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
          if (waterPattern) paint(layer, { 'fill-pattern': t.pattern.imageId });
        } else if (src === 'aeroway' || src === 'transportation') {
          // باند فرودگاه و اسکله: سنگفرش روشن، نه آب و نه چمن.
          paint(layer, {
            'fill-color': t.pavement,
            'fill-opacity': 1,
            'fill-outline-color': t.pavement
          });
        } else if (src === 'landcover' || src === 'landuse' || src === 'park') {
          if (landPattern) {
            // لکه سبز و مسکونی نباید روی الگوی زمین را بپوشاند.
            hide(layer);
          } else {
            const green = src === 'park' || /wood|grass|park|scrub|forest|meadow|golf|pitch|cemetery|wetland|garden/i.test(layer.id);
            const residential = /residential/i.test(layer.id);
            const fill = green ? t.park : residential ? t.residential || t.land : t.land;
            paint(layer, {
              'fill-color': fill,
              'fill-opacity': 1,
              // بدون این، outline سبز استایل پایه روی پالت آبی و سپیا می ماند.
              'fill-outline-color': fill
            });
          }
        } else if (landPattern) {
          hide(layer);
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

  addLandPattern(style, t);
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

/**
 * لایه الگوی زمین برای look هایی که pattern.target آن ها land است. OpenMapTiles
 * پلیگون خشکی ندارد؛ یک دنیای GeoJSON زیر لایه های دیگر انداخته می شود و
 * لایه آب استایل پایه بعدا روی آن کشیده می شود.
 */
function addLandPattern(style, t) {
  if (!t.pattern || t.pattern.target !== 'land') return;
  if (style.layers.some((layer) => layer.id === 'qsl-land-pattern')) return;
  if (!style.sources) style.sources = {};

  style.sources['qsl-land'] = {
    type: 'geojson',
    data: {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [-180, -85.051129],
          [180, -85.051129],
          [180, 85.051129],
          [-180, 85.051129],
          [-180, -85.051129]
        ]]
      }
    }
  };

  const bgIndex = style.layers.findIndex((layer) => layer.type === 'background');
  const index = bgIndex >= 0 ? bgIndex + 1 : 0;
  style.layers.splice(index, 0, {
    id: 'qsl-land-pattern',
    type: 'fill',
    source: 'qsl-land',
    paint: {
      'fill-pattern': t.pattern.imageId,
      'fill-opacity': 1
    }
  });
}

/** خط ساحلی نازک بالای آب؛ خشکی و آب را حتی با اختلاف روشنایی کم جدا می کند. */
function addCoast(style, t, waterLayer) {
  if (!t.coast) return;
  if (style.layers.some((layer) => layer.id === 'qsl-coast')) return;

  const source = (waterLayer && waterLayer.source) || 'openmaptiles';
  const at = waterLayer ? style.layers.indexOf(waterLayer) : -1;
  const k = t.coastWidth || 1;
  const width = [
    'interpolate',
    ['linear'],
    ['zoom'],
    3,
    0.4 * k,
    7,
    0.7 * k,
    11,
    1.0 * k,
    15,
    1.3 * k
  ];

  style.layers.splice(at < 0 ? 1 : at + 1, 0, {
    id: 'qsl-coast',
    type: 'line',
    source,
    'source-layer': 'water',
    paint: {
      'line-color': t.coast,
      'line-width': width,
      'line-opacity': 0.9
    }
  });
}

/**
 * در نمای کشور (z3..z8) استایل liberty عرض motorway را از صفر شروع می کند و
 * تقریبا هیچ جاده ای رسم نمی شود؛ استایل dark هم فقط motorway را نشان می دهد.
 * سه لایه نازک جاده زیر اولین symbol تزریق می شود تا در z5 شبکه اصلی راه ها
 * در همه look ها دیده شود. از z9 به بعد خاموش می شوند و عرض اصلی استایل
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

const withPalette = (palette) => (style) => recolor(style, palette);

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
    cardTheme: 'sade',
    baseStyleUrl: STYLE_POSITRON,
    recolor: recolorMono
  },
  {
    id: 'daylight',
    label: 'روز روشن',
    cardTheme: 'sade',
    baseStyleUrl: STYLE_POSITRON,
    recolor: recolorDaylight
  },
  {
    id: 'blueprint',
    label: 'طرح مهندسی',
    cardTheme: 'turquoise',
    baseStyleUrl: STYLE_LIBERTY,
    recolor: recolorBlueprint
  },
  {
    id: 'sepia',
    label: 'کاغذ سپیا',
    cardTheme: 'sepia',
    baseStyleUrl: STYLE_LIBERTY,
    recolor: recolorSepia
  },
  // --- SnazzyMaps styles ---
  {
    id: 'arrrrf',
    label: 'ساحل فیروزه',
    cardTheme: 'sade',
    baseStyleUrl: STYLE_LIBERTY,
    recolor: withPalette(ARRRRF)
  },
  {
    id: 'midnight-commander',
    label: 'فرمانده شب',
    cardTheme: 'night-gold',
    baseStyleUrl: STYLE_DARK,
    recolor: withPalette(MIDNIGHT_COMMANDER)
  },
  {
    id: 'xemeneies-pou',
    label: 'دودکش',
    cardTheme: 'paper',
    baseStyleUrl: STYLE_LIBERTY,
    recolor: withPalette(XEMENEIES_POU)
  },
  {
    id: 'ai-map',
    label: 'هوش مصنوعی',
    cardTheme: 'night-gold',
    baseStyleUrl: STYLE_DARK,
    recolor: withPalette(AI_MAP)
  },
  {
    id: 'gz-map',
    label: 'نقشه سبزآبی',
    cardTheme: 'turquoise',
    baseStyleUrl: STYLE_LIBERTY,
    recolor: withPalette(GZ_MAP)
  },
  {
    id: 'blue-track',
    label: 'رد آبی',
    cardTheme: 'night-gold',
    baseStyleUrl: STYLE_DARK,
    recolor: withPalette(BLUE_TRACK)
  },
  {
    id: 'harsh-bandra',
    label: 'بندرا',
    cardTheme: 'sade',
    baseStyleUrl: STYLE_POSITRON,
    recolor: withPalette(HARSH_BANDRA)
  },
  {
    id: 'le-mans',
    label: 'لومان',
    cardTheme: 'paper',
    baseStyleUrl: STYLE_LIBERTY,
    recolor: withPalette(LE_MANS)
  },
  {
    id: 'nueva-rojea',
    label: 'قرمز نو',
    cardTheme: 'paper',
    baseStyleUrl: STYLE_LIBERTY,
    recolor: withPalette(NUEVA_ROJEA)
  },
  {
    id: 'coral-sunset',
    label: 'غروب مرجانی',
    cardTheme: 'night-gold',
    baseStyleUrl: STYLE_DARK,
    recolor: withPalette(CORAL_SUNSET)
  },
  {
    id: 'generic-gmap',
    label: 'گوگل کلاسیک',
    cardTheme: 'sade',
    baseStyleUrl: STYLE_POSITRON,
    recolor: withPalette(GENERIC_GMAP)
  },
  {
    id: 'kane-map-style',
    label: 'کین',
    cardTheme: 'sade',
    baseStyleUrl: STYLE_POSITRON,
    recolor: withPalette(KANE_MAP)
  },
  {
    id: 'elevation',
    label: 'ارتفاع',
    cardTheme: 'paper',
    baseStyleUrl: STYLE_LIBERTY,
    dem: true,
    recolor: withPalette(ELEVATION)
  },
  // --- QGIS-inspired patched styles ---
  {
    id: 'qgis-digital-rain',
    label: 'باران دیجیتال',
    cardTheme: 'night-gold',
    baseStyleUrl: STYLE_DARK,
    pattern: QGIS_DIGITAL_RAIN.pattern,
    recolor: withPalette(QGIS_DIGITAL_RAIN)
  },
  {
    id: 'qgis-zebra',
    label: 'گورخر',
    cardTheme: 'sade',
    baseStyleUrl: STYLE_POSITRON,
    pattern: QGIS_ZEBRA.pattern,
    recolor: withPalette(QGIS_ZEBRA)
  },
  {
    id: 'qgis-qlimt',
    label: 'کلیمت',
    cardTheme: 'paper',
    baseStyleUrl: STYLE_LIBERTY,
    pattern: QGIS_QLIMT.pattern,
    recolor: withPalette(QGIS_QLIMT)
  },
  {
    id: 'qgis-qartoon',
    label: 'کارتون',
    cardTheme: 'turquoise',
    baseStyleUrl: STYLE_LIBERTY,
    pattern: QGIS_QARTOON.pattern,
    recolor: withPalette(QGIS_QARTOON)
  },
  {
    id: 'qgis-pencilish',
    label: 'مداد',
    cardTheme: 'paper',
    baseStyleUrl: STYLE_POSITRON,
    pattern: QGIS_PENCILISH.pattern,
    recolor: withPalette(QGIS_PENCILISH)
  },
  {
    id: 'qgis-kenya-kit',
    label: 'المپیک کنیا',
    cardTheme: 'emerald',
    baseStyleUrl: STYLE_LIBERTY,
    pattern: QGIS_KENYA_KIT.pattern,
    recolor: withPalette(QGIS_KENYA_KIT)
  },
  {
    id: 'qgis-dormido',
    label: 'دورمیو',
    cardTheme: 'sade',
    baseStyleUrl: STYLE_POSITRON,
    pattern: QGIS_DORMIDO.pattern,
    recolor: withPalette(QGIS_DORMIDO)
  },
  {
    id: 'qgis-clock',
    label: 'ساعت',
    cardTheme: 'sade',
    baseStyleUrl: STYLE_POSITRON,
    pattern: QGIS_CLOCK.pattern,
    recolor: withPalette(QGIS_CLOCK)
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
  sepia: { accent: '#7a4a22', halo: '#ecdcb9' },
  arrrrf: { accent: '#00a6b0', halo: '#efebe2' },
  'midnight-commander': { accent: '#5fe0f0', halo: '#021019' },
  'xemeneies-pou': { accent: '#ff6f00', halo: '#ffffff' },
  'ai-map': { accent: '#34c6ff', halo: '#071a2e' },
  'gz-map': { accent: '#2c8c8c', halo: '#e0efef' },
  'blue-track': { accent: '#12e1e4', halo: '#041520' },
  'harsh-bandra': { accent: '#6c757d', halo: '#ffffff' },
  'le-mans': { accent: '#ce422d', halo: '#ffffff' },
  'nueva-rojea': { accent: '#e90303', halo: '#ffffff' },
  'coral-sunset': { accent: '#f55f77', halo: '#2b3f57' },
  'generic-gmap': { accent: '#1a73e8', halo: '#ffffff' },
  'kane-map-style': { accent: '#cf112c', halo: '#ffffff' },
  elevation: { accent: '#ffaa00', halo: '#f5f3ee' },
  'qgis-digital-rain': { accent: '#25ff00', halo: '#000000' },
  'qgis-zebra': { accent: '#8d5a99', halo: '#ffffff' },
  'qgis-qlimt': { accent: '#ca2222', halo: '#ffffff' },
  'qgis-qartoon': { accent: '#111111', halo: '#ffffff' },
  'qgis-pencilish': { accent: '#4a4640', halo: '#f4efe6' },
  'qgis-kenya-kit': { accent: '#ae5259', halo: '#ffffff' },
  'qgis-dormido': { accent: '#111111', halo: '#f4efe6' },
  'qgis-clock': { accent: '#e72323', halo: '#ffffff' }
};

export function lookAccent(lookId) {
  return ACCENTS[lookId] || ACCENTS[DEFAULT_LOOK_ID];
}
