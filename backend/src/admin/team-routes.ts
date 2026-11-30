import type {FastifyInstance,FastifyRequest} from 'fastify';
import type pg from 'pg';
import * as s from '../http/schemas.js';
import {ApiError} from '../http/errors.js';
import {type AdminPrincipal,type AdminRole,requireSection,roles} from './access.js';
import {confirmAdmin,type Credentials} from './auth.js';
import {changeTeam,finishSetup,inviteAdmin,setupOptions,teamMembers} from './team.js';

export const proofFields = {password:{type:'string',minLength:1,maxLength:128},code:{type:'string',pattern:'^[0-9]{6}$'}};
const login = {type:'string',pattern:'^[a-z0-9][a-z0-9_.-]{2,47}$'};
const role = {type:'string',enum:roles};
const token = {type:'string',pattern:'^[A-Za-z0-9_-]{43}$'};
const action = {type:'string',enum:['role','revoke','recover','restore','cancel']};

export function teamRoutes(app:FastifyInstance,path:string,pool:pg.Pool,key:Buffer,current:(request:FastifyRequest)=>Promise<AdminPrincipal>) {
  app.get(path+'/team',{schema:{hide:true}},async request=>{
    requireSection(await current(request),'team');
    return teamMembers(pool);
  });
  app.post<{Body:Credentials & {login:string;role:AdminRole}}>(path+'/team/invite',{schema:{hide:true,
    body:s.object({...proofFields,login,role})}},async request=>{
    const actor = await current(request);
    requireSection(actor,'team');
    await confirmAdmin(pool,key,request.ip,actor,request.body);
    return inviteAdmin(pool,key,actor,request.body.login,request.body.role);
  });
  app.post<{Params:{login:string};Body:Credentials & {action:Parameters<typeof changeTeam>[4];role?:AdminRole}}>(
    path+'/team/:login/access',{schema:{hide:true,params:s.object({login}),
      body:s.object({...proofFields,action,role},['password','code','action'])}},async request=>{
    const actor = await current(request);
    requireSection(actor,'team');
    const {action,role} = request.body;
    if ((action === 'role') !== (role !== undefined))
      throw new ApiError(422,'ROLE_REQUIRED','Выберите роль для изменения доступа');
    await confirmAdmin(pool,key,request.ip,actor,request.body);
    return changeTeam(pool,key,actor,request.params.login,action,role);
  });
  app.post<{Body:{token:string}}>(path+'/setup/options',{schema:{hide:true,body:s.object({token})}},
    request=>setupOptions(pool,key,request.ip,request.body.token));
  app.post<{Body:Credentials & {token:string}}>(path+'/setup/finish',{schema:{hide:true,
    body:s.object({...proofFields,password:{...proofFields.password,minLength:16},token})}},async (request,reply)=>{
    await finishSetup(pool,key,request.ip,request.body.token,request.body.password,request.body.code);
    return reply.code(204).send();
  });
}
