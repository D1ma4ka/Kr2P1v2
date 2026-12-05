import {readFile} from 'node:fs/promises';
import type pg from 'pg';
import {createPool,transaction} from '../db/pool.js';

type Venue={id:string;externalId:string;name:string;address:string;type:'bar'|'beer_shop';latitude:number;longitude:number;source:string;checkedOn:string};

export async function seedMoscowVenues(pool:pg.Pool) {
 const venues=JSON.parse(await readFile('seed/p13.1/moscow-venues.json','utf8')) as Venue[];
 return transaction(pool,async db=>{
  await db.query('SELECT pg_advisory_xact_lock(220131)');
  let inserted=0;
  for (const venue of venues) {
   const known=await db.query(`SELECT venue_id AS id FROM venue_external_verifications WHERE provider='untappd' AND external_id=$1
    UNION SELECT id FROM venues WHERE id=$2 OR source=$3 OR (catalog_normalize(city)='москва' AND
     catalog_normalize(name)=catalog_normalize($4) AND catalog_normalize(address)=catalog_normalize($5))`,
    [venue.externalId,venue.id,venue.source,venue.name,venue.address]);
   if (known.rows.length>1) throw Error(`Ambiguous venue ${venue.externalId}`);
   const id=known.rows[0]?.id??venue.id;
   if (!known.rows.length) {
    await db.query(`INSERT INTO venues(id,name,type,city,country,address,source,latitude,longitude,coordinates_source,coordinates_verified_at,status,is_test)
     VALUES($1,$2,$3,'Москва','Россия',$4,$5,$6,$7,$5,$8::date,'verified',true)`,
     [id,venue.name,venue.type,venue.address,venue.source,venue.latitude,venue.longitude,venue.checkedOn]);
    inserted++;
   }
   await db.query(`INSERT INTO venue_external_verifications(provider,external_id,venue_id,source_url,checked_on,verification_status)
    VALUES('untappd',$1,$2,$3,$4,'verified') ON CONFLICT(provider,external_id) DO NOTHING`,
    [venue.externalId,id,venue.source,venue.checkedOn]);
  }
  return {reviewed:venues.length,inserted};
 });
}

if (import.meta.main) {
 const database=process.env.DATABASE_URL;
 if (process.env.NODE_ENV!=='development' || !database || !['127.0.0.1','localhost'].includes(new URL(database).hostname)) {
  throw Error('Run the test venue seed on the local development database');
 }
 const pool=createPool(database);
 try {console.log(await seedMoscowVenues(pool));} finally {await pool.end();}
}
