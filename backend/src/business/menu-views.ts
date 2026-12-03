import {createHash,randomBytes} from 'node:crypto';
import type {FastifyRequest,FastifyReply} from 'fastify';
import type pg from 'pg';

export const menuVisitWindow=70;
const cookieName='KraPivaMenuVisitor';
export async function recordMenuVisit(pool:pg.Pool,id:string,secure:boolean,req:FastifyRequest,reply:FastifyReply) {
  try {
    const value=req.headers.cookie?.split(';').map(part=>part.trim())
      .find(part=>part.startsWith(cookieName+'='))?.slice(cookieName.length+1);
    const valid=value&&/^[a-zA-Z0-9_-]{22}$/.test(value);
    const token=valid?value:randomBytes(16).toString('base64url');
    const hash=createHash('sha256').update(id.toLowerCase()+':'+token).digest('hex');
    await pool.query(`WITH today AS (SELECT (statement_timestamp() AT TIME ZONE 'Europe/Moscow')::date AS day),
      epoch AS (INSERT INTO business_menu_view_epoch(first_day) SELECT day FROM today ON CONFLICT DO NOTHING),
      unique_visit AS (INSERT INTO business_menu_view_visitors(venue_id,day,visitor_hash)
        SELECT $1,day,$2 FROM today ON CONFLICT DO NOTHING)
      INSERT INTO business_menu_view_days(venue_id,day,views) SELECT $1,day,1 FROM today
      ON CONFLICT(venue_id,day) DO UPDATE SET views=business_menu_view_days.views+1`,[id,hash]);
    if(!valid) reply.header('Set-Cookie',`${cookieName}=${token}; Path=/business/menu/${id.toLowerCase()}; Max-Age=${menuVisitWindow*86_400}; HttpOnly; SameSite=Lax${secure?'; Secure':''}`);
  } catch {
    req.log.warn('Could not count the public menu opening');
  }
}
