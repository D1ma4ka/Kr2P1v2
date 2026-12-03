import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {hashPassword} from '../src/identity/passwords.js';
import {accountMailer,type AccountMailer} from '../src/mail/accounts.js';
import {runBusinessReports} from '../src/business/reports.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

test('Business reports use measured views, verified opt-in and one delivery per period',async t=>{
  const db=await testDatabase();
  const origin='https://business.example.invalid';
  const received:{email:string;subject:string;text:string;id?:string}[]=[];
  const smtp=process.env.KRAPIVA_EVIDENCE_SMTP==='true'?accountMailer({NODE_ENV:'test',SMTP_HOST:'127.0.0.1',SMTP_PORT:'51025'}):null;
  const mail:AccountMailer={async send(email,subject,text,id) {
    if(smtp) await smtp.send(email,subject,text,id);
    received.push({email,subject,text,...(id?{id}:{})});
  },close(){smtp?.close();}};
  const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_BUSINESS_ORIGIN:origin}),db.pool,undefined,mail);
  t.after(async()=>{await app.close();mail.close();await db.close();});
  await migrate(db.pool);
  const {a,position}=await fixtures(db.pool);
  const password=randomBytes(24).toString('base64url');
  const email='report-'+randomBytes(8).toString('hex')+'@example.invalid';
  await db.pool.query('UPDATE users SET email_verified_at=now(),password_hash=$1,email=$2 WHERE id=$3',[await hashPassword(password),email,a.id]);
  const {rows:[venue]}=await db.pool.query(`INSERT INTO venues(name,type,city,source,status)
    VALUES('Синтетический отчёт','bar','Тестоград','Синтетика','verified') RETURNING id`);
  const {rows:[business]}=await db.pool.query(`INSERT INTO business_verification_reviews(venue_id,state,source,note)
    VALUES($1,'verified','Синтетика','Отчёт') RETURNING id`,[venue.id]);
  await db.pool.query('INSERT INTO business_members(business_id,user_id,role) VALUES($1,$2,\'owner\')',[business.id,a.id]);
  const login=await app.inject({method:'POST',url:'/business/api/login',headers:{origin},payload:{identifier:email,password}});
  assert.equal(login.statusCode,204,login.body);
  const owner={origin,cookie:String(login.headers['set-cookie']).split(';')[0]!},base='/business/api/organizations/venue/'+venue.id;
  const call=async(method:'GET'|'POST'|'PUT',suffix:string,code:number,payload?:object)=>{
    const response=await app.inject({method,url:base+suffix,headers:owner,...(payload?{payload}:{})});
    assert.equal(response.statusCode,code,response.body);
    return response;
  };
  const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format();
  const query='?from='+day+'&to='+day;
  const root='/reports';
  await call('GET',root+query,503);
  await db.pool.query('UPDATE platform_settings SET business_reports=true');
  const section=randomUUID();
  await call('PUT','/menu',200,{expectedRevision:0,source:'Тест',sections:[{id:section,name:'Полка'}],
    items:[{positionId:position,sectionId:section,ordinal:0,available:true,price:null,currency:null,volumeMl:330,servingFormat:null}]});
  await call('POST','/menu/publish',200,{expectedRevision:1});
  const publicUrl='/business/menu/'+venue.id;
  const first=await app.inject({url:publicUrl});
  assert.equal(first.statusCode,200);
  const cookie=String(first.headers['set-cookie']).split(';')[0]!;
  assert.match(cookie,/^KraPivaMenuVisitor=/);
  await app.inject({url:publicUrl,headers:{cookie}});
  await app.inject({url:publicUrl});
  const report=(await call('GET',root+query,200)).json();
  assert.equal(report.metrics.find((row:{label:string})=>row.label==='Просмотры меню').value,3);
  assert.equal(report.metrics.find((row:{label:string})=>row.label==='Уникальные браузеры меню').value,2);
  assert.equal(report.metrics.find((row:{label:string})=>row.label==='Просмотры публикаций').value,null);
  assert.ok(!JSON.stringify(report).includes(cookie));
  assert.ok(!JSON.stringify(report).includes(email));
  const csv=await call('GET',root+'.csv'+query,200);
  assert.match(csv.body,/Уникальные браузеры меню/);
  const pdf=await call('GET',root+'.pdf'+query,200);
  assert.match(pdf.body,/^%PDF-1\.4/);

  await runBusinessReports(db.pool,mail,true);
  assert.equal(received.length,0);
  const set={version:0,enabled:true,cadence:'weekly',sendTime:'09:00',timezone:'UTC'};
  assert.equal((await call('PUT',root+'/preferences',200,set)).json().enabled,true);
  function timeForReports() {
    return db.pool.query("UPDATE business_report_preferences SET next_send_at=now()-interval '1 minute' WHERE business_id=$1",[business.id]);
  }
  await timeForReports();
  await Promise.all([runBusinessReports(db.pool,mail,true),runBusinessReports(db.pool,mail,true)]);
  assert.equal(received.length,1);
  assert.equal(received[0]!.email,email);
  assert.match(received[0]!.text,/Публичные отзывы/);
  assert.match(received[0]!.id!,/^<business-report-/);
  const weekly=(await call('GET',root+'/preferences',200)).json();
  assert.equal(weekly.history[0].state,'sent');
  assert.equal(weekly.history[0].cadence,'weekly');
  await timeForReports();
  await runBusinessReports(db.pool,mail,true);
  assert.equal(received.length,1);
  await call('PUT',root+'/preferences',200,{...set,version:1,cadence:'monthly'});
  await timeForReports();
  await runBusinessReports(db.pool,mail,true);
  assert.equal(received.length,2);
  await call('PUT',root+'/preferences',200,{...set,version:2,enabled:false});
  await timeForReports();
  await runBusinessReports(db.pool,mail,true);
  assert.equal(received.length,2);
  if(smtp) {
    const found=await fetch('http://127.0.0.1:58025/api/v1/search?query='+encodeURIComponent('to:'+email));
    assert.equal(found.status,200);
    const messages=(await found.json() as {messages:{Subject:string}[]}).messages;
    assert.equal(messages.length,2);
    assert.ok(messages.every(message=>message.Subject.includes('KraPiva for Business')));
  }
});
