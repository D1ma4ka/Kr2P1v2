import {randomUUID} from 'node:crypto';
import type pg from 'pg';
import {parse} from 'csv-parse/sync';
import {readSheet} from 'read-excel-file/node';
import yauzl from 'yauzl';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import {normalizeGtin} from '../catalog/gtin.js';
import {tokenHash} from '../identity/sessions.js';
import type {AdminPrincipal} from './access.js';
import {authorizeOperator,auditOperator} from './operator.js';

const maxFile = 4*1024*1024;
const maxRows = 20_000;
const maxColumns = 80;
export type Upload = {format:'csv'|'xlsx';file:string};
export const importColumns = ['name','brewery','packaging','volume','abv','style','gtin','source','gtinSource','ibu','description','edition','variant','originalName','aliases','substyle'] as const;
type Column = typeof importColumns[number];
export type Mapping = Partial<Record<Column,number>>;
type Position = {
 line:number;name:string;brewery:string;packaging:string|null;volume:number|null;abv:number|null;
 style:string|null;gtin:string|null;source:string;gtinSource:string|null;ibu:number|null;
 description:string|null;edition:string|null;variant:string|null;originalName:string|null;aliases:string[];substyle:string|null;
};
type Checked = Position & {breweryId:string|null;error:string|null};
type Input = Upload & {mapping:Mapping};
type Issue = {line:number;message:string};
const badFile = (message:string) => new ApiError(422,'IMPORT_FILE',message);

function zipValidation(bytes:Buffer) {
 return new Promise<void>((resolve,reject)=>{
  yauzl.fromBuffer(bytes,{lazyEntries:true,validateEntrySizes:true},(error,zip)=>{
   if (error) {reject(error);return;}
   const fail = (error:unknown)=>{zip.close();reject(error);};
   let unpacked = 0;
   zip.on('error',fail);
   zip.on('end',resolve);
   zip.on('entry',(entry:yauzl.Entry)=>{
    unpacked += entry.uncompressedSize;
    if (zip.entryCount>160 || unpacked>36*1024*1024 || entry.isEncrypted()
     || /vbaProject|externalLinks|embeddings/i.test(entry.fileName)) {
     fail(badFile('Книга слишком большая или содержит внешние ссылки, макросы либо вложения'));
     return;
    }
    if (/\/$/.test(entry.fileName)) {zip.readEntry();return;}
    zip.openReadStream(entry,(error,stream)=>{
     if(error) {fail(error);return;}
     let size = 0;
     const parts:Buffer[] = [];
     const xml = /\.xml$|\.rels$/i.test(entry.fileName);
     stream.on('error',fail);
     stream.on('data',(chunk:Buffer)=>{
      size += chunk.length;
      if (size>entry.uncompressedSize) {stream.destroy();fail(badFile('Книга повреждена'));return;}
      if (xml) parts.push(chunk);
     });
     stream.on('end',()=>{
      if (xml) {
       const text=Buffer.concat(parts).toString('utf8');
       if (/<!DOCTYPE|<!ENTITY|<f(?:\s|>)/i.test(text)) {
        fail(badFile('Сохраните книгу без формул и внешних данных'));
        return;
       }
       if (/worksheets\/.+\.xml$/i.test(entry.fileName)) {
        for (const label of text.matchAll(/<c\b[^>]+\br="([A-Z]+)([0-9]+)"/ig)) {
         const column=[...label[1]!].reduce((index,char)=>index*26+char.toUpperCase().charCodeAt(0)-64,0);
         if (+label[2]!>maxRows+1 || column>maxColumns) {
          fail(badFile('Лист превышает 20 000 строк или 80 столбцов'));
          return;
         }
        }
       }
      }
      zip.readEntry();
     });
    });
   });
   zip.readEntry();
  });
 });
}

let importsReading = 0;
export async function readCatalogImportRows(upload:Upload):Promise<unknown[][]> {
 if (importsReading>=2) throw new ApiError(429,'IMPORT_BUSY','Дождитесь окончания предыдущей проверки файла');
 importsReading++;
 try {
  const bytes=Buffer.from(upload.file,'base64');
  if (!bytes.length || bytes.length>maxFile) throw badFile('Размер файла должен быть до 4 МБ');
  let data: unknown[][];
  if (upload.format==='xlsx') {
   await zipValidation(bytes);
   data=await readSheet(bytes);
  } else {
   const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
   const first=text.split(/\r?\n/,1)[0]??'';
   const delimiter=first.split(';').length>first.split(',').length?';':',';
   data=parse(text,{bom:true,delimiter,skip_empty_lines:true,relax_column_count:true,max_record_size:64*1024}) as string[][];
  }
  if (data.length<2 || data.length>maxRows+1 || data.some(row=>row.length>maxColumns))
   throw badFile('Нужна строка заголовков и до 20 000 позиций, максимум 80 столбцов');
  return data;
 } catch(error) {
  if (error instanceof ApiError) throw error;
  throw badFile('Проверьте формат и размер файла. Для CSV используйте UTF-8');
 } finally {importsReading--;}
}

async function parseFile(upload:Upload) {
 const rows=await readCatalogImportRows(upload);
 return rows.map(row=>row.map(value=>String(value??'').trim()));
}

export async function importHeaders(upload:Upload) {
 const data=await parseFile(upload);
 return {headers:data[0]!.map(value=>value.slice(0,120)),total:data.length-1};
}

function mappingFor(mapping:Mapping,width:number) {
 const numbers=Object.values(mapping);
 if (numbers.some(column=>!Number.isInteger(column)||column<0||column>=width)
  ||new Set(numbers).size!==numbers.length
  ||['name','brewery','source'].some(name=>mapping[name as Column]===undefined))
  throw badFile('Сопоставьте разные столбцы для названия, пивоварни и источника');
 return Object.fromEntries(importColumns.filter(name=>mapping[name]!==undefined).map(name=>[name,mapping[name]!])) as Mapping;
}

function rowFor(raw:string[],line:number,mapping:Mapping):Position {
 const cell=(column:Column)=>raw[mapping[column]??-1]??'';
 const name=cell('name'), brewery=cell('brewery'), source=cell('source');
 const style=cell('style')||null, packaging=cell('packaging')||null;
 const gtinSource=cell('gtinSource')||null, description=cell('description')||null;
 const edition=cell('edition')||null, variant=cell('variant')||null;
 const originalName=cell('originalName')||null,substyle=cell('substyle')||null;
 const aliases=[...new Set(cell('aliases').split('|').map(value=>value.trim()).filter(Boolean))];
 if (!name||name.length>200||!brewery||brewery.length>200||!source||source.length>2000)
  throw badFile('Проверьте название, пивоварню и источник');
 if ((style?.length??0)>120 || (packaging?.length??0)>80 || (description?.length??0)>5000 ||
  (originalName?.length??0)>200 || (substyle?.length??0)>120 || aliases.length>20 || aliases.some(alias=>alias.length>200) ||
  (gtinSource?.length??0)>2000 || (edition?.length??0)>120 || (variant?.length??0)>120)
  throw badFile('Проверьте длину стиля, упаковки, варианта, описания и источника GTIN');
 if ([name,brewery,source,style,packaging,gtinSource,description,edition,variant,originalName,substyle,...aliases].some(value=>value?.includes('\0')))
  throw badFile('Строка содержит недопустимые символы');
 const volume=cell('volume'), abv=cell('abv').replace(',','.');
 if (volume && (!/^[1-9]\d{0,5}$/.test(volume)||+volume>100000))
  throw badFile('Укажите объём от 1 до 100 000 мл');
 if (abv && (!/^\d{1,3}(?:\.\d{1,2})?$/.test(abv)||+abv>100))
  throw badFile('Крепость должна быть числом от 0 до 100 с точностью до сотых');
 const ibu=cell('ibu').replace(',','.');
 if (ibu && (!/^\d{1,4}(?:\.\d{1,2})?$/.test(ibu)||+ibu>1000))
  throw badFile('Укажите IBU от 0 до 1000 с точностью до сотых');
 if (gtinSource && !cell('gtin')) throw badFile('Источник штрихкода указан без кода');
 return {line,name,brewery,source,style,packaging,volume:volume?+volume:null,abv:abv?+abv:null,
  gtin:cell('gtin')?normalizeGtin(cell('gtin')):null,gtinSource,ibu:ibu?+ibu:null,description,edition,variant,originalName,aliases,substyle};
}

async function prepared(upload:Input) {
 const data=await parseFile(upload);
 const mapping=mappingFor(upload.mapping,data[0]!.length);
 const rows:Position[] = [];
 const errors:Issue[] = [];
 data.slice(1).forEach((row,index)=>{
  const line=index+2;
  try {rows.push(rowFor(row,line,mapping));}
  catch(error) {
   if (!(error instanceof ApiError)) throw error;
   errors.push({line,message:error.message});
  }
 });
 return {total:data.length-1,rows,errors,checksum:tokenHash(upload.format+':'+tokenHash(upload.file)+':'+JSON.stringify(mapping))};
}

const recordset = `line int,name text,brewery text,packaging text,volume int,abv numeric,style text,gtin text,source text,"gtinSource" text,ibu numeric,description text,edition text,variant text,"originalName" text,aliases text[],substyle text`;
async function inspect(db:pg.Pool|pg.PoolClient,input:Awaited<ReturnType<typeof prepared>>) {
 const {rows} = await db.query<Checked>(`
  WITH incoming AS (SELECT *,catalog_normalize(name) AS beer_key,catalog_normalize(brewery) AS brewery_key
   FROM jsonb_to_recordset($1::jsonb) AS a(${recordset})),
  breweries_by_name AS (
   SELECT catalog_normalize(name) AS key, min(id::text)::uuid AS id, count(*) AS n
   FROM breweries WHERE verification_status='verified' AND duplicate_of IS NULL GROUP BY catalog_normalize(name)
  ), matched AS (
   SELECT i.*,b.id AS brewery_id,b.n,
    count(*) OVER (PARTITION BY b.id,beer_key,lower(packaging),volume,catalog_normalize(edition),catalog_normalize(variant)) AS same_position,
    count(*) OVER (PARTITION BY gtin) AS same_barcode,
    count(*) OVER (PARTITION BY b.id,beer_key,lower(packaging),volume) AS same_packaging
   FROM incoming i LEFT JOIN breweries_by_name b ON b.key=i.brewery_key
  )
  SELECT m.*,m.brewery_id AS "breweryId", CASE
   WHEN m.n IS NULL THEN 'В каталоге нет подтверждённой пивоварни'
   WHEN m.n>1 THEN 'Название подходит нескольким пивоварням'
   WHEN m.same_position>1 THEN 'Позиция повторяется в файле'
   WHEN m.same_packaging>1 AND EXISTS(SELECT 1 FROM incoming q
    WHERE q.line<>m.line AND q.brewery_key=m.brewery_key AND q.beer_key=m.beer_key
     AND lower(q.packaging) IS NOT DISTINCT FROM lower(m.packaging) AND q.volume IS NOT DISTINCT FROM m.volume
     AND (q.edition IS NULL OR m.edition IS NULL OR catalog_normalize(q.edition)=catalog_normalize(m.edition))
     AND (q.variant IS NULL OR m.variant IS NULL OR catalog_normalize(q.variant)=catalog_normalize(m.variant)))
    THEN 'Уточните вариант позиции с одинаковой упаковкой'
   WHEN m.gtin IS NOT NULL AND m.same_barcode>1 THEN 'Штрихкод повторяется в файле'
   WHEN EXISTS(SELECT 1 FROM barcode_exclusions x WHERE x.gtin=m.gtin)
     OR EXISTS(SELECT 1 FROM barcode_mappings x WHERE x.gtin=m.gtin AND x.status='verified') THEN 'Штрихкод уже занят или исключён'
   WHEN EXISTS(SELECT 1 FROM catalog_search x JOIN beer_positions p ON p.id=x.position_id
      WHERE x.brewery_id=m.brewery_id AND x.name_key=m.beer_key AND p.status='verified'
       AND lower(p.packaging) IS NOT DISTINCT FROM lower(m.packaging) AND p.volume_ml IS NOT DISTINCT FROM m.volume
       AND (p.edition IS NULL OR m.edition IS NULL OR catalog_normalize(p.edition)=catalog_normalize(m.edition))
       AND (p.variant IS NULL OR m.variant IS NULL OR catalog_normalize(p.variant)=catalog_normalize(m.variant)))
      THEN 'Такая позиция уже есть в каталоге'
   END AS error FROM matched m`,[JSON.stringify(input.rows)]);
 const errors=[...input.errors,...rows.filter(row=>row.error).map(row=>({line:row.line,message:row.error!}))].sort((a,b)=>a.line-b.line);
 return {rows:rows.filter(row=>!row.error),errors};
}

export async function previewImport(pool:pg.Pool,input:Input) {
 const data=await prepared(input);
 const checked=await inspect(pool,data);
 return {total:data.total,accepted:checked.rows.length,errors:checked.errors,checksum:data.checksum};
}

export async function applyImport(pool:pg.Pool,actor:AdminPrincipal,id:string,input:Input,checksum:string) {
 const parsed=await prepared(input);
 if (checksum!==parsed.checksum) throw conflict();
 return transaction(pool,async db=>{
  await authorizeOperator(db,actor,'catalog');
  await db.query('SELECT pg_advisory_xact_lock(220024)');
  await db.query("SET LOCAL statement_timeout='45s'");
  const prior=(await db.query('SELECT digest,count,rolled_back_at AS "rolledBackAt" FROM admin_catalog_imports WHERE id=$1',[id])).rows[0];
  if (prior) {
   if(prior.digest!==checksum) throw conflict();
   return {id,count:prior.count,rolledBackAt:prior.rolledBackAt};
  }
  const {rows,errors}=await inspect(db,parsed);
  if (errors.length || !rows.length) throw badFile('Снова проверьте файл. Некоторые строки изменились или содержат ошибки');
  const content=JSON.stringify(rows.map(row=>({...row,id:randomUUID(),release:randomUUID()})));
  const shape=`id uuid,release uuid,"breweryId" uuid,${recordset}`;
  await db.query('INSERT INTO admin_catalog_imports(id,digest,admin_id,count) VALUES($1,$2,$3,$4)',[id,checksum,actor.id,rows.length]);
  await db.query(`INSERT INTO styles(name) SELECT DISTINCT style FROM jsonb_to_recordset($1::jsonb) AS r(${shape})
    WHERE style IS NOT NULL ON CONFLICT(name) DO NOTHING`,[content]);
  await db.query(`INSERT INTO beer_releases(id,brewery_id,name,style_id,abv,ibu,description,original_name,alternative_names,substyle)
    SELECT r.release,r."breweryId",r.name,s.id,r.abv,r.ibu,r.description,r."originalName",r.aliases,r.substyle FROM jsonb_to_recordset($1::jsonb) AS r(${shape})
     LEFT JOIN styles s ON s.name=r.style`,[content]);
  await db.query(`INSERT INTO beer_positions(id,release_id,packaging,volume_ml,edition,variant,source,status,verified_at,admin_import_id)
    SELECT id,release,packaging,volume,edition,variant,source,'verified',now(),$2 FROM jsonb_to_recordset($1::jsonb) AS r(${shape})`,[content,id]);
  await db.query(`INSERT INTO barcode_mappings(position_id,gtin,source,status)
    SELECT id,gtin,coalesce("gtinSource",source),'verified' FROM jsonb_to_recordset($1::jsonb) AS r(${shape}) WHERE gtin IS NOT NULL`,[content]);
  await auditOperator(db,actor,{action:'catalog.import',type:'catalog_import',id,after:{count:rows.length}});
  return {id,count:rows.length,rolledBackAt:null};
 });
}

export async function listImports(pool:pg.Pool) {
 const {rows}=await pool.query(`SELECT id,count,applied_at AS "appliedAt",rolled_back_at AS "rolledBackAt"
  FROM admin_catalog_imports ORDER BY applied_at DESC LIMIT 30`);
 return {items:rows};
}

export async function rollbackImport(pool:pg.Pool,actor:AdminPrincipal,id:string) {
 return transaction(pool,async db=>{
  await authorizeOperator(db,actor,'catalog');
  await db.query('SELECT pg_advisory_xact_lock(220024)');
  await db.query("SET LOCAL statement_timeout='45s'");
  const previous=(await db.query('SELECT count,applied_at::text AS applied_at,rolled_back_at FROM admin_catalog_imports WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if (!previous) throw notFound();
  if (previous.rolled_back_at) return {count:previous.count};
  const locked = await db.query('SELECT id,release_id FROM beer_positions WHERE admin_import_id=$1 ORDER BY id FOR UPDATE',[id]);
  await db.query('SELECT r.id FROM beer_releases r JOIN beer_positions p ON p.release_id=r.id WHERE p.admin_import_id=$1 ORDER BY r.id FOR UPDATE OF r',[id]);
  const check=await db.query(`SELECT 1 FROM beer_positions p JOIN beer_releases r ON r.id=p.release_id
    WHERE p.admin_import_id=$1 AND (p.status<>'verified' OR p.updated_at<>$2 OR r.updated_at<>$2 OR p.duplicate_of IS NOT NULL
      OR EXISTS(SELECT 1 FROM beer_positions v WHERE v.release_id=r.id AND v.id<>p.id)
      OR EXISTS(SELECT 1 FROM checkins c WHERE c.position_id=p.id)
      OR EXISTS(SELECT 1 FROM wishlist_items w WHERE w.position_id=p.id)
      OR EXISTS(SELECT 1 FROM venue_menu_items m WHERE m.position_id=p.id)
      OR EXISTS(SELECT 1 FROM position_proposals m WHERE m.position_id=p.id)
      OR EXISTS(SELECT 1 FROM barcode_mappings b WHERE b.position_id=p.id AND b.created_at<>$2)
      OR EXISTS(SELECT 1 FROM catalog_corrections f WHERE f.target_type='position' AND f.target_key=p.id::text)
    ) LIMIT 1`,[id,previous.applied_at]);
  if (check.rowCount || locked.rowCount!==previous.count)
   throw new ApiError(409,'IMPORT_IN_USE','Некоторые позиции уже использованы или изменены. Откат всего импорта отменён.');
  await db.query("UPDATE barcode_mappings SET status='rejected' WHERE status='verified' AND position_id IN (SELECT id FROM beer_positions WHERE admin_import_id=$1)",[id]);
  await db.query("UPDATE beer_positions SET status='rejected',updated_at=now() WHERE admin_import_id=$1",[id]);
  await db.query('UPDATE admin_catalog_imports SET rolled_back_at=now() WHERE id=$1',[id]);
  await auditOperator(db,actor,{action:'catalog.import_rollback',type:'catalog_import',id,after:{count:previous.count}});
  return {count:previous.count};
 });
}
