import type pg from 'pg';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import type {AdminPrincipal} from './access.js';
import {authorizeOperator,auditOperator} from './operator.js';
import {validateAndroidUpdate,type AndroidUpdate} from './android-update.js';

const featureColumns={catalogSubmissions:'catalog_submissions',shopSales:'shop_sales',comments:'comments',
 companionInvites:'companion_invites',organizationFollows:'organization_follows',tasteCompatibility:'taste_compatibility',experienceTraining:'experience_training',homeWidgets:'home_widgets',petExpressions:'pet_expressions',customerSupport:'customer_support',helpCenter:'help_center',businessMenuQr:'business_menu_qr',businessTv:'business_tv',businessMenuImport:'business_menu_import',businessNetworks:'business_networks',businessScheduling:'business_scheduling',businessMenuDesign:'business_menu_design',businessReports:'business_reports',businessTrials:'business_trials',businessPos:'business_pos'} as const;
export type PlatformFeature=keyof typeof featureColumns;
type FeatureSettings=Record<PlatformFeature,boolean>;
type CoreSettings={social:boolean;pets:boolean;nearby:boolean;minimum:number;recommended:number};
export type PlatformSettings=CoreSettings&FeatureSettings&{version:number;androidUpdate:AndroidUpdate|null};
export type ChangeSettings=CoreSettings&Partial<FeatureSettings>&{androidUpdate?:AndroidUpdate|null};
const columns=`s.version,s.social,s.pets,s.nearby,s.minimum,s.recommended,
 s.catalog_submissions AS "catalogSubmissions",s.shop_sales AS "shopSales",s.comments,
 s.companion_invites AS "companionInvites",s.organization_follows AS "organizationFollows", s.taste_compatibility AS "tasteCompatibility",
 s.experience_training AS "experienceTraining",s.home_widgets AS "homeWidgets",s.pet_expressions AS "petExpressions",s.customer_support AS "customerSupport",s.android_update AS "androidUpdate",s.help_center AS "helpCenter",s.business_menu_qr AS "businessMenuQr",s.business_tv AS "businessTv",s.business_menu_import AS "businessMenuImport",s.business_networks AS "businessNetworks",s.business_scheduling AS "businessScheduling",s.business_menu_design AS "businessMenuDesign",s.business_reports AS "businessReports",s.business_trials AS "businessTrials",s.business_pos AS "businessPos"`;
const platformEntity='00000000-0000-4000-8000-000000000001';

export async function platformState(db:pg.Pool|pg.PoolClient) {
 const {rows}=await db.query<PlatformSettings&{maintenance:boolean}>(`SELECT ${columns},m.enabled AS maintenance
  FROM platform_settings s CROSS JOIN platform_maintenance m WHERE m.singleton ORDER BY s.version DESC LIMIT 1`);
 if (!rows[0]) throw new ApiError(503,'UNAVAILABLE','Настройки платформы временно недоступны');
 return rows[0];
}

export async function configurationHistory(db:pg.Pool) {
 const {rows}=await db.query(`SELECT ${columns},s.created_at AS "createdAt" FROM platform_settings s ORDER BY s.version DESC LIMIT 20`);
 return {items:rows};
}

export function saveSettings(pool:pg.Pool,actor:AdminPrincipal,expected:number,reason:string,input:ChangeSettings|{undoTo:number}) {
 return transaction(pool,async db=>{
  await authorizeOperator(db,actor,'settings');
  await db.query('SELECT pg_advisory_xact_lock(220034)');
  const {maintenance:ignored,...before}=await platformState(db);
  if (before.version!==expected) throw conflict();
  const submitted='undoTo' in input
   ? (await db.query<PlatformSettings>(`SELECT ${columns} FROM platform_settings s WHERE s.version=$1`,[input.undoTo])).rows[0] : input;
  if (!submitted) throw notFound();
  const settings={...before,...submitted};
  if ('undoTo' in input && input.undoTo>=before.version) throw conflict();
  if (settings.recommended<settings.minimum)
   throw new ApiError(422,'VERSION_ORDER','Рекомендуемая версия должна быть не ниже минимальной');
  if(settings.androidUpdate) validateAndroidUpdate(settings.androidUpdate,settings.minimum,settings.recommended);
  const {rows}=await db.query<PlatformSettings>(`INSERT INTO platform_settings AS s(version,social,pets,nearby,minimum,recommended,
   catalog_submissions,shop_sales,comments,companion_invites,organization_follows,taste_compatibility,experience_training,home_widgets,pet_expressions,customer_support,android_update,help_center,business_menu_qr,business_tv,business_menu_import,business_networks,business_scheduling,business_menu_design,business_reports,business_trials,business_pos)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27) RETURNING ${columns}`,
  [before.version+1,settings.social,settings.pets,settings.nearby,settings.minimum,settings.recommended,
   settings.catalogSubmissions,settings.shopSales,settings.comments,settings.companionInvites,settings.organizationFollows,settings.tasteCompatibility,settings.experienceTraining,settings.homeWidgets,settings.petExpressions,settings.customerSupport,settings.androidUpdate,settings.helpCenter,settings.businessMenuQr,settings.businessTv,settings.businessMenuImport,settings.businessNetworks,settings.businessScheduling,settings.businessMenuDesign,settings.businessReports,settings.businessTrials,settings.businessPos]);
  const after=rows[0]!;
  await auditOperator(db,actor,{action:'undoTo' in input?'platform.settings.rollback':'platform.settings.save',
   type:'platform',id:platformEntity,reason:reason.trim(),before,after});
  return after;
 });
}

export async function requirePlatformFeature(db:pg.PoolClient,feature:PlatformFeature) {
 const column=featureColumns[feature];
 const {rows:[current]}=await db.query<{enabled:boolean}>(`SELECT ${column} AS enabled FROM platform_settings ORDER BY version DESC LIMIT 1`);
 if(!current?.enabled) throw new ApiError(503,'FEATURE_UNAVAILABLE','Это действие временно недоступно');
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
