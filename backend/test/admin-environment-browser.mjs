import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {X509Certificate,createHash,randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {existsSync} from 'node:fs';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {request} from 'node:http';
import {createServer} from 'node:https';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {getCACertificates,setDefaultCACertificates} from 'node:tls';
import {setTimeout} from 'node:timers/promises';
import {promisify} from 'node:util';
import {chromium} from 'playwright-core';
import {buildApp} from '../dist/src/app.js';
import {readConfig} from '../dist/src/config.js';
import {migrate} from '../dist/src/db/migrate.js';
import {bootstrapAdmin} from '../dist/src/admin/auth.js';
import {factorCode} from '../dist/src/admin/totp.js';
import {MediaService} from '../dist/src/media/service.js';
import {FileStorage} from '../dist/src/media/storage.js';
import {testDatabase} from '../dist/test/database.js';

const executablePath=process.env.CHROME_BIN??['/usr/bin/google-chrome','/usr/bin/chromium'].find(existsSync);
if(!executablePath) throw new Error('Set CHROME_BIN to an installed Chromium executable');
const work=await mkdtemp(join(tmpdir(),'admin-environments-'));
const initialRoots=getCACertificates('default');
let sourceDb,targetDb,sourceApp,targetApp,server,browser;

function stand(origin,stage,id,label,key) {
 return readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_ADMIN_ORIGIN:origin,
  KRAPIVA_ADMIN_ENVIRONMENT_STAGE:stage,KRAPIVA_ADMIN_ENVIRONMENT_ID:id,
  KRAPIVA_ADMIN_ENVIRONMENT_LABEL:label,KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex')});
}

try {
 const certPath=join(work,'stand.crt'),keyPath=join(work,'stand.key');
 await promisify(execFile)('openssl',['req','-x509','-newkey','rsa:2048','-sha256','-noenc','-days','1',
  '-subj','/CN=127.0.0.2','-addext','subjectAltName=IP:127.0.0.2','-keyout',keyPath,'-out',certPath]);
 const cert=await readFile(certPath,'utf8');
 setDefaultCACertificates([...initialRoots,cert]);
 const spki=new X509Certificate(cert).publicKey.export({type:'spki',format:'der'});
 const pin=createHash('sha256').update(spki).digest('base64');
 sourceDb=await testDatabase();
 targetDb=await testDatabase();
 await Promise.all([migrate(sourceDb.pool),migrate(targetDb.pool)]);
 const sourceKey=randomBytes(32),factor=randomBytes(20),password=randomBytes(24).toString('base64url');
 await bootstrapAdmin(sourceDb.pool,sourceKey,'environment-owner',password,factor);
 const target=stand('https://127.0.0.2','production','qa-work','Изолированный рабочий стенд',randomBytes(32));
 const targetStorage=new FileStorage(join(work,'media'));
 await targetStorage.initialize();
 targetApp=buildApp(target,targetDb.pool,new MediaService(targetDb.pool,targetStorage));
 const targetUpstream=await targetApp.listen({host:'127.0.0.1',port:0});
 server=createServer({cert,key:await readFile(keyPath)},(incoming,outgoing)=>{
  const upstream=request(targetUpstream+incoming.url,{method:incoming.method,headers:incoming.headers},response=>{
   outgoing.writeHead(response.statusCode,response.headers);
   response.pipe(outgoing);
  });
  upstream.on('error',()=>outgoing.writeHead(502).end());
  incoming.pipe(upstream);
 });
 server.listen(0,'127.0.0.2');
 await once(server,'listening');
 target.admin.current.origin='https://127.0.0.2:'+server.address().port;
 const source=stand('http://127.0.0.1','test','qa-source','Исходный стенд',sourceKey);
 source.admin.environments.push(target.admin.current);
 sourceApp=buildApp(source,sourceDb.pool);
 const origin=await sourceApp.listen({host:'127.0.0.1',port:0});
 source.admin.current.origin=origin;

 browser=await chromium.launch({executablePath,headless:true,args:['--ignore-certificate-errors-spki-list='+pin]});
 const page=await browser.newPage();
 const dialog=page.getByRole('dialog');
 let used=-1;
 async function nextCode() {
  const step=Math.floor(Date.now()/30_000);
  if(used===-1) used=step;
  else {
   const next=used+1;
   if(next>step+1) await setTimeout((next-1)*30_000-Date.now()+100);
   used=Math.max(next,Math.floor(Date.now()/30_000));
  }
  return factorCode(factor,used);
 }
 await page.goto(origin+'/admin/');
 await page.getByLabel('Логин',{exact:true}).fill('environment-owner');
 await page.getByLabel('Пароль',{exact:true}).fill(password);
 await page.getByLabel('Код из приложения',{exact:true}).fill(await nextCode());
 await page.getByRole('button',{name:'Войти',exact:true}).click();
 const environment=page.getByRole('button',{name:/Активное окружение/});
 await environment.waitFor();
 const blocked=await page.request.post(origin+'/admin/api/environments/check',{headers:{origin},data:{id:'qa-work'}});
 assert.equal(blocked.status(),403);
 assert.equal((await blocked.json()).error.code,'CONFIRMATION_REQUIRED');
 async function checkTarget() {
  await environment.click();
  await dialog.getByRole('button',{name:'Изолированный рабочий стенд · Рабочее',exact:true}).click();
  await dialog.getByLabel('Пароль',{exact:true}).fill(password);
  await dialog.getByLabel('Свежий код',{exact:true}).fill(await nextCode());
  await dialog.getByRole('button',{name:'Проверить доступность',exact:true}).click();
 }
 await checkTarget();
 const popup=page.waitForEvent('popup');
 await dialog.getByRole('link',{name:'Открыть окружение',exact:true}).click();
 const destination=await popup;
 await destination.getByRole('heading',{name:'Вход в панель',exact:true}).waitFor();
 assert.equal(new URL(destination.url()).origin,target.admin.current.origin);
 assert.equal((await destination.request.get(target.admin.current.origin+'/admin/api/session')).status(),401);
 assert.equal((await page.request.get(origin+'/admin/api/session')).status(),200);
 await destination.close();
 await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();
 await targetApp.close();
 targetApp=undefined;
 await checkTarget();
 await dialog.getByText('Выбранное окружение недоступно.',{exact:false}).waitFor();
 assert.equal(await dialog.getByRole('link',{name:'Открыть окружение',exact:true}).count(),0);
 assert.match(await environment.textContent(),/Исходный стенд/);
 assert.equal((await page.request.get(origin+'/admin/api/session')).status(),200);
 console.log('PASS: production-stage HTTPS proof, distinct session and safe return after target outage');
} finally {
 await browser?.close();
 if(server) {
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
 }
 await targetApp?.close();
 await sourceApp?.close();
 await targetDb?.close();
 await sourceDb?.close();
 setDefaultCACertificates(initialRoots);
 await rm(work,{recursive:true,force:true});
}
