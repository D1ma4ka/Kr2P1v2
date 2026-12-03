import {platformState} from '../admin/platform-settings.js';
import {analyticsRoutes} from './analytics.js';
import {communicationRoutes} from './communications.js';
import {posRoutes} from './pos.js';
import {businessReportRoutes} from './reports.js';
import {menuDesignRoutes} from './menu-design.js';
import {schedulingRoutes} from './scheduling.js';
import {networkRoutes} from './networks.js';
import {menuImportRoutes} from './menu-import.js';
import {menuTvRoutes} from './menu-tv.js';
import {menuQrRoutes,qrStudioOrigin} from './menu-qr.js';
import {publicMenus} from './public-menu.js';
import type {MediaService} from '../media/service.js';
import {imageRoutes} from './images.js';
import {workspaceRoutes} from './workspace.js';
import {readFile} from 'node:fs/promises';
import type {FastifyInstance,FastifyReply,FastifyRequest} from 'fastify';
import type pg from 'pg';
import type {AccountMailer} from '../mail/accounts.js';
import {Accounts} from '../identity/accounts.js';
import {authenticate,tokenHash} from '../identity/sessions.js';
import {ApiError} from '../http/errors.js';
import * as s from '../http/schemas.js';
import {kinds,type Kind} from '../organizations/repository.js';
import {accessibleOrganizations,acceptInvitation,cancelInvitation,changeStaff,invite,resolveTransfer,roles,
 searchOrganizations,staff,startTransfer,workspace,type Identity,type StaffRole} from './access.js';
import {myClaims,submitClaim,type Claim} from './claims.js';

export const text=(maxLength:number)=>({type:'string',minLength:1,maxLength,pattern:'\\S'});
export const nullable=(value:object)=>({anyOf:[value,{type:'null'}]});
export const organizationKind={type:'string',enum:kinds};
export const orgParams={kind:organizationKind,id:s.uuid};
const email={type:'string',format:'email',maxLength:254};
const role={type:'string',enum:['manager','editor']};
const noContent=(reply:FastifyReply)=>reply.code(204).send();
const base='/business/api';
const orgPath=base+'/organizations/:kind/:id';
const assetRoot=new URL(import.meta.url.includes('/dist/')?'../../../business/':'../../business/',import.meta.url);

export async function businessRoutes(app:FastifyInstance,pool:pg.Pool,mail:AccountMailer,origin:string,allowTest:boolean,media?:MediaService) {
 const accounts=new Accounts(pool,mail);
 const secure=origin.startsWith('https:');
 const cookieName=secure?'__Host-KraPivaBusiness':'KraPivaBusiness';
 const cookie=(req:FastifyRequest)=>req.headers.cookie?.split(';').map(part=>part.trim())
  .find(part=>part.startsWith(cookieName+'='))?.slice(cookieName.length+1);
 const current=(req:FastifyRequest)=>authenticate(pool,`Bearer ${cookie(req)??''}`,'business');
 const setCookie=(reply:FastifyReply,value:string,maxAge:number)=>reply.header('Set-Cookie',
  `${cookieName}=${value}; Path=${secure?'/':'/business'}; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${secure?'; Secure':''}`);
 const hide={hide:true};
 const secured={...hide,params:s.object(orgParams)};
 const owners=['owner'] as const;
 workspaceRoutes(app,pool,allowTest,current,orgPath);
 imageRoutes(app,pool,allowTest,current,orgPath,media);
 publicMenus(app,pool,allowTest,origin);
 menuQrRoutes(app,pool,allowTest,origin,orgPath,current,media);
 menuImportRoutes(app,pool,allowTest,orgPath,current);
 networkRoutes(app,pool,allowTest,orgPath,current);
 schedulingRoutes(app,pool,allowTest,orgPath,current);
 menuDesignRoutes(app,pool,allowTest,orgPath,current,media);
 businessReportRoutes(app,pool,allowTest,orgPath,current);
 posRoutes(app,pool,allowTest,orgPath,current);
 menuTvRoutes(app,pool,allowTest,origin,orgPath,await readFile(new URL('tv.html',assetRoot)),current,media);
 communicationRoutes(app,pool,allowTest,current,orgPath);
 analyticsRoutes(app,pool,allowTest,current,orgPath);
 app.addHook('onRequest',async(req,reply)=>{
  reply.header('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  reply.header('Cross-Origin-Resource-Policy','same-origin');
  if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.headers.origin!==origin)
   throw new ApiError(403,'WRONG_ORIGIN','Откройте кабинет по его настроенному адресу');
 });
 for(const [url,file,type] of [
  ['/business','index.html','text/html'],
  ['/business/','index.html','text/html'],
  ['/business/app.js','app.js','text/javascript'],
  ['/business/workspace.js','workspace.js','text/javascript'],
  ['/business/communications.js','communications.js','text/javascript'],
  ['/business/analytics.js','analytics.js','text/javascript'],
  ['/business/reports.js','reports.js','text/javascript'],
  ['/business/pos.js','pos.js','text/javascript'],
  ['/business/style.css','style.css','text/css'],
  ['/business/tv.js','tv.js','text/javascript'],
  ['/business/menu-import.js','menu-import.js','text/javascript'],
  ['/business/networks.js','networks.js','text/javascript'],
  ['/business/tv.css','tv.css','text/css'],
  ['/business/menu-design.css','menu-design.css','text/css'],
  ['/business/menu-design.js','menu-design.js','text/javascript'],
 ] as const) {
  const bytes=await readFile(new URL(file,assetRoot));
  app.get(url,{schema:hide},(_req,reply)=>reply.type(type+'; charset=utf-8').send(bytes));
 }

 app.post<{Body:{identifier:string;password:string}}>(base+'/login',{schema:{...hide,body:s.object({
  identifier:{type:'string',minLength:3,maxLength:254,pattern:'^[^\\s]+$'},password:{type:'string',minLength:1,maxLength:128},
 })}},async(req,reply)=>{
  const {identifier,password}=req.body;
  await accounts.budget(req.ip,identifier.replace(/^@/,''),'login');
  const token=await accounts.businessLogin(identifier,password);
  setCookie(reply,token,8*3600);
  return noContent(reply);
 });
 app.post(base+'/logout',{schema:hide},async(req,reply)=>{
  const token=cookie(req);
  if(token&&/^[A-Za-z0-9_-]{43}$/.test(token))
   await pool.query("UPDATE sessions SET revoked_at=now() WHERE token_hash=$1 AND audience='business' AND revoked_at IS NULL",[tokenHash(token)]);
  setCookie(reply,'',0);
  return noContent(reply);
 });
 app.get(base+'/organizations',{schema:hide},async req=>{
  const user=await current(req);
  const [organizations,settings]=await Promise.all([accessibleOrganizations(pool,user,allowTest),platformState(pool)]);
  return {...organizations,images:!!media,qr:secure,qrStudio:settings.businessMenuQr&&!!qrStudioOrigin(origin,allowTest),
    tv:settings.businessTv&&!!qrStudioOrigin(origin,allowTest),menuImport:settings.businessMenuImport,networks:settings.businessNetworks,scheduling:settings.businessScheduling,menuDesign:settings.businessMenuDesign,reports:settings.businessReports,pos:settings.businessPos};
 });
 app.get<{Querystring:{kind:Kind;q:string}}>(base+'/directory',{schema:{...hide,querystring:s.object({kind:organizationKind,q:text(120)})}},
  async req=>{
   await current(req);
   return searchOrganizations(pool,req.query.kind,req.query.q,allowTest);
  });
 if(media) app.post<{Body:Buffer}>(base+'/claim-evidence',{schema:hide,bodyLimit:8*1024*1024},async(req,reply)=>{
  if(!Buffer.isBuffer(req.body)) throw new ApiError(415,'INVALID_IMAGE','Выберите файл JPEG, PNG или WebP');
  const contentType=req.headers['content-type']!.split(';')[0]!;
  return reply.code(201).send(await media.uploadClaimEvidence(await current(req),req.body,contentType));
 });
 app.get(base+'/claims',{schema:hide},async req=>myClaims(pool,await current(req)));
 app.post<{Body:Claim}>(base+'/claims',{schema:{...hide,body:s.object({kind:organizationKind,organizationId:nullable(s.uuid),
  name:text(200),city:text(120),contact:text(254),evidence:text(3000),evidenceImageId:nullable(s.uuid)},
  ['kind','organizationId','name','city','contact','evidence'])}},async(req,reply)=>
  reply.code(201).send(await submitClaim(pool,await current(req),req.body,allowTest)));
 app.get<{Params:Identity}>(orgPath+'/staff',{schema:secured},async req=>{
  const user=await current(req);
  return workspace(pool,req.params,user,allowTest,roles,(db,id,role)=>staff(db,id,user,role));
 });
 app.post<{Params:Identity;Body:{email:string;role:StaffRole}}>(orgPath+'/invitations',{schema:{...secured,
  body:s.object({email,role})}},async req=>{
  const user=await current(req);
  return workspace(pool,req.params,user,allowTest,owners,(db,id)=>invite(db,id,user,req.body.email,req.body.role));
 });
 app.delete<{Params:Identity&{invitationId:string}}>(orgPath+'/invitations/:invitationId',{
  schema:{...hide,params:s.object({...orgParams,invitationId:s.uuid})}},async(req,reply)=>{
  const user=await current(req);
  await workspace(pool,req.params,user,allowTest,owners,(db,id)=>cancelInvitation(db,id,user,req.params.invitationId));
  return noContent(reply);
 });
 app.post<{Body:{token:string}}>(base+'/invitations/accept',{schema:{...hide,body:s.object({
  token:{type:'string',pattern:'^[A-Za-z0-9_-]{43}$'},
 })}},async req=>acceptInvitation(pool,await current(req),req.body.token,allowTest));
 app.put<{Params:Identity&{userId:string};Body:{version:number;role:StaffRole|null}}>(orgPath+'/staff/:userId',{schema:{
  ...hide,params:s.object({...orgParams,userId:s.uuid}),body:s.object({version:s.version,role:nullable(role)}),
 }},async(req,reply)=>{
  const user=await current(req);
  await workspace(pool,req.params,user,allowTest,owners,
   (db,id)=>changeStaff(db,id,user,req.params.userId,req.body.version,req.body.role));
  return noContent(reply);
 });
 app.post<{Params:Identity;Body:{recipientId:string;version:number}}>(orgPath+'/transfer',{schema:{...secured,
  body:s.object({recipientId:s.uuid,version:s.version})}},async(req,reply)=>{
  const user=await current(req);
  await workspace(pool,req.params,user,allowTest,owners,
   (db,id,_role,version)=>startTransfer(db,id,user,version,req.body.recipientId,req.body.version));
  return noContent(reply);
 });
 app.put<{Params:Identity;Body:{accept:boolean}}>(orgPath+'/transfer',{schema:{...secured,
  body:s.object({accept:{type:'boolean'}})}},async(req,reply)=>{
  const user=await current(req);
  await workspace(pool,req.params,user,allowTest,roles,(db,id,_role,version)=>resolveTransfer(db,id,user,version,req.body.accept));
  return noContent(reply);
 });
}
