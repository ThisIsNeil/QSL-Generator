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

/**
 * شیت ذخیره. در webview تلگرام روی iOS، دانلود programmatic
 * قابل اعتماد نیست؛ تنها مسیری که همیشه کار می کند نمایش تصویر
 * و نگه داشتن آن است. پس شیت را همیشه به عنوان پشتوانه می دهیم.
 */
export function showSaveSheet(blobUrl, filename) {
  document.getElementById('qsl-save-sheet')?.remove();

  const sheet = document.createElement('div');
  sheet.id = 'qsl-save-sheet';
  sheet.dir = 'rtl';
  sheet.innerHTML = `
    <div class="qsl-sheet-card">
      <p class="qsl-sheet-title">ذخیره کارت</p>
      <p class="qsl-sheet-hint">تصویر را نگه دار و «ذخیره تصویر» را بزن، یا دکمه زیر را امتحان کن.</p>
      <img class="qsl-sheet-img" alt="کارت QSL ساخته شده" src="${blobUrl}" />
      <div class="qsl-sheet-actions">
        <a class="qsl-sheet-btn" href="${blobUrl}" download="${filename}">دانلود فایل</a>
        <button class="qsl-sheet-btn qsl-sheet-close" type="button">بستن</button>
      </div>
    </div>`;
  sheet.style.cssText = [
    'position:fixed', 'inset:0', 'z-index:9999',
    'background:rgba(6,8,11,.86)', 'display:flex',
    'align-items:center', 'justify-content:center', 'padding:16px',
    'backdrop-filter:blur(6px)',
  ].join(';');

  const close = () => {
    sheet.remove();
    URL.revokeObjectURL(blobUrl);
  };
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet || e.target.closest('.qsl-sheet-close')) close();
  });

  document.body.appendChild(sheet);
  return sheet;
}

/**
 * بهترین تلاش برای ذخیره: اول downloadFile تلگرام، بعد دانلود،
 * و در هر حال شیت تصویر.
 * @returns {Promise<'telegram'|'download'|'sheet'>}
 */
export async function saveBlob(blob, filename) {
  const wa = window.Telegram?.WebApp;
  const objectUrl = URL.createObjectURL(blob);

  if (wa?.downloadFile) {
    try {
      wa.downloadFile({ url: objectUrl, file_name: filename });
      showSaveSheet(objectUrl, filename);
      return 'telegram';
    } catch {
      /* می افتد روی مسیر بعدی */
    }
  }

  const supportsDownload = 'download' in document.createElement('a');
  if (supportsDownload) {
    try {
      downloadBlob(blob, filename);
    } catch {
      /* شیت پشتوانه است */
    }
  }

  showSaveSheet(objectUrl, filename);
  return supportsDownload ? 'download' : 'sheet';
}
