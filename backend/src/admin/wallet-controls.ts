import type pg from 'pg';
import {authorizeOperator,auditOperator} from './operator.js';
import type {AdminPrincipal} from './access.js';
import {transaction} from '../db/pool.js';
import {conflict} from '../http/errors.js';

type DB=pg.Pool|pg.PoolClient;
export type RewardSources={checkin:boolean;savedVenue:boolean;wishlist:boolean;version:number;reason:string};
const columns=`version,allow_checkin AS checkin,allow_saved_venue AS "savedVenue",allow_wishlist AS wishlist`;
const walletEntity='00000000-0000-4000-8000-000000000002';

export async function rewardSources(db:DB) {
 const {rows}=await db.query(`SELECT ${columns} FROM kra_economy ORDER BY version DESC LIMIT 1`);
 return rows[0];
}

export function updateRewardSources(pool:pg.Pool,actor:AdminPrincipal,input:RewardSources) {
 return transaction(pool,async db=>{
  await authorizeOperator(db,actor,'wallet');
  await db.query('SELECT pg_advisory_xact_lock(220172)');
  const before=await rewardSources(db);
  if(input.version!==before.version) throw conflict();
  const {rows:[after]}=await db.query(`INSERT INTO kra_economy(version,reward,opening_balance,daily_limit,removal_policy,
   allow_checkin,allow_saved_venue,allow_wishlist)
   SELECT version+1,reward,opening_balance,daily_limit,removal_policy,$2,$3,$4 FROM kra_economy WHERE version=$1
   RETURNING ${columns}`,[before.version,input.checkin,input.savedVenue,input.wishlist]);
  await auditOperator(db,actor,{action:'wallet.sources.save',type:'platform',id:walletEntity,reason:input.reason.trim(),before,after});
  return after;
 });
}

export async function walletReview(pool:pg.Pool) {
 const currentlySold=`d.enabled AND d.archived_at IS NULL AND d.price IS NOT NULL
  AND (d.available_from IS NULL OR d.available_from<=now()) AND (d.available_until IS NULL OR d.available_until>now())`;
 const [transactions,purchases]=await Promise.all([
  pool.query(`SELECT id::text,"userId",name,reason,amount,"createdAt",CASE WHEN abs(amount)>=1000 THEN 'large'
   ELSE 'repeated' END AS flag FROM (
    SELECT w.id,w.user_id AS "userId",u.display_name AS name,w.reason,w.amount,w.created_at AS "createdAt",
      count(*) OVER(PARTITION BY w.user_id,date_trunc('day',w.created_at,'UTC')) AS frequency
    FROM kra_wallet_entries w JOIN users u ON u.id=w.user_id
    WHERE w.reason='admin' AND w.created_at>=now()-interval '30 days'
   ) flagged WHERE abs(amount)>=1000 OR frequency>=3 ORDER BY "createdAt" DESC,id LIMIT 50`),
  pool.query(`SELECT d.name,CASE WHEN ${currentlySold} THEN d.price END AS price,count(i.id)::int AS purchases FROM kra_item_definitions d
    LEFT JOIN kra_items i ON i.definition_id=d.id AND i.source='purchase' AND i.created_at>=now()-interval '30 days'
    WHERE (${currentlySold}) OR i.id IS NOT NULL
    GROUP BY d.id ORDER BY purchases DESC,d.name LIMIT 30`),
 ]);
 return {transactions:transactions.rows,purchases:purchases.rows};
}
