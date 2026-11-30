import type pg from 'pg';
import {ApiError} from '../http/errors.js';
import {requireSection,type AdminPrincipal,type SectionId} from './access.js';
import {recordAdminAudit} from './audit.js';

export type PlatformOperator = string | AdminPrincipal;
type Connection = pg.Pool | pg.PoolClient;

export function consumerActor(actor:PlatformOperator) {
  return typeof actor === 'string' ? actor : null;
}

export function canEdit(actor:AdminPrincipal,section:SectionId) {
  if (actor.role === 'super_admin' || actor.role === 'administrator') return true;
  if (actor.role === 'moderator') return ['reports','corrections','proposals','users'].includes(section);
  if (actor.role === 'content_manager') return ['catalog','breweries','venues','events','badges'].includes(section);
  return false;
}

export async function authorizeOperator(db:Connection,actor:PlatformOperator,section:SectionId) {
  if (typeof actor === 'string') {
    const {rows} = await db.query("SELECT role FROM users WHERE id=$1 AND status='active'",[actor]);
    if (!['moderator','admin'].includes(rows[0]?.role))
      throw new ApiError(403,'FORBIDDEN','Требуется роль модератора');
    return rows[0].role as 'moderator'|'admin';
  }
  requireSection(actor,section);
  if (!canEdit(actor,section)) throw new ApiError(403,'FORBIDDEN','У вашей роли нет права на это действие');
  const {rows} = await db.query('SELECT role FROM admin_accounts WHERE id=$1 AND active FOR SHARE',[actor.id]);
  if (rows[0]?.role !== actor.role) throw new ApiError(403,'FORBIDDEN','Доступ изменился. Войдите снова');
  return actor.role;
}

type Change = {
  action:string;
  type:string;
  id:string;
  reason?:string;
  before?:object;
  after?:object;
};

export async function auditOperator(db:Connection,actor:PlatformOperator,change:Change) {
  const {action,type,id,reason,before,after} = change;
  if (typeof actor === 'string') {
    await db.query('INSERT INTO audit_events(actor_id,action,entity_type,entity_id,reason) VALUES($1,$2,$3,$4,$5)',
      [actor,action,type,id,reason??null]);
    return;
  }
  await recordAdminAudit(db,{actor,action,entity:{type,id},
    ...(reason ? {reason} : {}),...(before ? {before} : {}),...(after ? {after} : {})});
}
