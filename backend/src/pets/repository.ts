import {authorizeOperator,auditOperator,consumerActor,type PlatformOperator} from '../admin/operator.js';
import {createHash} from 'node:crypto';
import type pg from 'pg';
import {transaction} from '../db/pool.js';
import {ApiError, conflict, notFound} from '../http/errors.js';
import {publishedEvent} from '../discovery/visibility.js';
import {requirePlatformFeature} from '../admin/platform-settings.js';

export const wearSlots = ['head','face','torso_base','torso_outer','neck','wrist','accessory','effect','legs','footwear'];
export const shelfSlots = ['shelf_slot_01','shelf_slot_02','shelf_slot_03','shelf_slot_04'];
export const decorSlots = [...shelfSlots,'wall_left',
  'wall_center','wall_right','table_top','floor_left','floor_right','lighting','wallpaper','flooring'];
type Economy = {version:number; reward:number; opening_balance:number; daily_limit:number|null; removal_policy:string;
 allow_checkin:boolean;allow_saved_venue:boolean;allow_wishlist:boolean};
type Definition = {id:string; kind:string; price:number|null; slots:string[]; compatible_pets:string[]; fits:Record<string,unknown>|null; shelf_slots:string[]; enabled:boolean};
type Queryable = pg.Pool | pg.PoolClient;
function fitsPet(item:Definition,pet:string) {
  return (!item.compatible_pets.length || item.compatible_pets.includes(pet)) &&
    (item.fits===null || Object.hasOwn(item.fits,pet));
}

const missingPet = () => new ApiError(409,'PET_REQUIRED','Сначала выберите питомца');

async function config(db:Queryable) {
  return (await db.query<Economy>('SELECT * FROM kra_economy ORDER BY version DESC LIMIT 1')).rows[0]!;
}
async function lockAccount(db:pg.PoolClient,user:string) {
  await db.query('SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE',[user]);
}
async function active(db:Queryable,user:string) {
  return (await db.query<{id:string;definition_id:string;name:string}>(`SELECT p.id,p.definition_id,p.name
    FROM kra_rooms r JOIN kra_pets p ON p.id=r.active_pet_id WHERE r.user_id=$1`,[user])).rows[0];
}
async function requirePet(db:Queryable,user:string) {
  const pet=await active(db,user);
  if(!pet) throw missingPet();
  return pet;
}
async function wallet(db:pg.PoolClient,user:string) {
  const row=(await db.query<{balance:number}>('SELECT balance FROM kra_wallets WHERE user_id=$1 FOR UPDATE',[user])).rows[0];
  if(!row) throw missingPet();
  return row.balance;
}
async function entry(db:pg.PoolClient,user:string,reason:string,event:string,delta:number,version:number,actor?:PlatformOperator,note?:string) {
  const result=await db.query(`INSERT INTO kra_wallet_entries(user_id,reason,event_id,amount,config_version,actor_id,note,admin_actor_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(user_id,reason,event_id) DO NOTHING`,
   [user,reason,event,delta,version,actor===undefined?null:consumerActor(actor),note,typeof actor==='object'?actor.id:null]);
  if(result.rowCount) await db.query('UPDATE kra_wallets SET balance=balance+$2 WHERE user_id=$1',[user,delta]);
  return Boolean(result.rowCount);
}

async function metric(db:Queryable,event:string,definition:string) {
  await db.query(`INSERT INTO kra_metrics(day,event,definition_id,count)
    VALUES((now() at time zone 'UTC')::date,$1,$2,1)
    ON CONFLICT(day,event,definition_id) DO UPDATE SET count=kra_metrics.count+1`,[event,definition]);
}
export async function visit(pool:pg.Pool,user:string,view:'room'|'wardrobe') {
  return transaction(pool,async db=>{
    const room=(await db.query<{definition_id:string;visited:boolean;due:boolean}>(`
      SELECT p.definition_id,r.last_visited_at IS NOT NULL AS visited,
      r.last_visited_at IS NULL OR r.last_visited_at < now()-interval '30 minutes' AS due
      FROM kra_rooms r JOIN kra_pets p ON p.id=r.active_pet_id WHERE r.user_id=$1 FOR UPDATE OF r`,[user])).rows[0];
    if(!room) return;
    await db.query(`INSERT INTO kra_active_days(user_id,day) VALUES($1,(now() AT TIME ZONE 'UTC')::date)
      ON CONFLICT DO NOTHING`,[user]);
    if(view==='wardrobe') {
      await metric(db,'wardrobe',room.definition_id);
    } else if(room.due) {
      await db.query('UPDATE kra_rooms SET last_visited_at=now() WHERE user_id=$1',[user]);
      await metric(db,room.visited?'return_visit':'first_visit',room.definition_id);
    }
  });
}
export async function animations(pool:pg.Pool) {
  return {items:(await pool.query('SELECT id, version, duration_ms AS "durationMs", priority FROM kra_animation_definitions ORDER BY id')).rows};
}

export async function creditActivity(db:pg.PoolClient,user:string,source:'checkin'|'save_venue'|'wishlist',eventId:string) {
  await lockAccount(db,user);
  if(!await active(db,user)) return;
  await wallet(db,user);
  const settings=await config(db);
  const {awarded}=(await db.query<{awarded:boolean}>(`SELECT EXISTS(
    SELECT 1 FROM kra_wallet_entries WHERE user_id=$1 AND reason IN ('checkin','save_venue','wishlist')
    AND amount>0 AND created_at >= date_trunc('day',now(),'UTC')
    AND created_at < date_trunc('day',now(),'UTC') + interval '24 hours'
  ) AS awarded`,[user])).rows[0]!;
  // The event remains consumed even if the day's award was already granted.
  const allowed={checkin:settings.allow_checkin,save_venue:settings.allow_saved_venue,wishlist:settings.allow_wishlist};
  const enabled=allowed[source]&&settings.reward===2 && (settings.daily_limit===null || settings.daily_limit>=2);
  await entry(db,user,source,eventId,enabled && !awarded ? 2 : 0,settings.version);
}
export async function adopt(pool:pg.Pool,user:string,definition:string,name:string) {
  name=name.trim();
  // Joiners are used in writing systems and emoji. Other format/control characters
  // are rejected, along with a name made up only of joiners and whitespace.
  const visible=name.replace(/[\u200c\u200d]/g,'').trim();
  if(!visible || /[\p{Cc}\p{Cf}]/u.test(visible)) throw new ApiError(400,'INVALID_PET_NAME','Проверьте имя питомца');
  await transaction(pool,async db=>{
    await lockAccount(db,user);
    const existing=(await db.query<{id:string;definition_id:string;name:string}>(
      "SELECT id,definition_id,name FROM kra_pets WHERE user_id=$1 AND origin='starter'",[user])).rows[0];
    if(existing) {
      if(existing.definition_id===definition && existing.name===name) return;
      throw conflict();
    }
    if(!(await db.query('SELECT id FROM kra_pet_definitions WHERE id=$1 AND starter AND enabled',[definition])).rowCount) throw notFound();
    const row=(await db.query<{id:string}>(`INSERT INTO kra_pets(user_id,definition_id,name,origin)
      VALUES($1,$2,$3,'starter') RETURNING id`,[user,definition,name])).rows[0]!;
    await db.query('INSERT INTO kra_rooms(user_id,active_pet_id) VALUES($1,$2)',[user,row.id]);
    await db.query('INSERT INTO kra_wallets(user_id) VALUES($1)',[user]);
    const settings=await config(db);
    await entry(db,user,'starter',row.id,settings.opening_balance,settings.version);
    await metric(db,'adopt',definition);
  });
}
export async function selectPet(pool:pg.Pool,user:string,id:string) {
  if(!(await pool.query(`UPDATE kra_rooms r SET active_pet_id=p.id
    FROM kra_pets p WHERE r.user_id=$1 AND p.user_id=r.user_id AND p.id=$2`,[user,id])).rowCount) throw notFound();
}
export async function petDefinitions(pool:pg.Pool) {
  return {items:(await pool.query(`SELECT id,name,personality,rarity,rig_version AS "rigVersion"
    FROM kra_pet_definitions WHERE starter AND enabled ORDER BY id`)).rows};
}
export async function state(pool:pg.Pool,user:string) {
  return (await pool.query(`SELECT
    (SELECT json_build_object('id',p.id,'definitionId',p.definition_id,'name',p.name)
     FROM kra_rooms r JOIN kra_pets p ON p.id=r.active_pet_id WHERE r.user_id=$1) AS pet,
    (SELECT coalesce(json_agg(json_build_object('id',id,'definitionId',definition_id,'name',name) ORDER BY acquired_at,id),'[]')
     FROM kra_pets WHERE user_id=$1) AS pets,
    (SELECT balance FROM kra_wallets WHERE user_id=$1) AS balance,
    (SELECT coalesce(json_agg(jsonb_build_object('id',i.id,'definitionId',i.definition_id,'source',i.source) ||
       CASE WHEN r.id IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('reward',
         jsonb_build_object('partnerId',r.partner_id,'eventId',r.event_id,'campaignId',r.campaign_id)) END
       ORDER BY i.created_at,i.id),'[]')
     FROM kra_items i LEFT JOIN kra_redemptions x ON x.item_id=i.id
     LEFT JOIN kra_partner_rewards r ON r.id=x.reward_id
     WHERE i.user_id=$1 AND i.consumed_at IS NULL) AS inventory,
    (SELECT coalesce(json_object_agg(e.slot,e.item_id),'{}') FROM kra_equipped e JOIN kra_rooms r ON r.active_pet_id=e.pet_id
     JOIN kra_items i ON i.id=e.item_id JOIN kra_item_definitions d ON d.id=i.definition_id
     WHERE e.user_id=$1 AND d.enabled) AS equipped,
    (SELECT coalesce(json_object_agg(p.slot,p.item_id),'{}') FROM kra_room_decor p
     JOIN kra_items i ON i.id=p.item_id JOIN kra_item_definitions d ON d.id=i.definition_id
     WHERE p.user_id=$1 AND d.enabled) AS decor`,[user])).rows[0]!;
}
export async function catalog(pool:pg.Pool,allowTest=false) {
  const {rows}=await pool.query(`SELECT id,name,kind,category,rarity,price,slots,render,
   compatible_pets AS "compatiblePets",asset_version AS "assetVersion",
   CASE WHEN enabled THEN asset_hash END AS "assetHash",series,partner_id AS "partnerId",
   enabled, transferable, collectible, shelf_slots AS "shelfSlots",
   CASE WHEN enabled THEN (SELECT e.id FROM discovery_events e LEFT JOIN venues v ON v.id=e.venue_id
    WHERE e.id=kra_item_definitions.event_id AND (${publishedEvent}) AND (v.id IS NULL OR NOT v.is_test OR $1)) END AS "eventId",
   CASE WHEN enabled THEN fits END AS fits, shop_order AS "shopOrder",
   available_from AS "availableFrom",available_until AS "availableUntil",
   enabled AND archived_at IS NULL AND (available_from IS NULL OR available_from<=now())
    AND (available_until IS NULL OR available_until>now()) AND price IS NOT NULL
    AND (SELECT shop_sales FROM platform_settings ORDER BY version DESC LIMIT 1) AS "forSale"
   FROM kra_item_definitions ORDER BY kind,shop_order NULLS LAST,price NULLS LAST,id`,[allowTest]);
  const {rows:campaigns}=await pool.query(`SELECT r.item_id AS "itemId",r.partner_id AS "partnerId",
    r.event_id AS "eventId",r.campaign_id AS "campaignId",greatest(min(r.starts_at),d.available_from) AS "availableFrom",
    least(max(r.ends_at),d.available_until) AS "availableUntil",'confirmed_attendance' AS requirement,
    CASE
      WHEN NOT bool_or(r.enabled AND d.enabled AND d.archived_at IS NULL AND (c.id IS NULL OR e.published)) THEN 'disabled'
      WHEN bool_or(r.enabled AND r.starts_at<=now() AND r.ends_at>now() AND
        (d.available_from IS NULL OR d.available_from<=now()) AND
        (d.available_until IS NULL OR d.available_until>now())) THEN
        CASE WHEN
          (SELECT count(DISTINCT redemption.user_id) FROM kra_redemptions redemption
           JOIN kra_partner_rewards token ON token.id=redemption.reward_id
           WHERE NOT token.test_only AND (token.partner_id,token.event_id,token.campaign_id,token.item_id)=
             (r.partner_id,r.event_id,r.campaign_id,r.item_id)) < max(r.supply)
          THEN 'available' ELSE 'exhausted' END
      WHEN bool_or(r.enabled AND r.ends_at>now()) AND
        (d.available_until IS NULL OR d.available_until>now()) THEN 'upcoming'
      ELSE 'ended' END AS status
    FROM kra_partner_rewards r JOIN kra_item_definitions d ON d.id=r.item_id
    LEFT JOIN admin_partner_campaigns c ON c.reward_id=r.id LEFT JOIN discovery_events e ON e.id=c.event_id
    LEFT JOIN venues event_venue ON event_venue.id=e.venue_id LEFT JOIN venues partner_venue ON partner_venue.id=c.venue_id
    WHERE NOT r.test_only AND ($1 OR NOT coalesce(event_venue.is_test,false) AND NOT coalesce(partner_venue.is_test,false))
    GROUP BY r.item_id,r.partner_id,r.event_id,r.campaign_id,d.available_from,d.available_until
    ORDER BY min(r.starts_at),r.item_id,r.campaign_id`,[allowTest]);
  return {items:rows,campaigns,economyVersion:(await config(pool)).version};
}
export async function history(pool:pg.Pool,user:string,before?:string) {
  const {rows}=await pool.query(`SELECT id::text,reason,event_id AS "eventId",amount,
    config_version AS "configVersion",created_at AS "createdAt"
    FROM kra_wallet_entries WHERE user_id=$1 AND ($2::bigint IS NULL OR id<$2) ORDER BY id DESC LIMIT 51`,[user,before??null]);
  return {items:rows.slice(0,50),next:rows.length>50?rows[49]!.id:null};
}
async function oldAction(db:pg.PoolClient,user:string,key:string,operation:string,subject:string) {
  const old=(await db.query<{operation:string;subject:string;item_id:string}>(
    'SELECT operation,subject,item_id FROM kra_actions WHERE user_id=$1 AND request_id=$2',[user,key])).rows[0];
  if(old && (old.operation!==operation || old.subject!==subject)) throw conflict();
  return old?.item_id;
}
async function grantItem(db:pg.PoolClient,user:string,id:string,source:'purchase'|'partner') {
  const row=(await db.query<{id:string}>(`INSERT INTO kra_items(user_id,definition_id,source)
    VALUES($1,$2,$3) RETURNING id`,[user,id,source])).rows[0]!;
  await db.query('INSERT INTO kra_ownership(item_id,user_id,source) VALUES($1,$2,$3)',[row.id,user,source]);
  return row.id;
}
export async function purchase(pool:pg.Pool,user:string,key:string,definition:string) {
  return transaction(pool,async db=>{
    const balance=await wallet(db,user);
    const old=await oldAction(db,user,key,'purchase',definition);
    if(old) return {itemId:old};
    await requirePlatformFeature(db,'shopSales');
    const row=(await db.query<Definition>(`SELECT * FROM kra_item_definitions WHERE id=$1
      AND enabled AND archived_at IS NULL AND price IS NOT NULL AND (available_from IS NULL OR available_from<=now())
      AND (available_until IS NULL OR available_until>now()) FOR SHARE`,[definition])).rows[0];
    if(!row || row.price===null) throw notFound();
    if(balance<row.price) throw new ApiError(409,'INSUFFICIENT_KC','Недостаточно KrapiCoin');
    if(row.kind==='wear') {
      const {definition_id}=await requirePet(db,user);
      if(!fitsPet(row,definition_id))
        throw new ApiError(409,'INCOMPATIBLE_ITEM','Предмет не подходит питомцу');
    }
    if(row.kind!=='food' && (await db.query(
      'SELECT id FROM kra_items WHERE user_id=$1 AND definition_id=$2 AND consumed_at IS NULL',[user,definition])).rowCount)
      throw new ApiError(409,'ITEM_OWNED','Предмет уже в коллекции');
    const itemId=await grantItem(db,user,definition,'purchase');
    await metric(db,'purchase',(await requirePet(db,user)).definition_id);
    await entry(db,user,'purchase',key,-row.price,(await config(db)).version);
    await db.query("INSERT INTO kra_actions VALUES($1,$2,'purchase',$3,$4)",[user,key,definition,itemId]);
    return {itemId};
  });
}
export async function consume(pool:pg.Pool,user:string,key:string,itemId:string) {
  return transaction(pool,async db=>{
    await wallet(db,user);
    const old=await oldAction(db,user,key,'consume',itemId);
    if(old) return {itemId:old};
    const {rowCount}=await db.query(`UPDATE kra_items i SET consumed_at=now() FROM kra_item_definitions d
      WHERE i.id=$2 AND i.user_id=$1 AND i.consumed_at IS NULL AND d.id=i.definition_id AND d.kind='food'`,[user,itemId]);
    if(!rowCount) throw notFound();
    await db.query("INSERT INTO kra_actions VALUES($1,$2,'consume',$3,$4)",[user,key,itemId,itemId]);
    return {itemId};
  });
}
export async function arrange(pool:pg.Pool,user:string,kind:'wear'|'decor',slot:string,item:string|null) {
  if(!(kind==='wear'?wearSlots:decorSlots).includes(slot)) throw notFound();
  await transaction(pool,async db=>{
    await wallet(db,user);
    const pet=await requirePet(db,user);
    if(item) {
      const row=(await db.query<Definition>(`SELECT d.* FROM kra_items i JOIN kra_item_definitions d ON d.id=i.definition_id
        WHERE i.user_id=$1 AND i.id=$2 AND i.consumed_at IS NULL AND d.enabled`,[user,item])).rows[0];
      if(!row) throw notFound();
      const canDisplay=kind==='decor' && row.shelf_slots.includes(slot);
      if(!(canDisplay || (row.kind===kind && row.slots.includes(slot) && fitsPet(row,pet.definition_id))))
        throw new ApiError(409,'INCOMPATIBLE_ITEM','Предмет несовместим с этим местом');
    }
    if(kind==='wear') {
      await db.query('DELETE FROM kra_equipped WHERE user_id=$1 AND ((pet_id=$2 AND slot=$3) OR item_id=$4)',[user,pet.id,slot,item]);
      if(item) {
        await db.query('DELETE FROM kra_room_decor WHERE user_id=$1 AND item_id=$2',[user,item]);
        await db.query('INSERT INTO kra_equipped(user_id,pet_id,slot,item_id) VALUES($1,$2,$3,$4)',[user,pet.id,slot,item]);
      }
    } else {
      await db.query('DELETE FROM kra_room_decor WHERE user_id=$1 AND (slot=$2 OR item_id=$3)',[user,slot,item]);
      if(item) {
        await db.query('DELETE FROM kra_equipped WHERE user_id=$1 AND item_id=$2',[user,item]);
        await db.query('INSERT INTO kra_room_decor(user_id,slot,item_id) VALUES($1,$2,$3)',[user,slot,item]);
        await metric(db,'decor',pet.definition_id);
      }
    }
  });
}
export async function redeem(pool:pg.Pool,user:string,code:string,allowTest:boolean) {
  const hash=createHash('sha256').update(code).digest('hex');
  return transaction(pool,async db=>{
    await wallet(db,user);
    const row=(await db.query<{
      id:string; item_id:string; supply:number; active:boolean; partner_id:string; event_id:string;
      campaign_id:string; test_only:boolean;
    }>(`
      SELECT r.id,r.item_id,r.supply,r.partner_id,r.event_id,r.campaign_id,r.test_only,
        r.enabled AND r.starts_at<=now() AND r.ends_at>now() AND d.enabled AND d.archived_at IS NULL
        AND (d.available_from IS NULL OR d.available_from<=now())
        AND (d.available_until IS NULL OR d.available_until>now()) AND (c.id IS NULL OR e.published) AS active
      FROM kra_partner_rewards r JOIN kra_item_definitions d ON d.id=r.item_id
      LEFT JOIN admin_partner_campaigns c ON c.reward_id=r.id LEFT JOIN discovery_events e ON e.id=c.event_id
      LEFT JOIN venues event_venue ON event_venue.id=e.venue_id LEFT JOIN venues partner_venue ON partner_venue.id=c.venue_id
      WHERE r.code_hash=$1 AND ($2 OR NOT r.test_only AND NOT coalesce(event_venue.is_test,false)
       AND NOT coalesce(partner_venue.is_test,false)) FOR SHARE OF d,r`,[hash,allowTest])).rows[0];
    if(!row) throw notFound();
    const campaign=[row.partner_id,row.event_id,row.campaign_id,row.item_id];
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(campaign)]);
    const results=(await db.query<{item_id:string|null;count:number}>(`
      SELECT (array_agg(x.item_id ORDER BY x.redeemed_at) FILTER (WHERE x.user_id=$5))[1] AS item_id,
        count(DISTINCT x.user_id)::integer AS count
      FROM kra_redemptions x JOIN kra_partner_rewards r ON r.id=x.reward_id
      WHERE (r.partner_id,r.event_id,r.campaign_id,r.item_id)=($1,$2,$3,$4)
        AND r.test_only=$6`,[...campaign,user,row.test_only])).rows[0]!;
    if(results.item_id) return {itemId:results.item_id,replayed:true};
    if(!row.active || results.count>=row.supply) throw new ApiError(409,'REWARD_UNAVAILABLE','Награда недоступна');
    if(!row.test_only && !(await db.query(
      'SELECT 1 FROM kra_event_participation WHERE partner_id=$1 AND event_id=$2 AND user_id=$3',
      [row.partner_id,row.event_id,user])).rowCount)
      throw new ApiError(409,'REWARD_INELIGIBLE','Участие в событии ещё не подтверждено');
    const itemId=await grantItem(db,user,row.item_id,'partner');
    await metric(db,'partner_reward',(await requirePet(db,user)).definition_id);
    await db.query('INSERT INTO kra_redemptions(reward_id,user_id,item_id) VALUES($1,$2,$3)',[row.id,user,itemId]);
    return {itemId,replayed:false};
  });
}

export async function artwork(pool:pg.Pool,hash:string) {
  const row=(await pool.query<{bytes:Buffer}>('SELECT bytes FROM kra_art WHERE hash=$1',[hash])).rows[0];
  if(!row) throw notFound();
  return row.bytes;
}
export async function adjustWallet(pool:pg.Pool,actor:PlatformOperator,user:string,request:string,delta:number,note:string) {
  return transaction(pool,async db=>{
    if (typeof actor==='string') {
      if(!(await db.query("SELECT id FROM users WHERE id=$1 AND status='active' AND role='admin'",[actor])).rowCount)
        throw new ApiError(403,'FORBIDDEN','Нужна роль администратора');
    } else {
      if (actor.role!=='super_admin') throw new ApiError(403,'FORBIDDEN','Требуется владелец панели');
      await authorizeOperator(db,actor,'pets');
      if (!(await db.query("SELECT 1 FROM users WHERE id=$1 AND status='active' FOR SHARE",[user])).rowCount) throw notFound();
    }
    const balance=await wallet(db,user);
    const old=(await db.query<{amount:number;actor_id:string|null;admin_actor_id:string|null;note:string}>(`SELECT amount,actor_id,admin_actor_id,note FROM kra_wallet_entries
      WHERE user_id=$1 AND reason='admin' AND event_id=$2`,[user,request])).rows[0];
    if(old) {
      const same = typeof actor==='string' ? old.actor_id===actor : old.admin_actor_id===actor.id;
      if(old.amount!==delta || !same || old.note!==note) throw conflict();
      return {balance};
    }
    if(balance+delta<0) throw new ApiError(409,'INSUFFICIENT_KC','Недостаточно KrapiCoin');
    await entry(db,user,'admin',request,delta,(await config(db)).version,actor,note);
    if (typeof actor!=='string') await auditOperator(db,actor,{action:'wallet.adjust',type:'user',id:user,reason:note,
      before:{balance},after:{balance:balance+delta,delta,request}});
    return {balance:balance+delta};
  });
}
