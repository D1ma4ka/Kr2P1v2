import type {onSendAsyncHookHandler} from 'fastify';
import type pg from 'pg';
import type {Kind} from './repository.js';

export function countCardView(pool:pg.Pool,kind:Kind):onSendAsyncHookHandler {
 return async (request,reply,payload)=>{
  if(request.method!=='GET'||reply.statusCode!==200) return payload;
  const {id}=request.params as {id:string};
  try {
   // A successful detail request records one opening without storing the viewer's identity.
   await pool.query(`INSERT INTO business_card_view_days(kind,organization_id,day,views)
    VALUES($1,$2,(statement_timestamp() AT TIME ZONE 'Europe/Moscow')::date,1)
    ON CONFLICT(kind,organization_id,day) DO UPDATE SET views=business_card_view_days.views+1`,[kind,id]);
  } catch {
   request.log.warn({kind},'Could not count organization card view');
  }
  return payload;
 };
}
