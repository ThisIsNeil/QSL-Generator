#!/usr/bin/env node
/**
 * یک بار اجرا می شود، نه یک سرور.
 * Menu Button ربات را به Mini App وصل می کند.
 *
 *   BOT_TOKEN=123:abc WEBAPP_URL=https://user.github.io/QSL-Generator/ node scripts/setup-bot.mjs
 */

const token = (process.env.BOT_TOKEN || '').trim();
const url = (process.env.WEBAPP_URL || '').trim();
const label = (process.env.BUTTON_TEXT || 'QSL').trim();

if (!token || !url) {
  console.error('BOT_TOKEN و WEBAPP_URL لازم است.');
  console.error('  BOT_TOKEN=123:abc WEBAPP_URL=https://<user>.github.io/QSL-Generator/ node scripts/setup-bot.mjs');
  process.exit(1);
}
if (!/^\d+:[A-Za-z0-9_-]+$/.test(token)) {
  console.error('BOT_TOKEN معتبر نیست.');
  process.exit(1);
}
if (!url.startsWith('https://')) {
  console.error('آدرس Mini App باید https باشد.');
  process.exit(1);
}

const api = (method) => `https://api.telegram.org/bot${token}/${method}`;

async function call(method, body) {
  const res = await fetch(api(method), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!json.ok) {
    throw new Error(`${method}: ${json.description || res.status}`);
  }
  return json.result;
}

const me = await call('getMe', {});
console.log(`ربات: @${me.username}`);

await call('setChatMenuButton', {
  menu_button: { type: 'web_app', text: label, web_app: { url } },
});
console.log(`Menu Button تنظیم شد -> ${url}`);

console.log('');
console.log('لینک مستقیم:');
console.log(`  https://t.me/${me.username}`);
console.log('');
console.log('نکته: ربات webhook ندارد و لازم نیست روشن بماند؛ فقط Menu Button کار می کند.');
console.log('دستور /start ثبت نشده چون هیچ handlerای برای آن وجود ندارد.');
