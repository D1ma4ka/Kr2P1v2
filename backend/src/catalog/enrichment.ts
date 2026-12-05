import type pg from 'pg';
import {transaction} from '../db/pool.js';
import {moderationNotice} from '../moderation/notices.js';
import {relinkTemporaryPosition,similarPositions,type ProposalInput} from './proposals.js';

export interface EnrichmentAdapter {
 source: string;
 lookup(db: pg.PoolClient, data: ProposalInput): Promise<{candidates: unknown[]; exactPositionId?: string}>;
}

const localCatalog: EnrichmentAdapter = {
 source:'Каталог KraPiva',
 async lookup(db,data) {
  const candidates=await similarPositions(db,{
   name:data.name,breweryName:data.breweryName,packaging:data.packaging??null,...(data.gtin?{gtin:data.gtin}:{}),
  });
  // Text similarity is advisory. Only a verified barcode plus matching identity and package qualifies for automatic linking.
  const exact=data.gtin && data.packaging && (await db.query(`SELECT p.id FROM barcode_mappings bm
   JOIN beer_positions p ON p.id=bm.position_id JOIN beer_releases r ON r.id=p.release_id JOIN breweries b ON b.id=r.brewery_id
   WHERE bm.gtin=$1 AND bm.status='verified' AND p.status='verified' AND b.verification_status='verified'
   AND catalog_normalize(r.name)=catalog_normalize($2) AND catalog_normalize(b.name)=catalog_normalize($3)
   AND CASE catalog_normalize(p.packaging) WHEN 'банка' THEN 'can' WHEN 'бутылка' THEN 'bottle' WHEN 'разливное' THEN 'draft'
       ELSE catalog_normalize(p.packaging) END=catalog_normalize($4)
   AND ($5::int IS NULL OR p.volume_ml=$5) AND ($6::text IS NULL OR p.edition=$6) AND ($7::text IS NULL OR p.variant=$7)`,
  [data.gtin,data.name,data.breweryName,data.packaging,data.volumeMl??null,data.edition??null,data.variant??null])).rows[0];
  return {candidates,...(exact?{exactPositionId:exact.id as string}:{})};
 },
};

export async function runCatalogEnrichment(pool:pg.Pool,adapter:EnrichmentAdapter=localCatalog) {
 return transaction(pool,async db=>{
  const {rows}=await db.query(`SELECT job.proposal_id,job.attempts,p.temporary_position_id,p.proposed_data,p.submitter_id
   FROM catalog_enrichment_jobs job JOIN position_proposals p ON p.id=job.proposal_id
   WHERE job.state='queued' AND job.available_at<=now() AND p.status='pending'
   ORDER BY job.available_at,job.proposal_id LIMIT 1 FOR UPDATE OF p,job SKIP LOCKED`);
  const job=rows[0];
  if (!job) return false;
  const attempts=job.attempts+1;
  await db.query('SAVEPOINT enrichment_attempt');
  try {
   const {candidates,exactPositionId}=await adapter.lookup(db,job.proposed_data);
   // A concurrent catalog merge or moderator takes precedence over automatic linking.
   const lock=exactPositionId && (await db.query('SELECT pg_try_advisory_xact_lock(220024) AS acquired')).rows[0].acquired;
   if (exactPositionId && !lock) throw new Error('Catalog busy');
   if (exactPositionId) {
    const confirmed=await adapter.lookup(db,job.proposed_data);
    if (confirmed.exactPositionId!==exactPositionId) throw new Error('Catalog changed');
    const reason='Совпали проверенный штрихкод, название, пивоварня и упаковка';
    await relinkTemporaryPosition(db,job.temporary_position_id,exactPositionId,reason,null);
    await db.query(`UPDATE position_proposals SET status='accepted',position_id=$2,version=version+1,decided_at=now(),decision_reason=$3
      WHERE id=$1`,[job.proposal_id,exactPositionId,reason]);
    await moderationNotice(db,job.submitter_id,'Найдена позиция каталога','Записи перенесены в подтверждённую карточку.');
   }
   await db.query(`UPDATE catalog_enrichment_jobs SET state=$2,attempts=$3,candidates=$4,source=$5,finished_at=now()
    WHERE proposal_id=$1`,[job.proposal_id,exactPositionId?'done':'review',attempts,JSON.stringify(candidates),adapter.source]);
  } catch {
   await db.query('ROLLBACK TO SAVEPOINT enrichment_attempt');
   await db.query(`UPDATE catalog_enrichment_jobs SET state=$2,attempts=$3,
    available_at=now()+make_interval(mins=>$3::int*$3::int),finished_at=CASE WHEN $2='failed' THEN now() END
    WHERE proposal_id=$1`,[job.proposal_id,attempts===4?'failed':'queued',attempts]);
  }
  return true;
 });
}
