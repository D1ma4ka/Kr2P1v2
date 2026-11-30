import type pg from 'pg';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import type {AdminPrincipal} from './access.js';
import {authorizeOperator,auditOperator} from './operator.js';

export type PlatformSettings = {version:number;social:boolean;pets:boolean;nearby:boolean;minimum:number;recommended:number};
export type ChangeSettings = Omit<PlatformSettings,'version'>;
const columns='version,social,pets,nearby,minimum,recommended';
const platformEntity='00000000-0000-4000-8000-000000000001';

export async function platformState(db:pg.Pool|pg.PoolClient) {
 const {rows}=await db.query<PlatformSettings&{maintenance:boolean}>(`SELECT s.version,s.social,s.pets,s.nearby,s.minimum,s.recommended,m.enabled AS maintenance
  FROM platform_settings s CROSS JOIN platform_maintenance m WHERE m.singleton ORDER BY s.version DESC LIMIT 1`);
 if (!rows[0]) throw new ApiError(503,'UNAVAILABLE','Настройки платформы временно недоступны');
 return rows[0];
}

export async function configurationHistory(db:pg.Pool) {
 const {rows}=await db.query(`SELECT ${columns},created_at AS "createdAt" FROM platform_settings ORDER BY version DESC LIMIT 20`);
 return {items:rows};
}

export function saveSettings(pool:pg.Pool,actor:AdminPrincipal,expected:number,reason:string,input:ChangeSettings|{undoTo:number}) {
 return transaction(pool,async db=>{
  await authorizeOperator(db,actor,'settings');
  await db.query('SELECT pg_advisory_xact_lock(220034)');
  const {maintenance:ignored,...before}=await platformState(db);
  if (before.version!==expected) throw conflict();
  const settings='undoTo' in input
   ? (await db.query<PlatformSettings>(`SELECT ${columns} FROM platform_settings WHERE version=$1`,[input.undoTo])).rows[0] : input;
  if (!settings) throw notFound();
  if ('undoTo' in input && input.undoTo>=before.version) throw conflict();
  if (settings.recommended<settings.minimum)
   throw new ApiError(422,'VERSION_ORDER','Рекомендуемая версия должна быть не ниже минимальной');
  const {rows}=await db.query<PlatformSettings>(`INSERT INTO platform_settings(version,social,pets,nearby,minimum,recommended)
   VALUES($1,$2,$3,$4,$5,$6) RETURNING ${columns}`,
  [before.version+1,settings.social,settings.pets,settings.nearby,settings.minimum,settings.recommended]);
  const after=rows[0]!;
  await auditOperator(db,actor,{action:'undoTo' in input?'platform.settings.rollback':'platform.settings.save',
   type:'platform',id:platformEntity,reason:reason.trim(),before,after});
  return after;
 });
}

export function guardClient(route:string,header:string|string[]|undefined,state:PlatformSettings) {
 const version=typeof header==='string' && /^[0-9]{1,9}$/.test(header) ? Number(header) : 0;
 if (state.minimum>version)
  throw new ApiError(426,'CLIENT_UPDATE_REQUIRED','Обновите приложение KraPiva до поддерживаемой версии');
 const social=['/v1/social/','/v1/friends','/v1/friend-requests','/v1/feed','/v1/organizations/','/v1/me/subscriptions',
  '/v1/me/reaction-notifications','/v1/me/organization-notifications'];
 if (!state.social&&social.some(prefix=>route.startsWith(prefix)) ||
     !state.pets&&route.startsWith('/v1/pets/') ||
     !state.nearby&&['/v1/nearby-finds','/v1/discover/nearby'].some(prefix=>route.startsWith(prefix)))
  throw new ApiError(503,'FEATURE_UNAVAILABLE','Этот раздел временно отключён');
}
