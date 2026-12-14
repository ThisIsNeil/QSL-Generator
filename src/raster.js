/**
 * SVG -> PNG، کاملا داخل مرورگر.
 * هیچ سروری درگیر نیست.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/** SVG خام را به یک data URL امن برای <img> تبدیل می کند. */
export function svgToDataUrl(svg) {
  const withNs = svg.includes('xmlns=')
    ? svg
    : svg.replace(/<svg\b/, `<svg xmlns="${SVG_NS}"`);
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(withNs);
}

/** تصویر را از SVG می سازد و منتظر decode می ماند. */
function loadSvgImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'sync';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('SVG decode failed'));
    img.src = dataUrl;
  });
}

/**
 * SVG را با ابعاد دقیق به PNG تبدیل می کند.
 * @param {string} svg
 * @param {{width:number,height:number,background?:string}} opts
 * @returns {Promise<{blob:Blob,width:number,height:number}>}
 */
export async function svgToPng(svg, { width, height, background }) {
  if (!width || !height) throw new Error('width/height لازم است');

  const img = await loadSvgImage(svgToDataUrl(svg));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d context unavailable');
  ctx.imageSmoothingQuality = 'high';

  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  // SVG خودش viewBox دارد؛ دقیقا کادر را پر می کند.
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('PNG encode failed'))),
      'image/png',
    );
  });

  return { blob, width: canvas.width, height: canvas.height };
}

/** بلاب را به صورت فایل به کاربر می دهد. */
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // اندکی صبر تا دانلود شروع شود
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function telegramVersionAtLeast(wa, minimum) {
  const version = wa && wa.version;
  if (typeof version !== 'string' || version.trim() === '') return true;
  const parse = (value) =>
    String(value).split('.').map((part) => {
      const n = Number.parseInt(part, 10);
      return Number.isFinite(n) ? n : 0;
    });
  const actual = parse(version);
  const required = parse(minimum);
  const length = Math.max(actual.length, required.length);
  for (let i = 0; i < length; i += 1) {
    const diff = (actual[i] || 0) - (required[i] || 0);
    if (diff !== 0) return diff > 0;
  }
  return true;
}

// Ownership of the URL shown by a sheet. A URL already handed to
// Telegram.WebApp.downloadFile() belongs to Telegram and must not be revoked
// when the sheet closes; only URLs owned by the sheet are released.
const sheetUrls = new WeakMap();

/**
 * شیت ذخیره. در webview تلگرام روی iOS، دانلود programmatic
 * قابل اعتماد نیست؛ تنها مسیری که همیشه کار می کند نمایش تصویر
 * و نگه داشتن آن است. پس شیت را همیشه به عنوان پشتوانه می دهیم.
 * @param {string} blobUrl
 * @param {string} filename
 * @param {{ownsUrl?:boolean}} opts ownsUrl=false when the URL was passed to Telegram
 */
export function showSaveSheet(blobUrl, filename, { ownsUrl = true, downloadUrl = null } = {}) {
  const previous = document.getElementById('qsl-save-sheet');
  if (previous) {
    const old = sheetUrls.get(previous);
    if (old?.ownsUrl) URL.revokeObjectURL(old.url);
    sheetUrls.delete(previous);
    previous.remove();
  }

  const sheet = document.createElement('div');
  sheet.id = 'qsl-save-sheet';
  sheet.dir = 'rtl';
  // Static markup only: set the filename and URL as attributes so neither can
  // break out of an HTML attribute and inject markup into the sheet.
  sheet.innerHTML = `
    <div class="qsl-sheet-card">
      <p class="qsl-sheet-title">ذخیره کارت</p>
      <p class="qsl-sheet-hint">تصویر را نگه دار و «ذخیره تصویر» را بزن، یا دکمه زیر را امتحان کن.</p>
      <img class="qsl-sheet-img" alt="کارت QSL ساخته شده" />
      <div class="qsl-sheet-actions">
        <a class="qsl-sheet-btn" download>دانلود فایل</a>
        <button class="qsl-sheet-btn qsl-sheet-close" type="button">بستن</button>
      </div>
    </div>`;
  sheet.querySelector('.qsl-sheet-img').setAttribute('src', blobUrl);
  const link = sheet.querySelector('a.qsl-sheet-btn');
  // دانلود تلگرام فقط HTTPS URL عمومی می پذیرد؛ اگر آپلود موقت موفق بود
  // همان URL روی لینک می نشیند، وگرنه blob محلی (فقط برای مرورگر عادی).
  const href = downloadUrl || blobUrl;
  link.setAttribute('href', href);
  link.setAttribute('download', filename);

  // دکمه دانلود: داخل تلگرام downloadFile با HTTPS URL (نسخه ۸ به بالا)،
  // روی کلاینت‌های قدیمی‌تر openLink به همان URL، خارج تلگرام رفتار
  // پیش فرض anchor — بدون «باز کردن تب» که در webview باز نمی شود.
  link.addEventListener('click', (event) => {
    if (!/^https:/i.test(href)) return; // blob محلی: رفتار پیش فرض anchor
    const wa = window.Telegram?.WebApp;
    if (wa?.downloadFile && telegramVersionAtLeast(wa, '8.0')) {
      event.preventDefault();
      try {
        wa.downloadFile({ url: href, file_name: filename });
      } catch (error) {
        console.error('دانلود شیت ناموفق بود', error);
      }
      return;
    }
    if (wa?.openLink) {
      event.preventDefault();
      try {
        wa.openLink(href);
      } catch {
        window.location.href = href;
      }
    }
  });

  sheet.style.cssText = [
    'position:fixed', 'inset:0', 'z-index:9999',
    'background:rgba(6,8,11,.86)', 'display:flex',
    'align-items:center', 'justify-content:center', 'padding:16px',
    'backdrop-filter:blur(6px)',
  ].join(';');

  sheetUrls.set(sheet, { url: blobUrl, ownsUrl });

  const close = () => {
    const info = sheetUrls.get(sheet);
    if (info?.ownsUrl) URL.revokeObjectURL(info.url);
    sheetUrls.delete(sheet);
    sheet.remove();
  };
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet || e.target.closest('.qsl-sheet-close')) close();
  });

  document.body.appendChild(sheet);
  return sheet;
}

/**
 * فایل را موقت روی Worker می گذارد تا دانلود تلگرام HTTPS URL داشته باشد.
 * Telegram.WebApp.downloadFile فقط URL عمومی https قبول می کند و blob:
 * محلی را نادیده می گیرد. خارج تلگرام initData نیست و null برمی گردد.
 */
async function uploadForDownload(blob, filename) {
  const wa = window.Telegram?.WebApp;
  if (!wa?.initData) return null;
  try {
    const fd = new FormData();
    fd.append('photo', blob, filename);
    fd.append('initData', wa.initData);
    const res = await fetch('/qsl/api/store', { method: 'POST', body: fd });
    const data = await res.json().catch(() => null);
    return data?.ok && typeof data.url === 'string' ? data.url : null;
  } catch {
    return null;
  }
}

/**
 * ذخیره فایل: داخل تلگرام دانلود بومی با HTTPS URL موقت، در مرورگر دانلود
 * مستقیم. شیت «ذخیره کارت» فقط پشتوانه است و فقط وقتی می‌آید که هیچ‌کدام
 * از مسیرهای مستقیم ممکن نبود (مثل کلاینت قدیمی تلگرام)؛ در دانلود موفق
 * شیت نشان داده نمی‌شود.
 * @returns {Promise<'telegram'|'download'|'sheet'>}
 */
export async function saveBlob(blob, filename) {
  const wa = window.Telegram?.WebApp;
  const objectUrl = URL.createObjectURL(blob);
  // downloadFile روی کلاینت‌های زیر ۸.۰ در شیم فقط warn می‌دهد و برمی‌گردد؛
  // در آن صورت URL هاست‌شده را روی لینک شیت می‌گذاریم تا با openLink باز شود.
  const canNativeDownload = Boolean(wa?.downloadFile) && telegramVersionAtLeast(wa, '8.0');
  const hostedUrl = wa?.initData ? await uploadForDownload(blob, filename) : null;
  const inTelegram = Boolean(wa?.initData);

  if (canNativeDownload && hostedUrl) {
    try {
      wa.downloadFile({ url: hostedUrl, file_name: filename });
      URL.revokeObjectURL(objectUrl);
      return 'telegram';
    } catch {
      /* می افتد روی مسیر بعدی */
    }
  }

  const supportsDownload = 'download' in document.createElement('a');
  if (!inTelegram && supportsDownload) {
    try {
      downloadBlob(blob, filename);
      URL.revokeObjectURL(objectUrl);
      return 'download';
    } catch {
      /* شیت پشتوانه است */
    }
  }

  showSaveSheet(objectUrl, filename, { downloadUrl: hostedUrl || undefined });
  return 'sheet';
}
