import { validateInitData } from './validate.mjs';

const MAX_PHOTO_BYTES = 10 * 1024 * 1024; // سقف رسمی sendPhoto تلگرام 10MB است.
const BOT_API = 'https://api.telegram.org';
const WELCOME_TEXT =
  'سلام! برای ساخت کارت QSL دکمه زیر را بزنید، نقشه باز می شود و کارت را در چند ثانیه می سازید.';
const WELCOME_BUTTON = { text: 'ساخت کارت QSL', web_app: { url: 'https://ep5drb.ir/qsl/' } };

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

async function botCall(token, method, body) {
  return fetch(`${BOT_API}/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
  });
}

/** webhook تلگرام: به /start پیام خوش آمد با دکمه باز کردن Mini App می دهد. */
async function handleWebhook(request, env) {
  if (env.WEBHOOK_SECRET) {
    const got = request.headers.get('x-telegram-bot-api-secret-token') || '';
    if (got !== env.WEBHOOK_SECRET) return json(401, { ok: false });
  } else {
    return json(500, { ok: false, error: 'webhook_secret_missing' });
  }

  let update;
  try {
    update = await request.json();
  } catch {
    return json(400, { ok: false });
  }

  const message = update?.message;
  const chatId = message?.chat?.id;
  const text = typeof message?.text === 'string' ? message.text.trim() : '';

  if (chatId && (text === '/start' || text.startsWith('/start '))) {
    await botCall(env.QSL_BOT_TOKEN, 'sendMessage', {
      chat_id: chatId,
      text: WELCOME_TEXT,
      reply_markup: { inline_keyboard: [[WELCOME_BUTTON]] },
    }).catch((error) => console.error('sendMessage failed', error));
  }

  // webhook باید همیشه 200 بدهد تا تلگرام دوباره نفرستد.
  return json(200, { ok: true });
}

/** شناسه تصادفی ۱۶ بایتی برای فایل موقت دانلود؛ حدس زدنش عملا ممکن نیست. */
function randomFileId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function safeFilename(name) {
  const base = String(name || 'qsl.png').split(/[\\/]/).pop() || 'qsl.png';
  return base.replace(/[^\w.\-]+/g, '_').slice(0, 80) || 'qsl.png';
}

/**
 * سرو فایل موقت با هدرهایی که تلگرام برای downloadFile لازم دارد:
 * Content-Disposition به صورت attachment و ACAO مخصوص Telegram Web.
 */
async function handleFile(pathname, env) {
  const id = pathname.split('/').pop() || '';
  if (!/^[a-f0-9]{32}$/.test(id)) return json(404, { ok: false, error: 'not_found' });
  if (!env.QSL_FILES) return json(500, { ok: false, error: 'storage_missing' });

  const { value, metadata } = await env.QSL_FILES.getWithMetadata(id, { type: 'arrayBuffer' });
  if (!value) return json(404, { ok: false, error: 'not_found' });

  const filename = safeFilename(metadata?.filename || 'qsl.png');
  return new Response(value, {
    headers: {
      'content-type': metadata?.contentType || 'image/png',
      'content-disposition': `attachment; filename="${filename}"`,
      'access-control-allow-origin': 'https://web.telegram.org',
      'cache-control': 'private, max-age=600',
    },
  });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);

    if (pathname.includes('/api/file/')) return handleFile(pathname, env);
    if (pathname.endsWith('/api/hook')) return handleWebhook(request, env);

    if (request.method !== 'POST') return json(405, { ok: false, error: 'method_not_allowed' });

    // درخواست از خود سایت می آید (همان origin، ولی برای اطمینان چک می شود).
    const origin = request.headers.get('origin') || '';
    if (origin && origin !== 'https://ep5drb.ir') {
      return json(403, { ok: false, error: 'bad_origin' });
    }
    if (!env.QSL_BOT_TOKEN) return json(500, { ok: false, error: 'bot_token_missing' });

    let form;
    try {
      form = await request.formData();
    } catch {
      return json(400, { ok: false, error: 'bad_form' });
    }

    const photo = form.get('photo');
    const initData = form.get('initData');
    if (!(photo instanceof File) || !photo.size || typeof initData !== 'string' || !initData) {
      console.log('qsl-send bad_form', typeof photo, photo?.size, typeof initData);
      return json(400, { ok: false, error: 'bad_form' });
    }
    if (photo.size > MAX_PHOTO_BYTES) {
      console.log('qsl-send too_large', photo.size);
      return json(413, { ok: false, error: 'too_large' });
    }

    const user = await validateInitData(initData, env.QSL_BOT_TOKEN);
    if (!user) {
      console.log('qsl-send auth_failed');
      return json(401, { ok: false, error: 'auth_failed' });
    }

    // دانلود تلگرام به HTTPS URL نیاز دارد (blob: قبول نیست)؛ فایل را
    // ۱۰ دقیقه در KV نگه می داریم و URL عمومی قابل دانلود برمی گردانیم.
    if (pathname.endsWith('/api/store')) {
      if (!env.QSL_FILES) return json(500, { ok: false, error: 'storage_missing' });
      const id = randomFileId();
      const bytes = await photo.arrayBuffer();
      await env.QSL_FILES.put(id, bytes, {
        expirationTtl: 600,
        metadata: {
          filename: safeFilename(photo.name || 'qsl.png'),
          contentType: photo.type || 'image/png',
        },
      });
      return json(200, {
        ok: true,
        url: `https://ep5drb.ir/qsl/api/file/${id}`,
        expiresIn: 600,
      });
    }

    const out = new FormData();
    out.append('chat_id', String(user.id));
    out.append('photo', photo, photo.name || 'qsl.png');
    out.append('caption', 'کارت QSL شما — برای فرستادن به مخاطب، همین پیام را فروارد کنید');

    let tg;
    try {
      tg = await fetch(`${BOT_API}/bot${env.QSL_BOT_TOKEN}/sendPhoto`, {
        method: 'POST',
        body: out,
      });
    } catch {
      return json(502, { ok: false, error: 'telegram_unreachable' });
    }

    // تلگرام گاهی HTTP 200 با ok:false برمی گرداند؛ متن پاسخ مرجع است.
    const result = await tg.json().catch(() => ({}));
    console.log(
      'sendPhoto',
      JSON.stringify({ chat: user.id, http: tg.status, ok: result.ok, msg: result.result?.message_id, err: result.description })
    );

    if (!result.ok) return json(502, { ok: false, error: result.description || 'send_failed' });

    return json(200, { ok: true });
  },
};
