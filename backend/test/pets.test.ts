import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {testDatabase} from './database.js';
import {withServer} from './with-server.js';
import {fixtures} from './fixtures.js';

test('KraPet real PostgreSQL: account isolation, verified publication, wallet, concurrent purchases and partner rewards',async()=>{
  const db=await testDatabase();
  const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent'}),db.pool);
  try {
    await migrate(db.pool);
    const f=await fixtures(db.pool);
    const call=(path:string,token:string,method='GET',body?:unknown,key?:string)=>app.inject({
      url:path,method:method as 'GET',headers:{authorization:'Bearer '+token,...(key?{'idempotency-key':key}:{})},
      ...(body===undefined?{}:{payload:JSON.stringify(body),headers:{authorization:'Bearer '+token,
        'content-type':'application/json',...(key?{'idempotency-key':key}:{})}})
    });
    const pet=(path:string,method='GET',body?:unknown,token=f.a.token)=>call('/v1/pets/'+path,token,method,body);
    const balance=async()=>(await pet('state')).json().balance;
    const entry={positionId:f.position,ratingQuarters:null,body:'',visibility:'private',occurredAt:'2026-11-01T00:00:00Z'};
    const checkin=(key:string,body=entry)=>call('/v1/checkins',f.a.token,'POST',body,key);
    assert.equal((await pet('definitions')).json().items.length,5);
    assert.equal((await checkin(randomUUID())).statusCode,201);
    assert.equal(await balance(),null);

    const starter={definitionId:'starter_hop',name:'Финик'};
    const competing=await Promise.all([pet('adopt','POST',starter),pet('adopt','POST',{...starter,name:'Лист'})]);
    assert.deepEqual(competing.map(r=>r.statusCode).sort(),[200,409]);
    const selected=competing.find(r=>r.statusCode===200)!.json().pet;
    assert.equal((await pet('adopt','POST',{definitionId:selected.definitionId,name:selected.name})).json().pet.id,selected.id);
    assert.equal((await pet('active','PUT',{petId:selected.id},f.b.token)).statusCode,404);
    assert.equal(await balance(),0);
    assert.equal((await checkin(randomUUID(),{...entry,positionId:randomUUID()})).statusCode,422);
    const key=randomUUID();
    const published=await checkin(key);
    assert.equal(published.statusCode,201);
    assert.equal((await checkin(key)).json().id,published.json().id);
    const {positionId:_,...edit}=entry;
    assert.equal((await call('/v1/checkins/'+published.json().id,f.a.token,'PATCH',{...edit,body:'changed',version:1})).statusCode,200);
    assert.equal(await balance(),2);

    await db.pool.query(`INSERT INTO kra_item_definitions(id,name,kind,category,rarity,price,slots,render)
      VALUES('pretzel','Крендель','food','snack','common',1,'{}','{}'),
      ('glasses','Очки','wear','glasses','common',1,'{face}','{}'),
      ('reward_plant','Растение','decor','plant','exclusive',NULL,'{shelf_slot_01}','{}')`);
    assert.equal((await pet('purchase','POST',{definitionId:'pretzel',requestId:randomUUID(),price:0})).statusCode,400);
    const buy=(id:string='pretzel',requestId:string=randomUUID())=>pet('purchase','POST',{definitionId:id,requestId});
    const orders = ['pretzel','glasses','pretzel','pretzel'].map(definitionId => ({definitionId,requestId:randomUUID()}));
    const results=await Promise.all(orders.map(order=>buy(order.definitionId,order.requestId)));
    assert.deepEqual(results.map(r=>r.statusCode).sort(),[200,200,409,409]);
    assert.equal(await balance(),0);
    // Either concurrent winner can be first. At least one of the two must be food.
    const winner=results.findIndex((r,i)=>r.statusCode===200 && orders[i]!.definitionId==='pretzel');
    assert.ok(winner>=0);
    const order=orders[winner]!;
    const itemId=results[winner]!.json().itemId;
    assert.equal((await buy('pretzel',order.requestId)).json().itemId,itemId);
    await withServer(db.url, async origin => {
      const headers={authorization:'Bearer '+f.a.token,'content-type':'application/json'};
      const replay=()=>fetch(origin+'/v1/pets/purchase',{method:'POST',headers,body:JSON.stringify(order)});
      for(const response of await Promise.all([replay(),replay()])) {
        assert.equal(response.status,200);
        assert.equal((await response.json() as {itemId:string}).itemId,itemId);
      }
      const state=await fetch(origin+'/v1/pets/state',{headers});
      assert.equal(state.status,200);
      const restored=await state.json() as {balance:number; inventory:{id:string}[]};
      assert.equal(restored.balance,0);
      assert.equal(restored.inventory.filter(i=>i.id===itemId).length,1);
      const entries=await db.pool.query("SELECT amount FROM kra_wallet_entries WHERE user_id=$1 AND reason='purchase' AND event_id=$2",[f.a.id,order.requestId]);
      assert.deepEqual(entries.rows,[{amount:-1}]);
      const items=await db.pool.query("SELECT id FROM kra_items WHERE user_id=$1 AND source='purchase'",[f.a.id]);
      const purchased=results.filter(r=>r.statusCode===200).map(r=>r.json().itemId as string).sort();
      assert.deepEqual(items.rows.map(r=>r.id).sort(),purchased);
      assert.deepEqual(restored.inventory.filter(i=>purchased.includes(i.id)).map(i=>i.id).sort(),purchased);
    });
    assert.equal((await buy()).json().error.code,'INSUFFICIENT_KC');
    const requestId=randomUUID();
    assert.equal((await pet('consume','POST',{itemId,requestId})).statusCode,200);
    assert.equal((await pet('consume','POST',{itemId,requestId})).statusCode,200);

    const qr='krapiva:reward:synthetic-test-token-one';
    await db.pool.query(`INSERT INTO kra_partner_rewards VALUES
      ('reward_1','test','event','campaign','reward_plant',$1,now()-interval '1 minute',now()+interval '1 hour',1,true,true)`,
      [createHash('sha256').update(qr).digest('hex')]);
    const reward=(await pet('redeem','POST',{code:qr})).json();
    assert.equal(reward.replayed,false);
    assert.equal((await pet('redeem','POST',{code:qr})).json().itemId,reward.itemId);
    assert.equal((await pet('decor/shelf_slot_01','PUT',{itemId:reward.itemId})).json().decor.shelf_slot_01,reward.itemId);
    assert.equal((await pet('decor/shelf_slot_02','PUT',{itemId:reward.itemId})).statusCode,409);
    const unicodeName='Краник 李 👩‍🔧';
    const unicodePet=await pet('adopt','POST',{definitionId:'starter_tap',name:unicodeName},f.b.token);
    assert.equal(unicodePet.statusCode,200);
    assert.equal(unicodePet.json().pet.name,unicodeName);
    assert.equal((await pet('state','GET',undefined,f.b.token)).json().pet.name,unicodeName);
    assert.equal((await pet('redeem','POST',{code:qr},f.b.token)).statusCode,409);
    assert.equal((await pet('decor/shelf_slot_01','PUT',{itemId:reward.itemId},f.b.token)).statusCode,404);
    assert.equal((await pet('wallet')).json().items.filter((e:{reason:string})=>e.reason==='checkin').length,1);

    await db.pool.query("UPDATE kra_wallet_entries SET created_at=now()-interval '1 day' WHERE user_id=$1 AND reason='checkin'",[f.a.id]);
    await db.pool.query("INSERT INTO kra_economy(version,reward,opening_balance,daily_limit,removal_policy) VALUES(3,2,0,3,'recover_available')");
    const first=(await checkin(randomUUID())).json();
    await checkin(randomUUID());
    assert.equal(await balance(),2);
    await db.pool.query('UPDATE checkins SET hidden_at=now() WHERE id=$1',[first.id]);
    assert.equal(await balance(),0);
    await db.pool.query('UPDATE checkins SET hidden_at=NULL WHERE id=$1',[first.id]);
    await db.pool.query('UPDATE checkins SET hidden_at=now() WHERE id=$1',[first.id]);
    assert.equal(await balance(),0);
  } finally { await app.close(); await db.close(); }
});

test('KraPet content import serves checked WebP and supports audited adjustments',async()=>{
  const {importPetContent,createTestReward}=await import('../src/operations/pet-content.js');
  const db=await testDatabase();
  const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent'}),db.pool);
  try {
    await migrate(db.pool);
    const f=await fixtures(db.pool);
    const manifest='../assets/pets/items/catalog.json';
    assert.equal(await importPetContent(db.pool,manifest),57);
    assert.equal(await importPetContent(db.pool,manifest),57);
    const call=(path:string,token=f.a.token,body?:unknown)=>app.inject({url:'/v1/pets/'+path,
      method:body?'POST':'GET',headers:{authorization:'Bearer '+token,...(body?{'content-type':'application/json'}:{})},
      ...(body?{payload:JSON.stringify(body)}:{})});
    const {items}=(await call('catalog')).json();
    for(const [kind,count] of [['wear',7],['food',6],['decor',12]]) {
      assert.equal(items.filter((r:{kind:string;forSale:boolean})=>r.kind===kind && r.forSale).length,count);
    }
    const art=await call('art/'+items[0].assetHash);
    assert.equal(art.headers['content-type'],'image/webp');
    assert.equal(createHash('sha256').update(art.rawPayload).digest('hex'),items[0].assetHash);
    for(const [index,definitionId] of ['starter_hop','starter_cap','starter_bottle','starter_tap'].entries()) {
      const temporary=await fixtures(db.pool,`starter${index}`);
      const picked=await call('adopt',temporary.a.token,{definitionId,name:'Тест'});
      assert.equal(picked.json().pet.definitionId,definitionId);
    }
    assert.equal((await call('adopt',f.a.token,{definitionId:'starter_nettle',name:'Мята'})).statusCode,200);
    assert.equal((await call('animations')).json().items.length,21);
    for(let i=0;i<2;i++) assert.equal((await call('visit',f.a.token,{view:'room'})).statusCode,204);
    await db.pool.query("UPDATE kra_rooms SET last_visited_at=now()-interval '1 hour' WHERE user_id=$1",[f.a.id]);
    assert.equal((await call('visit',f.a.token,{view:'room'})).statusCode,204);
    assert.equal((await call('visit',f.a.token,{view:'wardrobe'})).statusCode,204);
    assert.deepEqual((await db.pool.query(`SELECT event,count::integer FROM kra_metrics
      WHERE definition_id='starter_nettle' ORDER BY event`)).rows,[
      {event:'adopt',count:1},{event:'first_visit',count:1},{event:'return_visit',count:1},{event:'wardrobe',count:1}
    ]);
    const adjust={userId:f.a.id,requestId:randomUUID(),delta:25,reason:'Synthetic adjustment'};
    assert.equal((await call('admin/adjust',f.b.token,adjust)).statusCode,403);
    await db.pool.query("UPDATE users SET role='admin' WHERE id=$1",[f.b.id]);
    assert.equal((await call('admin/adjust',f.b.token,adjust)).json().balance,25);
    assert.equal((await call('admin/adjust',f.b.token,adjust)).json().balance,25);
    assert.equal((await call('admin/adjust',f.b.token,{...adjust,delta:1})).statusCode,409);
    const reward=await createTestReward(db.pool);
    const accepted=await call('redeem',f.a.token,{code:reward});
    assert.equal(accepted.statusCode,200);
    assert.equal((await call('redeem',f.a.token,{code:reward})).json().replayed,true);
    await app.inject({url:'/v1/pets/decor/shelf_slot_01',method:'PUT',headers:{authorization:'Bearer '+f.a.token,
      'content-type':'application/json'},payload:{itemId:accepted.json().itemId}});
    assert.equal((await call('state')).json().decor.shelf_slot_01,accepted.json().itemId);
    await db.pool.query("UPDATE kra_item_definitions SET enabled=false WHERE id='partner_badge'");
    const disabled=(await call('state')).json();
    assert.equal(disabled.decor.shelf_slot_01,undefined);
    assert.equal(disabled.inventory[0].id,accepted.json().itemId);
    assert.equal((await call('catalog')).json().items.find((item:{id:string})=>item.id==='partner_badge').assetHash,null);
  } finally { await app.close(); await db.close(); }
});

test('P10.4 awards once per UTC day across activities, restores on a fresh session and isolates accounts',async()=>{
  const db=await testDatabase();
  const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent'}),db.pool);
  try {
    await migrate(db.pool);
    const {a,b,position}=await fixtures(db.pool);
    const {issueSession}=await import('../src/identity/sessions.js');
    const device=await issueSession(db.pool,a.id);
    const call=(path:string,token:string,method:'GET'|'POST'|'PUT'|'DELETE'='GET',body?:unknown)=>
      app.inject({url:'/v1/'+path,method,headers:{authorization:'Bearer '+token},
        ...(body ? {payload:body as object} : {})});
    const venue=(await db.pool.query("INSERT INTO venues(name,type,city,source,status) VALUES('QA','bar','Synthetic','fixture','verified') RETURNING id")).rows[0].id;
    const saved='me/saved-venues/'+venue;
    const wish='me/wishlist/'+position;
    const state=async(token:string)=>(await call('pets/state',token)).json();
    const journal=async(token:string)=>(await call('pets/wallet',token)).json().items as {reason:string;eventId:string;amount:number}[];
    for(const account of [a,b]) {
      assert.equal((await call('pets/adopt',account.token,'POST',{definitionId:'starter_nettle',name:'Мята'})).statusCode,200);
    }
    assert.equal((await call(saved,a.token,'PUT')).statusCode,200);
    assert.equal((await call(saved,device,'PUT')).statusCode,200);
    assert.equal((await state(device)).balance,2);
    assert.equal((await state(b.token)).balance,0);
    assert.equal((await call(wish,b.token,'PUT')).statusCode,200);
    assert.equal((await state(b.token)).balance,2);
    assert.deepEqual((await journal(b.token)).filter(e=>e.amount>0).map(e=>e.reason),['wishlist']);
    await db.pool.query("UPDATE kra_wallet_entries SET created_at=now()-interval '24 hours' WHERE user_id=$1",[a.id]);
    await call(saved,device,'DELETE');
    await call(saved,device,'PUT');
    assert.equal((await state(a.token)).balance,2);
    const post=app.inject({url:'/v1/checkins',method:'POST',headers:{authorization:'Bearer '+a.token,'idempotency-key':randomUUID()},
      payload:{positionId:position,ratingQuarters:null,body:'',occurredAt:new Date().toISOString(),visibility:'private'}});
    const results=await Promise.all([post,call(wish,device,'PUT')]);
    assert.deepEqual(results.map(r=>r.statusCode),[201,200]);
    const restored=await issueSession(db.pool,a.id);
    assert.deepEqual(await state(restored),await state(device));
    assert.equal((await state(restored)).balance,4);
    const entries=await journal(restored);
    assert.deepEqual(entries.filter(e=>e.reason==='save_venue').map(e=>[e.eventId,e.amount]),[[venue,2]]);
    assert.deepEqual(entries.filter(e=>['checkin','wishlist'].includes(e.reason)).map(e=>e.amount).sort(),[0,2]);
    assert.deepEqual(await journal(restored),await journal(a.token));
  } finally { await app.close(); await db.close(); }
});

test('P10.6 catalogue update retains old instances, charges configured prices and persists six equipment groups',async()=>{
  const {importPetContent}=await import('../src/operations/pet-content.js');
  const db=await testDatabase();
  const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent'}),db.pool);
  try {
    await migrate(db.pool);
    const {a}=await fixtures(db.pool);
    const call=(path:string,method:'GET'|'POST'|'PUT'='GET',payload?:object,token=a.token)=>
      app.inject({url:'/v1/pets/'+path,method,...(payload ? {payload} : {}),headers:{authorization:'Bearer '+token}});
    await call('adopt','POST',{definitionId:'starter_nettle',name:'Мята'});
    await db.pool.query('UPDATE kra_wallets SET balance=367 WHERE user_id=$1',[a.id]);
    await db.pool.query(`INSERT INTO kra_item_definitions(id,name,kind,category,rarity,price,slots,render,asset_hash)
      VALUES('bomber','Бомбер','wear','bomber','common',60,'{torso_outer}','{}',NULL)`);
    const buy=(definitionId:string)=>call('purchase','POST',{definitionId,requestId:randomUUID()});
    const old=(await buy('bomber')).json().itemId;
    assert.equal((await call('wear/torso_outer','PUT',{itemId:old})).statusCode,200);
    // The historical binary is unchanged. Simulate the pre-patch catalogue's verified hash.
    const manifest='../assets/pets/items/catalog.json';
    const upstream=JSON.parse(await (await import('node:fs/promises')).readFile(manifest,'utf8'));
    const oldArt=upstream.items.find((item:{id:string})=>item.id==='bomber');
    await db.pool.query('INSERT INTO kra_art VALUES($1,$2) ON CONFLICT DO NOTHING',[
      oldArt.sha256,await (await import('node:fs/promises')).readFile('../assets/pets/items/'+oldArt.asset)]);
    await db.pool.query("UPDATE kra_item_definitions SET asset_hash=$1 WHERE id='bomber'",[oldArt.sha256]);
    await importPetContent(db.pool,manifest);
    // Reproduce P13.2 ownership before withdrawing both products.
    await db.pool.query("UPDATE kra_item_definitions SET price=CASE id WHEN 'fries' THEN 1 ELSE 15 END WHERE id IN ('fries','blue_jeans')");
    const legacyJeans=(await buy('blue_jeans')).json().itemId;
    await call('wear/legs','PUT',{itemId:legacyJeans});
    const fries=(await buy('fries')).json().itemId;
    await importPetContent(db.pool,manifest);
    assert.equal((await call('state')).json().equipped.legs,legacyJeans);
    assert.equal((await call('consume','POST',{itemId:fries,requestId:randomUUID()})).statusCode,200);
    assert.equal((await buy('blue_jeans')).statusCode,404);
    assert.equal((await buy('fries')).statusCode,404);
    const listed=(await call('catalog')).json().items.filter((item:{forSale:boolean})=>item.forSale);
    assert.deepEqual(Object.fromEntries(listed.map((item:{id:string;price:number})=>[item.id,item.price])),{
      burger:1,pizza:1,nuts:1,pretzel:1,steak:2,chicken_wings:2,
      crew_tee:10,hoodie:20,linen_shirt:15,baseball_cap:8,round_glasses:10,field_watch:15,sneakers:12,
      green_fern:10,neon_leaf:25,leaf_poster:15,vinyl_player:30,
      oak_shelf:10,gold_frame:15,bar_trophy:20,wooden_figure:8,amber_lamp:12,velvet_chair:20,table_vase:8,bar_clock:12
    });
    const afterImport=(await call('state')).json();
    assert.equal(afterImport.equipped.torso_outer,old);
    assert.deepEqual(afterImport.inventory.find((item:{id:string})=>item.id===old),
      {id:old,source:'purchase',definitionId:'bomber'});
    assert.equal((await buy('bomber')).statusCode,404);
    await call('wear/torso_outer','PUT',{itemId:null});
    assert.equal((await call('wear/torso_outer','PUT',{itemId:old})).json().equipped.torso_outer,old);

    for(const {id,price,kind,slots,fits} of listed) {
      const purchase=await buy(id);
      assert.equal(purchase.statusCode,200,id);
      const itemId=purchase.json().itemId;
      if(kind==='wear') {
        assert.equal(Object.keys(fits).length,5,id);
        const slot=slots[0];
        assert.equal((await call('wear/'+slot,'PUT',{itemId})).json().equipped[slot],itemId);
        assert.equal((await call('wear/'+slot,'PUT',{itemId:null})).json().equipped[slot],undefined);
        for(const piece of fits.starter_nettle) {
          if(piece.assetHash) assert.equal((await call('art/'+piece.assetHash)).statusCode,200);
        }
      } else if(kind==='food') {
        assert.equal((await call('consume','POST',{itemId,requestId:randomUUID()})).statusCode,200);
      } else {
        const slot=slots[0];
        assert.equal((await call('decor/'+slot,'PUT',{itemId})).json().decor[slot],itemId);
        assert.equal((await call('decor/'+slot,'PUT',{itemId:null})).json().decor[slot],undefined);
      }
      assert.ok(price>0);
    }
    const {issueSession}=await import('../src/identity/sessions.js');
    const confirmed=(await call('state','GET',undefined,await issueSession(db.pool,a.id))).json();
    assert.equal(confirmed.balance,8);
    assert.equal(confirmed.inventory.length,21);
    assert.equal((await buy('neon_leaf')).json().error.code,'INSUFFICIENT_KC');
    assert.equal((await buy('nuts')).statusCode,200);
    await db.pool.query("UPDATE kra_item_definitions SET fits=fits-'starter_nettle' WHERE id='blue_jeans'");
    const jeans=confirmed.inventory.find((item:{definitionId:string})=>item.definitionId==='blue_jeans').id;
    assert.equal((await call('wear/legs','PUT',{itemId:jeans})).statusCode,409);
  } finally { await app.close(); await db.close(); }
});

test('P10.6 partner items require event attendance and keep identity across codes and campaign closure',async()=>{
  const {importPetContent}=await import('../src/operations/pet-content.js');
  const db=await testDatabase();
  const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent'}),db.pool);
  try {
    await migrate(db.pool);
    await importPetContent(db.pool,'../assets/pets/items/catalog.json');
    const {a,b}=await fixtures(db.pool);
    const call=(path:string,token=a.token,method:'GET'|'POST'|'PUT'='GET',payload?:object)=>
      app.inject({url:'/v1/pets/'+path,method,...(payload ? {payload} : {}),headers:{authorization:'Bearer '+token}});
    for(const account of [a,b]) await call('adopt',account.token,'POST',{definitionId:'starter_tap',name:'Кран'});
    await db.pool.query(`UPDATE kra_item_definitions
      SET collectible=true,partner_id='venue_qa',price=NULL,shelf_slots='{shelf_slot_01,shelf_slot_02}' WHERE id='crew_tee'`);
    const first='krapiva:reward:synthetic-campaign-token-one';
    const rotated='krapiva:reward:synthetic-campaign-token-two';
    for(const [id,code] of [['promo_one',first],['promo_two',rotated]] as const) {
      await db.pool.query(`INSERT INTO kra_partner_rewards(id,partner_id,event_id,campaign_id,item_id,code_hash,
        starts_at,ends_at,supply,test_only,enabled,min_published_checkins)
        VALUES($1,'venue_qa','event_qa','campaign_qa','crew_tee',$2,
        now()-interval '1 day',now()+interval '1 day',1,false,true,1000)`,[id,createHash('sha256').update(code).digest('hex')]);
    }
    const campaign=async()=>(await call('catalog')).json().campaigns[0];
    assert.equal((await campaign()).status,'available');
    assert.equal((await campaign()).requirement,'confirmed_attendance');
    const redeem=(code:string,token=a.token)=>call('redeem',token,'POST',{code});
    assert.equal((await redeem(first)).json().error.code,'REWARD_INELIGIBLE');
    await db.pool.query(`INSERT INTO kra_event_participation(partner_id,event_id,user_id) VALUES
       ('venue_qa','event_qa',$1),('venue_qa','event_qa',$2)`,[a.id,b.id]);
    const results=await Promise.all([redeem(first),redeem(rotated)]);
    assert.deepEqual(results.map(response=>response.statusCode),[200,200]);
    assert.deepEqual(results.map(response=>response.json().replayed).sort(),[false,true]);
    const itemId=results[0]!.json().itemId;
    assert.equal(results[1]!.json().itemId,itemId);
    assert.equal((await campaign()).status,'exhausted');
    assert.equal((await redeem(rotated,b.token)).json().error.code,'REWARD_UNAVAILABLE');
    assert.equal((await call('wear/torso_base',a.token,'PUT',{itemId})).json().equipped.torso_base,itemId);
    const shelf=(await call('decor/shelf_slot_02',a.token,'PUT',{itemId})).json();
    assert.deepEqual(shelf.equipped,{});
    assert.equal(shelf.decor.shelf_slot_02,itemId);
    assert.deepEqual(shelf.inventory,[{id:itemId,source:'partner',definitionId:'crew_tee',
      reward:{partnerId:'venue_qa',eventId:'event_qa',campaignId:'campaign_qa'}}]);
    await db.pool.query("UPDATE kra_partner_rewards SET ends_at=now()-interval '1 hour'");
    assert.equal((await campaign()).status,'ended');
    assert.deepEqual((await redeem(first)).json(),{itemId,replayed:true});
    assert.deepEqual((await call('decor/shelf_slot_02',a.token,'PUT',{itemId:null})).json().decor,{});
    assert.equal((await call('decor/shelf_slot_01',a.token,'PUT',{itemId})).json().decor.shelf_slot_01,itemId);
    await db.pool.query('UPDATE kra_partner_rewards SET enabled=false');
    assert.deepEqual((await redeem(rotated)).json(),{itemId,replayed:true});
  } finally { await app.close(); await db.close(); }
});
