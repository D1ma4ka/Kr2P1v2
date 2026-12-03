import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import sharp from 'sharp';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {bootstrapAdmin} from '../src/admin/auth.js';
import {factorCode} from '../src/admin/totp.js';
import {MediaService} from '../src/media/service.js';
import {FileStorage} from '../src/media/storage.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

test('FAQ matches the offline edition and moderated ideas keep private authors and unique votes',async t=>{
  const db=await testDatabase();
  const directory=await mkdtemp(join(tmpdir(),'krapiva-help-'));
  const storage=new FileStorage(directory);
  await storage.initialize();
  const key=randomBytes(32),factor=randomBytes(20),password=randomBytes(24).toString('base64url');
  const origin='http://127.0.0.1:53000';
  const config=readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_ADMIN_ORIGIN:origin,KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex')});
  const app=buildApp(config,db.pool,new MediaService(db.pool,storage));
  t.after(async()=>{await app.close();await db.close();await rm(directory,{recursive:true,force:true});});
  await migrate(db.pool);
  const {a,b}=await fixtures(db.pool);
  const author={authorization:'Bearer '+a.token}, voter={authorization:'Bearer '+b.token};
  const faq='/v1/help', ideas=faq+'/ideas';
  assert.equal((await app.inject({url:faq,headers:author})).statusCode,503);
  await db.pool.query('UPDATE platform_settings SET help_center=true');
  const server=await app.inject({url:faq,headers:author});
  assert.equal(server.statusCode,200,server.body);
  const offline=JSON.parse(await readFile(new URL('../../../android/app/src/main/assets/help/faq.json',import.meta.url),'utf8'));
  for(const field of ['categories','items']) {
    const ordered=(content:Record<string,{id:string}[]>)=>content[field]!.sort((a,b)=>a.id.localeCompare(b.id));
    assert.deepEqual(ordered(server.json()),ordered(offline));
  }
  assert.equal(server.json().categories.length,17);
  assert.equal(server.json().items.length,68);
  assert.equal((await app.inject({url:'/v1/client-settings',headers:author})).json().helpCenter,true);

  let now=Date.now();
  t.mock.method(Date,'now',()=>now);
  const proof=()=>({password,code:factorCode(factor,Math.floor(now/30_000))});
  await bootstrapAdmin(db.pool,key,'help-owner',password,factor);
  const login=await app.inject({url:'/admin/api/login',method:'POST',headers:{origin},payload:{login:'help-owner',...proof()}});
  assert.equal(login.statusCode,204,login.body);
  const admin={origin,cookie:String(login.headers['set-cookie']).split(';')[0]!};
  const adminRoot='/admin/api/help';
  const edit=async(method:'PUT'|'POST',url:string,payload:object)=>{
    now+=30_000;
    return app.inject({method,url:adminRoot+url,headers:admin,payload:{...proof(),...payload}});
  };
  assert.equal((await app.inject({url:adminRoot+'/ideas',headers:author})).statusCode,401);
  const hidden=await edit('PUT','/articles/test-hidden',{version:0,title:'Закрытый тестовый FAQ',
    body:'Подготовлен для тестирования публикации',published:false,popular:false,category:'start',destination:'home'});
  assert.equal(hidden.statusCode,200,hidden.body);
  assert.ok(!(await app.inject({url:faq,headers:author})).body.includes('test-hidden'));
  const published=await edit('PUT','/articles/test-hidden',{...hidden.json(),id:undefined,published:true,version:1});
  assert.equal(published.statusCode,200,published.body);
  assert.ok((await app.inject({url:faq,headers:author})).body.includes('test-hidden'));
  const category=await edit('PUT','/categories/extras',{version:0,title:'Дополнительно'});
  assert.equal(category.statusCode,200,category.body);
  assert.equal((await edit('PUT','/categories/extras',{version:0,title:'Потерянная правка'})).statusCode,409);

  const first=randomUUID(),second=randomUUID();
  const submit=(id:string)=>app.inject({method:'PUT',url:ideas+'/'+id,headers:author,
    payload:{category:'catalog',title:'Тестовое предложение',description:'Синтетическое описание предложения'}});
  for(const id of [first,second]) {
    const submitted=await submit(id);
    assert.equal(submitted.statusCode,200,submitted.body);
    assert.equal(submitted.json().published,false);
    assert.equal(submitted.json().status,'reviewing');
  }
  assert.equal((await app.inject({url:ideas,headers:voter})).json().items.length,0);
  assert.equal((await app.inject({url:ideas+'?mine=true',headers:author})).json().items.length,2);
  assert.equal((await app.inject({url:ideas+'?mine=true',headers:voter})).json().items.length,0);
  const vote=(id:string,method:'PUT'|'DELETE',headers=voter)=>app.inject({method,url:ideas+'/'+id+'/vote',headers});
  assert.equal((await vote(first,'PUT')).statusCode,404);
  const bytes=await sharp({create:{width:24,height:24,channels:3,background:'#345645'}}).png().toBuffer();
  const upload=(headers:Record<string,string>)=>app.inject({method:'POST',url:ideas+'/'+first+'/image',
    headers:{...headers,'content-type':'image/png'},payload:bytes});
  assert.equal((await upload(voter)).statusCode,404);
  assert.equal((await upload(author)).statusCode,204);
  assert.equal((await submit(first)).json().hasImage,true);
  const image=await app.inject({url:adminRoot+'/ideas/'+first+'/image',headers:admin});
  assert.equal(image.statusCode,200,image.body);
  assert.equal((await sharp(image.rawPayload).metadata()).format,'jpeg');
  assert.match(String(image.headers['cache-control']),/no-store/);
  const review={status:'accepted',officialReply:'Рассмотрено командой',published:true};
  assert.equal((await edit('PUT','/ideas/'+first,{...review,status:'reviewing',version:2})).statusCode,422);
  assert.equal((await edit('PUT','/ideas/'+first,{...review,version:2})).statusCode,200);
  assert.equal((await edit('PUT','/ideas/'+second,{...review,version:1})).statusCode,200);
  const list=await app.inject({url:ideas+'?sort=popular',headers:voter});
  assert.equal(list.statusCode,200,list.body);
  assert.equal(list.json().items.length,2);
  assert.ok(!list.body.includes(a.id));
  assert.equal(list.json().items[0].officialReply,review.officialReply);

  for(const [id,headers] of [[first,voter],[second,voter],[first,author]] as const) {
    const responses=await Promise.all([vote(id,'PUT',headers),vote(id,'PUT',headers)]);
    assert.deepEqual(responses.map(result=>result.statusCode),[200,200]);
  }
  const merge=await edit('POST','/ideas/'+first+'/merge',{version:3,targetId:second});
  assert.equal(merge.statusCode,200,merge.body);
  const result=(await app.inject({url:ideas,headers:voter})).json().items;
  assert.equal(result.length,1);
  assert.equal(result[0].id,second);
  assert.equal(result[0].votes,2);
  assert.equal(result[0].voted,true);
  assert.equal((await vote(first,'PUT')).statusCode,404);
  assert.equal((await vote(second,'DELETE')).json().votes,1);
  assert.equal((await vote(second,'DELETE')).json().votes,1);
  const mine=(await app.inject({url:ideas+'?mine=true',headers:author})).json().items;
  assert.equal(mine.find((row:{id:string})=>row.id===first).mergedInto,second);
  await db.pool.query('DELETE FROM user_profiles WHERE user_id=$1',[a.id]);
  assert.equal((await db.pool.query('SELECT 1 FROM improvement_ideas')).rowCount,0);
  assert.equal((await db.pool.query('SELECT 1 FROM improvement_votes')).rowCount,0);
});
