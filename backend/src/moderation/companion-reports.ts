import type pg from 'pg';
import {active,visible} from '../checkins/queries.js';
import {notFound} from '../http/errors.js';

export async function verifyCompanionReport(db:pg.PoolClient,user:string,id:string) {
 const {rowCount}=await db.query(`SELECT 1 FROM checkin_companions t JOIN checkins c ON c.id=t.checkin_id
  JOIN users u ON u.id=c.user_id JOIN user_profiles p ON p.user_id=c.user_id
  WHERE t.user_id=$1 AND t.id=$2 AND t.status IN ('pending','accepted') AND t.hidden_at IS NULL
   AND ${active} AND ${visible}`,[user,id]);
 if(!rowCount) throw notFound();
}
