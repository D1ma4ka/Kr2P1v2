import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {hashPassword} from '../src/identity/passwords.js';
import {testDatabase} from './database.js';
import {withServer} from './with-server.js';
import {fixtures} from './fixtures.js';

test('Business menu import previews real matches, protects revisions and restores the draft',async t=>{
  const db=await testDatabase();
  const origin='https://business.example.invalid';
  const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_BUSINESS_ORIGIN:origin}),db.pool);
  t.after(async()=>{await app.close();await db.close();});
  await migrate(db.pool);
  const {a,position}=await fixtures(db.pool);
  const password=randomBytes(24).toString('base64url');
  await db.pool.query('UPDATE users SET email_verified_at=now(),password_hash=$1',[await hashPassword(password)]);
  const {rows:[venue]}=await db.pool.query(`INSERT INTO venues(name,type,city,source,status)
    VALUES('Синтетическое меню','bar','Тестоград','Синтетика','verified') RETURNING id`);
  const {rows:[business]}=await db.pool.query(`INSERT INTO business_verification_reviews(venue_id,state,source,note)
    VALUES($1,'verified','Синтетика','Тест импорта') RETURNING id`,[venue.id]);
  await db.pool.query("INSERT INTO business_members(business_id,user_id,role) VALUES($1,$2,'owner')",[business.id,a.id]);
  await db.pool.query("INSERT INTO barcode_mappings(gtin,position_id,status,source) VALUES('04006381333931',$1,'verified','Синтетика')",[position]);
  const login=async(identifier:string)=>{
    const response=await app.inject({url:'/business/api/login',method:'POST',headers:{origin},payload:{identifier,password}});
    assert.equal(response.statusCode,204,response.body);
    return {origin,cookie:String(response.headers['set-cookie']).split(';')[0]!};
  };
  const owner=await login('alpha@example.invalid'),unrelated=await login('beta@example.invalid');
  const base='/business/api/organizations/venue/'+venue.id,imports='/menu-imports';
  const req=async(method:'GET'|'POST'|'PUT',suffix:string,code:number,payload?:object,headers=owner)=>{
    const response=await app.inject({url:base+suffix,method,headers,...(payload?{payload}:{})});
    assert.equal(response.statusCode,code,response.body);
    return response;
  };
  await req('GET',imports,503);
  await db.pool.query('UPDATE platform_settings SET business_menu_import=true');
  await req('GET',imports,403,undefined,unrelated);
  const template=await req('GET',imports+'/template',200);
  assert.match(template.body,/Название;Пивоварня;Стиль/);
  const upload=(title:string,gtin:string,price:string,mode='append')=>{
    const csv='Название;Пивоварня;Штрихкод;Цена;Категория меню;Наличие\n'+
      title+';Synthetic brewery;'+gtin+';'+price+';Разливное;Да';
    return {format:'csv',file:Buffer.from(csv).toString('base64'),mode,
      mapping:{name:0,brewery:1,gtin:2,price:3,category:4,available:5},choices:[] as {line:number;positionId:string}[]};
  };
  const source=upload('Synthetic position','4006381333931','120,50');
  const header=(await req('POST',imports+'/headers',200,{format:source.format,file:source.file})).json();
  assert.deepEqual(header.mapping,source.mapping);
  assert.equal(header.total,1);
  const invalid=upload('Synthetic position','4006381333932','120,50');
  const invalidResult=(await req('POST',imports+'/preview',200,invalid)).json();
  assert.equal(invalidResult.ready,false);
  assert.match(invalidResult.errors[0].message,/контрольная цифра/);
  const conflict=upload('Другое название','4006381333931','120,50');
  const concern=(await req('POST',imports+'/preview',200,conflict)).json();
  assert.match(concern.entries[0].message,/Штрихкод и название расходятся/);
  const chosen=(await req('POST',imports+'/preview',200,{...conflict,choices:[{line:2,positionId:position}]})).json();
  assert.equal(chosen.ready,true);
  const plan=(await req('POST',imports+'/preview',200,source)).json();
  assert.equal(plan.entries[0].positionId,position);
  assert.equal(plan.entries[0].price,120.50);
  assert.equal(plan.ready,true);
  const id=randomUUID(), apply={...source,id,name:'menu.csv',confirmed:true,checksum:plan.checksum,expectedRevision:plan.revision};
  const applied=(await req('POST',imports+'/apply',200,apply)).json();
  assert.equal(applied.revision,1);
  assert.deepEqual((await req('POST',imports+'/apply',200,apply)).json(),applied);
  assert.equal((await req('GET','/menu',200)).json().published,null);
  await req('POST','/menu/publish',200,{expectedRevision:1});
  const update=upload('Synthetic position','','305','update');
  const updatePlan=(await req('POST',imports+'/preview',200,update)).json();
  const updateId=randomUUID();
  await req('POST',imports+'/apply',200,{...update,id:updateId,name:'update.csv',confirmed:true,
    checksum:updatePlan.checksum,expectedRevision:updatePlan.revision});
  await req('POST',imports+'/'+id+'/rollback',409,{confirmed:true});
  const menus=(await req('GET','/menu',200)).json();
  assert.equal(menus.draft.items[0].price,305);
  assert.equal(menus.published.items[0].price,120.50);
  await req('POST',imports+'/'+updateId+'/rollback',200,{confirmed:true});
  assert.equal((await req('GET','/menu',200)).json().draft.items[0].price,120.50);
  const history=(await req('GET',imports,200)).json().items;
  assert.equal(history.length,2);
  assert.equal(history.find((item:{id:string})=>item.id===updateId).rolledBackRevision,3);
  assert.ok(!JSON.stringify(history).includes('previous_draft'));
  assert.equal((await req('POST',imports+'/preview',200,source)).json().entries[0].state,'skip');
  const {rows:[alternative]}=await db.pool.query(`WITH release AS (
    INSERT INTO beer_releases(brewery_id,name) SELECT r.brewery_id,'Alternative position'
    FROM beer_positions p JOIN beer_releases r ON p.release_id=r.id WHERE p.id=$1 RETURNING id)
    INSERT INTO beer_positions(release_id,source,status,verified_at)
    SELECT id,'Синтетика','verified',now() FROM release RETURNING id`,[position]);
  const replacement=upload('Alternative position','','450','replace');
  const replacementPlan=(await req('POST',imports+'/preview',200,replacement)).json();
  assert.equal(replacementPlan.ready,true);
  await req('POST',imports+'/apply',200,{...replacement,id:randomUUID(),name:'replacement.csv',confirmed:true,
    checksum:replacementPlan.checksum,expectedRevision:replacementPlan.revision});
  const after=(await req('GET','/menu',200)).json();
  assert.deepEqual(after.draft.items.map((row:{positionId:string})=>row.positionId),[alternative.id]);
  assert.deepEqual(after.published.items.map((row:{positionId:string})=>row.positionId),[position]);
  // New worker and sessions: a replacement draft must not replace the live menu.
  await withServer(db.url, async server => {
    for (const identifier of ['alpha@example.invalid','beta@example.invalid']) {
      const session = await fetch(server+'/business/api/login', {
        method:'POST',headers:{origin:'http://127.0.0.1','content-type':'application/json'},
        body:JSON.stringify({identifier,password}),
      });
      assert.equal(session.status,204);
      const cookie = session.headers.get('set-cookie')!.split(';')[0]!;
      const response = await fetch(server+base+'/menu',{headers:{cookie}});
      if (identifier === 'beta@example.invalid') {
        assert.equal(response.status,403);
        assert.ok(!(await response.text()).includes(alternative.id));
      } else {
        assert.equal(response.status,200);
        const restored = await response.json() as {draft:unknown;published:unknown};
        assert.deepEqual(restored.draft,after.draft);
        assert.deepEqual(restored.published,after.published);
      }
    }
    const page = await fetch(server+'/business/menu/'+venue.id);
    assert.equal(page.status,200);
    const html = await page.text();
    assert.match(html,/Synthetic position/);
    assert.doesNotMatch(html,/Alternative position/);
  },true);
});
