import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import sharp from 'sharp';
import {chromium} from 'playwright-core';
import {buildApp} from '../dist/src/app.js';
import {readConfig} from '../dist/src/config.js';
import {migrate} from '../dist/src/db/migrate.js';
import {bootstrapAdmin} from '../dist/src/admin/auth.js';
import {factorCode} from '../dist/src/admin/totp.js';
import {MediaService} from '../dist/src/media/service.js';
import {FileStorage} from '../dist/src/media/storage.js';
import {hashPassword} from '../dist/src/identity/passwords.js';
import {fixtures} from '../dist/test/fixtures.js';
import {testDatabase} from '../dist/test/database.js';

const db=await testDatabase();
const origin='http://127.0.0.1:53211';
const screenshots=process.env.BUSINESS_SCREENSHOTS??'../work/business-browser';
const root=await mkdtemp(join(tmpdir(),'business-browser-'));
const storage=new FileStorage(root);
const key=randomBytes(32),factor=randomBytes(20);
const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_BUSINESS_ORIGIN:origin,
 KRAPIVA_ADMIN_ORIGIN:origin,KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex')}),db.pool,new MediaService(db.pool,storage));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH??'/usr/bin/chromium',headless:true});
try {
 await migrate(db.pool);
 await storage.initialize();
 const {a}=await fixtures(db.pool);
 const password=randomBytes(24).toString('base64url');
 const adminPassword=randomBytes(24).toString('base64url');
 await bootstrapAdmin(db.pool,key,'browser-owner',adminPassword,factor);
 const start=Math.floor(Date.now()/30_000);
 let otp=start-2;
 const adminCode=()=>{
  otp=Math.max(otp+1,Math.floor(Date.now()/30_000)-1);
  return factorCode(factor,otp);
 };
 const admin=await browser.newPage({viewport:{width:1366,height:900},colorScheme:'light'});
 await db.pool.query('UPDATE users SET email_verified_at=now(),password_hash=$1 WHERE id=$2',[await hashPassword(password),a.id]);
 const {rows:[venue]}=await db.pool.query(`INSERT INTO venues(name,type,city,source,status)
  VALUES('Бар «Северный сад»','bar','Тестоград','Синтетика','verified') RETURNING id`);
 await app.listen({host:'127.0.0.1',port:53211});
 await mkdir(screenshots,{recursive:true});
 const page=await browser.newPage({viewport:{width:1366,height:900},colorScheme:'light'});
 const failures=[];
 page.on('pageerror',error=>{failures.push(error.message);console.error(error.message);});
 admin.on('pageerror',error=>{failures.push(error.message);console.error(error.message);});
 await admin.goto(origin+'/admin');
 await admin.getByLabel('Логин',{exact:true}).fill('browser-owner');
 await admin.getByLabel('Пароль',{exact:true}).fill(adminPassword);
 await admin.getByLabel('Код из приложения',{exact:true}).fill(adminCode());
 await admin.getByRole('button',{name:'Войти',exact:true}).click();
 await admin.getByRole('heading',{name:'Главная',exact:true}).waitFor();
 async function approve(name,section) {
  const previous=admin.locator('#action-dialog[open]');
  if(await previous.isVisible()) await previous.getByRole('button',{name:'Закрыть',exact:true}).click();
  await admin.goto(origin+'/admin/#'+section);
  await admin.getByRole('button',{name:'Заявки бизнеса',exact:true}).click();
  const dialog=admin.getByRole('dialog');
  const item=dialog.getByRole('heading',{name:new RegExp(name)}).locator('..');
  await item.getByRole('button',{name:'Рассмотреть',exact:true}).click();
  await dialog.getByLabel('Решение',{exact:true}).selectOption('approved');
  await dialog.getByLabel('Основание решения',{exact:true}).fill('Заявка проверена на синтетических данных');
  await dialog.getByRole('button',{name:'Продолжить',exact:true}).click();
  await dialog.getByLabel('Пароль',{exact:true}).fill(adminPassword);
  await dialog.getByLabel('Свежий код',{exact:true}).fill(adminCode());
  await dialog.getByRole('button',{name:'Подтвердить',exact:true}).click();
  await item.getByText('Одобрена · Synthetic Alpha',{exact:true}).waitFor();
 }
 await page.goto(origin+'/business');
 try { await page.getByRole('heading',{name:'Вход в кабинет'}).waitFor({timeout:5000}); }
 catch(error) { console.error(await page.locator('body').innerText()); throw error; }
 await page.getByLabel('Почта или имя пользователя').fill('alpha@example.invalid');
 await page.getByLabel('Пароль').fill(password);
 await page.getByRole('button',{name:'Войти',exact:true}).click();
 await page.getByRole('button',{name:'Подать заявку'}).click();
 await page.getByLabel('Поиск существующей карточки').fill('Северный сад');
 await page.getByRole('button',{name:'Найти в каталоге'}).click();
 await page.getByRole('button',{name:'Бар «Северный сад» · Тестоград'}).click();
 await page.getByLabel('Контакт представителя').fill('alpha@example.invalid');
 await page.getByLabel('Подтверждение полномочий или ссылка на документы').fill('Синтетическое письмо от владельца');
 const png=await sharp({create:{width:120,height:88,channels:3,background:'#578661'}}).png().toBuffer();
 await page.getByLabel('Изображение подтверждения (необязательно)').setInputFiles({name:'evidence.png',mimeType:'image/png',buffer:png});
 await page.getByRole('button',{name:'Отправить на проверку'}).click();
 await page.getByText('На рассмотрении',{exact:true}).waitFor();
 await page.screenshot({path:screenshots+'/claim.png',fullPage:true});
 await approve('Северный сад','venues');
 await admin.screenshot({path:screenshots+'/admin-claim.png',fullPage:true});
 await page.goto(origin+'/business');
 await page.getByRole('heading',{name:'Бар «Северный сад»'}).waitFor();
 await page.screenshot({path:screenshots+'/venue.png',fullPage:true});
 if(process.env.BUSINESS_FULL_BROWSER==='1') {
  await page.getByRole('button',{name:'Добавить позицию',exact:true}).click();
  assert.equal(await page.locator('#position-search').evaluate(node=>node===document.activeElement),true);
  await page.getByLabel('Название раздела').fill('Краны');
  await page.getByRole('button',{name:'Добавить раздел'}).click();
  await page.getByLabel('Название, пивоварня или штрихкод').fill('Synthetic position');
  await page.getByRole('button',{name:'Найти',exact:true}).click();
  await page.getByRole('button',{name:'Synthetic position · Synthetic brewery'}).click();
  await page.getByLabel('Цена',{exact:true}).fill('250');
  await page.getByLabel('Объём, мл').fill('330');
  await page.screenshot({path:screenshots+'/menu.png',fullPage:true});
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Опубликовать',exact:true}).click();
  await page.getByRole('link',{name:'Открыть публичное меню'}).waitFor();
  const published=await page.request.get(origin+'/business/menu/'+venue.id);
  assert.match(await published.text(),/Synthetic position/);
  await page.getByRole('button',{name:'Заявки',exact:true}).click();
  await page.getByLabel('Тип организации').selectOption('brewery');
  await page.getByLabel('Поиск существующей карточки').fill('Synthetic brewery');
  await page.getByRole('button',{name:'Найти в каталоге'}).click();
  await page.getByRole('button',{name:'Synthetic brewery',exact:true}).click();
  await page.getByLabel('Город',{exact:true}).fill('Тестоград');
  await page.getByLabel('Контакт представителя').fill('alpha@example.invalid');
  await page.getByLabel('Подтверждение полномочий или ссылка на документы').fill('Синтетическое письмо производителя');
  await page.getByRole('button',{name:'Отправить на проверку'}).click();
  await page.getByText('На рассмотрении',{exact:true}).waitFor();
  await approve('Synthetic brewery','breweries');
  await page.reload();
  await page.getByLabel('Организация').selectOption({label:'Synthetic brewery'});
  await page.getByRole('button',{name:'Открыть ассортимент'}).click();
  await page.getByRole('heading',{name:'Synthetic position'}).waitFor();
  await page.screenshot({path:screenshots+'/brewery.png',fullPage:true});
  await page.getByLabel('Организация').selectOption({label:'Бар «Северный сад»'});
 }
 if(process.env.BUSINESS_COMMUNICATION_BROWSER==='1') {
  await page.getByRole('button',{name:'Создать публикацию'}).click();
  await page.getByLabel('Заголовок').fill('Новая выставка');
  await page.getByLabel('Текст публикации').fill('Синтетическая новость для проверки подписок.');
  await page.getByRole('button',{name:'Сохранить публикацию'}).click();
  await page.getByRole('heading',{name:'Новая выставка'}).waitFor();
  await page.screenshot({path:screenshots+'/publications.png',fullPage:true});
  await page.getByRole('button',{name:'Мероприятия',exact:true}).click();
  await page.getByRole('heading',{name:'Новое мероприятие'}).waitFor();
  await page.screenshot({path:screenshots+'/events.png',fullPage:true});
 }
 if(process.env.BUSINESS_ANALYTICS_BROWSER==='1') {
  const opened=await page.request.get(origin+'/v1/venues/'+venue.id,{headers:{authorization:'Bearer '+a.token}});
  assert.equal(opened.status(),200);
  await page.getByRole('button',{name:'Аналитика',exact:true}).click();
  await page.getByRole('heading',{name:'Сравнение периодов'}).waitFor();
  assert.equal(await page.getByRole('row',{name:/Просмотры карточки/}).getByRole('cell').first().textContent(),'1');
  const refreshed=page.waitForResponse(response=>response.url().includes('/analytics?')&&response.ok());
  await page.getByLabel('Период',{exact:true}).selectOption({label:'Сегодня'});
  await refreshed;
  await page.getByRole('link',{name:'Скачать CSV'}).waitFor();
  await page.screenshot({path:screenshots+'/analytics.png',fullPage:true});
 }
 await page.getByRole('button',{name:'Команда',exact:true}).click();
 await page.getByRole('heading',{name:'Пригласить сотрудника'}).waitFor();
 await page.getByLabel('Почта аккаунта KraPiva').fill('beta@example.invalid');
 await page.getByRole('button',{name:'Создать приглашение'}).click();
 assert.match(await page.getByLabel('Ссылка для сотрудника').inputValue(),/#invite=[A-Za-z0-9_-]{43}$/);
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'Тема системы'}).click();
 await page.getByRole('button',{name:'Светлая тема'}).click();
 assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
 await page.getByRole('button',{name:'Обновить список приглашений'}).click();
 await page.getByText('beta@example.invalid · Редактор').waitFor();
 await page.screenshot({path:screenshots+'/team-mobile-dark.png',fullPage:true});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
 assert.deepEqual(failures,[]);
 console.log('Business Chromium: claim, role workspace, invitation and mobile dark theme passed');
} finally {
 await browser.close();
 await app.close();
 await db.close();
 await rm(root,{force:true,recursive:true});
}
