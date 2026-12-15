import {businessSocialRoutes} from '../business/social.js';
import {clientAnnouncementRoutes} from '../admin/platform-routes.js';
import {activitySections} from '../admin/measurements.js';
import {accountDocuments} from '../legal/documents.js';
import {requestDeletion} from '../identity/deletion.js';
import {petRoutes} from '../pets/routes.js';
import {menuRoutes} from '../menus/routes.js';
import {nearbyFindsRoutes} from "../nearby-finds/routes.js";
import {discoveryRoutes} from '../discovery/routes.js';
import {badgeRoutes} from '../badges/routes.js';
import {venueRoutes} from '../venues/routes.js';
import {moderationRoutes} from '../moderation/routes.js';
import {organizationRoutes} from '../organizations/routes.js';
import {socialRoutes} from '../social/routes.js';
import {experienceRoutes} from '../experience/routes.js';
import {helpRoutes} from '../help/routes.js';
import {consumerSupportRoutes} from '../support/routes.js';
import {catalogRoutes} from '../catalog/routes.js';
import { mediaRoutes } from "../media/routes.js";
import type { MediaService } from "../media/service.js";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { authenticate, tokenHash } from "../identity/sessions.js";
import {diaryRoutes} from "../checkins/routes.js";
import * as s from "./schemas.js";
declare module "fastify" { interface FastifyRequest { userId: string; } }
import {profile,updateProfile,claimProfileHandle,type ProfileUpdate} from '../profiles/repository.js';
import {searchCities,searchCountries} from '../profiles/locations.js';
export async function foundationRoutes(app: FastifyInstance,pool: pg.Pool, media?: MediaService, environment='production',approval?:string) {
  app.decorateRequest("userId", "");
  app.addHook("onRequest",async request => { request.userId = await authenticate(pool,request.headers.authorization); });
  accountDocuments(app,pool,environment==='production',approval);
  if(media) app.register(async mediaApi=>mediaRoutes(mediaApi,media));
  const secure = { security: [{ bearerAuth: [] }], response: s.errors };
  app.post<{Body:{section:typeof activitySections[number]}}>('/v1/me/activity',{
    schema:{...secure,body:s.object({section:{type:'string',enum:activitySections}}),
      response:{...s.errors,204:{type:'null'}}},
  },async (req,reply)=>{
    req.usageEvent=`section_${req.body.section}`;
    return reply.code(204).send();
  });
  const ownProfile=s.object({...s.profileSchema.properties,searchable:{type:"boolean"}});
  app.get("/v1/me", { schema: { ...secure, response: { ...s.errors,200:ownProfile } } },async request => {
    return profile(pool,request.userId);
  });
  app.put<{Body:{handle:string}}>('/v1/me/handle',{schema:{...secure,
    body:s.object({handle:s.handleInput}),response:{...s.errors,200:ownProfile}}},async req=>{
    await claimProfileHandle(pool,req.userId,req.body.handle);
    return profile(pool,req.userId);
  });
  app.get<{Params:{id:string}}>("/v1/users/:id",{schema:{...secure,params:s.idParams,response:{...s.errors,200:s.profileSchema}}},
    request=>profile(pool,request.params.id,request.userId));
  app.post('/v1/me/profile-invitations',{schema:{...secure,response:{...s.errors,
    201:s.object({id:s.uuid})}}},async(req,reply)=>{
    const {rows:[invitation]}=await pool.query<{id:string}>(
      'INSERT INTO profile_invitations(inviter_id) VALUES($1) RETURNING id',[req.userId]);
    return reply.header('Cache-Control','no-store').code(201).send(invitation);
  });
  app.patch<{ Body: ProfileUpdate }>("/v1/me/profile", { schema: { ...secure,
    body:s.object({...s.profileFields,...s.extraProfileFields,version:s.version,searchable:{type:"boolean"},handle:s.handleInput},[...Object.keys(s.profileFields),'version']),
    response:{...s.errors,200:ownProfile} } },request=>updateProfile(pool,request.userId,request.body));
  const placeQuery={type:'string',maxLength:120};
  app.get<{Querystring:{q?:string}}>('/v1/me/profile/locations/countries',{schema:{...secure,
    querystring:s.object({q:placeQuery},[]),response:{...s.errors,200:s.countrySuggestions}}},
    request=>({items:searchCountries(request.query.q??'')}));
  app.get<{Querystring:{countryId:string;q?:string}}>('/v1/me/profile/locations/cities',{schema:{...secure,
    querystring:s.object({countryId:s.countryId,q:placeQuery},['countryId']),response:{...s.errors,200:s.citySuggestions}}},
    async request=>({items:await searchCities(request.query.countryId,request.query.q??'')}));
  app.post<{Body:{password:string; confirmed:boolean}}>('/v1/me/deletion-request',{
    schema:{...secure,body:s.object({password:{type:'string',minLength:1,maxLength:128},confirmed:{type:'boolean',enum:[true]}}),
      response:{...s.errors,202:s.object({eraseAfter:s.timestamp,message:{type:'string'}})}}},async(request,reply)=>{
    return reply.code(202).send(await requestDeletion(pool,{userId:request.userId},request.body.password));
  });
  app.delete("/v1/session", { schema:{...secure,response:{...s.errors,204:{type:'null'}}} },async(request,reply)=>{
    await pool.query("UPDATE sessions SET revoked_at=now() WHERE token_hash=$1",[tokenHash(request.headers.authorization!.slice(7))]);
    return reply.code(204).send();
  });
  await catalogRoutes(app,pool,environment!=='production');
  await petRoutes(app,pool,environment!=='production');
  await diaryRoutes(app,pool,environment!=='production');
  experienceRoutes(app,pool);
  consumerSupportRoutes(app,pool);
  helpRoutes(app,pool);
  await socialRoutes(app,pool,environment!=='production');
  await businessSocialRoutes(app,pool,environment!=='production');
  await organizationRoutes(app,pool,environment!=='production');
  await venueRoutes(app,pool,environment!=='production');
  await menuRoutes(app,pool,environment!=='production');
  await nearbyFindsRoutes(app,pool,environment!=="production");
  await badgeRoutes(app,pool);
  await discoveryRoutes(app,pool,environment!=='production');
  await moderationRoutes(app,pool,environment!=='production');
  clientAnnouncementRoutes(app,pool);
}
