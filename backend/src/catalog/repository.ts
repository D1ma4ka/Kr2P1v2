import {styleFamily} from './families.js';
import {createHash} from 'node:crypto';
import type pg from 'pg';
import {ApiError,notFound} from '../http/errors.js';
import {validCursorTimestamp} from '../http/pagination.js';
import {normalizeGtin} from './gtin.js';
export type Db=pg.Pool|pg.PoolClient;
export interface CatalogQuery {
 limit?:string;cursor?:string;q?:string;breweryId?:string;breweryIds?:string;styleId?:string;styleIds?:string;styleFamilies?:string;
 emptyGroups?:string;countries?:string;ibuMin?:string;ibuMax?:string;volumeMin?:string;volumeMax?:string;
 packaging?:string;country?:string;abvMin?:string;abvMax?:string;ratingMin?:string;personalRatingMin?:string;
 tried?:'yes'|'no';wishlist?:'yes'|'no';sort?:'newest'|'name'|'abv'|'rating'|'popular'|'relevance'|'oldest'|'name_desc'|'abv_desc'|'ibu'|'ibu_desc'|'rating_asc'|'popular_asc';
}
export const normalize=(s:string)=>s.normalize('NFKC').toLocaleLowerCase('ru').replaceAll('ё','е').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const latinKeys = "`qwertyuiop[]asdfghjkl;'zxcvbnm,.";
const cyrillicKeys = "ёйцукенгшщзхъфывапролджэячсмитьбю";
const keywordLayout = new Map<string, string>();
for (let index = 0; index < latinKeys.length; index++) {
 const latin = latinKeys[index]!, cyrillic = cyrillicKeys[index]!;
 keywordLayout.set(latin, cyrillic);
 keywordLayout.set(cyrillic, latin);
}
const words = (value: string) => [...new Set(normalize(value).split(' ').filter(Boolean))];
function signature(query:CatalogQuery,scope:string) {
 const {cursor:_cursor,limit:_limit,...filters}=query;
 return createHash('sha256').update(JSON.stringify([scope,Object.entries(filters).sort()])).digest('hex').slice(0,24);
}
function cursorFor(query:CatalogQuery,scope:string):[string,string]|null {
 if(!query.cursor) return null;
 try {
  const [sig,key,id]=JSON.parse(Buffer.from(query.cursor,'base64url').toString('utf8')) as unknown[];
  if(sig!==signature(query,scope)||typeof key!=='string'||key.length>600||typeof id!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) throw Error();
  if(['newest','oldest'].includes(query.sort??'newest') && !validCursorTimestamp(key)) throw Error();
  if(['abv','abv_desc','ibu','ibu_desc','rating','rating_asc','popular','popular_asc','relevance'].includes(query.sort??'') && (!/^-?\d+(?:\.\d+)?$/.test(key)||Number(key)<-1||!Number.isFinite(Number(key)))) throw Error();
  return [key,id];
 } catch {throw new ApiError(400,'INVALID_CURSOR','Курсор не соответствует запросу. Обновите список.');}
}
export function catalogPage(rows:Record<string,unknown>[],query:CatalogQuery,scope:string) {
 const limit=Number(query.limit??20),items=rows.slice(0,limit),last=items.at(-1);
 const nextCursor=rows.length>limit&&last?Buffer.from(JSON.stringify([signature(query,scope),String(last._key),last.id])).toString('base64url'):null;
 return {items:items.map(({_key,...item})=>item),nextCursor};
}
export const positionColumns=`p.id,p.id AS "requestedId",p.id AS "canonicalId",p.release_id AS "releaseId",r.name,
 r.brewery_id AS "breweryId",b.name AS "breweryName",r.style_id AS "styleId",s.name AS "styleName",r.brand,
 r.abv::float8,r.ibu::float8,r.description,p.packaging,p.volume_ml AS "volumeMl",p.edition,p.variant,p.source,p.status,p.duplicate_of AS "duplicateOf",p.community_note AS "communityNote",
 p.verified_at AS "verifiedAt",to_char(p.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt",
 CASE WHEN a.moderation_status='approved' AND a.deleted_at IS NULL THEN a.id ELSE NULL END AS "imageAssetId",
 CASE WHEN a.moderation_status='approved' AND a.deleted_at IS NULL THEN p.image_source ELSE NULL END AS "imageSource"`;
const joins=`JOIN beer_releases r ON r.id=p.release_id JOIN breweries b ON b.id=r.brewery_id LEFT JOIN styles s ON s.id=r.style_id LEFT JOIN media_assets a ON a.id=p.image_asset_id`;
export interface Facet {group:'styles'|'breweries';ids:string[]}
export async function positions(db:Db,query:CatalogQuery,user?:string,facet?:Facet|{group:'countries'}) {
 if(facet) {
  query={...query,sort:'newest'};
  if(facet.group==='styles') {delete query.styleId;delete query.styleIds;delete query.styleFamilies;}
  else if(facet.group==='countries') {delete query.country;delete query.countries;}
  else {delete query.breweryId;delete query.breweryIds;}
 }

 if(Number(query.abvMin??0)>Number(query.abvMax??100)||Number(query.abvMax??100)>100) throw new ApiError(422,'INVALID_RANGE','Некорректный диапазон ABV');
 const values:unknown[]=[],where:string[]=[];
 const bind=(value:unknown)=>{values.push(value);return `$${values.length}`;};
 const input = query.q ?? '';
 const terms = words(input);
 const alternate = words(Array.from(input.toLocaleLowerCase('ru'), character => keywordLayout.get(character) ?? character).join(''));
 const sort=query.sort??'newest';
 const personal=Boolean(query.personalRatingMin||query.tried||query.wishlist);
 const publicStats=Boolean(query.ratingMin||sort.startsWith('rating')||sort.startsWith('popular'));
 const viewer=personal||publicStats?bind(user??null):null;
 if(terms.length>8) throw new ApiError(422,'QUERY_TOO_LONG','Введите не более восьми слов');
 const exactTerms = terms.map(term => `c.search_text LIKE ${bind('%'+term+'%')}`);
 const layoutMatch = terms.length > 0 && alternate.length > 0 && alternate.length <= 8 && alternate.join(' ') !== terms.join(' ')
  ? `(${alternate.map(term => `c.search_text LIKE ${bind('%'+term+'%')}`).join(' AND ')})` : null;
 const typedMatch = terms.length ? `(${terms.map((term, index) => {
  const exact = exactTerms[index];
  // Use the trigram index for longer words. Short fragments and numbers use literal matching.
  return /^\p{L}{5,}$/u.test(term) ? `(${exact} OR ${bind(term)} <% c.search_text)` : exact;
 }).join(' AND ')})` : null;
 const searchMatches = [typedMatch, layoutMatch].filter(Boolean);
 if (searchMatches.length) where.push(`(${searchMatches.join(' OR ')})`);
 for(const [key,column] of [['breweryId','brewery_id'],['styleId','style_id']] as const)
  if(query[key]) where.push(`c.${column}=${bind(query[key])}`);
 for(const [key,column] of [['breweryIds','brewery_id'],['styleIds','style_id']] as const) {
  const ids=query[key]?.split(',')??[];
  if(key==='styleIds' && query.styleFamilies) {
   const selected=new Set(query.styleFamilies.split(','));
   // Expand only on the server, independently of the visible page and its search string.
   const directory=await db.query<{id:string;name:string}>('SELECT id,name FROM styles');
   for(const style of directory.rows) {
    if(selected.has(styleFamily(style.name).familyKey)) ids.push(style.id);
   }
   if(!ids.length) where.push('false');
  }
  if(ids.length) {
   if(ids.some(id=>!(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)))) throw new ApiError(400,'INVALID_FILTER','Проверьте выбранные пивоварни и стили');
   where.push(`c.${column}=ANY(${bind(ids)}::uuid[])`);
  }
 }
 if(query.packaging) where.push(`(CASE catalog_normalize(c.packaging) WHEN 'банка' THEN 'can' WHEN 'бутылка' THEN 'bottle'
  WHEN 'разливное' THEN 'draft' ELSE catalog_normalize(c.packaging) END)=catalog_normalize(${bind(query.packaging)})`);
 if(query.emptyGroups?.split(',').some(group=>group!==facet?.group)) where.push('false');
 if(query.countries) where.push(`catalog_normalize(b.country) IN (SELECT catalog_normalize(x) FROM unnest(${bind(query.countries.split('|'))}::text[]) x)`);
 for(const [low,high,column] of [[query.ibuMin,query.ibuMax,'r.ibu'],[query.volumeMin,query.volumeMax,'p.volume_ml']] as const) {
  if(low && high && Number(low)>Number(high)) throw new ApiError(422,'INVALID_RANGE','Проверьте границы диапазона');
  if(low) where.push(`${column}>=${bind(Number(low))}`);
  if(high) where.push(`${column}<=${bind(Number(high))}`);
 }
 if(query.country) where.push(`catalog_normalize(b.country)=catalog_normalize(${bind(query.country)})`);
 if(query.abvMin!==undefined) where.push(`c.abv>=${bind(Number(query.abvMin))}`);
 if(query.abvMax!==undefined) where.push(`c.abv>=0 AND c.abv<=${bind(Number(query.abvMax))}`);
 if(query.tried) where.push(`${query.tried==='no'?'NOT ':''}EXISTS(SELECT 1 FROM checkins x WHERE x.user_id=${viewer} AND x.position_id=p.id AND x.deleted_at IS NULL AND x.hidden_at IS NULL)`);
 if(query.wishlist) where.push(`${query.wishlist==='no'?'NOT ':''}EXISTS(SELECT 1 FROM wishlist_items w WHERE w.user_id=${viewer} AND w.position_id=p.id)`);
 if(query.personalRatingMin) where.push(`(SELECT avg(x.rating_quarters)/4 FROM checkins x WHERE x.user_id=${viewer}
  AND x.position_id=p.id AND x.deleted_at IS NULL AND x.hidden_at IS NULL)>=${bind(Number(query.personalRatingMin))}`);
 if(query.ratingMin) where.push(`public_stats.rating>=${bind(Number(query.ratingMin))}`);
 const rank = sort === 'relevance'
  ? `(CASE WHEN ${exactTerms.join(' AND ') || 'true'} THEN 2 WHEN ${layoutMatch ?? 'false'} THEN 1 ELSE 0 END
      + similarity(c.name_key,${bind(terms.join(' '))}) / 2)::real`
  : null;
 const dateSort=sort==='newest'||sort==='oldest';
 const desc=!['oldest','name','abv','ibu','rating_asc','popular_asc'].includes(sort);
 // Sentinel values are outside the permitted domain and sort unknowns last in both directions.
 const numeric=(column:string)=>`coalesce(${column},${desc?-1:1000000})`;
 const col=sort.startsWith('name')?'c.name_key COLLATE "C"':sort.startsWith('abv')?numeric('nullif(c.abv,-1)'):
  sort.startsWith('ibu')?numeric('r.ibu'):sort.startsWith('rating')?numeric('public_stats.rating'):
  sort.startsWith('popular')?'public_stats.popularity':sort==='relevance'?rank!:'c.created_at';
 const after=cursorFor(query,personal||publicStats?`positions:${user??'none'}`:'positions');
 const cast=sort.startsWith('name')?'::text COLLATE "C"':dateSort?'::timestamptz':sort==='relevance'?'::real':'::numeric';
 if(after) where.push(`(${col},c.position_id)${desc?'<':'>'}(${bind(after[0])}${cast},${bind(after[1])}::uuid)`);
 const key=dateSort?`to_char(c.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`:`(${col})::text`;
 const publicJoin=publicStats?`CROSS JOIN LATERAL (SELECT avg(x.rating_quarters)/4 AS rating,count(*) AS popularity
  FROM checkins x JOIN users u ON u.id=x.user_id JOIN user_profiles profile ON profile.user_id=u.id
  WHERE x.position_id=p.id AND x.deleted_at IS NULL AND x.hidden_at IS NULL AND x.visibility='public' AND profile.profile_visibility='public'
   AND u.status='active' AND (${viewer}::uuid IS NULL OR NOT users_blocked(u.id,${viewer}))) public_stats`:'';
 if(facet?.group==='countries') {
  where.push("length(trim(b.country))>0 AND position('|' in b.country)=0");
  const result=await db.query(`SELECT min(trim(b.country)) AS id,count(DISTINCT p.id)::int AS count
    FROM catalog_search c JOIN beer_positions p ON p.id=c.position_id ${joins} ${publicJoin}
    WHERE ${where.join(' AND ')} GROUP BY catalog_normalize(b.country) ORDER BY id`,values);
  return {items:result.rows,nextCursor:null};
 }
 if(facet) {
  const field=facet.group==='styles'?'c.style_id':'c.brewery_id';
  where.push(`${field}=ANY(${bind(facet.ids)}::uuid[])`);
  const result=await db.query(`SELECT ${field} AS id,count(DISTINCT p.id)::int AS count
    FROM catalog_search c JOIN beer_positions p ON p.id=c.position_id ${joins} ${publicJoin}
    WHERE ${where.join(' AND ')} GROUP BY ${field}`,values);
  return catalogPage(result.rows,{limit:'50'},'facet');
 }
 const direction=desc?'DESC':'ASC';
 const order=`ORDER BY ${col} ${direction},c.position_id ${direction}`;
 const criteria=where.length?'WHERE '+where.join(' AND '):'';
 const limit=bind(Number(query.limit??20)+1);
 // Joined filters and viewer statistics have to run before the limit. Other
 // searches can page the indexed projection before fetching their card fields.
 const projectedPage=searchMatches.length>0&&!query.country&&!query.countries&&!personal&&!publicStats&&
  !sort.startsWith('ibu')&&!query.ibuMin&&!query.ibuMax&&!query.volumeMin&&!query.volumeMax;
 const source=projectedPage?`(SELECT c.* FROM catalog_search c ${criteria} ${order} LIMIT ${limit}) c`:'catalog_search c';
 const tail=projectedPage?order:`${criteria} ${order} LIMIT ${limit}`;
 const result=await db.query(`SELECT ${positionColumns},${key} AS _key FROM ${source}
 JOIN beer_positions p ON p.id=c.position_id ${joins} ${publicJoin} ${tail}`,values);
 return catalogPage(result.rows,query,personal||publicStats?`positions:${user??'none'}`:'positions');
}
export async function position(db:Db,id:string) {
 const resolved=await db.query(`WITH RECURSIVE path AS (
 SELECT id,status,merged_into_id,ARRAY[id] AS visited FROM beer_positions WHERE id=$1
 UNION ALL SELECT p.id,p.status,p.merged_into_id,path.visited||p.id FROM beer_positions p JOIN path ON p.id=path.merged_into_id
 WHERE NOT p.id=ANY(path.visited) AND cardinality(path.visited)<32)
 SELECT id FROM path WHERE status='verified'`,[id]);
 const canonical=resolved.rows[0]?.id;
 if(!canonical) throw notFound();
 const result=await db.query(`SELECT ${positionColumns} FROM beer_positions p ${joins} WHERE p.id=$1 AND b.verification_status='verified'`,[canonical]);
 if(!result.rows[0]) throw notFound();
 return {...result.rows[0],requestedId:id};
}
const breweryColumns=`b.id,b.name,b.country,b.city,b.description,b.source,b.verification_status AS status,b.address,b.website,b.duplicate_of AS "duplicateOf",
 b.social_links AS "socialLinks",
 CASE WHEN a.moderation_status='approved' AND a.deleted_at IS NULL THEN a.id ELSE NULL END AS "imageAssetId",
 CASE WHEN a.moderation_status='approved' AND a.deleted_at IS NULL THEN b.image_source ELSE NULL END AS "imageSource",
 to_char(b.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt"`;
export async function brewery(db:Db,id:string) {
 const result=await db.query(`SELECT ${breweryColumns} FROM breweries b LEFT JOIN media_assets a ON a.id=b.image_asset_id WHERE b.id=$1 AND b.verification_status='verified'`,[id]);
 if(!result.rows[0]) throw notFound(); return result.rows[0];
}
export async function breweries(db:Db,query:CatalogQuery) {
 const after=cursorFor(query,'breweries');
 const result=await db.query(`SELECT ${breweryColumns},to_char(b.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS _key
 FROM breweries b LEFT JOIN media_assets a ON a.id=b.image_asset_id WHERE b.verification_status='verified'
 AND catalog_normalize(b.name) LIKE $1 AND ($2::timestamptz IS NULL OR (b.created_at,b.id)<($2::timestamptz,$3::uuid))
 ORDER BY b.created_at DESC,b.id DESC LIMIT $4`,['%'+normalize(query.q??'')+'%',after?.[0]??null,after?.[1]??null,Number(query.limit??20)+1]);
 return catalogPage(result.rows,query,'breweries');
}
export async function lookup(db:Db,code:string,kind:string) {
 if(kind==='qr') return {state:'unsupported_qr',gtin:null,position:null,source:null};
 const gtin=normalizeGtin(code);
 const mapping=await db.query(`SELECT m.position_id FROM barcode_mappings m JOIN catalog_search c ON c.position_id=m.position_id WHERE m.gtin=$1 AND m.status='verified'`,[gtin]);
 if(mapping.rows[0]) return {state:'found',gtin,position:await position(db,mapping.rows[0].position_id),source:null};
 const exclusion=await db.query('SELECT source FROM barcode_exclusions WHERE gtin=$1',[gtin]);
 return {state:exclusion.rowCount?'non_beer':'not_found',gtin,position:null,source:exclusion.rows[0]?.source??null};
}
