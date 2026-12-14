# Integration contract

## Card renderer — `src/card/template.js`
`buildCardSvg(card, opts?) -> string` returns one complete `<svg>` (no wrapper markup).

```
card = { title, a:{callsign,name,qth,lat,lon,grid}, b:{...},
         qso:{dateUTC,timeUTC,band,mode,rstSent,rstReceived},
         theme:'night-gold'|'paper'|'sade'|'sepia'|'emerald'|'turquoise', template:'digital-16x9'|'print-a6',
         mapImage:'data:image/png;base64,...', distanceKm:number }
opts = { fontFaceCss?:string, attribution?:string }
```
Blank fields render `—`; Persian digits, RST direction and grid text are the renderer's job. Output is 1920x1080 or 1748x1240. `qso.dateUTC`/`timeUTC` are already formatted by the caller (Jalali date, `/` separators, Persian digits); the renderer does not convert Gregorian dates. Any U+200C in user text is stripped before it reaches the SVG.

## Map frame — `mapFit(card, template) -> { width, height, aspect, bounds }`
Render at exactly `width x height` (x2 is fine) with `map.fitBounds(bounds, { padding: 0, animate: false })`; the SVG projects markers and the great circle through that same frame, so do not invent bounds. Bounds may sit outside ±180 for antimeridian pairs — keep `renderWorldCopies` on. Colour the map from `MAP_TOKENS[theme]` (`src/card/themes.js`).

## Shell ids (`index.html`)
- `tab-map`, `tab-card` (`.is-active`, `aria-selected`) ↔ `panel-map`, `panel-card` (`.is-active` + `hidden`).
- `status-a`, `status-b`: callsigns (`----` when empty). `status-distance`: km in Persian digits.
- `map`: MapLibre mount (layout and the new bar are described under *Map tab* below). `pick-a` / `pick-b`: `.is-active` marks the station the next tap sets.
- `a-callsign`, `a-name`, `a-qth`, `b-callsign`, `b-name`, `b-qth`: inputs. `a-grid`, `a-coords`, `b-grid`, `b-coords`: `<output>`s.
- `card-title`, `q-date`, `q-time`, `q-band`, `q-mode`, `q-rst-sent`, `q-rst-received`: card fields.
- `look-seg` + `[data-look]`: `night-gold` | `paper` | `relief` | `mono` | `daylight` | `blueprint` | `sepia`, plus SnazzyMaps looks (`arrrrf`, `midnight-commander`, `xemeneies-pou`, `ai-map`, `gz-map`, `blue-track`, `harsh-bandra`, `le-mans`, `nueva-rojea`, `coral-sunset`, `generic-gmap`, `kane-map-style`, `elevation`) and QGIS-inspired looks (`qgis-digital-rain`, `qgis-zebra`, `qgis-qlimt`, `qgis-qartoon`, `qgis-pencilish`, `qgis-kenya-kit`, `qgis-dormido`, `qgis-clock`). Put `.is-active` and `aria-pressed="true"` on the chosen button only, then restyle the map.
- `card-preview` (img src) with `.has-card` on `#preview-frame`; `theme-night-gold`, `theme-paper`, `theme-sade`, `theme-sepia`, `theme-emerald`, `theme-turquoise` and `tpl-digital` / `tpl-print` (`.is-active`, `aria-pressed`, plus `#preview-frame[data-template]`).
- `btn-png`, `btn-print`, `btn-share`: export actions. `toast`: text + `.is-on` for ~2s.

## Map tab (redesigned)
Order inside `#panel-map`: `.mapstage` (map + search sheet + scrim) → `.mapbar` → `.looks` → `.form`.

**Height.** `.mapwrap` is the only element with a height:
`clamp(292px, calc(100dvh - var(--head) - var(--status-h) - var(--mapbar-h) - 30px), 600px)`.
`--status-h` (62px) and `--mapbar-h` (155px) in `src/styles.css` mirror the measured strips; if you change what sits inside `.mapbar`, update `--mapbar-h` or the map stops ending exactly at the fold. `#map` is `position:absolute; inset:0` inside it and must not get a height of its own. The map stays in normal flow, so the form begins below the fold and scrolls under it. Do not wrap `#map` in another element: `#map .maplibregl-canvas-container` is pinned `absolute; inset:0` to cure webviews that compute it as 0-height.

**Ids and what drives them**

| id | element | state the app sets |
|---|---|---|
| `map` | MapLibre container | nothing, `map.js` owns it |
| `pick-a`, `pick-b` | `.station` buttons, `data-station` | `.is-active` + `aria-pressed` (already done by `setActivePicker`). Add `.has-point` when that station has lat/lon, which fills the small dot. |
| `active-grid` | `<output>` | grid of the **active** station, or `—` |
| `active-coords` | `<output>` | coords of the active station, or `—`; keep `.is-empty` while there is no point |
| `btn-my-location` | button, GPS | `.is-busy` + `aria-busy="true"` while waiting for a fix, drop both afterwards |
| `btn-open-search` | button | `aria-expanded="true"` while the sheet is open |
| `search-sheet` | `<section>` | see below |
| `place-search` | `<input type="search">` | value = query |
| `btn-close-search` | button | closes the sheet |
| `search-results` | `<ul>`, empty in the markup | see below |
| `search-scrim` | `<button>`, inert | wire click → close; the dimming is pure CSS |
| `map-hint` | one line | already written by `app.js`, keep it to one short sentence |
| `look-seg` + `[data-look]` | picker | unchanged: `.is-active` + `aria-pressed` on the chosen button |

Removed: `.picker` / `.picker__btn` (station choice left the map), and `.map__hint` no longer sits inside `.mapwrap`. `.map__error` is now styled, so the map failure path keeps the card height instead of collapsing the tab.

**After a point is set.** Whatever set it (map tap, `btn-my-location`, or a search result) end the same way: `pushStations()`, `updateDerived()`, toggle `.has-point` on both `.station` buttons, refresh `active-grid` / `active-coords` and their `.is-empty` class, switch `state.active` to the other station with `setActivePicker(OTHER)`, and rewrite `#map-hint` for the new target. Also refresh the two readouts whenever `pick-a` / `pick-b` is pressed.

**Sheet open / close.** Rest state is `hidden`. Open: remove `hidden`, then add `.is-open` on the next frame (`requestAnimationFrame`) so the slide-up runs. Close: remove `.is-open`, add `hidden` after 260ms (immediately is also correct, just without the fade). `.searchsheet.is-open ~ .searchsheet__scrim` handles the dimming, so the scrim needs no class of its own.

**Results markup.** One `<li>` per hit, exactly these class names:

```html
<li>
  <button class="place" data-index="0" type="button">
    <span class="place__name">تهران</span>
    <span class="place__detail">ایران، استان تهران</span>
  </button>
</li>
```

No hits or still searching: `<li class="place__empty">در حال جستجو…</li>`. Failure: `<li class="place__error">…</li>`. Both must stay `<li>` children of `#search-results` so the list reset and the hairline between rows apply. `data-index` is how the app maps a button back to its result array.

**Map credit.** `#map .maplibregl-ctrl-bottom-right` is pinned bottom-left with `max-width:45%` and `pointer-events:none`; the container, the inner text and the compact `ⓘ` button are rewritten to one 9.5px translucent line, `direction:ltr`, ellipsis at the end. Decision: links inside stay `pointer-events:auto`, so a tap on `© OpenStreetMap` still opens the source page; everything else is inert. The `!important`s are deliberate, MapLibre injects its stylesheet after ours. The full credit on the card is untouched (`attributionHtml()`).

**Keyboard.** The sheet lives inside `.mapstage`, so it can never cover the station bar; when the keyboard opens `100dvh` shrinks, the map and the sheet shrink with it, and the station bar stays where it was.

## Save sheet (built by `src/raster.js`, styled in `src/styles.css`)
`#qsl-save-sheet` backdrop → `.qsl-sheet-card` → `.qsl-sheet-title`, `.qsl-sheet-hint`, `.qsl-sheet-img` (max 60vh), `.qsl-sheet-actions`, `.qsl-sheet-btn`, `.qsl-sheet-close`. No extra classes needed; the backdrop keeps its inline fallbacks.

## Notes
App text uses Vazirmatn (`src/fonts/Vazirmatn-*.woff2`, weights 400/500/700). Pass `loadFontFaceCss()` or your own `@font-face` CSS as `opts.fontFaceCss` — bare CSS or a ready `<style>` both work. Never emit U+200C.
