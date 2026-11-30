import type pg from 'pg';
import type {AdminPrincipal} from '../admin/access.js';
import {authorizeOperator,auditOperator} from '../admin/operator.js';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import {moderationNotice} from './notices.js';

const fields='id,question,answer,created_at AS "createdAt",answered_at AS "answeredAt"';

export async function questionHistory(pool:pg.Pool,report:string) {
 const {rows}=await pool.query(`SELECT ${fields} FROM report_questions WHERE report_id=$1
  ORDER BY created_at DESC,id LIMIT 30`,[report]);
 return rows;
}

export function askReporter(pool:pg.Pool,actor:AdminPrincipal,report:string,version:number,question:string) {
 return transaction(pool,async db=>{
  await authorizeOperator(db,actor,'reports');
  const {rows}=await db.query('SELECT reporter_id,status,version FROM reports WHERE id=$1 FOR UPDATE',[report]);
  const current=rows[0];
  if(!current) throw notFound();
  if(current.status!=='pending'||current.version!==version) throw conflict();
  const result=await db.query(`INSERT INTO report_questions(report_id,question) VALUES($1,$2)
    ON CONFLICT(report_id) WHERE answered_at IS NULL DO NOTHING RETURNING ${fields}`,[report,question.trim()]);
  if(!result.rowCount) throw new ApiError(409,'QUESTION_PENDING','Автор уже получил вопрос и ещё не ответил');
  await db.query('UPDATE reports SET version=version+1 WHERE id=$1',[report]);
  await moderationNotice(db,current.reporter_id,'Уточнение по жалобе','Модератор задал вопрос. Ответьте в разделе «Вопросы модерации».');
  await auditOperator(db,actor,{action:'moderation.question',type:'report',id:report,after:{questionId:result.rows[0].id}});
  return result.rows[0];
 });
}

export async function reporterQuestions(pool:pg.Pool,user:string) {
 const {rows}=await pool.query(`SELECT q.id,q.question,q.created_at AS "createdAt"
  FROM report_questions q JOIN reports r ON r.id=q.report_id
  WHERE r.reporter_id=$1 AND r.status='pending' AND q.answered_at IS NULL ORDER BY q.created_at DESC,q.id LIMIT 30`,[user]);
 return {items:rows};
}

export function answerReporterQuestion(pool:pg.Pool,user:string,id:string,value:string) {
 const answer=value.trim();
 return transaction(pool,async db=>{
  const {rows}=await db.query(`SELECT r.id,r.status FROM reports r JOIN report_questions q ON q.report_id=r.id
   WHERE q.id=$1 AND r.reporter_id=$2 FOR UPDATE OF r`,[id,user]);
  if(!rows[0]) throw notFound();
  const question=(await db.query('SELECT answer FROM report_questions WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(question.answer===answer) return;
  if(rows[0].status!=='pending'||question.answer!==null) throw conflict();
  await db.query('UPDATE report_questions SET answer=$2,answered_at=now() WHERE id=$1',[id,answer]);
  await db.query('UPDATE reports SET version=version+1 WHERE id=$1',[rows[0].id]);
 });
}
