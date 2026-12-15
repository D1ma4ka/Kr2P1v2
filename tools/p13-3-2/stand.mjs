import {testDatabase} from '../../backend/dist/test/database.js';
import {fixtures} from '../../backend/dist/test/fixtures.js';
import {buildApp} from '../../backend/dist/src/app.js';
import {readConfig} from '../../backend/dist/src/config.js';
import {migrate} from '../../backend/dist/src/db/migrate.js';
import {randomUUID} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
const dir=process.env.KRAPIVA_FRIENDS_QA;
if(!dir || !['localhost','127.0.0.1'].includes(new URL(process.env.TEST_DATABASE_URL).hostname)
   || !['localhost','127.0.0.1'].includes(process.env.SMTP_HOST) || process.env.NODE_ENV==='production'){
 throw Error('This test requires local PostgreSQL and SMTP');
}
const db=await testDatabase();
const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent'}),db.pool);
try{
 await migrate(db.pool);
 const {position}=await fixtures(db.pool);
 app.addHook('onRequest',async(req,reply)=>{
   if(req.url.startsWith('/v1/users?'))console.log(req.url);
   if(req.url.includes('q=slow')){
    await writeFile(dir+'/slow-started','1');
    await new Promise(r=>setTimeout(r,2000));
    await writeFile(dir+'/slow-finished','1');
   }
   if(req.url.includes('q=offline'))reply.raw.destroy();
 });
 const url=await app.listen({host:'127.0.0.1',port:53000});
 async function call(path,method,body,token){
  const res=await fetch(url+path,{method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
  if(!res.ok)throw Error(path+' '+res.status);
  if(res.status!==204)return res.json();
 }
 async function register(displayName,handle){
  const email=randomUUID()+'@example.invalid', password=randomUUID()+'Aa!';
  await call('/v1/auth/register','POST',{email,password,displayName,handle,adultConfirmed:true});
  const mailbox='http://127.0.0.1:58025/api/v1';
  const msgs=await(await fetch(mailbox+'/search?query=to:'+email)).json();
  const msg=await(await fetch(mailbox+'/message/'+msgs.messages[0].ID)).json();
  await call('/v1/auth/verify-code','POST',{email,code:msg.Text.match(/Код подтверждения: (\d{6})/)[1]});
  const pair=await call('/v1/auth/login','POST',{email,password});
  await call('/v1/me/profile','PATCH',{firstName:null,lastName:null,country:null,city:null,bio:null,gender:null,profileVisibility:'public',genderVisibility:'private',version:1},pair.accessToken);
  return pair;
 }
 const b=await register('Михаил Медведев','masterbear'),a=await register('Алексей','alexqa');
 await writeFile(dir+'/session.json',JSON.stringify({a,b,position}),{mode:0o600});
 console.log('Local friends test API ready');
 await new Promise(resolve=>process.once('SIGTERM',resolve));
}finally{await app.close();await db.close()}
