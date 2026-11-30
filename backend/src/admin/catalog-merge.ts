import type pg from 'pg';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import {mergeCatalogRows} from '../catalog/proposals.js';
import {normalize} from '../catalog/repository.js';
import {tokenHash} from '../identity/sessions.js';
import type {AdminPrincipal} from './access.js';
import {authorizeOperator,auditOperator} from './operator.js';
import {positionEditor} from './catalog-edit.js';

const countKeys=['checkins','wishlist','barcodes','proposals','aliases','menus'] as const;
type Counts=Record<typeof countKeys[number],number>;
type Snapshot={
 checkins:{id:string;version:number}[];
 wishlist:{user_id:string;created_at:string;target_created_at:string|null}[];
 barcodes:{id:string;gtin:string;status:string;source:string}[];
 proposals:{id:string;version:number}[];
 aliases:{id:string}[];
};
type Db=pg.Pool|pg.PoolClient;
const invalid=(message:string)=>new ApiError(422,'MERGE_INCOMPATIBLE',message);

export async function mergePreview(db:Db,from:string,to:string) {
 if(from===to) throw invalid('Выберите другую позицию');
 const source=await positionEditor(db,from);
 const target=await positionEditor(db,to);
 if(source.status!=='verified'||target.status!=='verified') throw conflict();
 const samePackaging=['packaging','edition','variant'].every(field=>normalize(source[field]??'')===normalize(target[field]??''));
 if(source.breweryId!==target.breweryId||normalize(source.name)!==normalize(target.name)||!samePackaging||source.volumeMl!==target.volumeMl
    ||source.abv!==target.abv||normalize(source.styleName??'')!==normalize(target.styleName??''))
  throw invalid('Пивоварня, выпуск и вариант упаковки должны быть совместимы. Разные упаковки сохраняются отдельно.');
 const {rows}=await db.query<Counts>(`SELECT
   (SELECT count(*)::int FROM checkins WHERE position_id=$1) AS checkins,
   (SELECT count(*)::int FROM wishlist_items WHERE position_id=$1) AS wishlist,
   (SELECT count(*)::int FROM barcode_mappings WHERE position_id=$1) AS barcodes,
   (SELECT count(*)::int FROM position_proposals WHERE position_id=$1) AS proposals,
   (SELECT count(*)::int FROM beer_positions WHERE merged_into_id=$1) AS aliases,
   (SELECT count(*)::int FROM venue_menu_items WHERE position_id=$1) AS menus`,[from]);
 const counts=rows[0]!;
 if(counts.menus) throw invalid('Позиция есть в меню. Сначала обновите эти меню.');
 if(Object.values(counts).some(count=>count>5000)) throw invalid('Связанных записей слишком много для безопасной операции из панели');
 const review=tokenHash(JSON.stringify([from,to,source.version,target.version,...countKeys.map(key=>counts[key])]));
 return {counts,review,source:{id:from,name:source.name,packaging:source.packaging},target:{id:to,name:target.name,packaging:target.packaging}};
}

async function snapshot(db:pg.PoolClient,from:string,to:string) {
 await db.query(`SELECT t.user_id FROM wishlist_items t JOIN wishlist_items w ON w.user_id=t.user_id
  WHERE t.position_id=$2 AND w.position_id=$1 ORDER BY t.user_id FOR UPDATE OF t`,[from,to]);
 const queries={
  checkins:'SELECT id,version FROM checkins WHERE position_id=$1 ORDER BY id FOR UPDATE',
  wishlist:`SELECT w.user_id,w.created_at::text,t.created_at::text AS target_created_at FROM wishlist_items w
   LEFT JOIN wishlist_items t ON t.user_id=w.user_id AND t.position_id=$2 WHERE w.position_id=$1 ORDER BY w.user_id FOR UPDATE OF w`,
  barcodes:'SELECT id,gtin,status,source FROM barcode_mappings WHERE position_id=$1 ORDER BY id FOR UPDATE',
  proposals:'SELECT id,version FROM position_proposals WHERE position_id=$1 ORDER BY id FOR UPDATE',
  aliases:'SELECT id FROM beer_positions WHERE merged_into_id=$1 ORDER BY id FOR UPDATE',
 };
 const data:Record<string,unknown>={};
 for(const [key,sql] of Object.entries(queries)) data[key]=(await db.query(sql,key==='wishlist'?[from,to]:[from])).rows;
 return data as Snapshot;
}

export function mergeWithHistory(pool:pg.Pool,actor:AdminPrincipal,from:string,to:string,review:string,reason:string) {
 return transaction(pool,async db=>{
  await authorizeOperator(db,actor,'catalog');
  await db.query('SELECT pg_advisory_xact_lock(220024)');
  const locked=await db.query('SELECT id FROM beer_positions WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',[[from,to]]);
  if(locked.rowCount!==2) throw notFound();
  const before=await snapshot(db,from,to);
  const preview=await mergePreview(db,from,to);
  if(preview.review!==review) throw conflict();
  const result=await mergeCatalogRows(db,actor,from,to,reason);
  await db.query('INSERT INTO admin_catalog_merges(source_id,target_id,snapshot) VALUES($1,$2,$3)',[from,to,before]);
  return result;
 });
}

const unrestorable=()=>new ApiError(409,'MERGE_CHANGED','Связанные данные изменились. Откат отменён, чтобы сохранить изменения пользователей.');

export function restoreMerge(pool:pg.Pool,actor:AdminPrincipal,from:string,reason:string) {
 return transaction(pool,async db=>{
  await authorizeOperator(db,actor,'catalog');
  await db.query('SELECT pg_advisory_xact_lock(220024)');
  const merge=(await db.query<{id:string;target_id:string;snapshot:Snapshot}>(`SELECT id,target_id,snapshot FROM admin_catalog_merges
    WHERE source_id=$1 AND restored_at IS NULL FOR UPDATE`,[from])).rows[0];
  if(!merge) throw notFound();
  const to=merge.target_id,{checkins,wishlist,barcodes,proposals,aliases}=merge.snapshot;
  const states=(await db.query("SELECT id,status,merged_into_id FROM beer_positions WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE",[[from,to]])).rows;
  if(!states.some(row=>row.id===from&&row.status==='merged'&&row.merged_into_id===to)
     ||!states.some(row=>row.id===to&&row.status==='verified')) throw unrestorable();
  const updated=await db.query(`UPDATE checkins c SET position_id=$1,version=c.version+1,updated_at=now()
   FROM jsonb_to_recordset($3::jsonb) AS b(id uuid,version int)
   WHERE c.id=b.id AND c.position_id=$2 AND c.version=b.version+1`,[from,to,JSON.stringify(checkins)]);
  if(updated.rowCount!==checkins.length) throw unrestorable();
  const bar=await db.query(`UPDATE barcode_mappings m SET position_id=$1 FROM
   jsonb_to_recordset($3::jsonb) AS b(id uuid,gtin text,status text,source text)
   WHERE m.id=b.id AND m.position_id=$2 AND m.gtin=b.gtin AND m.status=b.status AND m.source=b.source`,[from,to,JSON.stringify(barcodes)]);
  if(bar.rowCount!==barcodes.length) throw unrestorable();
  const pr=await db.query(`UPDATE position_proposals p SET position_id=$1
   FROM jsonb_to_recordset($3::jsonb) AS b(id uuid,version int) WHERE p.id=b.id AND p.position_id=$2 AND p.version=b.version`,
  [from,to,JSON.stringify(proposals)]);
  if(pr.rowCount!==proposals.length) throw unrestorable();
  const paths=await db.query(`UPDATE beer_positions p SET merged_into_id=$1,updated_at=now()
   FROM jsonb_to_recordset($3::jsonb) AS b(id uuid) WHERE p.id=b.id AND p.merged_into_id=$2 AND p.status='merged'`,
  [from,to,JSON.stringify(aliases)]);
  if(paths.rowCount!==aliases.length) throw unrestorable();
  const wanted='jsonb_to_recordset($3::jsonb) AS b(user_id uuid,created_at timestamptz,target_created_at timestamptz)';
  const records=JSON.stringify(wishlist);
  const checked=await db.query(`SELECT w.user_id FROM wishlist_items w JOIN ${wanted} ON w.user_id=b.user_id
   WHERE w.position_id=$2 AND w.created_at=coalesce(b.target_created_at,b.created_at)
     AND NOT EXISTS(SELECT 1 FROM wishlist_items src WHERE src.position_id=$1 AND src.user_id=w.user_id)
   ORDER BY w.user_id FOR UPDATE OF w`,[from,to,records]);
  if(checked.rowCount!==wishlist.length) throw unrestorable();
  await db.query(`DELETE FROM wishlist_items w USING ${wanted}
     WHERE w.position_id=$2 AND w.user_id=b.user_id AND b.target_created_at IS NULL AND $1::uuid IS NOT NULL`,[from,to,records]);
  await db.query(`INSERT INTO wishlist_items(position_id,user_id,created_at)
    SELECT $1,b.user_id,b.created_at FROM ${wanted} WHERE $2::uuid IS NOT NULL`,[from,to,records]);
  await db.query("UPDATE beer_positions SET status='verified',merged_into_id=NULL,updated_at=now() WHERE id=$1",[from]);
  await db.query('UPDATE admin_catalog_merges SET restored_at=now() WHERE id=$1',[merge.id]);
  await auditOperator(db,actor,{action:'catalog.merge_restore',type:'position',id:from,reason,before:{canonicalId:to},after:{canonicalId:from}});
  return positionEditor(db,from);
 });
}
