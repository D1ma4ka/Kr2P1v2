import type {FastifyInstance,FastifyRequest} from 'fastify';
import type pg from 'pg';
import * as s from '../http/schemas.js';
import {requireSection,type AdminPrincipal} from './access.js';
import {confirmAdmin,type Credentials} from './auth.js';
import {proofFields} from './team-routes.js';
import {configurationHistory,platformState,saveSettings,type ChangeSettings} from './platform-settings.js';
import {adminAnnouncements,announcementHistory,announcementKinds,announcementPreference,saveAnnouncement,userAnnouncements,type Announcement} from './announcements.js';
import {activityAnalytics} from './activity-analytics.js';
import type {PeriodQuery} from './analytics.js';
import {androidUpdateSchema} from './android-update.js';

const bool={type:'boolean'};
const limit={type:'integer',minimum:0,maximum:999999999};
const text=(maxLength:number)=>({type:'string',minLength:1,maxLength,pattern:'\\S'});
const reason=text(1000);
const configuration={social:bool,pets:bool,nearby:bool,minimum:limit,recommended:limit};
const specificFeatures={catalogSubmissions:bool,shopSales:bool,comments:bool,companionInvites:bool,organizationFollows:bool,tasteCompatibility:bool,experienceTraining:bool,homeWidgets:bool,petExpressions:bool,customerSupport:bool,helpCenter:bool,businessMenuQr:bool,businessTv:bool,businessMenuImport:bool,businessNetworks:bool,businessScheduling:bool,businessMenuDesign:bool,businessReports:bool,businessTrials:bool,businessPos:bool};
export const clientConfiguration=s.object({version:s.version,...configuration,...specificFeatures,androidUpdate:androidUpdateSchema,maintenance:bool});

export function platformRoutes(app:FastifyInstance,path:string,pool:pg.Pool,key:Buffer,timezone:string,allowTest:boolean,
 current:(request:FastifyRequest)=>Promise<AdminPrincipal>,periodSchema:ReturnType<typeof s.object>,flushMeasurements:()=>Promise<void>) {
 const hidden={hide:true};
 app.get<{Querystring:PeriodQuery}>(path+'/analytics/detail',{schema:{...hidden,querystring:periodSchema}},async req=>{
  const actor=await current(req);
  requireSection(actor,'analytics');
  await flushMeasurements();
  return activityAnalytics(pool,actor.role,timezone,allowTest,req.query);
 });
 app.get(path+'/settings',{schema:hidden},async req=>{
  requireSection(await current(req),'settings');
  return configurationHistory(pool);
 });
 app.post<{Body:Credentials&{version:number;reason:string;settings:ChangeSettings|{undoTo:number}}}>(path+'/settings',{
  schema:{...hidden,body:s.object({...proofFields,version:s.version,reason,
   settings:{oneOf:[s.object({...configuration,...specificFeatures,androidUpdate:androidUpdateSchema},Object.keys(configuration)),s.object({undoTo:s.version})]}})}},async req=>{
  const actor=await current(req);
  requireSection(actor,'settings');
  await confirmAdmin(pool,key,req.ip,actor,req.body);
  return saveSettings(pool,actor,req.body.version,req.body.reason,req.body.settings);
 });
 app.get(path+'/announcements',{schema:hidden},async req=>{
  requireSection(await current(req),'announcements');
  return adminAnnouncements(pool);
 });
 app.get<{Params:{id:string}}>(path+'/announcements/:id/history',{schema:{...hidden,params:s.idParams}},async req=>{
  requireSection(await current(req),'announcements');
  return announcementHistory(pool,req.params.id);
 });
 const announcementData={...proofFields,version:{...s.version,minimum:0},title:text(140),body:text(3500),required:bool,
  audience:{type:'string',enum:['all','verified','recent']},state:{type:'string',enum:['draft','published','cancelled']},
  startsAt:s.timestamp,endsAt:{anyOf:[s.timestamp,{type:'null'}]}};
 app.put<{Params:{id:string};Body:Announcement&Credentials}>(path+'/announcements/:id',{schema:{...hidden,params:s.idParams,
  body:s.object({...announcementData,kind:{type:'string',enum:announcementKinds}},Object.keys(announcementData))}},async req=>{
    const actor=await current(req);
    requireSection(actor,'announcements');
    await confirmAdmin(pool,key,req.ip,actor,req.body);
    return saveAnnouncement(pool,actor,req.params.id,req.body);
 });
}

export function clientSettingsRoutes(app:FastifyInstance,pool:pg.Pool) {
 app.get('/v1/client-settings',{schema:{response:{...s.errors,200:clientConfiguration}}},()=>platformState(pool));
}

export function clientAnnouncementRoutes(app:FastifyInstance,pool:pg.Pool) {
 const preference=s.object({enabled:bool});
 const item=s.object({id:s.uuid,title:text(140),body:text(3500),required:bool,startsAt:s.timestamp});
 const secured={security:[{bearerAuth:[]}]};
 app.get('/v1/me/platform-announcements',{schema:{...secured,response:{...s.errors,200:s.object({items:{type:'array',items:item}})}}},
  req=>userAnnouncements(pool,req.userId));
 app.get('/v1/me/platform-announcement-preference',{schema:{...secured,response:{...s.errors,200:preference}}},
  req=>announcementPreference(pool,req.userId));
 app.put<{Body:{enabled:boolean}}>('/v1/me/platform-announcement-preference',{schema:{...secured,body:preference,response:{...s.errors,200:preference}}},
  req=>announcementPreference(pool,req.userId,req.body.enabled));
}
