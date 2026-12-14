/**
 * اعتبارسنجی initData تلگرام — الگوریتم رسمی:
 *   secretKey = HMAC_SHA256(key=botToken, data="WebAppData")
 *   hash      = HMAC_SHA256(key=secretKey, data=dataCheckString)
 * dataCheckString: خط های «key=value» مرتب شده، بدون hash، با \n.
 * در Worker و Node هر دو اجرا می شود (Web Crypto).
 */

const enc = new TextEncoder();

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function hmac(keyBytes, data) {
  const key = await crypto.subtle.importKey(
    'raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}

/**
 * initData معتبر و تازه باشد { id, first_name? } برمی گرداند، وگرنه null.
 */
export async function validateInitData(initData, botToken, maxAgeSec = 86400) {
  if (typeof initData !== 'string' || !initData || !botToken) return null;

  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;

  // طبق رفتار واقعی تلگرام (بررسی شده با initData زنده): فیلد signature هم
  // داخل data-check-string می آید؛ فقط hash حذف می شود.
  const dataCheckString = [...params.entries()]
    .filter(([key]) => key !== 'hash')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');

  // طبق مستند رسمی تلگرام: secret_key = HMAC_SHA256(key="WebAppData", data=bot_token)
  const secretKey = await hmac(enc.encode('WebAppData'), botToken);
  const computed = bytesToHex(await hmac(secretKey, dataCheckString));

  // مقایسه ثابت زمان برای جلوگیری از timing leak.
  let diff = computed.length === hash.length ? 0 : 1;
  for (let i = 0; i < Math.min(computed.length, hash.length); i += 1) {
    diff |= computed.charCodeAt(i) ^ hash.charCodeAt(i);
  }
  if (diff !== 0) return null;

  const authDate = Number(params.get('auth_date'));
  if (!Number.isFinite(authDate) || authDate < Date.now() / 1000 - maxAgeSec) return null;

  try {
    const user = JSON.parse(params.get('user') || '');
    if (!user || typeof user.id !== 'number') return null;
    return user;
  } catch {
    return null;
  }
}
