import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import type pg from 'pg';
import sharp from 'sharp';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import {decorSlots,shelfSlots,wearSlots} from '../pets/repository.js';
import type {AdminPrincipal} from './access.js';
import {authorizeOperator,auditOperator} from './operator.js';

const previewRig = new URL(import.meta.url.includes('/dist/')?'../../../admin/pet-preview/rigs.json':'../../admin/pet-preview/rigs.json',import.meta.url);
const fitKeys = new Set([...wearSlots,'leg_left','leg_right','shoe_left','shoe_right']);
type Render = {displayWidth:number;originX:number;originY:number;scale:number;dx:number;dy:number;rotation:number};
type Fit = {anchor:string;render:Render;assetHash?:string};
export type ItemInput = {
 version:string; name:string; description:string|null; category:string; kind:'wear'|'food'|'decor';
 rarity:string; price:number|null; slots:string[]; enabled:boolean; availableFrom:string|null; availableUntil:string|null;
 partnerId:string|null; art?:string; rightsConfirmed?:boolean; fits?:Record<string,Fit[]>;
 eventId?:string|null; requiredClientBuild?:number|null;
};

const fields = `id,xmin::text AS version,name,admin_description AS description,category,kind,rarity,price,slots,enabled,
 available_from AS "availableFrom",available_until AS "availableUntil",asset_hash AS "assetHash",
 asset_version AS "assetVersion",partner_id AS "partnerId",render,fits,compatible_pets AS "compatiblePets",
 event_id AS "eventId",required_client_build AS "requiredClientBuild",archived_at AS "archivedAt",
 (SELECT title FROM discovery_events WHERE id=kra_item_definitions.event_id) AS "eventName",
 coalesce((SELECT name FROM breweries WHERE id::text=kra_item_definitions.partner_id),
  (SELECT name FROM venues WHERE id::text=kra_item_definitions.partner_id)) AS "partnerName"`;
export async function petItem(db:pg.Pool|pg.PoolClient,id:string,lock=false) {
 const {rows}=await db.query(`SELECT ${fields} FROM kra_item_definitions WHERE id=$1${lock?' FOR UPDATE':''}`,[id]);
 if(!rows[0]) throw notFound();
 return rows[0];
}

export async function shopList(pool:pg.Pool) {
 const [items,pets]=await Promise.all([
  pool.query(`SELECT ${fields} FROM kra_item_definitions ORDER BY kind,shop_order NULLS LAST,name LIMIT 500`),
  pool.query('SELECT id,name,personality,enabled,xmin::text AS version FROM kra_pet_definitions WHERE starter ORDER BY name'),
 ]);
 return {items:items.rows,pets:pets.rows};
}

async function verifiedArtwork(input:ItemInput) {
 if (!input.art) return undefined;
 if (!input.rightsConfirmed) throw new ApiError(422,'IMAGE_RIGHTS_REQUIRED','Подтвердите права на изображение');
 try {
  const bytes=Buffer.from(input.art,'base64');
  if (!bytes.length||bytes.length>1_048_576) throw new Error();
  const metadata=await sharp(bytes,{limitInputPixels:1024*1024}).metadata();
  if (metadata.format!=='webp'||(metadata.pages??1)!==1||metadata.width>1024||metadata.height>1024) throw new Error();
  await sharp(bytes,{limitInputPixels:1024*1024}).raw().toBuffer();
  return {bytes,hash:createHash('sha256').update(bytes).digest('hex')};
 } catch {
  throw new ApiError(422,'INVALID_ART','Загрузите один статичный WebP до 1 МБ и 1024 × 1024 пикселей');
 }
}

export async function savePetItem(pool:pg.Pool,actor:AdminPrincipal,id:string,input:ItemInput,allowTest:boolean) {
 const art=await verifiedArtwork(input);
 return transaction(pool,async db=>{
  await authorizeOperator(db,actor,'pets');
  await db.query('SELECT pg_advisory_xact_lock(220170)');
  const before=input.version?await petItem(db,id,true):null;
  if (before && (input.version!==before.version||input.kind!==before.kind)) throw conflict();
  const required=input.requiredClientBuild===undefined?before?.requiredClientBuild??null:input.requiredClientBuild;
  if(input.enabled&&required!==null)
   throw new ApiError(422,'CLIENT_UPDATE_REQUIRED','Сначала выпустите совместимую версию приложения или снимите требование для совместимого предмета');
  const event=input.eventId===undefined?(before?.eventId??null):input.eventId;
  if(event&&!(await db.query(`SELECT e.id FROM discovery_events e LEFT JOIN venues v ON v.id=e.venue_id
    WHERE e.id=$1 AND (v.id IS NULL OR NOT v.is_test OR $2) FOR SHARE OF e`,[event,allowTest])).rowCount) throw notFound();
  if(input.partnerId&&input.partnerId!==before?.partnerId&&!(await db.query(`SELECT 1 FROM breweries
    WHERE id::text=$1 AND verification_status='verified' UNION ALL SELECT 1 FROM venues WHERE id::text=$1 AND status='verified' AND (NOT is_test OR $2)
    UNION ALL SELECT 1 FROM kra_partner_rewards WHERE partner_id=$1 AND (NOT test_only OR $2) LIMIT 1`,[input.partnerId,allowTest])).rowCount) throw notFound();
  if (!input.name.trim()) throw new ApiError(422,'ITEM_NAME','Укажите название предмета');
  const allowed=input.kind==='wear'?wearSlots:input.kind==='decor'?decorSlots:[];
  if (input.slots.some(slot=>!allowed.includes(slot))||input.kind!=='food'&&!input.slots.length)
   throw new ApiError(422,'ITEM_SLOT','Выберите разрешённое место для предмета');
  if (input.availableFrom&&input.availableUntil&&Date.parse(input.availableFrom)>=Date.parse(input.availableUntil))
   throw new ApiError(422,'ITEM_DATES','Начало продаж должно быть раньше завершения');
  const pets=(await db.query<{id:string}>("SELECT id FROM kra_pet_definitions WHERE starter")).rows.map(row=>row.id);
  const compatible:string[]=before?.compatiblePets??[];
  const slotChanged = before && JSON.stringify(before.slots)!==JSON.stringify(input.slots);
  if (slotChanged && input.kind==='wear')
   throw new ApiError(422,'ITEM_SLOT','Для опубликованной модели сохраните её исходное место крепления');
  if(slotChanged&&(await db.query('SELECT 1 FROM kra_items WHERE definition_id=$1 LIMIT 1',[id])).rowCount)
   throw new ApiError(409,'ITEM_SLOT_OWNED','У предмета уже есть владельцы. Для другого места создайте отдельный предмет');
  const fits:Record<string,Fit[]>|null=input.fits??before?.fits??null;
  if(input.fits) {
   const rigs=JSON.parse(await readFile(previewRig,'utf8')) as Record<string,{anchors:Record<string,unknown>}>;
   const supported=compatible.length?compatible:pets;
   if(input.kind!=='wear'||input.slots.length!==1
    ||Object.entries(input.fits).some(([pet,parts])=>!supported.includes(pet)||!parts.length||
     new Set(parts.map(part=>part.anchor)).size!==parts.length||parts.some(part=>!fitKeys.has(part.anchor)||!rigs[pet]?.anchors[part.anchor])))
    throw new ApiError(422,'ITEM_FIT','Проверьте посадку и совместимость предмета');
  }
  const needsFits=input.kind==='wear'&&(!before||!before.enabled||art||input.fits);
  if (input.enabled&&needsFits&&(!fits||(compatible.length?compatible:pets).some(pet=>!fits[pet]?.length)))
   throw new ApiError(422,'ITEM_FIT_REQUIRED','Настройте посадку для каждого совместимого питомца перед публикацией');
  if (before?.enabled && !input.enabled && (await db.query('SELECT 1 FROM kra_items WHERE definition_id=$1 LIMIT 1',[id])).rowCount)
   throw new ApiError(409,'ITEM_OWNED','У предмета уже есть владельцы. Уберите цену или ограничьте срок продажи');
  const hash=art?.hash??before?.assetHash??null;
  if(input.enabled&&!hash) throw new ApiError(422,'ART_REQUIRED','Перед публикацией добавьте проверенное изображение');
  for (const ref of new Set(Object.values(fits??{}).flat().map(part=>part.assetHash).filter(Boolean))) {
   if (!(await db.query('SELECT 1 FROM kra_art WHERE hash=$1',[ref])).rowCount)
    throw new ApiError(422,'ART_REQUIRED','Изображение для одной из частей отсутствует');
  }
  if (art) await db.query('INSERT INTO kra_art(hash,bytes) VALUES($1,$2) ON CONFLICT DO NOTHING',[art.hash,art.bytes]);
  const newVersion=before ? before.assetVersion+Number(!!art&&art.hash!==before.assetHash||input.fits!==undefined) : 1;
  const values=[id,input.name.trim(),input.description?.trim()||null,input.category,input.kind,input.rarity,input.price,input.slots,
   input.enabled,input.availableFrom,input.availableUntil,input.partnerId,hash,newVersion,fits,event,required,
   input.kind==='decor'?input.slots.filter(slot=>shelfSlots.includes(slot)):[]];
  const updated=await db.query(`INSERT INTO kra_item_definitions(id,name,admin_description,category,kind,rarity,price,slots,enabled,
   available_from,available_until,partner_id,asset_hash,asset_version,fits,render,event_id,required_client_build,shelf_slots,collectible)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'{}',$16,$17,$18,cardinality($18::text[])>0)
   ON CONFLICT(id) DO UPDATE SET name=excluded.name,admin_description=excluded.admin_description,category=excluded.category,
    rarity=excluded.rarity,price=excluded.price,slots=excluded.slots,enabled=excluded.enabled,available_from=excluded.available_from,
    available_until=excluded.available_until,partner_id=excluded.partner_id,asset_hash=excluded.asset_hash,
    asset_version=excluded.asset_version,fits=excluded.fits,event_id=excluded.event_id,
    required_client_build=excluded.required_client_build,
    shelf_slots=CASE WHEN kra_item_definitions.slots IS DISTINCT FROM excluded.slots THEN excluded.shelf_slots ELSE kra_item_definitions.shelf_slots END,
    collectible=CASE WHEN cardinality(excluded.shelf_slots)>0 THEN true ELSE kra_item_definitions.collectible END
   WHERE $19::boolean RETURNING id`,[...values,Boolean(before)]);
  if (!updated.rowCount) throw conflict();
  const after=await petItem(db,id);
  const summary=(item:typeof after)=>({id,name:item.name,price:item.price,enabled:item.enabled,assetVersion:item.assetVersion,
   partnerId:item.partnerId,eventId:item.eventId,requiredClientBuild:item.requiredClientBuild});
  await auditOperator(db,actor,{action:'pet_item.save',type:'pet_item',id:catalogUuid(id),
   ...(before?{before:summary(before)}:{}),after:summary(after)});
  return after;
 });
}

export function archivePetItem(pool:pg.Pool,actor:AdminPrincipal,id:string,version:string,archived:boolean) {
 return transaction(pool,async db=>{
  await authorizeOperator(db,actor,'pets');
  const before=await petItem(db,id,true);
  if(before.version!==version) throw conflict();
  if(Boolean(before.archivedAt)===archived) return before;
  await db.query('UPDATE kra_item_definitions SET archived_at=CASE WHEN $2 THEN now() END WHERE id=$1',[id,archived]);
  const after=await petItem(db,id);
  await auditOperator(db,actor,{action:'pet_item.archive',type:'pet_item',id:catalogUuid(id),
   before:{archived:Boolean(before.archivedAt)},after:{archived}});
  return after;
 });
}

export type PetDefinitionInput={version:string;name:string;personality:string;enabled:boolean};
export function saveStarterPet(pool:pg.Pool,actor:AdminPrincipal,id:string,input:PetDefinitionInput) {
 return transaction(pool,async db=>{
  await authorizeOperator(db,actor,'pets');
  await db.query('SELECT pg_advisory_xact_lock(220173)');
  const {rows:[before]}=await db.query('SELECT name,personality,enabled,xmin::text AS version FROM kra_pet_definitions WHERE id=$1 AND starter FOR UPDATE',[id]);
  if(!before) throw notFound();
  if(before.version!==input.version) throw conflict();
  if(!input.enabled&&!(await db.query('SELECT 1 FROM kra_pet_definitions WHERE starter AND enabled AND id<>$1 LIMIT 1',[id])).rowCount)
   throw new ApiError(422,'LAST_STARTER','Оставьте хотя бы одного питомца для выбора');
  const {rows:[after]}=await db.query(`UPDATE kra_pet_definitions SET name=$2,personality=$3,enabled=$4
   WHERE id=$1 RETURNING name,personality,enabled,xmin::text AS version`,[id,input.name.trim(),input.personality.trim(),input.enabled]);
  await auditOperator(db,actor,{action:'pet_definition.save',type:'pet_definition',id:catalogUuid(id),before,after});
  return after;
 });
}

export function catalogUuid(id:string) {
 const hex=createHash('sha256').update('kra_item:'+id).digest('hex');
 return [hex.slice(0,8),hex.slice(8,12),'4'+hex.slice(13,16),'8'+hex.slice(17,20),hex.slice(20,32)].join('-');
}
