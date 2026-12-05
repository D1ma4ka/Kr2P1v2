import {readFile} from 'node:fs/promises';
import type pg from 'pg';
import {createPool,transaction} from '../db/pool.js';

interface Brewery {id:string;name:string;city:string;country:string;source:string;website:string;}
interface Beer {id:string;name:string;style:string;abv:number;packaging:string|null;volumeMl:number|null;source:string;}

export async function seedZagovor(pool:pg.Pool) {
 const {brewery,beers}=JSON.parse(await readFile('seed/p13.1/zagovor.json','utf8')) as {brewery:Brewery;beers:Beer[]};
 return transaction(pool,async db=>{
  await db.query('SELECT pg_advisory_xact_lock(220024)');
  const breweries=await db.query(`SELECT id FROM breweries WHERE id=$1 OR source=$2 OR catalog_normalize(name)=catalog_normalize($3)`,
   [brewery.id,brewery.source,brewery.name]);
  if (breweries.rows.length>1) throw Error('Ambiguous Zagovor brewery');
  const breweryId=breweries.rows[0]?.id??brewery.id;
  if (!breweries.rows.length) await db.query(`INSERT INTO breweries(id,name,city,country,source,website,verification_status)
   VALUES($1,$2,$3,$4,$5,$6,'verified')`,[breweryId,brewery.name,brewery.city,brewery.country,brewery.source,brewery.website]);
  let inserted=0;
  for (const beer of beers) {
   const found=await db.query(`SELECT p.id FROM beer_positions p JOIN beer_releases r ON p.release_id=r.id
    WHERE p.id=$1 OR p.source=$2 OR (r.brewery_id=$3 AND catalog_normalize(r.name)=catalog_normalize($4)
      AND p.status='verified' AND ($5::text IS NULL OR catalog_normalize(p.packaging)=catalog_normalize($5))
      AND ($6::int IS NULL OR p.volume_ml=$6))`,[beer.id,beer.source,breweryId,beer.name,beer.packaging,beer.volumeMl]);
   if (found.rows.length) continue;
   const releases=await db.query(`SELECT id FROM beer_releases WHERE brewery_id=$1 AND catalog_normalize(name)=catalog_normalize($2)`,[breweryId,beer.name]);
   if (releases.rows.length>1) throw Error(`Ambiguous release ${beer.name}`);
   let releaseId=releases.rows[0]?.id;
   if (!releaseId) {
    await db.query('INSERT INTO styles(name) VALUES($1) ON CONFLICT(name) DO NOTHING',[beer.style]);
    releaseId=(await db.query(`INSERT INTO beer_releases(brewery_id,name,style_id,abv)
     VALUES($1,$2,(SELECT id FROM styles WHERE name=$3),$4) RETURNING id`,[breweryId,beer.name,beer.style,beer.abv])).rows[0].id;
   }
   await db.query(`INSERT INTO beer_positions(id,release_id,packaging,volume_ml,source,status,verified_at)
    VALUES($1,$2,$3,$4,$5,'verified',now())`,[beer.id,releaseId,beer.packaging,beer.volumeMl,beer.source]);
   inserted++;
  }
  return {breweryId,reviewed:beers.length,inserted};
 });
}

if (import.meta.main) {
 const database=process.env.DATABASE_URL;
 if (process.env.NODE_ENV!=='development' || !database || !['127.0.0.1','localhost'].includes(new URL(database).hostname)) {
  throw Error('Run the test beer seed on the local development database');
 }
 const pool=createPool(database);
 try {console.log(await seedZagovor(pool));} finally {await pool.end();}
}
