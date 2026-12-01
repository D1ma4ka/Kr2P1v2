import type {FastifyInstance} from 'fastify';
import type pg from 'pg';
import * as s from '../http/schemas.js';
import * as r from './repository.js';

const kind = {type:'string',enum:r.kinds};
const preferences = s.object({news:{type:'boolean'},events:{type:'boolean'},updates:{type:'boolean'}});
const status = s.object({
 followerCount:{type:'integer',minimum:0},verifiedOrganization:{type:'boolean'},following:{type:'boolean'},preferences:{anyOf:[preferences,{type:'null'}]},
});
const subscription = s.object({
 id:s.uuid,name:{type:'string'},city:s.nullableText(120),type:{type:'string'},description:s.nullableText(4000),
 imageAssetId:{anyOf:[s.uuid,{type:'null'}]},followedAt:s.timestamp,
});
export const publication = s.object({
 id:s.uuid,kind,organizationId:s.uuid,organizationName:{type:'string'},
 type:{type:'string',enum:['event','menu','position','news','position_update','menu_update']},title:{type:'string'},description:s.nullableText(4000),
 imageAssetId:{anyOf:[s.uuid,{type:'null'}]},verifiedOrganization:{type:'boolean'},
 startsAt:{anyOf:[s.timestamp,{type:'null'}]},createdAt:s.timestamp,
});
export async function organizationRoutes(app: FastifyInstance,pool: pg.Pool,allowTest: boolean) {
 const secure = {security:[{bearerAuth:[]}],response:s.errors};
 const params = s.object({kind,id:s.uuid});
 const response = {...s.errors,200:status};
 const url = '/v1/organizations/:kind/:id/subscription';
 for (const method of ['GET','PUT','DELETE'] as const) app.route<{Params:{kind:r.Kind;id:string}}>({
  method,url,schema:{...secure,params,response},handler:req=>{
   const {kind,id} = req.params;
   return method === 'GET' ? r.subscriptionStatus(pool,req.userId,kind,id,allowTest)
    : r.change(pool,req.userId,kind,id,allowTest,method === 'PUT' ? 'follow' : 'unfollow');
  },
 });
 app.put<{Params:{kind:r.Kind;id:string};Body:r.Preferences}>(url+'/preferences',{
  schema:{...secure,params,response,body:preferences},
 },req=>r.change(pool,req.userId,req.params.kind,req.params.id,allowTest,req.body));
 app.get<{Querystring:r.OrganizationPage}>('/v1/me/subscriptions',{
  schema:{...secure,querystring:s.object({...s.pageQuery.properties,kind,q:{type:'string',maxLength:120}},['kind']),
   response:{...s.errors,200:s.page(subscription)}},
 },req=>r.subscriptions(pool,req.userId,req.query,allowTest));
 app.get('/v1/me/organization-notifications',{
  schema:{...secure,response:{...s.errors,200:s.object({items:{type:'array',items:publication}})}},
 },req=>r.inbox(pool,req.userId,allowTest));
 const setting = s.object({enabled:{type:'boolean'}});
 const settingPath = '/v1/me/organization-notification-settings';
 app.get(settingPath,{schema:{...secure,response:{...s.errors,200:setting}}},
  req=>r.notificationSetting(pool,req.userId));
 app.put<{Body:{enabled:boolean}}>(settingPath,{schema:{...secure,body:setting,response:{...s.errors,200:setting}}},
  req=>r.notificationSetting(pool,req.userId,req.body.enabled));
}
