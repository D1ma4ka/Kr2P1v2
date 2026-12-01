import type pg from 'pg';
import {randomUUID} from 'node:crypto';
import {ApiError,notFound} from '../http/errors.js';
import {normalizeGtin} from './gtin.js';

export const correctionFields = {
 position:['name','brewery','style','abv','ibu','description','barcode','image','packaging','volume','duplicate','other'],
 brewery:['name','country','city','address','website','logo','duplicate'],
 venue:['name','address','location','hours','closed','contacts','menu','duplicate'],
 menu:['outdated'],
 barcode:['wrong_position','missing','packaging','volume'],
} as const;
export type CorrectionType = keyof typeof correctionFields;
type Values = Record<string, string|number|null>;
type Table = 'beer_positions'|'beer_releases'|'breweries'|'venues'|'barcode_mappings';
export interface Change {table:Table;id:string;before:Values|null;after:Values|null}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const invalid = (message:string) => new ApiError(422,'INVALID_CORRECTION_VALUE',message);

const columns = {
 name:['name'],brewery:['brewery_id'],style:['style_id'],abv:['abv'],ibu:['ibu'],description:['description'],image:['image_asset_id','image_source'],
 packaging:['packaging'],volume:['volume_ml'],duplicate:['duplicate_of'],other:['community_note'],
 country:['country'],city:['city'],address:['address'],website:['website'],logo:['image_asset_id','image_source'],
 location:['latitude','longitude','coordinates_verified_at','coordinates_source'],hours:['opening_hours'],closed:['status'],
 contacts:['contacts'],menu:['menu_notice'],outdated:['menu_notice'],
} as const;

function plain(value:string,max:number) {
 const trimmed=value.trim();
 if(!trimmed || trimmed.length>max || /[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(trimmed)) {
  throw invalid('Проверьте новое значение');
 }
 return trimmed;
}
export function evidenceLink(value:string) {
 let url:URL;
 try { url=new URL(plain(value,1000)); } catch{throw invalid('Укажите полную HTTPS-ссылку на источник');}
 const host=url.hostname.toLowerCase();
 if(url.protocol!=='https:'||url.username||url.password||url.port||!host.includes('.')||
   /^[0-9.]+$/.test(host)||/\.(?:localhost|local|invalid|internal|lan|test|example)$/.test(host)||
   !/^[a-z0-9.-]+$/.test(host)||url.href.length>1000) throw invalid('Допустима HTTPS-ссылка на публичный источник');
 url.hash='';
 return url.href;
}

const record = async (db:pg.PoolClient,table:Table,id:string,lock:boolean) => {
 const row=(await db.query(`SELECT to_jsonb(t) AS value FROM ${table} t WHERE id=$1${lock?' FOR UPDATE':''}`,[id])).rows[0];
 if(!row) throw notFound();
 return row.value as Values;
};
const pick = (row:Values,keys:readonly string[]) => Object.fromEntries(keys.map(key=>[key,row[key]??null]));

export async function target(db:pg.PoolClient,type:CorrectionType,key:string,field:string,allowTest:boolean,lock=false) {
 if(!(correctionFields[type] as readonly string[]).includes(field)) throw invalid('Этот тип ошибки недоступен для выбранного объекта');
 if(type==='barcode') {
  const gtin=normalizeGtin(key);
  const mapping=await barcode(db,gtin,lock);
  return {key:gtin,label:gtin,value:{mapping},table:null,id:null};
 }
 if(!uuid.test(key)) throw notFound();
 const id=key.toLowerCase(), table:Table=type==='position'?'beer_positions':type==='brewery'?'breweries':'venues';
 const row=await record(db,table,id,lock);
 if(table==='beer_positions'&&row.status!=='verified'||table==='breweries'&&row.verification_status!=='verified'||
    table==='venues'&&(row.status!=='verified'||!allowTest&&row.is_test)) throw notFound();
 if(type==='menu'&&!(await db.query("SELECT 1 FROM venue_menus WHERE venue_id=$1 AND state='published'",[id])).rowCount) throw notFound();
 if(type==='position') {
  const release=await record(db,'beer_releases',String(row.release_id),lock);
  if(field==='barcode') {
   const mappings=(await db.query(`SELECT id,gtin,position_id,source,status FROM barcode_mappings
     WHERE position_id=$1 AND status='verified' ORDER BY gtin${lock?' FOR UPDATE':''}`,[id])).rows;
   return {key:id,label:String(release.name),value:{mappings},table,id};
  }
  const keys=columns[field as keyof typeof columns];
  const releaseField=['name','brewery','style','abv','ibu','description'].includes(field);
  return {key:id,label:String(release.name),value:pick(releaseField?release:row,keys),
    table:releaseField?'beer_releases' as const:table,id:releaseField?String(row.release_id):id};
 }
 return {key:id,label:String(row.name),value:pick(row,columns[field as keyof typeof columns]),table,id};
}

async function barcode(db:pg.PoolClient,gtin:string,lock:boolean) {
 return (await db.query(`SELECT id,gtin,position_id,source,status FROM barcode_mappings
  WHERE gtin=$1 AND status='verified'${lock?' FOR UPDATE':''}`,[gtin])).rows[0]??null;
}
async function reference(db:pg.PoolClient,table:'beer_positions'|'breweries'|'styles'|'venues',input:string) {
 if(table==='beer_positions') {
  if(!uuid.test(input)) throw invalid('Укажите UUID точной позиции с нужной упаковкой и объёмом');
  if(!(await db.query("SELECT id FROM beer_positions WHERE id=$1 AND status='verified'",[input])).rowCount) throw notFound();
  return input.toLowerCase();
 }
 const visibility=table==='breweries'?" AND verification_status='verified'":table==='venues'?" AND status='verified'":'';
 const ids=(await db.query(`SELECT id FROM ${table} WHERE ${uuid.test(input)?'id=$1':'catalog_normalize(name)=catalog_normalize($1)'}${visibility} LIMIT 2`,[input])).rows;
 if(ids.length!==1) throw invalid('Укажите точный UUID записи справочника');
 return ids[0].id as string;
}
export async function changesFor(
 db:pg.PoolClient,selection:Awaited<ReturnType<typeof target>>,type:CorrectionType,field:string,value:string,
 evidence:{id:string|null;source:string|null;rights:boolean},
):Promise<Change[]> {
 const proposed=value.trim();
 if(type==='barcode'||field==='barcode') {
  const gtin=type==='barcode'?selection.key:normalizeGtin(proposed.split(',').at(-1)!.trim());
  const position=await reference(db,'beer_positions',type==='barcode'?proposed:selection.key);
  if((await db.query('SELECT 1 FROM barcode_exclusions WHERE gtin=$1',[gtin])).rowCount) throw invalid('Этот код исключён модератором');
  const existing=await barcode(db,gtin,true);
  const changes:Change[]=[];
  if(type==='position') {
   const candidates=selection.value.mappings as Values[];
   const oldCode=proposed.includes(',')?normalizeGtin(proposed.split(',')[0]!.trim()):null;
   if(candidates.length>1&&!oldCode) throw invalid('Укажите старый и новый штрихкоды через запятую');
   const old=oldCode?candidates.find(row=>row.gtin===oldCode):candidates[0];
   if(oldCode&&!old) throw invalid('Старый штрихкод не привязан к этой позиции');
   if(existing&&existing.position_id!==position) throw invalid('Новый код уже привязан к другой позиции');
   if(old&&old.gtin!==gtin) changes.push({table:'barcode_mappings',id:String(old.id),
    before:pick(old,['status']),after:{status:'rejected'}});
  }
  const source=evidence.source??'KraPiva · проверено модератором';
  if(existing) {
   changes.push({table:'barcode_mappings',id:existing.id,before:pick(existing,['position_id','source']),after:{position_id:position,source}});
  } else {
   changes.push({table:'barcode_mappings',id:randomUUID(),before:null,after:{gtin,position_id:position,source,status:'verified'}});
  }
  return changes;
 }
 const table=selection.table!, id=selection.id!, before=selection.value as Values;
 let after:Values;
 switch(field) {
  case 'brewery':after={brewery_id:await reference(db,'breweries',proposed)};break;
  case 'style':after={style_id:await reference(db,'styles',proposed)};break;
  case 'duplicate':{
   if(!uuid.test(proposed)) throw invalid('Укажите UUID возможного дубликата');
   const duplicate=await reference(db,table as 'beer_positions'|'breweries'|'venues',proposed);
   if(duplicate===id) throw invalid('Нужно указать другую запись');
   after={duplicate_of:duplicate};break;
  }
  case 'abv':case 'volume':{
   const number=Number(proposed.replace(',','.'));
   if(!proposed||!Number.isFinite(number)|| (field==='abv'?(number<0||number>100):(number<=0||number>100_000||!Number.isInteger(number)))) {
    throw invalid('Укажите допустимое значение');
   }
   after=field==='abv'?{abv:number}:{volume_ml:number};break;
  }
  case 'ibu':{
   const number=Number(proposed.replace(',','.'));
   if(!proposed||!Number.isFinite(number)||number<0||number>1000) throw invalid('Укажите горечь от 0 до 1000 IBU');
   after={ibu:number};break;
  }
  case 'description':after={description:plain(proposed,1000)};break;
  case 'location':{
   const parts=proposed.split(',').map(v=>v.trim());
   const [latitude,longitude]=parts.map(Number);
   if(parts.length!==2||parts.some(v=>!v)||!Number.isFinite(latitude)||!Number.isFinite(longitude)||
      Math.abs(latitude!)>90||Math.abs(longitude!)>180) throw invalid('Укажите широту и долготу через запятую');
   after={latitude:latitude!,longitude:longitude!,coordinates_verified_at:new Date().toISOString(),coordinates_source:evidence.source??"KraPiva · проверено модератором"};break;
  }
  case 'image':case 'logo':{
   if(!evidence.id||!evidence.source||!evidence.rights) throw invalid('Для изображения нужны фото, источник и подтверждение прав');
   if(!(await db.query("UPDATE media_assets SET moderation_status='approved' WHERE id=$1 AND deleted_at IS NULL AND moderation_status<>'hidden' RETURNING id",[evidence.id])).rowCount) throw notFound();
   after={image_asset_id:evidence.id,image_source:evidence.source};break;
  }
  case 'closed':after={status:'hidden'};break;
  case 'website':after={website:evidenceLink(proposed)};break;
  default:after={[columns[field as keyof typeof columns][0]]:plain(proposed,field==='name'?200:field==='packaging'?80:field==='country'?100:field==='city'?120:500)};
 }
 return [{table,id,before,after}];
}

export async function applyChanges(db:pg.PoolClient,changes:Change[],restore=false) {
 for(const change of restore?[...changes].reverse():changes) {
  const old=restore?change.after:change.before;
  const value=restore?change.before:change.after;
  if(old) {
   const current=await record(db,change.table,change.id,true);
   if(Object.entries(old).some(([key,expected])=>String(current[key]??null)!==String(expected))) {
    throw new ApiError(409,'CATALOG_CHANGED','Значение уже изменилось. Проверьте актуальную запись.');
   }
  }
  if(!value) {
   await db.query(`DELETE FROM ${change.table} WHERE id=$1`,[change.id]);
  } else if(!old) {
   const keys=Object.keys(value),args=Object.values(value);
   await db.query(`INSERT INTO ${change.table}(id,${keys.join(',')}) VALUES($1,${args.map((_,i)=>'$'+(i+2)).join(',')})`,[change.id,...args]);
  } else {
   const assignments=Object.keys(value).map((key,i)=>`${key}=$${i+2}`);
   if(change.table!=='barcode_mappings') assignments.push('updated_at=now()');
   if(change.table==='venues') assignments.push('version=version+1');
   await db.query(`UPDATE ${change.table} SET ${assignments.join(',')} WHERE id=$1`,[change.id,...Object.values(value)]);
  }
  if(!restore&&change.after) change.after=pick(await record(db,change.table,change.id,false),Object.keys(change.after));
 }
}
