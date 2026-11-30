import type pg from 'pg';

export async function moderationNotice(db:pg.PoolClient,user:string,title:string,body:string) {
 await db.query('INSERT INTO moderation_notices(user_id,title,body) VALUES($1,$2,$3)',[user,title,body]);
}
