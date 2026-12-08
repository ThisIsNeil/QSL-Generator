/**
 * فونت باید داخل خود SVG درج شود، وگرنه سند SVG جدا از صفحه
 * فونت را نمی شناسد و فارسی به fallback می افتد.
 */

const FONT_FILES = {
  regular: 'regular',
  medium: 'medium',
  bold: 'bold',
};

let cache = null;

function toBase64(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function fetchBase64(name) {
  const res = await fetch(`./src/fonts/Vazirmatn-${name}.woff2`);
  if (!res.ok) throw new Error(`font ${name} not found`);
  return toBase64(await res.arrayBuffer());
}

/**
 * بلوک @font-face آماده برای تزریق در SVG.
 * یک بار ساخته و کش می شود.
 * @returns {Promise<string>}
 */
export async function loadFontFaceCss() {
  if (cache) return cache;

  const entries = await Promise.all(
    Object.entries(FONT_FILES).map(async ([family, file]) => {
      const b64 = await fetchBase64(file);
      const weight = family === 'regular' ? 400 : family === 'medium' ? 500 : 700;
      return `@font-face{font-family:'Vazirmatn';font-style:normal;font-weight:${weight};src:url(data:font/woff2;base64,${b64}) format('woff2');}`;
    }),
  );

  cache = `<style type="text/css"><![CDATA[${entries.join('')}]]></style>`;
  return cache;
}

/** برای پیش بارگذاری در CSS صفحه، تا متن رابط هم با همان فونت بیاید. */
export function warmPageFonts() {
  if (document.fonts?.ready) return document.fonts.ready;
  return Promise.resolve();
}
