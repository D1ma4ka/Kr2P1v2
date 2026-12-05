import type pg from 'pg';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createPool,transaction} from '../db/pool.js';
import {FileStorage,type Storage} from '../media/storage.js';

const ownCheckins = 'SELECT id FROM checkins WHERE user_id=$1';
const ownMedia = 'SELECT id FROM media_assets WHERE owner_id=$1';
const removedSubjects = `SELECT $1::uuid UNION ${ownCheckins} UNION ${ownMedia}
  UNION SELECT id FROM comments WHERE author_user_id=$1 OR checkin_id IN (${ownCheckins})
  UNION SELECT id FROM business_post_comments WHERE user_id=$1
  UNION SELECT id FROM reports WHERE reporter_id=$1
  UNION SELECT id FROM position_proposals WHERE submitter_id=$1`;

// Commit account removal and the durable list of private files together. A failed
// unlink is retried on the next invocation, even after process or database restart.
async function eraseDueAccount(pool:pg.Pool) {
  return transaction(pool,async db=>{
    const due=await db.query<{user_id:string}>(`SELECT r.user_id FROM account_deletion_requests r
      JOIN users u ON u.id=r.user_id WHERE u.status='suspended' AND r.erase_after<=now()
      AND r.completed_at IS NULL ORDER BY r.erase_after,r.user_id LIMIT 1 FOR UPDATE OF u,r SKIP LOCKED`);
    const owner=due.rows[0]?.user_id;
    if (!owner) return false;
    const args=[owner];
    await db.query(`INSERT INTO erasure_media_queue(storage_key)
      SELECT storage_key FROM media_assets WHERE owner_id=$1 UNION SELECT thumbnail_key FROM media_assets
      WHERE owner_id=$1 AND thumbnail_key IS NOT NULL ON CONFLICT DO NOTHING`,args);
    for (const sql of [
      `DELETE FROM audit_events WHERE admin_result IS NULL AND (actor_id=$1 OR entity_id IN (${removedSubjects}))`,
      `DELETE FROM moderation_holds WHERE subject_id IN (${removedSubjects})`,
      `DELETE FROM reports WHERE reporter_id=$1 OR subject_id IN (${removedSubjects})`,
      'DELETE FROM badge_pins WHERE user_id=$1','DELETE FROM user_badges WHERE user_id=$1',
      'DELETE FROM local_badge_attendance WHERE user_id=$1',
      'UPDATE local_badge_attendance SET verified_by=NULL WHERE verified_by=$1',
      'DELETE FROM idempotency_keys WHERE user_id=$1',
      `DELETE FROM comments WHERE author_user_id=$1 OR checkin_id IN (${ownCheckins})`,
      `DELETE FROM reactions WHERE actor_user_id=$1 OR checkin_id IN (${ownCheckins})`,
      `DELETE FROM checkin_tags WHERE checkin_id IN (${ownCheckins})`,
      'DELETE FROM checkin_media WHERE owner_id=$1','DELETE FROM checkins WHERE user_id=$1',
      'DELETE FROM wishlist_items WHERE user_id=$1','DELETE FROM saved_catalog_filters WHERE user_id=$1','DELETE FROM profile_links WHERE user_id=$1',
      "DELETE FROM catalog_corrections WHERE submitter_id=$1 AND applied_change IS NULL",
      "UPDATE catalog_corrections SET submitter_id=NULL,comment=NULL,source_url=NULL,evidence_id=NULL WHERE submitter_id=$1",
      "UPDATE catalog_correction_history SET note=NULL WHERE actor_id=$1 AND action IN ('submitted','clarified')",
      'DELETE FROM user_profiles WHERE user_id=$1','DELETE FROM platform_announcement_preferences WHERE user_id=$1',
      'DELETE FROM business_representative_reviews WHERE user_id=$1',
      "UPDATE business_audit SET details=details-'userId' WHERE details->>'userId'=$1::uuid::text",
      "UPDATE business_network_audit SET details=details-'userId' WHERE details->>'userId'=$1::uuid::text",
      'DELETE FROM proposal_revisions WHERE proposal_id IN (SELECT id FROM position_proposals WHERE submitter_id=$1)',
      'DELETE FROM position_proposals WHERE submitter_id=$1',
      'UPDATE position_proposals SET moderator_id=NULL,decision_reason=NULL WHERE moderator_id=$1',
      'UPDATE barcode_exclusions SET moderator_id=NULL WHERE moderator_id=$1',
      ...['beer_positions','breweries','venues'].map(table=>
        `UPDATE ${table} SET image_asset_id=NULL,image_source=NULL WHERE image_asset_id IN (${ownMedia})`),
      'DELETE FROM media_assets WHERE owner_id=$1',
      'DELETE FROM friendships WHERE user_low=$1 OR user_high=$1',
      'DELETE FROM friend_requests WHERE from_user_id=$1 OR to_user_id=$1',
      'DELETE FROM refresh_tokens WHERE user_id=$1','DELETE FROM sessions WHERE user_id=$1',
      'DELETE FROM account_tokens WHERE user_id=$1','DELETE FROM request_budgets WHERE user_id=$1',
      'DELETE FROM account_deletion_requests WHERE user_id=$1',
      // Wallet, pet, inventory, menu permissions and saved venues have owner FK cascades.
      'DELETE FROM users WHERE id=$1'
    ]) await db.query(sql,args);
    await db.query(`INSERT INTO platform_hourly_metrics(hour,metric,events)
      VALUES(date_trunc('hour',now(),'UTC'),'accounts_erased',1)
      ON CONFLICT(hour,metric) DO UPDATE SET events=platform_hourly_metrics.events+1`);
    return true;
  });
}

export async function eraseDueAccounts(pool:pg.Pool,storage:Storage,limit=25) {
  try {
    const result=await eraseBatch(pool,storage,limit);
    await recordRun(pool,'success');
    return result;
  } catch(error) {
    await recordRun(pool,'failed').catch(()=>undefined);
    throw error;
  }
}

function recordRun(pool:pg.Pool,result:'success'|'failed') {
  return pool.query(`INSERT INTO platform_job_status(name,result) VALUES('account_erasure',$1)
    ON CONFLICT(name) DO UPDATE SET result=excluded.result,finished_at=excluded.finished_at`,[result]);
}

async function eraseBatch(pool:pg.Pool,storage:Storage,limit:number) {
  let accounts=0,files=0;
  while(accounts<limit && await eraseDueAccount(pool)) accounts++;
  for (let i=0;i<limit*10;i++) {
    const removed=await transaction(pool,async db=>{
      const row=(await db.query<{storage_key:string}>(
        'SELECT storage_key FROM erasure_media_queue ORDER BY storage_key LIMIT 1 FOR UPDATE SKIP LOCKED')).rows[0];
      if(!row) return false;
      await storage.delete(row.storage_key);
      await db.query('DELETE FROM erasure_media_queue WHERE storage_key=$1',[row.storage_key]);
      return true;
    });
    if(!removed) break;
    files++;
  }
  return {accounts,files};
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const url=process.env.ERASURE_DATABASE_URL;
  if(!url || !process.env.MEDIA_ROOT) throw Error('ERASURE_DATABASE_URL and MEDIA_ROOT required');
  const pool=createPool(url,1);
  try {
    const storage=new FileStorage(process.env.MEDIA_ROOT);
    await storage.check();
    console.log(await eraseDueAccounts(pool,storage));
  } catch {console.error('Erasure batch failed. Check database and media availability and retry.');process.exitCode=1;}
  finally {await pool.end();}
}
