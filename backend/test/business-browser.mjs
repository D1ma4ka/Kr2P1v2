import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {buildApp} from '../dist/src/app.js';
import {readConfig} from '../dist/src/config.js';
import {migrate} from '../dist/src/db/migrate.js';
import {hashPassword} from '../dist/src/identity/passwords.js';
import {fixtures} from '../dist/test/fixtures.js';
import {testDatabase} from '../dist/test/database.js';

const db=await testDatabase();
const origin='http://127.0.0.1:53211';
const screenshots=process.env.BUSINESS_SCREENSHOTS??'../work/business-browser';
const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_BUSINESS_ORIGIN:origin}),db.pool);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH??'/usr/bin/chromium',headless:true});
try {
 await migrate(db.pool);
 const {a,position}=await fixtures(db.pool);
 const password=randomBytes(24).toString('base64url');
 await db.pool.query('UPDATE users SET email_verified_at=now(),password_hash=$1 WHERE id=$2',[await hashPassword(password),a.id]);
 const {rows:[venue]}=await db.pool.query(`INSERT INTO venues(name,type,city,source,status)
  VALUES('Бар «Северный сад»','bar','Тестоград','Синтетика','verified') RETURNING id`);
 await app.listen({host:'127.0.0.1',port:53211});
 await mkdir(screenshots,{recursive:true});
 const page=await browser.newPage({viewport:{width:1366,height:900},colorScheme:'light'});
 const failures=[];
 page.on('pageerror',error=>{failures.push(error.message);console.error(error.message);});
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
 await page.getByRole('button',{name:'Отправить на проверку'}).click();
 await page.getByText('На рассмотрении',{exact:true}).waitFor();
 await page.screenshot({path:screenshots+'/claim.png',fullPage:true});
 const {rows:[review]}=await db.pool.query(`INSERT INTO business_verification_reviews(venue_id,state,source,note)
  VALUES($1,'verified','Автопроверка','Синтетическая запись') RETURNING id`,[venue.id]);
 await db.pool.query("INSERT INTO business_members(business_id,user_id,role) VALUES($1,$2,'owner')",[review.id,a.id]);
 await page.goto(origin+'/business');
 await page.getByRole('heading',{name:'Бар «Северный сад»'}).waitFor();
 await page.screenshot({path:screenshots+'/venue.png',fullPage:true});
 if(process.env.BUSINESS_FULL_BROWSER==='1') {
  await page.getByRole('button',{name:'Обновить меню'}).click();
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
  const {rows:[brewery]}=await db.pool.query("SELECT r.brewery_id AS id FROM beer_positions p JOIN beer_releases r ON r.id=p.release_id WHERE p.id=$1",[position]);
  const {rows:[brewReview]}=await db.pool.query(`INSERT INTO business_verification_reviews(brewery_id,state,source,note)
   VALUES($1,'verified','Автопроверка','Синтетическая запись') RETURNING id`,[brewery.id]);
  await db.pool.query("INSERT INTO business_members(business_id,user_id,role) VALUES($1,$2,'owner')",[brewReview.id,a.id]);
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
  await page.getByRole('button',{name:'Аналитика',exact:true}).click();
  await page.getByRole('heading',{name:'Сравнение периодов'}).waitFor();
  await page.getByLabel('Период',{exact:true}).selectOption({label:'Сегодня'});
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
}
