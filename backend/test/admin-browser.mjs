import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {existsSync} from 'node:fs';
import {mkdir,mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout} from 'node:timers/promises';
import {chromium,webkit} from 'playwright-core';
import {buildApp} from '../dist/src/app.js';
import {readConfig} from '../dist/src/config.js';
import {migrate} from '../dist/src/db/migrate.js';
import {FileStorage} from '../dist/src/media/storage.js';
import {MediaService} from '../dist/src/media/service.js';
import {bootstrapAdmin} from '../dist/src/admin/auth.js';
import {decryptFactor,factorCode} from '../dist/src/admin/totp.js';
import {fixtures} from '../dist/test/fixtures.js';
import {testDatabase} from '../dist/test/database.js';

const engine=process.env.KRAPIVA_ADMIN_BROWSER_ENGINE??'chromium';
if(!['chromium','webkit'].includes(engine)) throw new Error('Choose chromium or webkit');
const executablePath=engine==='chromium'?(process.env.CHROME_BIN??['/usr/bin/google-chrome','/usr/bin/chromium'].find(existsSync)):undefined;
if(engine==='chromium'&&!executablePath) throw new Error('Set CHROME_BIN to an installed Chromium executable');
const shots = resolve(process.env.KRAPIVA_ADMIN_EVIDENCE_DIR ?? '../work/admin-browser');
const mediaRoot = await mkdtemp(join(tmpdir(),'krapiva-admin-media-'));
const db = await testDatabase();
const key = randomBytes(32), factor = randomBytes(20), password = randomBytes(24).toString('base64url');
const config = readConfig({
  NODE_ENV:'test', LOG_LEVEL:'silent', KRAPIVA_ADMIN_ORIGIN:'http://127.0.0.1:3000',
  KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex'), KRAPIVA_ADMIN_ENVIRONMENT_LABEL:'Изолированный стенд',
  KRAPIVA_ADMIN_VENUE_MAP:JSON.stringify({tileUrl:'https://tiles.example.invalid/{z}/{x}/{y}.png',
    attribution:'Синтетическая карта',attributionUrl:'https://tiles.example.invalid/terms'}),
  KRAPIVA_ADMIN_ENVIRONMENTS:JSON.stringify([{id:'offline',label:'Недоступный стенд',stage:'test',origin:'http://127.0.0.1:9'}]),
});
let browser, app, lastStep = -1;
async function freshCode() {
  const getStep = () => Math.floor(Date.now()/30_000);
  if(lastStep===-1) {
    lastStep=getStep();
    return factorCode(factor,lastStep);
  }
  let step = Math.max(getStep()-1,lastStep+1);
  if (step > getStep()+1) {
    await setTimeout((step-1)*30_000-Date.now()+100);
    step = Math.max(getStep()-1,lastStep+1);
  }
  lastStep = step;
  return factorCode(factor,step);
}

try {
  await migrate(db.pool);
  const f = await fixtures(db.pool);
  const displayName = 'Профиль для проверки поиска';
  const profileReportId=randomUUID();
  await db.pool.query('UPDATE users SET display_name=$1 WHERE id=$2',[displayName,f.a.id]);
  await db.pool.query("INSERT INTO reports(id,reporter_id,subject_type,subject_id,reason) VALUES($1,$2,'user',$3,'Тестовая жалоба')",
    [profileReportId,f.b.id,f.a.id]);
  await bootstrapAdmin(db.pool,key,'review-owner',password,factor);
  const storage = new FileStorage(mediaRoot);
  await storage.initialize();
  const media = new MediaService(db.pool,storage);
  const sourceImage = await sharp({create:{width:60,height:48,channels:3,background:'#ca9951'}}).png().toBuffer();
  const photo = await media.upload(f.a.id,sourceImage,'image/png');
  await db.pool.query("UPDATE user_profiles SET profile_visibility='public' WHERE user_id=$1",[f.a.id]);
  const publicCheckin=(await db.pool.query("INSERT INTO checkins(user_id,position_id,occurred_at,visibility) VALUES($1,$2,now(),'public') RETURNING id",
    [f.a.id,f.position])).rows[0].id;
  await media.attach(f.a.id,publicCheckin,1,[photo.id]);
  app = buildApp(config,db.pool,media);
  const url = await app.listen({host:'127.0.0.1',port:0});
  config.admin.current.origin = url;
  const photoReport=randomUUID();
  const submitted=await fetch(url+'/v1/reports/'+photoReport,{
    method:'PUT',headers:{authorization:'Bearer '+f.b.token,'content-type':'application/json'},
    body:JSON.stringify({subjectType:'photo',subjectId:photo.id,reason:'Синтетическая жалоба для браузерной проверки'}),
  });
  assert.equal(submitted.status,200);
  const companionTag=(await db.pool.query(`INSERT INTO checkin_companions(checkin_id,author_id,user_id)
    VALUES($1,$2,$3) RETURNING id`,[publicCheckin,f.a.id,f.b.id])).rows[0].id;
  const companionReport=await fetch(url+'/v1/reports/'+randomUUID(),{
    method:'PUT',headers:{authorization:'Bearer '+f.b.token,'content-type':'application/json'},
    body:JSON.stringify({subjectType:'companion',subjectId:companionTag,reason:'Синтетическая жалоба на отметку'}),
  });
  assert.equal(companionReport.status,200);
  browser=engine==='webkit'?await webkit.launch({headless:true}):await chromium.launch({executablePath,headless:true});
  const page = await browser.newPage({viewport:{width:1366,height:900},locale:'ru-RU',colorScheme:'light'});
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror',error => errors.push(error.message));
  await mkdir(shots,{recursive:true});
  const screenshot = name => page.screenshot({path:join(shots,name+'.png'),fullPage:true,animations:'disabled'});
  const heading = name => page.getByRole('heading',{name,exact:true});
  const dialog = page.getByRole('dialog');
  const confirm = async label => {
    await dialog.getByLabel('Пароль',{exact:true}).fill(password);
    await dialog.getByLabel('Свежий код',{exact:true}).fill(await freshCode());
    await dialog.getByRole('button',{name:label,exact:true}).click();
    await dialog.waitFor({state:'hidden'});
  };
  await page.goto(url+'/admin/');
  await heading('Вход в панель').waitFor();
  await screenshot('login');
  await page.getByLabel('Логин',{exact:true}).fill('review-owner');
  await page.getByLabel('Пароль',{exact:true}).fill(password);
  await page.getByLabel('Код из приложения',{exact:true}).fill(await freshCode());
  const signedIn=page.waitForResponse(response=>response.url().endsWith('/admin/api/login')&&response.request().method()==='POST');
  await page.getByRole('button',{name:'Войти',exact:true}).click();
  const loginResult=await signedIn;
  if(loginResult.status()!==204) assert.fail(await loginResult.text());
  await heading('Главная').waitFor();
  await page.getByText('Новые регистрации',{exact:true}).waitFor();
  await page.getByText('Работает',{exact:true}).first().waitFor();
  assert.doesNotMatch(await page.locator('main').innerText(),/undefined|\[object /);
  await screenshot('overview');
  const shortcuts=heading('Быстрые действия').locator('..').locator('..');
  await shortcuts.getByRole('button',{name:'Добавить',exact:true}).click();
  await dialog.getByRole('button',{name:'Добавить пиво',exact:true}).click();
  await dialog.getByLabel('Название',{exact:true}).waitFor();
  await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();
  await page.getByText('Показатели по разделам',{exact:true}).click();
  await heading('Качество каталога').waitFor();
  await page.getByText('Среднее время рассмотрения, ч',{exact:true}).waitFor();
  await screenshot('dashboard-details');
  await page.getByText('Показатели по разделам',{exact:true}).click();

  await page.getByRole('button',{name:'Вчера',exact:true}).click();
  await page.getByText('Новые регистрации',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Вчера',exact:true}).getAttribute('aria-pressed'),'true');
  await page.getByRole('link',{name:'Аналитика',exact:true}).first().click();
  await heading('Аналитика').waitFor();
  await page.getByRole('button',{name:'Свой период',exact:true}).click();
  await page.getByLabel('Начало',{exact:true}).fill('2026-11-01');
  await page.getByLabel('Конец',{exact:true}).fill('2026-11-30');
  await page.getByRole('button',{name:'Показать',exact:true}).click();
  await page.getByText('01.11.2026 — 30.11.2026 · Москва',{exact:true}).waitFor();
  await heading('Активность и социальные функции').waitFor();
  await heading('Открытия разделов в приложении').waitFor();
  await page.getByRole('button',{name:'Сравнить с предыдущим периодом',exact:true}).click();
  await page.getByText('0 → 0',{exact:true}).first().waitFor();
  await screenshot('analytics');
  await page.getByRole('button',{name:'Добавить раздел в избранное'}).click();
  await heading('Избранное').waitFor();
  await page.reload();
  await heading('Избранное').waitFor();

  await page.getByRole('button',{name:/Поиск по панели/}).click();
  const search = page.getByRole('searchbox',{name:'Запрос'});
  await search.fill('Аналитика');
  await page.getByRole('dialog').getByRole('link',{name:'Аналитика',exact:true}).waitFor();
  await search.fill(displayName);
  const result = page.getByRole('link',{name:new RegExp(displayName)});
  await result.waitFor();
  assert.doesNotMatch(await page.getByRole('dialog').innerText(),/undefined|\[object /);
  await screenshot('search');
  await result.click();
  await heading('Пользователи').waitFor();
  await heading(displayName).waitFor();
  await page.getByRole('button',{name:'Временные ограничения',exact:true}).click();
  const restrictionDialog = page.getByRole('dialog');
  await restrictionDialog.getByLabel('Что ограничить',{exact:true}).selectOption('publishing');
  await restrictionDialog.getByLabel('Срок',{exact:true}).selectOption('168');
  await screenshot('account-restrictions');
  await restrictionDialog.getByRole('button',{name:'Закрыть',exact:true}).click();
  await page.getByRole('link',{name:'Главная',exact:true}).click();
  await page.getByRole('link',{name:'Открыть жалобы',exact:false}).click();
  await heading('Жалобы').waitFor();
  const profileReport=page.getByRole('link',{name:'Жалоба на профиль',exact:true});
  await profileReport.click();
  await page.getByRole('button',{name:'Запросить уточнение',exact:true}).click();
  await dialog.getByLabel('Вопрос автору жалобы',{exact:true}).fill('Что именно требует проверки?');
  await dialog.getByRole('button',{name:'Запросить уточнение',exact:true}).click();
  await heading('Уточнения по жалобе').waitFor();
  await page.getByText('Ожидаем ответа',{exact:true}).waitFor();
  await screenshot('report-question');
  await page.getByRole('button',{name:'Приоритет и ответственный',exact:true}).click();
  const triageDialog = page.getByRole('dialog');
  await triageDialog.getByLabel('Приоритет',{exact:true}).selectOption('urgent');
  await triageDialog.getByLabel('Ответственный',{exact:true}).selectOption({label:'review-owner'});
  await triageDialog.getByRole('button',{name:'Сохранить',exact:true}).click();
  await heading('История рассмотрения').waitFor();
  await page.getByRole('link',{name:'Все записи',exact:true}).click();
  await page.getByLabel('Ответственный',{exact:true}).selectOption('mine');
  await page.getByText('Срочная · review-owner',{exact:true}).waitFor();
  await screenshot('moderation-queue');
  assert.equal((await fetch(url+'/admin/api/work/reports/'+photoReport+'/photo')).status,401);
  await page.getByLabel('Ответственный',{exact:true}).selectOption('');
  await page.getByLabel('Тип жалобы',{exact:true}).selectOption('photo');
  await page.getByRole('link',{name:'Жалоба на фото',exact:true}).click();
  const reportedPhoto=page.getByAltText('Фотография, на которую поступила жалоба');
  await reportedPhoto.waitFor();
  await page.waitForFunction(()=>document.querySelector('.record-photo')?.naturalWidth>0);
  await screenshot('reported-photo');
  const publicPhoto=()=>fetch(url+'/v1/media/'+photo.id,{headers:{authorization:'Bearer '+f.b.token}});
  await page.getByRole('button',{name:'Скрыть фотографию',exact:true}).click();
  await dialog.getByLabel('Причина решения',{exact:true}).fill('Синтетическое решение');
  await confirm('Скрыть фотографию');
  assert.equal((await publicPhoto()).status,404);
  await page.getByRole('button',{name:'Восстановить фотографию',exact:true}).click();
  await dialog.getByLabel('Причина решения',{exact:true}).fill('Синтетический пересмотр');
  await confirm('Восстановить фотографию');
  assert.equal((await publicPhoto()).status,200);
  await page.getByRole('link',{name:'Все записи',exact:true}).click();
  await page.getByLabel('Тип жалобы',{exact:true}).selectOption('companion');
  await page.getByRole('link',{name:'Жалоба на отметку',exact:true}).click();
  await page.getByRole('button',{name:'Скрыть отметку',exact:true}).waitFor();
  await page.getByText('Отметка в чекине',{exact:true}).waitFor();
  await page.getByRole('link',{name:'Все записи',exact:true}).click();
  await page.getByRole('button',{name:'Публичные чекины',exact:true}).click();
  await dialog.getByText(displayName,{exact:false}).waitFor();
  await screenshot('moderation-checkins');
  await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();

  await page.getByRole('button',{name:/Активное окружение/}).click();
  await page.getByRole('button',{name:'Недоступный стенд',exact:true}).click();
  await page.getByText('Выбранное окружение недоступно.',{exact:false}).waitFor();
  await page.getByRole('button',{name:'Закрыть',exact:true}).click();
  assert.match(await page.getByRole('button',{name:/Активное окружение/}).textContent(),/Изолированный стенд/);

  await page.getByRole('link',{name:'Главная',exact:true}).click();
  await page.getByRole('navigation').getByRole('link',{name:'Технические работы',exact:true}).click();
  await page.getByRole('button',{name:'Включить техработы',exact:true}).click();
  await dialog.getByText('Основные функции приложения станут временно недоступны.',{exact:false}).waitFor();
  await screenshot('maintenance-confirmation');
  await confirm('Включить техработы');
  const appUrl = url+'/v1/me';
  const client = {headers:{authorization:'Bearer '+f.a.token}};
  assert.equal((await page.request.get(appUrl,client)).status(),503);
  await page.getByRole('button',{name:'Вернуть прежний режим',exact:true}).click();
  await confirm('Вернуть прежний режим');
  assert.equal((await page.request.get(appUrl,client)).status(),200);

  await page.getByRole('link',{name:'Состояние сервисов',exact:true}).click();
  await page.getByText('Хранилище файлов',{exact:true}).waitFor();
  await screenshot('services');
  await page.getByRole('link',{name:'Команда',exact:true}).click();
  await heading('Команда').waitFor();
  await page.getByRole('button',{name:'Пригласить',exact:true}).click();
  await dialog.getByLabel('Логин нового администратора',{exact:true}).fill('review-helper');
  await dialog.getByLabel('Роль',{exact:true}).selectOption('moderator');
  await screenshot('team-invitation');
  await dialog.getByLabel('Пароль',{exact:true}).fill(password);
  await dialog.getByLabel('Свежий код',{exact:true}).fill(await freshCode());
  await dialog.getByRole('button',{name:'Создать ссылку',exact:true}).click();
  const inviteField = dialog.getByLabel('Одноразовая ссылка',{exact:true});
  await inviteField.waitFor();
  const invite = await inviteField.inputValue();
  await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();
  const invited = await browser.newPage({locale:'ru-RU'});
  await invited.goto(invite);
  const invitationPassword = randomBytes(24).toString('base64url');
  await invited.getByLabel('Новый пароль (от 16 символов)',{exact:true}).fill(invitationPassword);
  const access = (await db.pool.query("SELECT account_id,factor FROM admin_access_links WHERE login='review-helper'")).rows[0];
  const helperFactor = decryptFactor(key,access.account_id,access.factor);
  await invited.locator('#setup-content').getByLabel('Код из приложения',{exact:true}).fill(factorCode(helperFactor,Math.floor(Date.now()/30_000)));
  await invited.getByRole('button',{name:'Подтвердить доступ',exact:true}).click();
  await invited.getByRole('heading',{name:'Доступ готов',exact:true}).waitFor();
  await invited.close();
  await page.reload();
  await page.getByText('Доступ открыт',{exact:true}).nth(1).waitFor();
  await screenshot('team');

  await page.getByRole('link',{name:'Пивоварни',exact:true}).click();
  await page.getByRole('button',{name:'Добавить пивоварню',exact:true}).click();
  await dialog.getByLabel('Название',{exact:true}).fill('Пивоварня для браузерной проверки');
  await dialog.getByLabel('Источник сведений',{exact:true}).fill('Синтетический источник');
  await dialog.getByText('Социальные сети',{exact:true}).click();
  await dialog.getByLabel('Telegram',{exact:true}).fill('https://t.me/krapiva_synthetic');
  await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
  await heading('Пивоварня для браузерной проверки').waitFor();
  await heading('Позиции каталога').waitFor();
  await page.getByText('https://t.me/krapiva_synthetic',{exact:true}).waitFor();
  await screenshot('organization-details');
  await page.getByRole('button',{name:'Проверка организации',exact:true}).click();
  await dialog.getByRole('button',{name:'Рассмотреть организацию',exact:true}).click();
  await dialog.getByLabel('Источник полномочий организации',{exact:true}).fill('Тестовый источник');
  await screenshot('business-review');
  await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();
  await page.getByRole('link',{name:'Каталог пива',exact:true}).click();
  await page.getByRole('button',{name:'Добавить пиво',exact:true}).click();
  await dialog.getByLabel('Название',{exact:true}).fill('Позиция для браузерной проверки');
  await dialog.getByLabel('Пивоварня',{exact:true}).fill('браузерной проверки');
  await dialog.getByRole('button',{name:/Пивоварня для браузерной проверки/}).click();
  await dialog.getByLabel('Упаковка',{exact:true}).fill('Банка');
  await dialog.getByLabel('Объём, мл',{exact:true}).fill('500');
  await dialog.getByLabel('Источник сведений',{exact:true}).fill('Синтетический источник');
  await screenshot('catalog-editor');
  await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
  await heading('Позиция для браузерной проверки').waitFor();
  const positionId=new URL(page.url()).hash.split('/')[1];
  const syntheticBrewery=(await db.pool.query(`SELECT r.brewery_id AS id FROM beer_positions p
    JOIN beer_releases r ON p.release_id=r.id WHERE p.id=$1`,[positionId])).rows[0].id;
  await db.pool.query(`WITH extra AS (
    INSERT INTO beer_releases(brewery_id,name) SELECT $1::uuid,'Артикул '||lpad(batch::text,2,'0') FROM generate_series(1,27) batch
    UNION ALL SELECT $1::uuid,'=1+1' UNION ALL SELECT $1::uuid,'Черновик для проверки CSV' RETURNING id,name
   ) INSERT INTO beer_positions(release_id,source,status)
   SELECT id,'Синтетика',CASE WHEN name LIKE 'Черновик%' THEN 'pending' ELSE 'verified' END FROM extra`,[syntheticBrewery]);
  await db.pool.query(`INSERT INTO beer_positions(release_id,packaging,volume_ml,source,status,verified_at)
    SELECT release_id,packaging,volume_ml,source,status,verified_at FROM beer_positions WHERE id=$1`,[positionId]);
  await page.getByRole('button',{name:'Похожие позиции',exact:true}).click();
  await dialog.getByRole('button',{name:'Проверить объединение',exact:true}).first().click();
  await dialog.getByText('Записи в избранном',{exact:true}).waitFor();
  await screenshot('duplicate-review');
  await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();
  await page.getByRole('link',{name:'Все записи',exact:true}).click();
  await page.getByText('Вид списка',{exact:true}).click();
  await page.getByRole('checkbox',{name:'Показать таблицей',exact:true}).check();
  const directory=page.getByRole('table',{name:'Каталог пива',exact:true});
  await directory.getByRole('columnheader',{name:'Упаковка',exact:true}).waitFor();
  await page.getByRole('checkbox',{name:'Столбец Упаковка',exact:true}).uncheck();
  assert.equal(await directory.getByRole('columnheader',{name:'Упаковка',exact:true}).count(),0);
  const downloadCatalogPage = async () => {
    const pendingVisible = await directory.getByRole('link',{name:'Черновик для проверки CSV',exact:true}).count();
    const download = page.waitForEvent('download');
    await page.getByRole('button',{name:'Скачать страницу CSV',exact:true}).click();
    const csv = await readFile(await (await download).path(),'utf8');
    assert.ok(!csv.includes('Черновик для проверки CSV'),csv);
    assert.ok(!csv.split('\n')[0].includes('Упаковка'),csv);
    return {csv,pendingVisible};
  };
  const firstCatalogPage = await downloadCatalogPage();
  await page.getByRole('button',{name:'Дальше',exact:true}).click();
  await page.getByText('Страница 2',{exact:true}).waitFor();
  const secondCatalogPage = await downloadCatalogPage();
  assert.equal(firstCatalogPage.pendingVisible + secondCatalogPage.pendingVisible,1);
  const catalogCsv = firstCatalogPage.csv + secondCatalogPage.csv;
  assert.ok(catalogCsv.includes("'=1+1"),catalogCsv);
  await page.getByRole('button',{name:'Назад',exact:true}).click();
  await page.getByText('Страница 1',{exact:true}).waitFor();
  await screenshot('catalog-columns');
  await page.getByRole('button',{name:'Загрузить каталог',exact:true}).click();
  const csv=Buffer.from('Название;Пивоварня;Источник\nНовая позиция;Пивоварня для браузерной проверки;Синтетический источник');
  await dialog.getByLabel('Файл каталога',{exact:true}).setInputFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:csv});
  await dialog.getByRole('button',{name:'Загрузить для проверки',exact:true}).click();
  await dialog.getByRole('button',{name:'Проверить строки',exact:true}).click();
  await dialog.getByText('Готово: 1 из 1. Ошибок: 0.',{exact:true}).waitFor();
  await screenshot('catalog-import-preview');
  await dialog.getByRole('button',{name:'Добавить в каталог',exact:true}).click();
  let releaseImport;
  const importGate=new Promise(resolve=>{releaseImport=resolve;});
  await page.route(/\/admin\/api\/catalog\/imports\/[a-f0-9-]+$/,async route=>{
    await importGate;
    await route.continue();
  });
  try {
    await dialog.getByLabel('Пароль',{exact:true}).fill(password);
    await dialog.getByLabel('Свежий код',{exact:true}).fill(await freshCode());
    await dialog.getByRole('button',{name:'Добавить',exact:true}).click();
    await dialog.getByText('Сохраняем позиции…',{exact:true}).waitFor({state:'visible'});
    assert.equal((await db.pool.query("SELECT 1 FROM beer_releases WHERE name='Новая позиция'")).rowCount,0);
  } finally {releaseImport();}
  await dialog.waitFor({state:'hidden'});
  await page.getByText('Добавлено позиций: 1.',{exact:true}).waitFor();
  assert.equal((await db.pool.query("SELECT 1 FROM beer_releases WHERE name='Новая позиция'")).rowCount,1);

  const eventVenue=randomUUID();
  await db.pool.query("INSERT INTO venues(id,name,type,city,source,status) VALUES($1,'Место для браузерной проверки','bar','Тестоград','Синтетика','verified')",[eventVenue]);
  await page.getByRole('link',{name:'Заведения',exact:true}).click();
  await page.getByRole('link',{name:'Место для браузерной проверки',exact:true}).click();
  await page.getByRole('button',{name:'Фотографии',exact:true}).click();
  await dialog.getByRole('button',{name:'Добавить фото',exact:true}).click();
  await dialog.getByLabel('Файл изображения',{exact:true}).setInputFiles({name:'gallery.png',mimeType:'image/png',buffer:sourceImage});
  await dialog.getByLabel('Источник изображения',{exact:true}).fill('Снимок зала для проверки');
  await dialog.getByLabel('У меня есть право использовать изображение',{exact:true}).check();
  await dialog.getByRole('button',{name:'Сохранить изображение',exact:true}).click();
  await dialog.getByRole('img',{name:'Фото заведения 1',exact:true}).waitFor();
  await screenshot('venue-gallery');
  await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();
  const tileOrigin = 'https://tiles.example.invalid/**';
  await page.route(tileOrigin,route=>route.fulfill({status:503,body:'Unavailable'}));
  await page.getByRole('button',{name:'Редактировать',exact:true}).click();
  await dialog.getByRole('button',{name:'Выбрать координаты на карте',exact:true}).click();
  await dialog.getByText('Карта недоступна. Введите координаты вручную.',{exact:true}).waitFor();
  assert.equal(await dialog.getByRole('button',{name:'Выбрать центр карты',exact:true}).isEnabled(),false);
  assert.equal(await dialog.getByLabel('Широта',{exact:true}).isEditable(),true);
  await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();
  await page.unroute(tileOrigin);
  await page.route(tileOrigin,route=>route.fulfill({status:200,contentType:'image/png',body:sourceImage}));
  await page.getByRole('button',{name:'Редактировать',exact:true}).click();
  await dialog.getByLabel('Широта',{exact:true}).fill('55.7558');
  await dialog.getByLabel('Долгота',{exact:true}).fill('37.6176');
  await dialog.getByRole('button',{name:'Выбрать координаты на карте',exact:true}).click();
  await dialog.getByText('Выберите точку на карте или нажмите «Выбрать центр карты».',{exact:true}).waitFor();
  await dialog.getByRole('link',{name:'Синтетическая карта',exact:true}).waitFor();
  const chooseCenter = dialog.getByRole('button',{name:'Выбрать центр карты',exact:true});
  await chooseCenter.focus();
  await page.keyboard.press('Enter');
  assert.equal(await dialog.getByLabel('Широта',{exact:true}).inputValue(),'55.7558');
  assert.equal(await dialog.getByLabel('Долгота',{exact:true}).inputValue(),'37.6176');
  await dialog.getByRole('region',{name:'Карта выбора координат',exact:true}).click({position:{x:200,y:160}});
  const latitude = Number(await dialog.getByLabel('Широта',{exact:true}).inputValue());
  const longitude = Number(await dialog.getByLabel('Долгота',{exact:true}).inputValue());
  assert.notEqual(latitude,55.7558);
  assert.notEqual(longitude,37.6176);
  assert.equal(await dialog.getByLabel('Источник координат',{exact:true}).inputValue(),'Карта: Синтетическая карта');
  await screenshot('venue-map');
  await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  assert.deepEqual((await db.pool.query('SELECT latitude,longitude FROM venues WHERE id=$1',[eventVenue])).rows[0],
    {latitude,longitude});
  await page.unroute(tileOrigin);
  await page.getByRole('link',{name:'Мероприятия',exact:true}).click();
  await page.getByRole('button',{name:'Добавить мероприятие',exact:true}).click();
  await dialog.getByLabel('Название',{exact:true}).fill('Браузерное мероприятие');
  await dialog.getByLabel('Адрес проведения',{exact:true}).fill('Адрес с афиши');
  await dialog.getByLabel('Возраст от',{exact:true}).fill('21');
  await dialog.getByLabel('Заведение',{exact:true}).fill('Место для браузерной');
  await dialog.getByRole('button',{name:/Место для браузерной проверки/}).click();
  await dialog.getByLabel('Описание',{exact:true}).fill('Синтетический сценарий');
  await dialog.getByLabel('Начало (время браузера)',{exact:true}).fill('2027-01-10T18:00');
  await dialog.getByLabel('Окончание (время браузера)',{exact:true}).fill('2027-01-10T21:00');
  await dialog.getByLabel('Источник сведений',{exact:true}).fill('Синтетический источник');
  await dialog.getByLabel('Состояние',{exact:true}).selectOption('published');
  await screenshot('event-editor');
  await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
  await heading('Браузерное мероприятие').waitFor();
  await page.getByText('Адрес с афиши',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Добавить памятную медаль',exact:true}).waitFor();
  const campaignArt=await sharp(sourceImage).webp().toBuffer();
  const campaignHash=createHash('sha256').update(campaignArt).digest('hex');
  await db.pool.query('INSERT INTO kra_art(hash,bytes) VALUES($1,$2)',[campaignHash,campaignArt]);
  await db.pool.query(`INSERT INTO kra_item_definitions(id,name,kind,category,rarity,slots,render,asset_hash,collectible)
    VALUES('browser_campaign_figure','Фигурка участников','decor','partner','rare',ARRAY['shelf_slot_01'],'{}',$1,true)`,[campaignHash]);
  await page.getByRole('button',{name:'Кампании партнёров',exact:true}).click();
  await dialog.getByRole('button',{name:'Создать кампанию',exact:true}).click();
  await dialog.getByLabel('Название кампании',{exact:true}).fill('Коллекция участников');
  await dialog.getByLabel('Коллекционный предмет',{exact:true}).fill('Фигурка');
  await dialog.getByRole('button',{name:'Фигурка участников',exact:true}).click();
  assert.equal(await dialog.getByLabel('Заведение-партнёр',{exact:true}).inputValue(),'Место для браузерной проверки');
  await dialog.getByLabel('Основание',{exact:true}).fill('Синтетический список участников');
  await screenshot('partner-campaign');
  await dialog.getByRole('button',{name:'Продолжить',exact:true}).click();
  await dialog.getByText('Каждому подтверждённому участнику доступна одна награда',{exact:false}).waitFor();
  await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();
  await page.getByRole('link',{name:'Достижения',exact:true}).click();
  await page.getByRole('button',{name:'Добавить медаль',exact:true}).click();
  await dialog.getByRole('button',{name:'По условию',exact:true}).click();
  await dialog.getByLabel('Название',{exact:true}).fill('Пробная памятная медаль');
  await dialog.getByLabel('Описание',{exact:true}).fill('Проверка безопасного правила');
  await dialog.getByLabel('Категория и условие',{exact:true}).selectOption('anniversary');
  await dialog.getByRole('button',{name:'Предпросмотр',exact:true}).click();
  await heading('Предпросмотр медали').waitFor();
  await dialog.getByText('Медаль будет получена.',{exact:true}).waitFor();
  await screenshot('badge-rule-preview');
  await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();

  const stripe=await sharp({create:{width:8,height:16,channels:4,background:'#77a953'}}).png().toBuffer();
  const thumb=await sharp({create:{width:24,height:16,channels:4,background:{r:0,g:0,b:0,alpha:0}}})
    .composite([{input:stripe,top:0,left:0},{input:stripe,top:0,left:16}]).webp({lossless:true}).toBuffer();
  const artHash=createHash('sha256').update(thumb).digest('hex');
  await db.pool.query('INSERT INTO kra_art(hash,bytes) VALUES($1,$2)',[artHash,thumb]);
  await db.pool.query(`INSERT INTO kra_item_definitions(id,name,kind,category,rarity,slots,render,asset_hash)
    VALUES('browser_preview_hat','Образец посадки','wear','wear','common',ARRAY['head'],'{"displayWidth":160}',$1),
      ('browser_preview_cup','Памятный кубок','decor','cup','rare',ARRAY['shelf_slot_01','shelf_slot_04'],'{}',$1)`,[artHash]);
  await page.getByRole('link',{name:'Питомцы',exact:true}).click();
  const item=page.locator('.check-row').filter({hasText:'Образец посадки'});
  await item.getByRole('button',{name:'Предпросмотр',exact:true}).click();
  const petPicker=dialog.getByLabel('Питомец',{exact:true});
  const bitmap=dialog.locator('canvas');
  await bitmap.waitFor();
  const snapshots=new Set();
  for(const name of ['hop','cap','bottle','nettle','tap']) {
    await petPicker.selectOption('starter_'+name);
    const prior=[...snapshots];
    const image=await page.waitForFunction(history=>{
      const canvas=document.querySelector('canvas');
      if(!canvas) return;
      const data=canvas.toDataURL();
      if(data.length>6000 && !history.includes(data)) return data;
    },prior);
    snapshots.add(await image.jsonValue());
  }
  assert.equal(snapshots.size,5);
  await screenshot('pet-fitting');
  await petPicker.selectOption('starter_hop');
  await dialog.getByLabel('Маска прозрачности',{exact:true}).check();
  await page.waitForFunction(()=>{
    const canvas=document.querySelector('canvas.alpha-mask');
    if(!canvas) return false;
    const {data}=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);
    let transparent=false, filled=false;
    for(let i=0;i<data.length;i+=4) {
      if(data[i+3]===0) transparent=true;
      if(data[i+3]===255) {
        if(data[i]!==53||data[i+1]!==71||data[i+2]!==53) return false;
        filled=true;
      }
    }
    if(!transparent||!filled) return false;
    return Array.from({length:canvas.height},(_,y)=>y).some(y=>{
      let runs=0, previous=false;
      for(let x=0;x<canvas.width;x++) {
        const opaque=data[(y*canvas.width+x)*4+3]>127;
        if(opaque&&!previous) runs++;
        previous=opaque;
      }
      return runs===2;
    });
  });
  await screenshot('pet-alpha-mask');
  await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();
  const starters=page.getByRole('heading',{name:'Стартовые питомцы',exact:true}).locator('..').locator('..');
  assert.equal(await starters.getByText('Доступен новым пользователям',{exact:true}).count(),5);
  await starters.locator('.check-row').filter({hasText:'Хмель'}).getByRole('button',{name:'Редактировать',exact:true}).click();
  assert.equal(await dialog.getByLabel('Имя',{exact:true}).inputValue(),'Хмель');
  await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();
  const cup=page.locator('.check-row').filter({hasText:'Памятный кубок'});
  await cup.getByRole('button',{name:'Предпросмотр',exact:true}).click();
  const room=dialog.getByLabel('Размещение в комнате',{exact:true});
  await room.waitFor();
  const before=await room.evaluate(canvas=>canvas.toDataURL());
  await dialog.getByLabel('Место в комнате',{exact:true}).selectOption('shelf_slot_04');
  assert.notEqual(await room.evaluate(canvas=>canvas.toDataURL()),before);
  await screenshot('pet-room-preview');
  await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();
  await cup.getByRole('button',{name:'В архив',exact:true}).click();
  await dialog.getByText('Владельцы смогут пользоваться им и дальше.',{exact:false}).waitFor();
  await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();
  await page.getByRole('link',{name:'KrapiCoin',exact:true}).click();
  await heading('Монеты платформы').waitFor();
  await heading('Операции для проверки').waitFor();
  const walletSources=heading('Источники начислений').locator('..').locator('..');
  for(const label of ['Первая запись дня','Первое сохранение заведения','Первое добавление в список «Хочу попробовать»']) {
    const row=walletSources.getByText(label,{exact:true}).locator('..');
    await row.getByText('Включено',{exact:true}).waitFor();
  }
  await page.getByRole('button',{name:'Настроить',exact:true}).click();
  await dialog.getByLabel('Первая запись дня',{exact:true}).uncheck();
  await dialog.getByLabel('Причина изменения',{exact:true}).fill('Проверка формы на тестовом стенде');
  await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
  await heading('Подтвердить изменение начислений').waitFor();
  await screenshot('wallet-sources');
  await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();
  await page.getByRole('link',{name:'Настройки платформы',exact:true}).click();
  await page.getByRole('button',{name:'Изменить настройки',exact:true}).click();
  await dialog.getByLabel('Питомцы',{exact:true}).uncheck();
  await dialog.getByText('Отдельные действия',{exact:true}).click();
  await dialog.getByLabel('Новые покупки в магазине питомцев',{exact:true}).uncheck();
  await dialog.getByRole('button',{name:'Продолжить',exact:true}).click();
  await dialog.getByText('Настройки вступят в силу',{exact:false}).waitFor();
  assert.ok(await dialog.getByRole('heading',{name:'Применить настройки',exact:true})
    .evaluate(node=>node===document.activeElement),'Keyboard focus must announce the confirmation step');
  await dialog.getByText('Будут приостановлены следующие действия: Новые покупки в магазине питомцев.',{exact:false}).waitFor();
  await screenshot('platform-settings');
  await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();
  await page.getByRole('link',{name:'Объявления',exact:true}).click();
  await page.getByRole('button',{name:'Создать объявление',exact:true}).click();
  await dialog.getByLabel('Шаблон',{exact:true}).selectOption('maintenance');
  assert.equal(await dialog.getByLabel('Заголовок',{exact:true}).inputValue(),'Технические работы');
  await dialog.getByLabel('Заголовок',{exact:true}).fill('Объявление на тестовом стенде');
  await dialog.getByLabel('Текст объявления',{exact:true}).fill('Проверка предпросмотра объявления');
  await dialog.getByLabel('Важное системное сообщение',{exact:true}).check();
  await dialog.getByLabel('Состояние',{exact:true}).selectOption('published');
  await dialog.getByRole('button',{name:'Предпросмотр',exact:true}).click();
  await dialog.getByRole('heading',{name:'Объявление на тестовом стенде',exact:true}).waitFor();
  await screenshot('announcement-preview');
  await confirm('Подтвердить показ');
  const inbox=await fetch(url+'/v1/me/platform-announcements',{headers:{authorization:'Bearer '+f.a.token}});
  assert.equal((await inbox.json()).items[0].title,'Объявление на тестовом стенде');
  await page.getByRole('button',{name:'История',exact:true}).click();
  await dialog.getByText('Получили в центре уведомлений: 1',{exact:true}).waitFor();
  await screenshot('announcement-history');
  await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();
  await page.getByRole('button',{name:'Тёмная тема',exact:true}).click();
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'Меню',exact:true}).click();
  await page.getByRole('link',{name:'Главная',exact:true}).click();
  await heading('Главная').waitFor();
  await page.getByText('Новые регистрации',{exact:true}).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Unexpected horizontal scrolling');
  await screenshot('mobile-dark');
  if(process.env.KRAPIVA_FULL_ADMIN_EVIDENCE==='1') {
    await page.setViewportSize({width:1366,height:900});
    await page.getByRole('button',{name:'Светлая тема',exact:true}).click();
    const main=page.getByRole('main');
    const sections={overview:'Главная',analytics:'Аналитика',users:'Пользователи',catalog:'Каталог пива',breweries:'Пивоварни',
      venues:'Заведения',events:'Мероприятия',badges:'Достижения',pets:'Питомцы',wallet:'KrapiCoin',reports:'Жалобы',
      corrections:'Исправления каталога',proposals:'Предложения пива',announcements:'Объявления',status:'Состояние сервисов',
      maintenance:'Технические работы',settings:'Настройки платформы',team:'Команда',audit:'Журнал действий',advanced:'Расширенные настройки'};
    for(const [section,title] of Object.entries(sections)) {
      await page.goto(url+'/admin/#'+section);
      await main.getByRole('heading',{name:title,level:1,exact:true}).waitFor();
      await page.locator('main[aria-busy="false"]').waitFor();
      assert.doesNotMatch(await main.innerText(),/\[object /,section);
      await screenshot('section-'+section);
    }
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: '+engine+' owner journey, desktop and 390px, two themes; screenshots in '+shots);
} finally {
  await browser?.close();
  await app?.close();
  await db.close();
  await rm(mediaRoot,{recursive:true,force:true});
}
