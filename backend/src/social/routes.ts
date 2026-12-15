import type {FastifyInstance} from 'fastify';
import type pg from 'pg';
import * as s from '../http/schemas.js';
import {checkin as diaryCheckin} from '../checkins/routes.js';
import {publication} from '../organizations/routes.js';
import {discover} from './discovery.js';
import * as r from './repository.js';
import {tasteRoutes} from './taste-routes.js';
const count={type:'integer',minimum:0};
const person={userId:s.uuid,displayName:{type:'string'},handle:s.handle,createdAt:s.timestamp};
const request={id:s.uuid,fromUserId:s.uuid,toUserId:s.uuid,status:{type:'string',enum:['pending','accepted','rejected','cancelled']},createdAt:s.timestamp};
const query={limit:{type:'string',pattern:'^(?:[1-9]|[1-4][0-9]|50)$'},cursor:{type:'string',maxLength:2048,pattern:'^[A-Za-z0-9_-]+$'}};
const nullableUuid={anyOf:[s.uuid,{type:'null'}]};
const reactionType={type:'string',enum:r.reactionTypes};
const socialCheckin=s.object({...diaryCheckin.properties,displayName:{type:'string'},handle:s.handle,
 avatarAssetId:nullableUuid, likeCount:count,commentCount:count,liked:{type:'boolean'},
 reactionCount:count,reactionCounts:s.object(Object.fromEntries(r.reactionTypes.map(type=>[type,count]))),
 ownReaction:{anyOf:[reactionType,{type:'null'}]},
 commentPreview:{anyOf:[s.object({displayName:{type:'string'},handle:s.handle,body:{type:'string'}}),{type:'null'}]},
});
const comment=s.object({id:s.uuid,userId:s.uuid,displayName:{type:'string'},handle:s.handle,checkinId:s.uuid,body:{type:'string'},createdAt:s.timestamp});
export async function socialRoutes(app:FastifyInstance,pool:pg.Pool,allowTest:boolean){
 tasteRoutes(app,pool);
 const secure={security:[{bearerAuth:[]}],response:s.errors};
 app.get<{Querystring:r.PageQuery}>('/v1/me/blocks',{
  schema:{...secure,querystring:s.object(query,[]),response:{...s.errors,200:s.page(s.object(person))}}
 },req=>r.blockedUsers(pool,req.userId,req.query));
 for(const method of ['PUT','DELETE'] as const)app.route<{Params:{id:string}}>({
  method,url:'/v1/me/blocks/:id',schema:{...secure,params:s.idParams,response:{...s.errors,204:{type:'null'}}},
  handler:async(req,reply)=>{
   await r.setBlock(pool,req.userId,req.params.id,method==='PUT');
   return reply.code(204).send();
  }
 });
 app.get<{Querystring:r.PageQuery}>('/v1/users',{schema:{...secure,querystring:s.object({...query,q:{type:'string',minLength:2,maxLength:80}},[]),
  response:{...s.errors,200:s.page(s.object({...person,avatarAssetId:nullableUuid,mutualFriends:count,
   friends:{type:'boolean'},incomingId:nullableUuid,outgoingId:nullableUuid}))}}},req=>discover(pool,req.userId,req.query));
 app.get<{Params:{id:string}}>('/v1/users/:id/relationship',{schema:{...secure,params:s.idParams,response:{...s.errors,200:s.object({friends:{type:'boolean'},incomingId:nullableUuid,outgoingId:nullableUuid})}}},req=>r.relationship(pool,req.userId,req.params.id));
 app.put<{Params:{id:string};Body:{userId:string}}>('/v1/friend-requests/:id',{schema:{...secure,params:s.idParams,body:s.object({userId:s.uuid}),response:{...s.errors,200:s.object(request)}}},req=>r.requestFriend(pool,req.userId,req.params.id,req.body.userId));
 app.put<{Params:{id:string};Body:{status:'accepted'|'rejected'|'cancelled'}}>('/v1/friend-requests/:id/decision',{schema:{...secure,params:s.idParams,body:s.object({status:{type:'string',enum:['accepted','rejected','cancelled']}}),response:{...s.errors,200:s.object(request)}}},req=>r.decide(pool,req.userId,req.params.id,req.body.status));
 app.delete<{Params:{id:string}}>('/v1/friends/:id',{schema:{...secure,params:s.idParams,response:{...s.errors,204:{type:'null'}}}},async(req,reply)=>{await r.removeFriend(pool,req.userId,req.params.id);return reply.code(204).send();});
 for(const requests of [false,true])app.get<{Querystring:r.PageQuery}>(requests?'/v1/friend-requests':'/v1/friends',{schema:{...secure,querystring:s.object(requests?{...query,direction:{type:'string',enum:['incoming']}}:{...query,q:{type:'string',maxLength:80}},[]),response:{...s.errors,200:s.page(s.object(requests?{...person,...request}:{...person,avatarAssetId:nullableUuid}))}}},req=>r.connections(pool,req.userId,req.query,requests));
 app.get<{Querystring:r.PageQuery}>('/v1/feed',{schema:{...secure,querystring:s.object(query,[]),response:{...s.errors,200:s.page(socialCheckin)}}},req=>r.feed(pool,req.userId,req.query));
 app.get<{Querystring:r.ActivityQuery}>('/v1/feed/activity',{
  schema:{...secure,querystring:s.object({...query,scope:{type:'string',enum:['all','friends','subscriptions','breweries']}},[]),
   response:{...s.errors,200:s.page(s.object({checkin:{anyOf:[socialCheckin,{type:'null'}]},
    publication:{anyOf:[publication,{type:'null'}]}}))}},
 },req=>r.activity(pool,req.userId,req.query,allowTest));
 app.get<{Params:{id:string};Querystring:r.PageQuery}>('/v1/users/:id/checkins',{schema:{...secure,params:s.idParams,querystring:s.object(query,[]),response:{...s.errors,200:s.page(socialCheckin)}}},req=>r.feed(pool,req.userId,req.query,req.params.id));
 app.get<{Params:{id:string}}>('/v1/users/:id/statistics',{schema:{...secure,params:s.idParams,response:{...s.errors,200:s.object({scope:{type:'string',const:'visible_to_viewer'},totalCheckins:count,uniquePositions:count,ratedCheckins:count,averageRating:{anyOf:[{type:'number'},{type:'null'}]}})}}},req=>r.publicStats(pool,req.userId,req.params.id));
 app.get<{Params:{id:string}}>('/v1/social/checkins/:id',{schema:{...secure,params:s.idParams,response:{...s.errors,200:socialCheckin}}},req=>r.checkin(pool,req.userId,req.params.id));
 for(const method of ['PUT','DELETE'] as const)app.route<{Params:{id:string}}>({method,url:'/v1/social/checkins/:id/like',schema:{...secure,params:s.idParams,response:{...s.errors,200:socialCheckin}},handler:req=>r.react(pool,req.userId,req.params.id,method==='PUT'?'like':null,false)});
 const reactionPath='/v1/social/checkins/:id/reaction';
 const reactionResponse={...s.errors,200:socialCheckin};
 app.put<{Params:{id:string};Body:{type:r.ReactionType}}>(reactionPath,{
  schema:{...secure,params:s.idParams,body:s.object({type:reactionType}),response:reactionResponse},
 },req=>r.react(pool,req.userId,req.params.id,req.body.type));
 app.delete<{Params:{id:string}}>(reactionPath,{
  schema:{...secure,params:s.idParams,response:reactionResponse},
 },req=>r.react(pool,req.userId,req.params.id,null));
 app.get<{Params:{id:string};Querystring:r.PageQuery}>('/v1/social/checkins/:id/reactions',{
  schema:{...secure,params:s.idParams,querystring:s.object(query,[]),response:{...s.errors,200:s.page(s.object({...person,type:reactionType}))}},
 },req=>r.reactors(pool,req.userId,req.params.id,req.query));
 const notification=s.object({checkinId:s.uuid,positionName:{type:'string'},count,createdAt:s.timestamp});
 app.get('/v1/me/reaction-notifications',{
  schema:{...secure,response:{...s.errors,200:s.object({items:{type:'array',items:notification}})}},
 },req=>r.reactionNotifications(pool,req.userId));
 const setting=s.object({enabled:{type:'boolean'}});
 const notificationSettings='/v1/me/reaction-notification-settings';
 app.get(notificationSettings,{schema:{...secure,response:{...s.errors,200:setting}}},
  req=>r.reactionNotificationSetting(pool,req.userId));
 app.put<{Body:{enabled:boolean}}>(notificationSettings,{
  schema:{...secure,body:setting,response:{...s.errors,200:setting}},
 },req=>r.reactionNotificationSetting(pool,req.userId,req.body.enabled));
 app.get<{Params:{id:string};Querystring:r.PageQuery}>('/v1/social/checkins/:id/comments',{schema:{...secure,params:s.idParams,querystring:s.object(query,[]),response:{...s.errors,200:s.page(comment)}}},req=>r.comments(pool,req.userId,req.params.id,req.query));
 const params=s.object({id:s.uuid,commentId:s.uuid});
 app.put<{Params:{id:string;commentId:string};Body:{body:string}}>('/v1/social/checkins/:id/comments/:commentId',{schema:{...secure,params,body:s.object({body:{type:'string',minLength:1,maxLength:2000}}),response:{...s.errors,200:comment}}},req=>r.addComment(pool,req.userId,req.params.id,req.params.commentId,req.body.body));
 app.delete<{Params:{id:string;commentId:string}}>('/v1/social/checkins/:id/comments/:commentId',{schema:{...secure,params,response:{...s.errors,204:{type:'null'}}}},async(req,reply)=>{await r.deleteComment(pool,req.userId,req.params.id,req.params.commentId);return reply.code(204).send();});
}
