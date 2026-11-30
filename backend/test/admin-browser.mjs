import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {existsSync} from 'node:fs';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout} from 'node:timers/promises';
import {chromium} from 'playwright-core';
import {buildApp} from '../dist/src/app.js';
import {readConfig} from '../dist/src/config.js';
import {migrate} from '../dist/src/db/migrate.js';
import {FileStorage} from '../dist/src/media/storage.js';
import {MediaService} from '../dist/src/media/service.js';
import {bootstrapAdmin} from '../dist/src/admin/auth.js';
import {decryptFactor,factorCode} from '../dist/src/admin/totp.js';
import {fixtures} from '../dist/test/fixtures.js';
import {testDatabase} from '../dist/test/database.js';

const executablePath = process.env.CHROME_BIN ?? ['/usr/bin/google-chrome','/usr/bin/chromium'].find(existsSync);
if (!executablePath) throw new Error('Set CHROME_BIN to an installed Chromium executable');
const shots = resolve(process.env.KRAPIVA_ADMIN_EVIDENCE_DIR ?? '../work/admin-browser');
const mediaRoot = await mkdtemp(join(tmpdir(),'krapiva-admin-media-'));
const db = await testDatabase();
const key = randomBytes(32), factor = randomBytes(20), password = randomBytes(24).toString('base64url');
const config = readConfig({
  NODE_ENV:'test', LOG_LEVEL:'silent', KRAPIVA_ADMIN_ORIGIN:'http://127.0.0.1:3000',
  KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex'), KRAPIVA_ADMIN_ENVIRONMENT_LABEL:'Изолированный стенд',
  KRAPIVA_ADMIN_ENVIRONMENTS:JSON.stringify([{id:'offline',label:'Недоступный стенд',stage:'test',origin:'http://127.0.0.1:9'}]),
});
let browser, app, lastStep = -1;
async function freshCode() {
  const getStep = () => Math.floor(Date.now()/30_000);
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
  await db.pool.query('UPDATE users SET display_name=$1 WHERE id=$2',[displayName,f.a.id]);
  await db.pool.query("INSERT INTO reports(id,reporter_id,subject_type,subject_id,reason) VALUES($1,$2,'user',$3,'Тестовая жалоба')",
    [randomUUID(),f.b.id,f.a.id]);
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
  browser = await chromium.launch({executablePath,headless:true});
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
  await page.getByRole('button',{name:'Войти',exact:true}).click();
  await heading('Главная').waitFor();
  await page.getByText('Новые регистрации',{exact:true}).waitFor();
  await page.getByText('Работает',{exact:true}).first().waitFor();
  assert.doesNotMatch(await page.locator('main').innerText(),/undefined|\[object /);
  await screenshot('overview');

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

  await page.getByRole('button',{name:/Активное окружение/}).click();
  await page.getByRole('button',{name:'Недоступный стенд',exact:true}).click();
  await page.getByText('Выбранное окружение недоступно.',{exact:false}).waitFor();
  await page.getByRole('button',{name:'Закрыть',exact:true}).click();
  assert.match(await page.getByRole('button',{name:/Активное окружение/}).textContent(),/Изолированный стенд/);

  await page.getByRole('link',{name:'Главная',exact:true}).click();
  await page.getByRole('link',{name:'Управлять техработами',exact:true}).click();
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
  await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
  await heading('Пивоварня для браузерной проверки').waitFor();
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
  await db.pool.query(`INSERT INTO beer_positions(release_id,packaging,volume_ml,source,status,verified_at)
    SELECT release_id,packaging,volume_ml,source,status,verified_at FROM beer_positions WHERE id=$1`,[positionId]);
  await page.getByRole('button',{name:'Похожие позиции',exact:true}).click();
  await dialog.getByRole('button',{name:'Проверить объединение',exact:true}).first().click();
  await dialog.getByText('Записи в избранном',{exact:true}).waitFor();
  await screenshot('duplicate-review');
  await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();
  await page.getByRole('link',{name:'Все записи',exact:true}).click();
  await page.getByRole('button',{name:'Загрузить каталог',exact:true}).click();
  const csv=Buffer.from('Название;Пивоварня;Источник\nНовая позиция;Пивоварня для браузерной проверки;Синтетический источник');
  await dialog.getByLabel('Файл каталога',{exact:true}).setInputFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:csv});
  await dialog.getByRole('button',{name:'Загрузить для проверки',exact:true}).click();
  await dialog.getByRole('button',{name:'Проверить строки',exact:true}).click();
  await dialog.getByText('Готово: 1 из 1. Ошибок: 0.',{exact:true}).waitFor();
  await screenshot('catalog-import-preview');
  await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();

  const eventVenue=randomUUID();
  await db.pool.query("INSERT INTO venues(id,name,type,city,source,status) VALUES($1,'Место для браузерной проверки','bar','Тестоград','Синтетика','verified')",[eventVenue]);
  await page.getByRole('link',{name:'Мероприятия',exact:true}).click();
  await page.getByRole('button',{name:'Добавить мероприятие',exact:true}).click();
  await dialog.getByLabel('Название',{exact:true}).fill('Браузерное мероприятие');
  await dialog.getByLabel('Заведение',{exact:true}).fill('Место для браузерной');
  await dialog.getByRole('button',{name:/Место для браузерной проверки/}).click();
  await dialog.getByLabel('Описание',{exact:true}).fill('Синтетический сценарий');
  await dialog.getByLabel('Начало (время браузера)',{exact:true}).fill('2027-01-10T18:00');
  await dialog.getByLabel('Окончание (время браузера)',{exact:true}).fill('2027-01-10T21:00');
  await dialog.getByLabel('Источник сведений',{exact:true}).fill('Синтетический источник');
  await screenshot('event-editor');
  await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
  await heading('Браузерное мероприятие').waitFor();

  const thumb=await sharp({create:{width:24,height:16,channels:4,background:'#77a953'}}).webp().toBuffer();
  const artHash=createHash('sha256').update(thumb).digest('hex');
  await db.pool.query('INSERT INTO kra_art(hash,bytes) VALUES($1,$2)',[artHash,thumb]);
  await db.pool.query(`INSERT INTO kra_item_definitions(id,name,kind,category,rarity,slots,render,asset_hash)
    VALUES('browser_preview_hat','Образец посадки','wear','wear','common',ARRAY['head'],'{"displayWidth":160}',$1)`,[artHash]);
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
  await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();
  await page.getByRole('link',{name:'Настройки платформы',exact:true}).click();
  await page.getByRole('button',{name:'Изменить настройки',exact:true}).click();
  await dialog.getByLabel('Питомцы',{exact:true}).uncheck();
  await dialog.getByRole('button',{name:'Продолжить',exact:true}).click();
  await dialog.getByText('Настройки вступят в силу',{exact:false}).waitFor();
  await screenshot('platform-settings');
  await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();
  await page.getByRole('link',{name:'Объявления',exact:true}).click();
  await page.getByRole('button',{name:'Создать объявление',exact:true}).click();
  await dialog.getByLabel('Заголовок',{exact:true}).fill('Объявление на тестовом стенде');
  await dialog.getByLabel('Текст объявления',{exact:true}).fill('Проверка предпросмотра объявления');
  await dialog.getByRole('button',{name:'Предпросмотр',exact:true}).click();
  await dialog.getByRole('heading',{name:'Объявление на тестовом стенде',exact:true}).waitFor();
  await screenshot('announcement-preview');
  await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();
  await page.getByRole('button',{name:'Тёмная тема',exact:true}).click();
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'Меню',exact:true}).click();
  await page.getByRole('link',{name:'Главная',exact:true}).click();
  await heading('Главная').waitFor();
  await page.getByText('Новые регистрации',{exact:true}).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Unexpected horizontal scrolling');
  await screenshot('mobile-dark');
  assert.deepEqual(errors,[]);
  console.log('PASS: browser owner journey, desktop and 390px, two themes; screenshots in '+shots);
} finally {
  await browser?.close();
  await app?.close();
  await db.close();
  await rm(mediaRoot,{recursive:true,force:true});
}
