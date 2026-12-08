# Integration contract

## Card renderer — `src/card/template.js`
`buildCardSvg(card, opts?) -> string` returns one complete `<svg>` (no wrapper markup).

```
card = { title, a:{callsign,name,qth,lat,lon,grid}, b:{...},
         qso:{dateUTC,timeUTC,band,mode,rstSent,rstReceived},
         theme:'night-gold'|'paper', template:'digital-16x9'|'print-a6',
         mapImage:'data:image/png;base64,...', distanceKm:number }
opts = { fontFaceCss?:string, attribution?:string }
```
Blank fields render `—`; Persian digits, RST direction and grid text are the renderer's job. Output is 1920x1080 or 1748x1240.

## Map frame — `mapFit(card, template) -> { width, height, aspect, bounds }`
Render at exactly `width x height` (x2 is fine) with `map.fitBounds(bounds, { padding: 0, animate: false })`; the SVG projects markers and the great circle through that same frame, so do not invent bounds. Bounds may sit outside ±180 for antimeridian pairs — keep `renderWorldCopies` on. Colour the map from `MAP_TOKENS[theme]` (`src/card/themes.js`).

## Shell ids (`index.html`)
- `tab-map`, `tab-card` (`.is-active`, `aria-selected`) ↔ `panel-map`, `panel-card` (`.is-active` + `hidden`).
- `status-a`, `status-b`: callsigns (`----` when empty). `status-distance`: km in Persian digits.
- `map`: MapLibre mount. `pick-a` / `pick-b`: `.is-active` marks the station the next tap sets.
- `a-callsign`, `a-name`, `a-qth`, `b-callsign`, `b-name`, `b-qth`: inputs. `a-grid`, `a-coords`, `b-grid`, `b-coords`: `<output>`s.
- `card-title`, `q-date`, `q-time`, `q-band`, `q-mode`, `q-rst-sent`, `q-rst-received`: card fields.
- `look-seg` + `[data-look]`: `night-gold` | `paper` | `relief` | `mono`. Put `.is-active` and `aria-pressed="true"` on the chosen button only, then restyle the map.
- `card-preview` (img src) with `.has-card` on `#preview-frame`; `theme-night-gold` / `theme-paper` and `tpl-digital` / `tpl-print` (`.is-active`, `aria-pressed`, plus `#preview-frame[data-template]`).
- `btn-png`, `btn-print`, `btn-share`: export actions. `toast`: text + `.is-on` for ~2s.

## Save sheet (built by `src/raster.js`, styled in `src/styles.css`)
`#qsl-save-sheet` backdrop → `.qsl-sheet-card` → `.qsl-sheet-title`, `.qsl-sheet-hint`, `.qsl-sheet-img` (max 60vh), `.qsl-sheet-actions`, `.qsl-sheet-btn`, `.qsl-sheet-close`. No extra classes needed; the backdrop keeps its inline fallbacks.

## Notes
App text uses Vazirmatn (`src/fonts/Vazirmatn-*.woff2`, weights 400/500/700). Pass `loadFontFaceCss()` or your own `@font-face` CSS as `opts.fontFaceCss` — bare CSS or a ready `<style>` both work. Never emit U+200C.
