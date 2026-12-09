// Theme tokens for the QSL card renderer, plus map style tokens.
// template.js reads THEMES; map-styles.js should read MAP_TOKENS.
// Every value is either a plain colour, an rgba() string, or a 0..1 number.
//
// قاعده ی خوانایی نقشه: هر لایه ای که روی عکس نقشه می افتد فقط برای جا دادن
// صفحه فاصله است. سایه و وینیت باید ملایم باشند، وگرنه جاده و نام خیابان زیر
// سه لایه تیره/روشن خفه می شود. پس mapWash معمولا صفر است و scrim فقط نوار
// پایین کادر را می گیرد.

export const THEME_IDS = ['night-gold', 'paper', 'sade', 'sepia', 'emerald', 'turquoise'];

export const THEME_LABELS = {
  'night-gold': 'شب و طلا',
  paper: 'کاغذ',
  sade: 'ساده',
  sepia: 'سپیا',
  emerald: 'زمرد',
  turquoise: 'فیروزه'
};

// The print template is always light: a dark card at A6 drinks ink.
// PRINT_BASE is merged under the theme, so print only ever tweaks accents.
// نقشه در چاپ حداکثر وضوح را دارد: هیچ واش و دانه ای روی نقشه نمی ماند.
export const PRINT_BASE = {
  bg: '#f7f1e3',
  bgGlow: '#fdf9ef',
  bgDeep: '#eee5d2',
  ink: '#191b20',
  inkMuted: '#52504a',
  inkFaint: '#85827a',
  accent: '#8a6320',
  accentDeep: '#63440f',
  accentWash: 'rgba(138,99,32,0.10)',
  hairline: 'rgba(25,27,32,0.22)',
  hairlineSoft: 'rgba(25,27,32,0.10)',
  plate: 'rgba(253,249,239,0.95)',
  plateStroke: 'rgba(25,27,32,0.16)',
  route: '#8a6320',
  routeCasing: 'rgba(255,252,244,0.60)',
  markerFill: '#191b20',
  markerStroke: '#f9f4e7',
  mapShadow: '#4a4436',
  mapHighlight: '#fffdf6',
  mapGrade: 'soft',
  mapSaturate: 0.62,
  mapWarm: { r: 0.02, g: 0.99, b: 0.945 },
  mapWash: '#f7f1e3',
  mapWashOpacity: 0.04,
  vignette: '#f7f1e3',
  vignetteOpacity: 0.16,
  scrimOpacity: 0.22,
  grainOpacity: 0
};

export const THEMES = {
  'night-gold': {
    id: 'night-gold',
    label: 'شب و طلا',

    bg: '#0b111a',
    bgGlow: '#18232f',
    bgDeep: '#080c12',
    surface: '#111a26',
    surfaceAlt: '#0c141e',

    ink: '#f4ede0',
    inkMuted: '#a49a89',
    inkFaint: '#717a86',

    accent: '#e2ba6a',
    accentDeep: '#a87c36',
    accentWash: 'rgba(226,186,106,0.14)',

    hairline: 'rgba(226,186,106,0.22)',
    hairlineSoft: 'rgba(240,232,214,0.09)',

    plate: 'rgba(9,13,19,0.90)',
    plateStroke: 'rgba(226,186,106,0.30)',

    route: '#ffd98c',
    // casing روشنایی خط مسیر را روی نقشه تیره تضمین می کند.
    routeCasing: 'rgba(6,10,16,0.55)',
    markerFill: '#f4ede0',
    markerStroke: '#0b111a',

    mapShadow: '#05080d',
    mapHighlight: '#c3a97e',
    mapGamma: 0.9,
    // duotone هر نقشه ای را به رمپ طلایی تبدیل می کرد و استایل انتخابی کاربر
    // در کارت دیده نمی شد؛ فقط کمی گرم و کمی کم رنگ می کنیم.
    mapGrade: 'soft',
    mapSaturate: 0.92,
    mapWarm: { r: 0.05, g: 1, b: 0.94 },
    mapWash: '#0d1722',
    mapWashOpacity: 0,

    vignette: '#070b11',
    vignetteOpacity: 0.22,
    scrimOpacity: 0.30,
    grainOpacity: 0.03,

    print: {
      accent: '#8a6320',
      accentDeep: '#63440f',
      accentWash: 'rgba(138,99,32,0.10)',
      route: '#8a6320',
      routeCasing: 'rgba(255,252,244,0.60)'
    }
  },

  paper: {
    id: 'paper',
    label: 'کاغذ',

    bg: '#f4ecdb',
    bgGlow: '#fdf8ee',
    bgDeep: '#e9dfc9',
    surface: '#faf4e8',
    surfaceAlt: '#f2e9d7',

    ink: '#1b1a16',
    inkMuted: '#57503f',
    inkFaint: '#877e6b',

    accent: '#9a6520',
    accentDeep: '#6d4413',
    accentWash: 'rgba(154,101,32,0.12)',

    hairline: 'rgba(27,26,22,0.20)',
    hairlineSoft: 'rgba(27,26,22,0.10)',

    plate: 'rgba(250,244,232,0.94)',
    plateStroke: 'rgba(27,26,22,0.16)',

    route: '#8f5c1c',
    routeCasing: 'rgba(255,251,242,0.62)',
    markerFill: '#1b1a16',
    markerStroke: '#faf4e8',

    mapShadow: '#4a4436',
    mapHighlight: '#fffaf0',
    mapGrade: 'soft',
    mapSaturate: 0.72,
    mapWarm: { r: 0.02, g: 0.99, b: 0.94 },
    mapWash: '#f4ecdb',
    mapWashOpacity: 0.04,

    vignette: '#efe5d2',
    vignetteOpacity: 0.14,
    scrimOpacity: 0.26,
    grainOpacity: 0.025,

    print: {
      accent: '#7c5016',
      route: '#7c5016'
    }
  },

  // ساده: تم تمیز و بی تزئین. کاغذ سفید، مرکب مشکی، یک خط نازک خاکستری.
  // هیچ دانه و وینیته ای ندارد؛ نقشه با تمام وضوح خودش دیده می شود.
  sade: {
    id: 'sade',
    label: 'ساده',

    bg: '#fbfbf9',
    bgGlow: '#ffffff',
    bgDeep: '#f0f0ec',
    surface: '#ffffff',
    surfaceAlt: '#f5f5f1',

    ink: '#12141a',
    inkMuted: '#565b62',
    inkFaint: '#8b9098',

    accent: '#2b3138',
    accentDeep: '#12141a',
    accentWash: 'rgba(43,49,56,0.05)',

    hairline: 'rgba(18,20,26,0.16)',
    hairlineSoft: 'rgba(18,20,26,0.08)',

    plate: 'rgba(255,255,255,0.94)',
    plateStroke: 'rgba(18,20,26,0.14)',

    route: '#12141a',
    routeCasing: 'rgba(255,255,255,0.82)',
    markerFill: '#12141a',
    markerStroke: '#ffffff',

    mapShadow: '#3c4046',
    mapHighlight: '#ffffff',
    mapGrade: 'soft',
    mapSaturate: 0.78,
    mapWarm: { r: 0.01, g: 1, b: 1 },
    mapWash: '#fbfbf9',
    mapWashOpacity: 0,

    vignette: '#ffffff',
    vignetteOpacity: 0,
    scrimOpacity: 0.18,
    grainOpacity: 0,

    print: {
      accent: '#2b3138',
      accentDeep: '#12141a',
      accentWash: 'rgba(43,49,56,0.06)',
      route: '#2b3138',
      routeCasing: 'rgba(255,255,255,0.85)'
    }
  },

  // سپیا: کاغذ کهنه، مرکب قهوه ای، تاکید برنزی.
  sepia: {
    id: 'sepia',
    label: 'سپیا',

    bg: '#efe1c4',
    bgGlow: '#f9eed9',
    bgDeep: '#dfcda9',
    surface: '#f6ebd6',
    surfaceAlt: '#ecdcc0',

    ink: '#2e2011',
    inkMuted: '#5d4a30',
    inkFaint: '#8c765a',

    accent: '#8a5a1e',
    accentDeep: '#5c3a0e',
    accentWash: 'rgba(138,90,30,0.12)',

    hairline: 'rgba(46,32,17,0.24)',
    hairlineSoft: 'rgba(46,32,17,0.11)',

    plate: 'rgba(246,235,214,0.94)',
    plateStroke: 'rgba(46,32,17,0.20)',

    route: '#7a4a16',
    routeCasing: 'rgba(250,240,220,0.66)',
    markerFill: '#2e2011',
    markerStroke: '#f7ecd6',

    mapShadow: '#4b3a22',
    mapHighlight: '#fff6e4',
    mapGrade: 'soft',
    mapSaturate: 0.64,
    mapWarm: { r: 0.03, g: 0.99, b: 0.93 },
    mapWash: '#efe1c4',
    mapWashOpacity: 0.05,

    vignette: '#dcc9a2',
    vignetteOpacity: 0.18,
    scrimOpacity: 0.26,
    grainOpacity: 0.045,

    print: {
      accent: '#7a4a16',
      accentDeep: '#4e2f08',
      accentWash: 'rgba(122,74,22,0.10)',
      route: '#7a4a16'
    }
  },

  // زمرد: جنگل تیره و برنج. تیره است ولی سرد نیست.
  emerald: {
    id: 'emerald',
    label: 'زمرد',

    bg: '#0a1a13',
    bgGlow: '#14261b',
    bgDeep: '#06120c',
    surface: '#0f2218',
    surfaceAlt: '#0b1c13',

    ink: '#f0ecdd',
    inkMuted: '#9fae9a',
    inkFaint: '#75856f',

    accent: '#d9b675',
    accentDeep: '#a3843f',
    accentWash: 'rgba(217,182,117,0.13)',

    hairline: 'rgba(217,182,117,0.22)',
    hairlineSoft: 'rgba(240,236,221,0.09)',

    plate: 'rgba(7,18,12,0.90)',
    plateStroke: 'rgba(217,182,117,0.30)',

    route: '#f2d79b',
    routeCasing: 'rgba(4,12,8,0.55)',
    markerFill: '#f0ecdd',
    markerStroke: '#0a1a13',

    mapShadow: '#04100a',
    mapHighlight: '#b9c4a4',
    mapGamma: 0.9,
    mapGrade: 'soft',
    mapSaturate: 0.90,
    mapWarm: { r: 0.03, g: 1, b: 0.95 },
    mapWash: '#0b1c13',
    mapWashOpacity: 0,

    vignette: '#05130c',
    vignetteOpacity: 0.22,
    scrimOpacity: 0.30,
    grainOpacity: 0.03,

    print: {
      accent: '#3f6a4a',
      accentDeep: '#284a33',
      accentWash: 'rgba(63,106,74,0.10)',
      route: '#3f6a4a',
      routeCasing: 'rgba(255,252,244,0.60)'
    }
  },

  // فیروزه: آبی نفتی عمیق و مرکب فیروزه ای؛ همخانواده ی نگاه «طرح مهندسی».
  turquoise: {
    id: 'turquoise',
    label: 'فیروزه',

    bg: '#07222b',
    bgGlow: '#0e3540',
    bgDeep: '#051a22',
    surface: '#0a2b35',
    surfaceAlt: '#082530',

    ink: '#e6f6f7',
    inkMuted: '#93b3b8',
    inkFaint: '#6c8f96',

    accent: '#6fe0e6',
    accentDeep: '#2f9aa3',
    accentWash: 'rgba(111,224,230,0.14)',

    hairline: 'rgba(111,224,230,0.22)',
    hairlineSoft: 'rgba(230,246,247,0.09)',

    plate: 'rgba(6,26,33,0.90)',
    plateStroke: 'rgba(111,224,230,0.30)',

    route: '#8ef0f4',
    routeCasing: 'rgba(4,16,22,0.55)',
    markerFill: '#e6f6f7',
    markerStroke: '#07222b',

    mapShadow: '#03141b',
    mapHighlight: '#9fd4d8',
    mapGamma: 0.9,
    mapGrade: 'soft',
    mapSaturate: 0.94,
    mapWarm: { r: 0.04, g: 1, b: 1 },
    mapWash: '#082530',
    mapWashOpacity: 0,

    vignette: '#04161d',
    vignetteOpacity: 0.22,
    scrimOpacity: 0.30,
    grainOpacity: 0.03,

    print: {
      accent: '#0d6371',
      accentDeep: '#084650',
      accentWash: 'rgba(13,99,113,0.10)',
      route: '#0d6371',
      routeCasing: 'rgba(255,252,244,0.60)'
    }
  }
};

// Tokens for the MapLibre style. Keys are suggestions to map-styles.js:
// land / water / park are flat fills, road is the main line colour,
// boundary is the admin stroke, label + labelHalo are symbol text.
// برای هر تم یک کلید هست تا هیچ مصرف کننده ای به پالت خالی نخورد.
export const MAP_TOKENS = {
  'night-gold': {
    background: '#0d141d',
    land: '#1b2733',
    water: '#0b1a26',
    park: '#16241c',
    boundary: 'rgba(226,186,106,0.20)',
    road: '#2a2f36',
    roadMinor: '#1b232d',
    label: '#c9bda4',
    labelHalo: 'rgba(8,12,18,0.90)'
  },
  paper: {
    background: '#efe6d3',
    land: '#f7f0e0',
    water: '#dfd3bb',
    park: '#e8e2ce',
    boundary: 'rgba(27,26,22,0.18)',
    road: '#cfc3a8',
    roadMinor: '#e2d8c2',
    label: '#5b5444',
    labelHalo: 'rgba(250,244,232,0.90)'
  },
  sade: {
    background: '#fbfbf9',
    land: '#fbfbf9',
    water: '#e7ebe8',
    park: '#f1f1ea',
    boundary: 'rgba(44,50,55,0.55)',
    road: '#9a958a',
    roadMinor: '#e3dfd5',
    label: '#2b3036',
    labelHalo: '#fbfaf6'
  },
  sepia: {
    background: '#e9dab8',
    land: '#e9dab8',
    water: '#a2b6a8',
    park: '#d8c79f',
    boundary: 'rgba(96,66,32,0.66)',
    road: '#f3dfb4',
    roadMinor: '#fbf1da',
    label: '#3f2a12',
    labelHalo: '#ecdcb9'
  },
  emerald: {
    background: '#13251a',
    land: '#13251a',
    water: '#08202a',
    park: '#1b3324',
    boundary: 'rgba(217,182,117,0.42)',
    road: '#2c3a2e',
    roadMinor: '#1e2b21',
    label: '#efe9d8',
    labelHalo: 'rgba(6,18,12,0.90)'
  },
  turquoise: {
    background: '#0a2236',
    land: '#0a2236',
    water: '#051827',
    park: '#0d2b3c',
    boundary: 'rgba(105,214,255,0.55)',
    road: '#6bd4f2',
    roadMinor: '#3f9cbb',
    label: '#d8f3ff',
    labelHalo: '#061a2b'
  }
};
