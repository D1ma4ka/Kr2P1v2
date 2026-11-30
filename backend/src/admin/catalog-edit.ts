import type pg from 'pg';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import {normalizeGtin} from '../catalog/gtin.js';
import {evidenceLink} from '../catalog/correction-fields.js';
import {type AdminPrincipal} from './access.js';
import {authorizeOperator,auditOperator} from './operator.js';
import {directoryLinks,type DirectoryLinks} from '../organizations/directory-fields.js';

const catalogLock = (db:pg.PoolClient) => db.query('SELECT pg_advisory_xact_lock(220024)');
type Connection = pg.Pool|pg.PoolClient;

export type BreweryInput = {
 version:string; name:string; country:string|null; city:string|null; address:string|null;
 website:string|null; description:string|null; source:string; verified:boolean; socialLinks?:DirectoryLinks;
};

export type PositionInput = {
 version:string; name:string; breweryId:string; styleName:string|null; abv:number|null; ibu:number|null;
 description:string|null; packaging:string|null; volumeMl:number|null; edition:string|null; variant:string|null;
 source:string; barcodes:string[]; published:boolean; newVariantOf?:string;
};

const cleaned = (value:string|null) => value?.trim() || null;

export async function breweryEditor(db:Connection,id:string,lock=false) {
 const {rows} = await db.query(`SELECT id,xmin::text AS version,name,country,city,address,website,description,source,
   social_links AS "socialLinks",image_asset_id AS "imageAssetId",image_source AS "imageSource",
   verification_status='verified' AS verified FROM breweries WHERE id=$1${lock?' FOR UPDATE':''}`,[id]);
 if (!rows[0]) throw notFound();
 return rows[0];
}

export async function saveBrewery(pool:pg.Pool,actor:AdminPrincipal,id:string,input:BreweryInput) {
 return transaction(pool,async db=>{
  await authorizeOperator(db,actor,'breweries');
  await catalogLock(db);
  const before = input.version ? await breweryEditor(db,id,true) : null;
  if (before && before.version!==input.version) throw conflict();
  const name=input.name.trim(), country=cleaned(input.country), city=cleaned(input.city);
  if (!name||!input.source.trim()) throw new ApiError(422,'SOURCE_REQUIRED','Укажите название и источник');
  const duplicate = await db.query(`SELECT id FROM breweries WHERE id<>$1 AND catalog_normalize(name)=catalog_normalize($2)
    AND lower(coalesce(country,''))=lower(coalesce($3,'')) AND lower(coalesce(city,''))=lower(coalesce($4,''))
    AND duplicate_of IS NULL LIMIT 1`,[id,name,country,city]);
  if (duplicate.rowCount) throw new ApiError(409,'BREWERY_EXISTS','Пивоварня с таким названием и городом уже есть');
  const values = [id,name,country,city,cleaned(input.address),input.website?evidenceLink(input.website):null,
   cleaned(input.description),input.source.trim(),input.verified,input.socialLinks===undefined?null:directoryLinks(input.socialLinks)];
  const changed = before
    ? await db.query(`UPDATE breweries SET name=$2,country=$3,city=$4,address=$5,website=$6,description=$7,source=$8,
       verification_status=CASE WHEN $9 THEN 'verified' ELSE 'pending' END,social_links=coalesce($10::jsonb,social_links),
       updated_at=now() WHERE id=$1`,values)
    : await db.query(`INSERT INTO breweries(id,name,country,city,address,website,description,source,verification_status,social_links)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,CASE WHEN $9 THEN 'verified' ELSE 'pending' END,coalesce($10::jsonb,'{}'))
       ON CONFLICT(id) DO NOTHING`,values);
  if (!changed.rowCount) throw conflict();
  const after = await breweryEditor(db,id);
  await auditOperator(db,actor,{action:'brewery.save',type:'brewery',id,
   ...(before?{before}:{}),after,reason:input.source.trim()});
  return after;
 });
}

export async function positionEditor(db:Connection,id:string,lock=false) {
 const {rows} = await db.query(`SELECT p.id,p.xmin::text||':'||r.xmin::text AS version,r.id AS "releaseId",r.name,
    r.brewery_id AS "breweryId", b.name AS "breweryName", st.name AS "styleName",r.abv::float8,r.ibu::float8,r.description,
    p.packaging,p.volume_ml AS "volumeMl",p.edition,p.variant,p.source,p.status,p.image_asset_id AS "imageAssetId",
    p.image_source AS "imageSource",p.duplicate_of AS "duplicateOf",
    p.status='verified' AS published,
    (SELECT count(*)::int FROM beer_positions v WHERE v.release_id=r.id AND v.status<>'merged') AS variants,
    ARRAY(SELECT gtin FROM barcode_mappings WHERE position_id=p.id AND status='verified' ORDER BY gtin) AS barcodes
   FROM beer_positions p JOIN beer_releases r ON r.id=p.release_id JOIN breweries b ON b.id=r.brewery_id
   LEFT JOIN styles st ON st.id=r.style_id WHERE p.id=$1${lock?' FOR UPDATE OF p,r':''}`,[id]);
 if (!rows[0]) throw notFound();
 return rows[0];
}

async function setBarcodes(db:pg.PoolClient,id:string,supplied:string[],source:string) {
 const codes = [...new Set(supplied.map(normalizeGtin))];
 const conflictRow = await db.query(`SELECT gm.gtin FROM barcode_mappings gm
   WHERE gm.gtin=ANY($1::text[]) AND gm.position_id<>$2 AND gm.status='verified'
   UNION ALL SELECT gtin FROM barcode_exclusions WHERE gtin=ANY($1::text[]) LIMIT 1`,[codes,id]);
 if (conflictRow.rows[0]) throw new ApiError(409,'BARCODE_CONFLICT','Штрихкод '+conflictRow.rows[0].gtin+' уже занят или исключён');
 await db.query("UPDATE barcode_mappings SET status='rejected' WHERE position_id=$1 AND status='verified' AND NOT (gtin=ANY($2::text[]))",[id,codes]);
 await db.query(`INSERT INTO barcode_mappings(position_id,gtin,source,status)
   SELECT $1,code,$3,'verified' FROM unnest($2::text[]) code
   WHERE NOT EXISTS(SELECT 1 FROM barcode_mappings WHERE gtin=code AND status='verified')`,[id,codes,source]);
}

export async function savePosition(pool:pg.Pool,actor:AdminPrincipal,id:string,input:PositionInput) {
 return transaction(pool,async db=>{
  await authorizeOperator(db,actor,'catalog');
  await catalogLock(db);
  const before = input.version ? await positionEditor(db,id,true) : null;
  if (before && (before.version!==input.version || before.status==='merged') || before && input.newVariantOf) throw conflict();
  const origin = input.newVariantOf ? await positionEditor(db,input.newVariantOf,true) : null;
  const name = input.name.trim(), source = input.source.trim();
  if (!name||!source) throw new ApiError(422,'SOURCE_REQUIRED','Укажите название и источник');
  if (!(await db.query("SELECT 1 FROM breweries WHERE id=$1 AND verification_status='verified' AND duplicate_of IS NULL",[input.breweryId])).rowCount)
   throw new ApiError(422,'BREWERY_REQUIRED','Выберите подтверждённую пивоварню');
  if (origin && (origin.status!=='verified'||origin.breweryId!==input.breweryId||origin.name!==name))
   throw new ApiError(422,'RELEASE_MISMATCH','Для упаковки выберите исходный выпуск и его пивоварню');
  const variant = [cleaned(input.packaging),input.volumeMl,cleaned(input.edition),cleaned(input.variant)];
  const duplicates = await db.query(`SELECT p.id FROM beer_positions p JOIN beer_releases r ON r.id=p.release_id
   WHERE p.id<>$1 AND r.brewery_id=$2 AND catalog_normalize(r.name)=catalog_normalize($3) AND p.status='verified'
    AND lower(p.packaging) IS NOT DISTINCT FROM lower($4) AND p.volume_ml IS NOT DISTINCT FROM $5
    AND lower(p.edition) IS NOT DISTINCT FROM lower($6) AND lower(p.variant) IS NOT DISTINCT FROM lower($7)
   LIMIT 1`,[id,input.breweryId,name,...variant]);
  if (input.published && duplicates.rowCount)
   throw new ApiError(409,'POTENTIAL_DUPLICATE','Уже есть позиция с такими же выпуском и упаковкой. Проверьте дубликаты.');
  const style = cleaned(input.styleName);
  const styleId = style && !origin ? (await db.query('INSERT INTO styles(name) VALUES($1) ON CONFLICT(name) DO UPDATE SET name=EXCLUDED.name RETURNING id',[style])).rows[0].id : null;
  const release = [input.breweryId,name,styleId,input.abv,input.ibu,cleaned(input.description)];
  let releaseId = origin?.releaseId ?? before?.releaseId;
  if (before) await db.query(`UPDATE beer_releases SET brewery_id=$1,name=$2,style_id=$3,abv=$4,ibu=$5,description=$6,
   updated_at=now() WHERE id=$7`,[...release,releaseId]);
  if (!releaseId) releaseId = (await db.query(`INSERT INTO beer_releases(brewery_id,name,style_id,abv,ibu,description)
   VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,release)).rows[0].id;
  const values = [id,releaseId,...variant,source,input.published?'verified':'rejected'];
  const changed = before
   ? await db.query(`UPDATE beer_positions SET release_id=$2,packaging=$3,volume_ml=$4,edition=$5,variant=$6,source=$7,status=$8,
      verified_at=CASE WHEN $8='verified' THEN coalesce(verified_at,now()) ELSE verified_at END,updated_at=now() WHERE id=$1`,values)
   : await db.query(`INSERT INTO beer_positions(id,release_id,packaging,volume_ml,edition,variant,source,status,verified_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,CASE WHEN $8='verified' THEN now() END) ON CONFLICT(id) DO NOTHING`,values);
  if (!changed.rowCount) throw conflict();
  await setBarcodes(db,id,input.barcodes,source);
  const after = await positionEditor(db,id);
  await auditOperator(db,actor,{action:'position.save',type:'position',id,reason:source,...(before?{before}:{}),after});
  return after;
 });
}
