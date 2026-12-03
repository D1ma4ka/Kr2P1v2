import {businessRoutes} from './business-routes.js';
import {platformRoutes} from './platform-routes.js';
import {contentRoutes} from './content-routes.js';
import {importRoutes} from './import-routes.js';
import {manageRoutes} from './manage-routes.js';
import {canEdit} from './operator.js';
import {proofFields as credentials,teamRoutes} from './team-routes.js';
import {readFile,readdir} from 'node:fs/promises';
import type {FastifyInstance, FastifyReply, FastifyRequest} from 'fastify';
import type pg from 'pg';
import {adminHelpRoutes} from '../help/admin.js';
import {adminSupportRoutes} from '../support/admin.js';
import type {AdminConfig} from './config.js';
import type {AccountMailer} from '../mail/accounts.js';
import type {MediaService} from '../media/service.js';
import {ApiError} from '../http/errors.js';
import * as s from '../http/schemas.js';
import {navigation, requireSection} from './access.js';
import {adminLogin, authenticateAdmin, confirmAdmin, revokeAdminSessions, type Credentials} from './auth.js';
import {platformMetrics, periods, type PeriodQuery} from './analytics.js';
import {adminHealth, checkOtherEnvironment, ensureReady} from './health.js';
import {changeMaintenance, maintenance} from './maintenance.js';
import {catalogQualityFilters, globalSearch, listingSections, searchSection, type CatalogQualityFilter} from './search.js';
import {recordAdminAudit} from './audit.js';
import {reportPriorities} from '../moderation/queue.js';
import {reportSubjects} from '../moderation/repository.js';
import {platformDiagnostics} from './measurements.js';
import {platformState} from './platform-settings.js';

const root = new URL(import.meta.url.includes('/dist/') ? '../../../admin/' : '../../admin/', import.meta.url);
const path = '/admin/api';
const schema = {hide:true};
const serverVersion:unknown = JSON.parse(await readFile(new URL('../package.json',root),'utf8')).version;
const shortSearch = {type:'string',maxLength:100};
const integerText = {type:'string',pattern:'^[1-9][0-9]{0,3}$'};
const queryDates = s.object({
  period:{type:'string',enum:periods}, from:{type:'string',maxLength:10}, to:{type:'string',maxLength:10},
}, []);
const maintenanceActions = ['enable','disable','rollback'] as const;
type ListQuery = {q?:string;record?:string;page?:string;state?:string;subject?:string;sort?:string;priority?:string;assignment?:string;quality?:CatalogQualityFilter};

export async function adminRoutes(app: FastifyInstance, config: AdminConfig, pool: pg.Pool, mail: AccountMailer,
  media: MediaService | undefined, allowTest: boolean, flushMeasurements:()=>Promise<void>,enableTestPlans=false) {
  const secure = config.current.origin.startsWith('https:');
  const cookieName = (secure ? '__Host-' : '') + 'KraPivaAdmin-' + config.current.id;
  const cookiePath = secure ? '/' : '/admin';
  const tokenFrom = (request: FastifyRequest) => request.headers.cookie?.split(';')
    .map(part => part.trim()).find(part => part.startsWith(cookieName+'='))?.slice(cookieName.length+1);
  const current = (request: FastifyRequest) => authenticateAdmin(pool, tokenFrom(request));
  const setCookie = (reply: FastifyReply, token: string, maxAge: number) => reply.header('Set-Cookie',
    `${cookieName}=${token}; Path=${cookiePath}; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`);
  const health = () => adminHealth(pool, media, mail);
  const mapOrigin = config.venueMap ? ' '+config.venueMap.origin : '';

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Content-Security-Policy', `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'${mapOrigin}; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`);
    reply.header('Cross-Origin-Resource-Policy', 'same-origin');
    if (!['GET','HEAD','OPTIONS'].includes(request.method) && request.headers.origin !== config.current.origin)
      throw new ApiError(403, 'WRONG_ORIGIN', 'Откройте панель по её настроенному адресу');
  });

  for (const [route, file, type] of [
    ['/admin', 'index.html', 'text/html; charset=utf-8'],
    ['/admin/', 'index.html', 'text/html; charset=utf-8'],
    ['/admin/business.js', 'business.js', 'text/javascript; charset=utf-8'],
    ['/admin/platform.js', 'platform.js', 'text/javascript; charset=utf-8'],
    ['/admin/support.js', 'support.js', 'text/javascript; charset=utf-8'],
    ['/admin/help.js', 'help.js', 'text/javascript; charset=utf-8'],
    ['/admin/pet-shop.js', 'pet-shop.js', 'text/javascript; charset=utf-8'],
    ['/admin/badge-rules.js', 'badge-rules.js', 'text/javascript; charset=utf-8'],
    ['/admin/partner-campaigns.js', 'partner-campaigns.js', 'text/javascript; charset=utf-8'],
    ['/admin/catalog-import.js', 'catalog-import.js', 'text/javascript; charset=utf-8'],
    ['/admin/workflows.js', 'workflows.js', 'text/javascript; charset=utf-8'],
    ['/admin/admin.js', 'admin.js', 'text/javascript; charset=utf-8'],
    ['/admin/admin.css', 'admin.css', 'text/css; charset=utf-8'],
    ['/admin/mark.png', 'mark.png', 'image/png'],
  ] as const) {
    const bytes = await readFile(new URL(file, root));
    app.get(route, {schema}, (_request, reply) => reply.type(type).send(bytes));
  }
  if (config.venueMap) {
    const mapAssets = [
      ['/admin/venue-map.js', new URL('venue-map.js',root), 'text/javascript; charset=utf-8'],
      ['/admin/leaflet.js', new URL(import.meta.resolve('leaflet/dist/leaflet-src.esm.js')), 'text/javascript; charset=utf-8'],
      ['/admin/leaflet.css', new URL(import.meta.resolve('leaflet/dist/leaflet.css')), 'text/css; charset=utf-8'],
      ['/admin/leaflet-license.txt', new URL(import.meta.resolve('leaflet/LICENSE')), 'text/plain; charset=utf-8'],
    ] as const;
    for (const [route,file,type] of mapAssets) {
      const bytes = await readFile(file);
      app.get(route,{schema},(_request,reply)=>reply.type(type).send(bytes));
    }
  }

  const rigRoot = new URL('pet-preview/',root);
  const rigFiles = new Set((await readdir(rigRoot)).filter(file=>/^starter_[a-z]+-[a-z_]+\.webp$|^(?:rigs|motions)\.json$/.test(file)));
  app.get<{Params:{file:string}}>('/admin/pet-preview/:file',{schema},async (req,reply)=>{
    requireSection(await current(req),'pets');
    if (!rigFiles.has(req.params.file)) throw new ApiError(404,'NOT_FOUND','Изображение не найдено');
    return reply.type(req.params.file.endsWith('.webp')?'image/webp':'application/json').send(await readFile(new URL(req.params.file,rigRoot)));
  });

  let lastProbe: {until: number; running: Promise<Awaited<ReturnType<typeof health>>>} | undefined;
  app.get('/admin/probe', {schema}, async (_request, reply) => {
    if (!lastProbe || lastProbe.until < Date.now())
      lastProbe = {until:Date.now()+6000, running:health()};
    ensureReady(await lastProbe.running);
    return reply.send({id:config.current.id, stage:config.current.stage, ready:true});
  });

  app.post<{Body:Credentials & {login: string}}>(path+'/login', {schema:{...schema,
    body:s.object({...credentials,login:{type:'string',minLength:3,maxLength:48}})}}, async (request, reply) => {
    const {login, ...proof} = request.body;
    const token = await adminLogin(pool, config.totpKey, request.ip, login, proof);
    return setCookie(reply, token, 28_800).code(204).send();
  });
  app.get(path+'/session', {schema}, async request => {
    const actor = await current(request);
    const venueMap = canEdit(actor,'venues') ? config.venueMap : null;
    return {login:actor.login, role:actor.role, sections:navigation(actor.role), editable:navigation(actor.role).filter(section=>canEdit(actor,section)), catalogImages:Boolean(media), timezone:config.timezone, venueMap,
      environment:config.current, environments:config.environments.map(({id,label,stage}) => ({id,label,stage}))};
  });
  app.delete(path+'/session', {schema}, async (request, reply) => {
    await revokeAdminSessions(pool, await current(request), tokenFrom(request)!);
    return setCookie(reply, '', 0).code(204).send();
  });
  app.post<{Body:Credentials}>(path+'/sessions/revoke', {schema:{...schema,body:s.object(credentials)}}, async (request, reply) => {
    const actor = await current(request);
    await confirmAdmin(pool, config.totpKey, request.ip, actor, request.body);
    await revokeAdminSessions(pool, actor);
    return setCookie(reply, '', 0).code(204).send();
  });

  app.get<{Querystring:PeriodQuery}>(path+'/overview', {schema:{...schema,querystring:queryDates}}, async request => {
    const actor = await current(request);
    return platformMetrics(pool, actor.role, config.timezone, allowTest, request.query);
  });
  app.get<{Querystring:PeriodQuery}>(path+'/analytics', {schema:{...schema,querystring:queryDates}}, async request => {
    const actor = await current(request);
    requireSection(actor, 'analytics');
    return platformMetrics(pool, actor.role, config.timezone, allowTest, request.query);
  });
  app.get<{Querystring:{q: string}}>(path+'/search', {schema:{...schema,querystring:s.object({q:shortSearch})}}, async request => {
    const actor = await current(request);
    const q = request.query.q.trim().replace(/^@/, '');
    return {items:q.length > 1 ? await globalSearch(pool, actor.role, allowTest, q) : []};
  });
  app.get<{Params:{section:typeof listingSections[number]}; Querystring:ListQuery}>(path+'/sections/:section', {schema:{...schema,
    params:s.object({section:{type:'string',enum:listingSections}}),
    querystring:s.object({q:shortSearch,record:{type:'string',maxLength:64},page:integerText,
      state:{type:'string',maxLength:24},subject:{type:'string',enum:reportSubjects},
      quality:{type:'string',enum:catalogQualityFilters},priority:{type:'string',enum:reportPriorities},assignment:{type:'string',enum:['mine','unassigned']},
      sort:{type:'string',enum:['name','name_desc','recent','active']}},[])}}, async request => {
    const actor = await current(request);
    const {section} = request.params;
    requireSection(actor, section);
    const page = Number(request.query.page ?? 1);
    const rows = await searchSection(pool, section, allowTest, request.query.q?.trim().replace(/^@/, '') ?? '',
      26,(page-1)*25,request.query.record??'',{
        contact:['super_admin','administrator'].includes(actor.role),
        state:request.query.state??'',subject:request.query.subject??'',sort:request.query.sort??'',
        ...(request.query.quality?{quality:request.query.quality}:{}),
        priority:request.query.priority??'',assignment:request.query.assignment??'',actorId:actor.id,
      });
    return {items:rows.slice(0,25), more:rows.length > 25, page};
  });

  teamRoutes(app,path,pool,config.totpKey,current);
  manageRoutes(app,path,pool,config.totpKey,allowTest,current,media);
  importRoutes(app,path,pool,config.totpKey,current);
  contentRoutes(app,path,pool,config.totpKey,allowTest,current);
  adminSupportRoutes(app,path,pool,config.totpKey,current,config.timezone,media);
  adminHelpRoutes(app,path,pool,config.totpKey,current,media);
  platformRoutes(app,path,pool,config.totpKey,config.timezone,allowTest,current,queryDates,flushMeasurements);
  businessRoutes(app,path,pool,config.totpKey,allowTest,current,enableTestPlans,media);

  app.get(path+'/status', {schema}, async request => {
    await current(request);
    const checks = await health();
    let diagnostics=null, state=null;
    if(checks.database==='ready') {
      await flushMeasurements();
      [diagnostics,state]=await Promise.all([platformDiagnostics(pool),platformState(pool)]);
    }
    return {checks,maintenance:state?.maintenance??null,serverVersion,androidRelease:config.androidRelease,
      minimum:state?.minimum??null,recommended:state?.recommended??null,diagnostics};
  });

  app.get(path+'/maintenance', {schema}, async request => {
    requireSection(await current(request), 'maintenance');
    return maintenance(pool);
  });
  app.post<{Body:Credentials & {action:typeof maintenanceActions[number]; version:number}}>(path+'/maintenance',
    {schema:{...schema,body:s.object({...credentials,action:{type:'string',enum:maintenanceActions}, version:s.version})}},
    async request => {
      const actor = await current(request);
      requireSection(actor, 'maintenance');
      const {action,version,...proof} = request.body;
      try {
        // Keep emergency restoration available if mail or media has failed.
        if (action === 'enable' || action === 'rollback' && (await maintenance(pool)).previousEnabled === true)
          ensureReady(await health());
        await confirmAdmin(pool, config.totpKey, request.ip, actor, proof);
        return await changeMaintenance(pool, actor, action, version);
      } catch (error) {
        await recordAdminAudit(pool, {action:'maintenance.'+action, actor, result:'denied'});
        throw error;
      }
    });

  app.post<{Body:Partial<Credentials> & {id:string}}>(path+'/environments/check', {schema:{...schema,
    body:s.object({...credentials,id:{type:'string',minLength:2,maxLength:25}},['id'])}}, async request => {
    const actor = await current(request);
    const target = config.environments.find(environment => environment.id === request.body.id);
    if (!target || target.id === config.current.id)
      throw new ApiError(404, 'NOT_FOUND', 'Окружение недоступно в настройках');
    const needsProof = target.stage === 'production' || config.current.stage === 'production';
    try {
      if (needsProof) {
        const {password,code} = request.body;
        if (!password || !code)
          throw new ApiError(403, 'CONFIRMATION_REQUIRED', 'Подтвердите переход паролем и свежим кодом');
        await confirmAdmin(pool, config.totpKey, request.ip, actor, {password,code});
      }
      await checkOtherEnvironment(target);
    } catch (error) {
      await recordAdminAudit(pool, {action:'environment.check', actor, result:'denied', after:{environment:target.id}});
      throw error;
    }
    await recordAdminAudit(pool, {action:'environment.check', actor, after:{environment:target.id}});
    return {url:new URL('/admin/',target.origin).href};
  });

  app.get<{Querystring:{page?:string; q?:string}}>(path+'/audit', {schema:{...schema,
    querystring:s.object({page:integerText,q:shortSearch},[])}}, async request => {
    requireSection(await current(request), 'audit');
    const page = Number(request.query.page ?? 1);
    const {rows} = await pool.query(`SELECT e.id::text,e.created_at AS "createdAt",a.login,e.admin_role AS role,
      e.action,e.admin_result AS result,e.entity_type AS "entityType",e.entity_id AS "entityId",e.reason,
      e.before_value AS before,e.after_value AS after
      FROM audit_events e LEFT JOIN admin_accounts a ON a.id=e.admin_actor_id
      WHERE e.admin_result IS NOT NULL AND ($1::text='' OR strpos(e.action,lower($1))>0 OR strpos(a.login,lower($1))>0)
      ORDER BY e.created_at DESC,e.id DESC LIMIT 26 OFFSET $2`, [request.query.q?.trim() ?? '',(page-1)*25]);
    return {items:rows.slice(0,25), more:rows.length > 25, page};
  });
}
