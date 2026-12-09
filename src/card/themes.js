// Theme tokens for the QSL card renderer, plus map style tokens.
// template.js reads THEMES; map-styles.js should read MAP_TOKENS.
// Every value is either a plain colour, an rgba() string, or a 0..1 number.

export const THEME_IDS = ['night-gold', 'paper'];

export const THEME_LABELS = {
  'night-gold': 'شب و طلا',
  paper: 'کاغذ'
};

// The print template is always light: a dark card at A6 drinks ink.
// PRINT_BASE is merged under the theme, so print only ever tweaks accents.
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
  plate: 'rgba(253,249,239,0.94)',
  plateStroke: 'rgba(25,27,32,0.16)',
  route: '#8a6320',
  routeGlow: 'rgba(138,99,32,0.20)',
  markerFill: '#191b20',
  markerStroke: '#f9f4e7',
  mapShadow: '#4a4436',
  mapHighlight: '#fffdf6',
  mapGrade: 'soft',
  mapSaturate: 0.42,
  mapWarm: { r: 0.02, g: 0.99, b: 0.945 },
  mapWash: '#f7f1e3',
  mapWashOpacity: 0.10,
  vignette: '#f7f1e3',
  vignetteOpacity: 0.38,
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

    plate: 'rgba(9,13,19,0.80)',
    plateStroke: 'rgba(226,186,106,0.30)',

    route: '#ffd98c',
    routeGlow: 'rgba(255,217,140,0.30)',
    markerFill: '#f4ede0',
    markerStroke: '#0b111a',

    mapShadow: '#05080d',
    mapHighlight: '#c3a97e',
    mapGamma: 0.9,
    // duotone هر نقشه ای را به رمپ طلایی تبدیل می کرد و استایل انتخابی کاربر
    // در کارت دیده نمی شد؛ فقط کمی گرم و کمی کم رنگ می کنیم.
    mapGrade: 'soft',
    mapSaturate: 0.82,
    mapWarm: { r: 0.05, g: 1, b: 0.94 },
    mapWash: '#0d1722',
    mapWashOpacity: 0.10,

    vignette: '#070b11',
    vignetteOpacity: 0.66,
    grainOpacity: 0.055,

    print: {
      accent: '#8a6320',
      accentDeep: '#63440f',
      accentWash: 'rgba(138,99,32,0.10)',
      route: '#8a6320',
      routeGlow: 'rgba(138,99,32,0.20)'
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

    plate: 'rgba(250,244,232,0.92)',
    plateStroke: 'rgba(27,26,22,0.16)',

    route: '#8f5c1c',
    routeGlow: 'rgba(143,92,28,0.22)',
    markerFill: '#1b1a16',
    markerStroke: '#faf4e8',

    mapShadow: '#4a4436',
    mapHighlight: '#fffaf0',
    mapGrade: 'soft',
    mapSaturate: 0.5,
    mapWarm: { r: 0.02, g: 0.99, b: 0.94 },
    mapWash: '#f4ecdb',
    mapWashOpacity: 0.14,

    vignette: '#efe5d2',
    vignetteOpacity: 0.42,
    grainOpacity: 0.035,

    print: {
      accent: '#7c5016',
      route: '#7c5016'
    }
  }
};

// Tokens for the MapLibre style. Keys are suggestions to map-styles.js:
// land / water / park are flat fills, road is the main line colour,
// boundary is the admin stroke, label + labelHalo are symbol text.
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
  }
};
