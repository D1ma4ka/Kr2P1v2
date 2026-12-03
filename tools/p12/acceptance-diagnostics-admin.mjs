import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from '../../backend/node_modules/playwright-core/index.mjs';
import {randomBytes} from 'node:crypto';
import {createPool} from '../../backend/dist/src/db/pool.js';
import {bootstrapAdmin} from '../../backend/dist/src/admin/auth.js';
import {factorCode} from '../../backend/dist/src/admin/totp.js';

const origin = process.env.KRAPIVA_ADMIN_ORIGIN;
if (process.env.NODE_ENV !== 'development' || new URL(origin).hostname !== '127.0.0.1' ||
    new URL(process.env.DATABASE_URL).hostname !== '127.0.0.1') {
  throw new Error('Isolated loopback development server required');
}
const pool = createPool(process.env.DATABASE_URL);
try {
  const name = 'p127-acceptance-admin';
  const password = randomBytes(24).toString('base64url');
  const factor = randomBytes(20);
  await bootstrapAdmin(pool, Buffer.from(process.env.KRAPIVA_ADMIN_TOTP_KEY, 'hex'), name, password, factor);
  const browser = await chromium.launch({channel: 'chrome', headless: true});
  try {
    const page = await browser.newPage({locale: 'ru-RU', viewport: {width: 1280, height: 900}});
    await page.goto(origin + '/admin/');
    await page.getByLabel('Логин', {exact: true}).fill(name);
    await page.getByLabel('Пароль', {exact: true}).fill(password);
    await page.getByLabel('Код из приложения', {exact: true}).fill(factorCode(factor, Math.floor(Date.now()/30_000)));
    await page.getByRole('button', {name: 'Войти', exact: true}).click();
    await page.getByRole('navigation', {name: 'Основное меню'})
      .getByRole('link', {name: 'Ошибки и обратная связь', exact: true}).click();
    await page.getByRole('button', {name: 'Автоматические отчёты', exact: true}).click();
    const response = await page.request.get(origin + '/admin/api/support/failures?period=7&status=new');
    assert.equal(response.status(), 200);
    const {items} = await response.json();
    assert.equal(items.find(group => group.kind === 'crash')?.occurrences, 2);
    assert.equal(items.filter(group => group.kind === 'crash').length, 1);
    await page.getByRole('heading', {name: /^Сбой · /}).waitFor();
    await page.getByText(/^2 событий · 1 устройств/).waitFor();
    const anr = items.find(group => group.kind === 'anr');
    if (anr) {
      assert.equal(anr.occurrences, 1);
      await page.getByRole('heading', {name: /^Зависание · /}).waitFor();
    }
    await mkdir('work/screenshots', {recursive: true});
    await page.screenshot({path: 'work/screenshots/p12-7-diagnostics-system-admin.png', animations: 'disabled'});
    console.log('Admin displayed one crash group with two occurrences and ' + (anr ? 'one ANR group' : 'no ANR group'));
  } finally {
    await browser.close();
  }
} finally {
  await pool.end();
}
