import test from 'node:test';
import assert from 'node:assert/strict';

import { LOOKS, lookById, lookAccent, defaultLookId } from '../src/map-styles.js';
import { THEME_IDS } from '../src/card/themes.js';
import { patternImage, patternEntries, addPatternImages } from '../src/map-patterns.js';

const SNAZZY_IDS = [
  'arrrrf',
  'midnight-commander',
  'xemeneies-pou',
  'ai-map',
  'gz-map',
  'blue-track',
  'harsh-bandra',
  'le-mans',
  'nueva-rojea',
  'coral-sunset',
  'generic-gmap',
  'kane-map-style',
  'elevation'
];

const QGIS_IDS = [
  'qgis-digital-rain',
  'qgis-zebra',
  'qgis-qlimt',
  'qgis-qartoon',
  'qgis-pencilish',
  'qgis-kenya-kit',
  'qgis-dormido',
  'qgis-clock'
];

function sampleStyle() {
  return {
    sources: {},
    layers: [
      { id: 'background', type: 'background', paint: {} },
      {
        id: 'water',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'water',
        paint: { 'fill-color': '#000' }
      },
      {
        id: 'landcover_grass',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landcover',
        paint: { 'fill-color': '#0f0' }
      },
      {
        id: 'landuse_residential',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landuse',
        paint: { 'fill-color': '#ddd' }
      },
      {
        id: 'building',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'building',
        paint: { 'fill-color': '#aaa' }
      },
      {
        id: 'road_casing',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        paint: { 'line-color': '#999' }
      },
      {
        id: 'road_minor',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        paint: { 'line-color': '#ccc' }
      },
      {
        id: 'boundary',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'boundary',
        paint: { 'line-color': '#777' }
      },
      {
        id: 'place_city',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'place',
        layout: { 'text-field': ['get', 'name'] },
        paint: {}
      }
    ]
  };
}

test('all requested looks are registered with unique ids, labels and themes', () => {
  const ids = LOOKS.map((look) => look.id);
  assert.equal(new Set(ids).size, ids.length, 'ids must be unique');
  assert.equal(ids.length, 7 + SNAZZY_IDS.length + QGIS_IDS.length);
  for (const id of [...SNAZZY_IDS, ...QGIS_IDS]) {
    assert.ok(ids.includes(id), `${id}: registered`);
    assert.ok(lookById(id).id === id, `${id}: resolves`);
  }
  for (const look of LOOKS) {
    assert.ok(look.label && !look.label.includes('\u200C'), `${look.id}: label has no ZWNJ`);
    assert.ok(THEME_IDS.includes(look.cardTheme), `${look.id}: valid card theme`);
    assert.equal(typeof look.recolor, 'function');
    assert.ok(look.baseStyleUrl.startsWith('https://'), `${look.id}: base style url`);
    const accent = lookAccent(look.id);
    assert.ok(accent.accent && accent.halo, `${look.id}: accent`);
  }
  assert.equal(defaultLookId(), 'night-gold');
  assert.equal(lookById('not-a-look').id, 'night-gold');
});

test('every look recolors a base style into readable Persian-labeled map', () => {
  for (const look of LOOKS) {
    const style = look.recolor(sampleStyle());
    const background = style.layers.find((layer) => layer.id === 'background');
    const water = style.layers.find((layer) => layer.id === 'water');
    const place = style.layers.find((layer) => layer.id === 'place_city');

    assert.ok(/^#|rgba?\(/.test(background.paint['background-color']), `${look.id}: background`);
    assert.ok(/^#|rgba?\(/.test(water.paint['fill-color']), `${look.id}: water`);
    assert.notEqual(background.paint['background-color'], '#000000', `${look.id}: not default`);
    assert.ok(
      Array.isArray(place.layout['text-field']) && place.layout['text-field'][0] === 'coalesce',
      `${look.id}: Persian labels`
    );
  }
});

test('QGIS looks install a pattern land layer and hide flat land fills', () => {
  for (const id of QGIS_IDS) {
    const look = lookById(id);
    assert.ok(look.pattern, `${id}: has pattern`);
    const style = look.recolor(sampleStyle());
    const patternLayer = style.layers.find((layer) => layer.id === 'qsl-land-pattern');
    assert.ok(patternLayer, `${id}: pattern layer`);
    assert.equal(patternLayer.type, 'fill');
    assert.equal(patternLayer.paint['fill-pattern'], look.pattern.imageId);
    assert.ok(style.sources['qsl-land'], `${id}: world land source`);
    const landcover = style.layers.find((layer) => layer.id === 'landcover_grass');
    const building = style.layers.find((layer) => layer.id === 'building');
    assert.equal(landcover.layout.visibility, 'none', `${id}: landcover hidden`);
    assert.equal(building.layout.visibility, 'none', `${id}: building hidden`);
  }
});

test('non-pattern looks do not add the land pattern layer', () => {
  for (const id of [...SNAZZY_IDS, 'night-gold', 'paper', 'relief']) {
    const style = lookById(id).recolor(sampleStyle());
    assert.ok(!style.layers.some((layer) => layer.id === 'qsl-land-pattern'), `${id}: no pattern layer`);
  }
});

test('pattern tiles are deterministic, non-empty RGBA images', () => {
  for (const id of QGIS_IDS) {
    const look = lookById(id);
    const first = patternImage(look.pattern);
    const second = patternImage(look.pattern);
    assert.ok(first && first.width > 0 && first.height > 0, `${id}: image`);
    assert.equal(first.data.length, first.width * first.height * 4, `${id}: RGBA length`);
    assert.deepEqual(first.data, second.data, `${id}: deterministic`);
    assert.ok(first.data.some((value, index) => index % 4 === 3 && value > 0), `${id}: not empty`);

    const entries = patternEntries(look.pattern);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].id, look.pattern.imageId);
    assert.equal(patternEntries(null).length, 0);
  }
});

test('pattern image ids are unique and builder accepts unknown kinds safely', () => {
  const ids = QGIS_IDS.map((id) => lookById(id).pattern.imageId);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(patternImage({ kind: 'unknown' }), null);
  assert.equal(patternEntries({ kind: 'unknown', imageId: 'x' }).length, 0);
});

test('thick coast looks keep zoom interpolation at the top level', () => {
  for (const id of ['qgis-zebra', 'qgis-qartoon']) {
    const style = lookById(id).recolor(sampleStyle());
    const coast = style.layers.find((layer) => layer.id === 'qsl-coast');
    assert.equal(coast.paint['line-width'][0], 'interpolate');
    assert.ok(coast.paint['line-width'].slice(3).every((value, index) => index % 2 === 1 || typeof value === 'number'));
  }
});

test('addPatternImages adds each tile once and ignores looks without patterns', () => {
  const images = new Map();
  const fakeMap = {
    hasImage: (id) => images.has(id),
    addImage: (id, image, options) => images.set(id, { image, options })
  };
  const zebra = lookById('qgis-zebra');
  addPatternImages(fakeMap, zebra);
  addPatternImages(fakeMap, zebra);
  assert.equal(images.size, 1);
  const entry = images.get(zebra.pattern.imageId);
  assert.equal(entry.image.width, 32);
  assert.equal(entry.image.data.length, 32 * 32 * 4);
  assert.equal(entry.options.pixelRatio, 1);

  addPatternImages(fakeMap, lookById('paper'));
  addPatternImages(null, zebra);
  assert.equal(images.size, 1);
});
