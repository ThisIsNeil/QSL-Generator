/**
 * map-patterns.js — pattern image builders for the QGIS-inspired map looks.
 *
 * Each look with a `pattern` descriptor gets a small RGBA tile generated in
 * pure JavaScript, so the same bytes work in the browser, in snapshot maps and
 * in Node tests. map.js adds the tiles with map.addImage() whenever a style is
 * loaded (setStyle clears images).
 */

function createImage(width, height) {
  return { width, height, data: new Uint8Array(width * height * 4) };
}

function parseColor(value) {
  if (Array.isArray(value)) return value;
  const hex = String(value).replace('#', '');
  const n = parseInt(hex, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
}

/** Source-over blend one pixel. */
function over(img, x, y, color) {
  const { width, height, data } = img;
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  const [r, g, b, a = 255] = parseColor(color);
  const i = (y * width + x) * 4;
  const sa = a / 255;
  if (sa >= 1) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = 255;
    return;
  }
  const da = data[i + 3] / 255;
  const oa = sa + da * (1 - sa);
  if (oa <= 0) return;
  data[i] = Math.round((r * sa + data[i] * da * (1 - sa)) / oa);
  data[i + 1] = Math.round((g * sa + data[i + 1] * da * (1 - sa)) / oa);
  data[i + 2] = Math.round((b * sa + data[i + 2] * da * (1 - sa)) / oa);
  data[i + 3] = Math.round(oa * 255);
}

/** Deterministic 0..1 hash for tileable pseudo-random patterns. */
function hash(x, y) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function fillCircle(img, cx, cy, radius, color, wrap = false) {
  const { width, height, data } = img;
  const [r, g, b, a] = parseColor(color);
  const r2 = radius * radius;
  const x0 = Math.floor(cx - radius);
  const x1 = Math.ceil(cx + radius);
  const y0 = Math.floor(cy - radius);
  const y1 = Math.ceil(cy + radius);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy > r2) continue;
      let px = x;
      let py = y;
      if (wrap) {
        px = ((x % width) + width) % width;
        py = ((y % height) + height) % height;
      } else if (px < 0 || py < 0 || px >= width || py >= height) {
        continue;
      }
      if (a >= 255) {
        const i = (py * width + px) * 4;
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
        data[i + 3] = 255;
      } else {
        over(img, px, py, [r, g, b, a]);
      }
    }
  }
}

function fillRect(img, x, y, w, h, color, wrap = false) {
  const { width, height, data } = img;
  const [r, g, b, a] = parseColor(color);
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.ceil(x + w);
  const y1 = Math.ceil(y + h);
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      let tx = px;
      let ty = py;
      if (wrap) {
        tx = ((px % width) + width) % width;
        ty = ((py % height) + height) % height;
      } else if (tx < 0 || ty < 0 || tx >= width || ty >= height) {
        continue;
      }
      if (a >= 255) {
        const i = (ty * width + tx) * 4;
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
        data[i + 3] = 255;
      } else {
        over(img, tx, ty, [r, g, b, a]);
      }
    }
  }
}

function strokeSegment(img, x0, y0, x1, y1, color, width = 1) {
  const { width: w, height: h } = img;
  const minX = Math.floor(Math.min(x0, x1) - width);
  const maxX = Math.ceil(Math.max(x0, x1) + width);
  const minY = Math.floor(Math.min(y0, y1) - width);
  const maxY = Math.ceil(Math.max(y0, y1) + width);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy || 1;
  const radius2 = (width / 2) * (width / 2);
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const px = x + 0.5 - x0;
      const py = y + 0.5 - y0;
      const t = Math.max(0, Math.min(1, (px * dx + py * dy) / len2));
      const ex = px - t * dx;
      const ey = py - t * dy;
      if (ex * ex + ey * ey <= radius2) over(img, x, y, color);
    }
  }
}

// ---------------------------------------------------------------------------
// pattern builders
// ---------------------------------------------------------------------------

function digitalRain() {
  const img = createImage(32, 32);
  const greens = [
    [37, 255, 0, 245],
    [0, 220, 20, 225],
    [0, 145, 35, 185],
    [0, 90, 25, 150]
  ];
  // 3x5 glyph masks, enough to read as columns of code-like characters.
  const glyphs = [
    [0b111, 0b101, 0b101, 0b101, 0b111],
    [0b010, 0b110, 0b010, 0b010, 0b111],
    [0b110, 0b001, 0b010, 0b100, 0b111],
    [0b101, 0b011, 0b010, 0b011, 0b101],
    [0b111, 0b001, 0b011, 0b001, 0b111],
    [0b101, 0b101, 0b111, 0b101, 0b101]
  ];
  for (let col = 0; col < 8; col++) {
    for (let row = 0; row < 6; row++) {
      const r = hash(col + 11, row + 3);
      if (r > 0.66) continue;
      const glyph = glyphs[Math.floor(hash(col + 5, row + 7) * glyphs.length)];
      const color = r < 0.2 ? greens[0] : r < 0.42 ? greens[1] : r < 0.56 ? greens[2] : greens[3];
      const x0 = col * 4;
      const y0 = row * 5 + 1;
      for (let gy = 0; gy < 5; gy++) {
        for (let gx = 0; gx < 3; gx++) {
          if ((glyph[gy] >> (2 - gx)) & 1) over(img, x0 + gx, y0 + gy, color);
        }
      }
    }
  }
  return img;
}

function zebra() {
  const img = createImage(32, 32);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const u = (x + y) % 16;
      if (u < 4) over(img, x, y, '#111111');
      else if (u >= 7 && u < 8) over(img, x, y, '#8d5a99');
    }
  }
  return img;
}

function qlimt() {
  const img = createImage(64, 64);
  const colors = ['#f4b308', '#ca2222', '#323796', '#a5aaa0', '#e5ce9c', '#ab933c'];
  for (let i = 0; i < 14; i++) {
    const cx = 6 + hash(i, 101) * 52;
    const cy = 6 + hash(i, 202) * 52;
    const color = parseColor(colors[i % colors.length]);
    const alpha = 195 + Math.floor(hash(i, 303) * 45);
    const fill = [color[0], color[1], color[2], alpha];
    if (i % 3 === 0) {
      const radius = 4.5 + hash(i, 404) * 6.5;
      fillCircle(img, cx, cy, radius, fill, true);
    } else {
      const w = 8 + hash(i, 505) * 12;
      const h = 5 + hash(i, 606) * 10;
      fillRect(img, cx - w / 2, cy - h / 2, w, h, fill, true);
    }
  }
  return img;
}

function qartoon() {
  const img = createImage(32, 32);
  for (let i = 0; i < 11; i++) {
    const len = 3 + Math.floor(hash(i, 17) * 5);
    const x = Math.floor(hash(i, 23) * (32 - len));
    const y = Math.floor(hash(i, 41) * 32);
    fillRect(img, x, y, len, 1, [27, 27, 27, 150]);
    if (i % 3 === 0) fillRect(img, x + 1, y + 1, Math.max(1, len - 2), 1, [27, 27, 27, 95]);
  }
  return img;
}

function pencilish() {
  const img = createImage(32, 32);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const v = hash(x + 7, y + 13);
      if (v < 0.055) {
        const alpha = 45 + Math.floor(hash(x + 31, y + 57) * 125);
        over(img, x, y, [35, 35, 35, alpha]);
      }
    }
  }
  return img;
}

function kenyaKit() {
  // Pointy hexagons on a 32x28 lattice (two rows, two columns per tile).
  const width = 32;
  const height = 28;
  const img = createImage(width, height);
  const palette = [
    [172, 213, 185, 255],
    [174, 82, 89, 255],
    [253, 145, 108, 255]
  ];
  const outline = [35, 35, 35, 255];

  const center = (j, i) => ({
    x: (Math.abs(j) % 2 === 1 ? 8 : 0) + 16 * i,
    y: 7 + 14 * j
  });

  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const x = px + 0.5;
      const y = py + 0.5;
      const j0 = Math.floor((y - 7) / 14);
      let best = null;
      let second = Infinity;
      for (let j = j0 - 1; j <= j0 + 2; j++) {
        const off = Math.abs(j) % 2 === 1 ? 8 : 0;
        const i0 = Math.round((x - off) / 16);
        for (let i = i0 - 1; i <= i0 + 1; i++) {
          const c = center(j, i);
          const dx = x - c.x;
          const dy = y - c.y;
          const d2 = dx * dx + dy * dy;
          if (!best || d2 < best.d2) {
            if (best) second = Math.min(second, best.d2);
            best = { d2, j, i };
          } else if (d2 < second) {
            second = d2;
          }
        }
      }
      const edge = Math.sqrt(second) - Math.sqrt(best.d2) < 1.15;
      const jm = ((best.j % 2) + 2) % 2;
      const im = ((best.i % 2) + 2) % 2;
      const color = edge ? outline : palette[(im + 2 * jm) % palette.length];
      const idx = (py * width + px) * 4;
      img.data[idx] = color[0];
      img.data[idx + 1] = color[1];
      img.data[idx + 2] = color[2];
      img.data[idx + 3] = color[3];
    }
  }
  return img;
}

function dormido() {
  const img = createImage(32, 32);
  const motif = (cx, cy, radius) => {
    const step = radius / 5;
    fillCircle(img, cx, cy, radius, '#111111');
    fillCircle(img, cx, cy, radius - step, '#ffffff');
    fillCircle(img, cx, cy, radius - step * 2, '#111111');
    fillCircle(img, cx, cy, radius - step * 3, '#ffffff');
    fillCircle(img, cx, cy, radius - step * 4, '#111111');
  };
  motif(8, 8, 6.5);
  motif(24, 24, 6.5);
  motif(24, 8, 4.5);
  motif(8, 24, 4.5);
  return img;
}

function clock() {
  const img = createImage(32, 32);
  const cx = 16;
  const cy = 16;
  fillCircle(img, cx, cy, 10.5, '#232323');
  fillCircle(img, cx, cy, 9, '#ffffff');
  // Cardinal ticks.
  for (let k = 0; k < 4; k++) {
    const a = (Math.PI / 2) * k;
    const tx = cx + Math.cos(a) * 7.6;
    const ty = cy + Math.sin(a) * 7.6;
    fillCircle(img, tx, ty, 0.9, '#232323');
  }
  strokeSegment(img, cx, cy, cx, cy - 7.2, '#232323', 1.5);
  strokeSegment(img, cx, cy, cx + 5.2, cy + 3.4, '#e72323', 1.7);
  fillCircle(img, cx, cy, 1.4, '#232323');
  return img;
}

const BUILDERS = {
  'digital-rain': digitalRain,
  zebra,
  qlimt,
  qartoon,
  pencilish,
  'kenya-kit': kenyaKit,
  dormido,
  clock
};

/** Build the RGBA tile for a look pattern descriptor, or null if none. */
export function patternImage(pattern) {
  if (!pattern || !pattern.kind) return null;
  const builder = BUILDERS[pattern.kind];
  if (!builder) return null;
  return builder();
}

/** All style-image entries ({ id, width, height, data }) for a look. */
export function patternEntries(pattern) {
  const image = patternImage(pattern);
  if (!image || !pattern.imageId) return [];
  return [{ id: pattern.imageId, ...image }];
}

/**
 * Add the pattern image for a look to a MapLibre map. Safe to call repeatedly;
 * images cleared by setStyle are added again, existing ones are left alone.
 */
export function addPatternImages(map, look) {
  if (!map || !look || !look.pattern) return;
  for (const entry of patternEntries(look.pattern)) {
    if (typeof map.hasImage === 'function' && map.hasImage(entry.id)) continue;
    map.addImage(
      entry.id,
      { width: entry.width, height: entry.height, data: entry.data },
      { pixelRatio: 1 }
    );
  }
}
