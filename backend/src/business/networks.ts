import {randomUUID,createHash} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type pg from 'pg';
import * as s from '../http/schemas.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import {platformState,requirePlatformFeature} from '../admin/platform-settings.js';
import {transaction} from '../db/pool.js';
import * as menu from '../menus/repository.js';
import {activeAccount,audit,card,denied,lockOrganization,workspaceIn,type Identity} from './access.js';
import {createPost} from './communications.js';

const root='/business/api/networks';
const roleNames=['owner','manager','editor'] as const;
type NetworkRole=typeof roleNames[number];
type Network={id:string;name:string;description:string;active:boolean;tier:string;version:number;role:NetworkRole;maxBranches:number};
type Branch={business_id:string;venue_id:string;name:string;city:string;allow_management:boolean;version:number};
type Menu={sections:menu.Draft['sections'];items:menu.Draft['items']};
const owners=['owner'] as const;
const managers=['owner','manager'] as const;
const networkIds=s.object({networkId:s.uuid});
const shortText=(maxLength:number)=>({type:'string',minLength:1,maxLength,pattern:'\\S'});
const venueIds={type:'array',minItems:1,maxItems:40,uniqueItems:true,items:s.uuid};
const role={type:'string',enum:['manager','editor']};
const uuidOrNull={anyOf:[s.uuid,{type:'null'}]};
const businessKind={type:'string',enum:['venue']};
const mask:Record<string,string>={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
const escaped=(name:string)=>name.replace(/[&<>"']/g,char=>mask[char]!);
function clean(value:string) {
  if(value.includes('\0')) throw new ApiError(422,'INVALID_TEXT','Проверьте текст');
  return value.trim();
}
function venue(id:string):Identity { return {kind:'venue',id}; }

async function network(db:pg.PoolClient,id:string,user:string,roles:readonly NetworkRole[]) {
  const {rows:[row]}=await db.query<Network>(`SELECT n.id,n.name,n.description,n.active,n.tier,n.version,t.max_branches AS "maxBranches",
    CASE WHEN n.owner_id=$2 THEN 'owner' ELSE m.role END AS role
    FROM business_networks n JOIN business_network_tiers t ON t.code=n.tier
    LEFT JOIN business_network_members m ON m.network_id=n.id AND m.user_id=$2 AND m.revoked_at IS NULL
    WHERE n.id=$1 AND n.active AND (n.owner_id=$2 OR m.user_id=$2) FOR UPDATE OF n`,[id,user]);
  if(!row||!roles.includes(row.role)) throw denied();
  return row;
}
async function branches(db:pg.Pool|pg.PoolClient,id:string,allowTest:boolean) {
  const {rows}=await db.query<Branch>(`SELECT business_id,venue_id,name,city,allow_management,version FROM business_network_active_branches
    WHERE network_id=$1 AND ($2 OR NOT is_test) ORDER BY venue_id`,[id,allowTest]);
  return rows;
}
function log(db:pg.PoolClient,networkId:string,user:string,action:string,details:object={}) {
  return db.query('INSERT INTO business_network_audit(network_id,actor_id,action,details) VALUES($1,$2,$3,$4)',
    [networkId,user,action,details]);
}
function selections(ids:string[]) {
  const normalized=ids.map(id=>id.toLowerCase()).sort();
  if(new Set(normalized).size!==ids.length) throw conflict();
  return normalized;
}
async function targets(db:pg.PoolClient,networkId:string,ids:string[],user:string,allowTest:boolean,permitted=managers) {
  const approved=new Map((await branches(db,networkId,allowTest)).filter(branch=>branch.allow_management)
    .map(branch=>[branch.venue_id,branch.business_id]));
  const results:{org:Identity;business:string}[]=[];
  for(const id of selections(ids)) {
    const business=approved.get(id);
    if(!business) throw denied();
    const org=venue(id);
    await workspaceIn(db,org,user,allowTest,permitted,async (_db,actual)=>{
      if(business!==actual||!(await db.query(`SELECT 1 FROM business_network_active_branches
        WHERE network_id=$1 AND business_id=$2 AND allow_management`,[networkId,business])).rowCount) throw denied();
    });
    results.push({org,business});
  }
  return results;
}
async function snapshot(db:pg.PoolClient,org:Identity,user:string,allowTest:boolean) {
  const draft=(await menu.readMenu(db,user,org.id,allowTest,'draft',null,true)).menu;
  const source=draft??(await menu.readMenu(db,user,org.id,allowTest,'published',null,true)).menu;
  const menuData:Menu={
    sections:source?.sections??[],
    items:(source?.items??[]).map(({positionId,sectionId,ordinal,price,currency,volumeMl,servingFormat,available,hidden}:menu.Draft['items'][number])=>
      ({positionId,sectionId,ordinal,price,currency,volumeMl,servingFormat,available,hidden:hidden??false})),
  };
  return {draftRevision:(draft?.revision as number|null)??0,menuData};
}
async function saveDraft(db:pg.PoolClient,user:string,org:Identity,business:string,expected:number,data:Menu,type:string) {
  await menu.checkDraftRevision(db,org.id,expected);
  const {revision}=await menu.writeDraft(db,user,org.id,{...data,expectedRevision:expected,source:'Сеть KraPiva for Business'});
  await db.query("INSERT INTO business_menu_history(business_id,revision,action) VALUES($1,$2,'saved') ON CONFLICT DO NOTHING",[business,revision]);
  await audit(db,business,user,type,{revision});
  return {id:org.id,revision};
}
function postKey(request:string,business:string) {
  const hash=createHash('sha256').update(request.toLowerCase()+business).digest('hex');
  return hash.slice(0,8)+'-'+hash.slice(8,12)+'-4'+hash.slice(13,16)+'-8'+hash.slice(17,20)+'-'+hash.slice(20,32);
}

export function networkRoutes(app:FastifyInstance,pool:pg.Pool,allowTest:boolean,orgPath:string,
  current:(req:FastifyRequest)=>Promise<string>) {
  const hidden={hide:true};
  const schema={...hidden,params:networkIds};
  async function access<T>(req:FastifyRequest,id:string,roles:readonly NetworkRole[],
    action:(db:pg.PoolClient,user:string,selected:Network)=>Promise<T>) {
    const user=await current(req);
    return transaction(pool,async db=>{
      await requirePlatformFeature(db,'businessNetworks');
      await activeAccount(db,user);
      const selected=await network(db,id,user,roles);
      return action(db,user,selected);
    });
  }
  app.get(root,{schema:hidden},async req=>{
    const user=await current(req);
    return transaction(pool,async db=>{
      await requirePlatformFeature(db,'businessNetworks');
      await activeAccount(db,user);
      const {rows}=await db.query(`SELECT n.id,n.name,n.description,n.version,n.tier,
        CASE WHEN n.owner_id=$1 THEN 'owner' ELSE m.role END AS role
        FROM business_networks n LEFT JOIN business_network_members m ON m.network_id=n.id AND m.user_id=$1 AND m.revoked_at IS NULL
        WHERE n.active AND (n.owner_id=$1 OR m.user_id=$1) ORDER BY n.name,n.id LIMIT 40`,[user]);
      return {items:rows};
    });
  });
  app.post<{Body:{id:string;name:string;description:string}}>(root,{
    schema:{...hidden,body:s.object({id:s.uuid,name:shortText(160),description:{type:'string',maxLength:1500}})},
  },async req=>{
    const user=await current(req),input=req.body;
    return transaction(pool,async db=>{
      await requirePlatformFeature(db,'businessNetworks');
      await activeAccount(db,user);
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,69001))',[user]);
      const {rows:[old]}=await db.query('SELECT id,name,description,version FROM business_networks WHERE id=$1 AND owner_id=$2',[input.id,user]);
      if(old) {
        if(old.name!==clean(input.name)||old.description!==clean(input.description)) throw conflict();
        return old;
      }
      if(!(await db.query(`SELECT 1 FROM business_members m JOIN business_verification_reviews b ON b.id=m.business_id
        JOIN venues v ON v.id=b.venue_id AND v.status='verified' AND v.duplicate_of IS NULL
        WHERE m.user_id=$1 AND m.revoked_at IS NULL AND m.role='owner' AND b.state='verified' AND ($2 OR NOT v.is_test)`,[user,allowTest])).rowCount) throw denied();
      const {rows:[budget]}=await db.query('SELECT count(*)::int AS n FROM business_networks WHERE owner_id=$1 AND active',[user]);
      if(budget.n>=3) throw new ApiError(409,'NETWORK_LIMIT','Можно создать до трёх активных сетей');
      const {rows:[row]}=await db.query(`INSERT INTO business_networks(id,owner_id,name,description)
        VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id,name,description,version`,
      [input.id,user,clean(input.name),clean(input.description)]);
      if(!row) throw conflict();
      await log(db,row.id,user,'network.created');
      return row;
    });
  });
  app.get<{Params:{networkId:string}}>(root+'/:networkId',{schema},async req=>access(req,req.params.networkId,roleNames,async(db,_user,selected)=>{
    const list=await branches(db,selected.id,allowTest);
    const {rows:pending}=await db.query(`SELECT v.id AS "venueId",v.name,l.state,l.version
      FROM business_network_branches l JOIN business_verification_reviews b ON b.id=l.business_id
      JOIN venues v ON v.id=b.venue_id WHERE l.network_id=$1 AND l.state<>'removed'
        AND NOT EXISTS(SELECT 1 FROM business_network_active_branches a WHERE (a.network_id,a.business_id)=(l.network_id,l.business_id))
        AND ($2 OR NOT v.is_test) ORDER BY l.updated_at DESC LIMIT 40`,[selected.id,allowTest]);
    const {rows:templates}=await db.query('SELECT id,name,created_at AS "createdAt" FROM business_network_menu_templates WHERE network_id=$1 ORDER BY name,id',[selected.id]);
    const {rows:members}=await db.query(`SELECT m.user_id AS "userId",u.handle,u.display_name AS name,m.role,m.version
      FROM business_network_members m JOIN users u ON u.id=m.user_id
      WHERE m.network_id=$1 AND m.revoked_at IS NULL AND u.status='active' ORDER BY u.display_name,u.id`,[selected.id]);
    return {...selected,branches:list.map(b=>({id:b.venue_id,name:b.name,city:b.city,managed:b.allow_management,version:b.version})),
      pending,templates,members};
  }));
  app.put<{Params:{networkId:string};Body:{name:string;description:string;version:number}}>(root+'/:networkId',{
    schema:{...schema,body:s.object({name:shortText(160),description:{type:'string',maxLength:1500},version:s.version})},
  },async req=>access(req,req.params.networkId,owners,async(db,user,selected)=>{
    const {name,description,version}=req.body;
    if(selected.version!==version) throw conflict();
    const {rows:[updated]}=await db.query(`UPDATE business_networks SET name=$2,description=$3,version=version+1
      WHERE id=$1 RETURNING id,name,description,version`,[selected.id,clean(name),clean(description)]);
    await log(db,selected.id,user,'network.profile');
    return updated;
  }));
  app.post<{Params:{networkId:string};Body:{venueId:string}}>(root+'/:networkId/branches',{
    schema:{...schema,body:s.object({venueId:s.uuid})},
  },async req=>access(req,req.params.networkId,owners,async(db,user,selected)=>{
    const org=venue(req.body.venueId);
    await lockOrganization(db,org);
    await card(db,org,allowTest);
    const {rows:[b]}=await db.query(`SELECT id FROM business_verification_reviews WHERE venue_id=$1 AND state='verified'`,[org.id]);
    if(!b) throw notFound();
    const {rows:[existing]}=await db.query('SELECT state,version FROM business_network_branches WHERE network_id=$1 AND business_id=$2',[selected.id,b.id]);
    if(existing && existing.state!=='removed') return existing;
    const {rows:[budget]}=await db.query("SELECT count(*)::int AS n FROM business_network_branches WHERE network_id=$1 AND state<>'removed'",[selected.id]);
    if(budget.n>=selected.maxBranches) throw new ApiError(409,'NETWORK_BRANCH_LIMIT','Достигнут лимит филиалов сети');
    const {rows:[item]}=await db.query(`INSERT INTO business_network_branches(network_id,business_id,requested_by)
      VALUES($1,$2,$3) ON CONFLICT(network_id,business_id) DO UPDATE SET state='pending',approved_by=NULL,
      allow_management=false,requested_by=EXCLUDED.requested_by,version=business_network_branches.version+1,updated_at=now()
      RETURNING state,version`,[selected.id,b.id,user]);
    await log(db,selected.id,user,'network.branch_requested',{venueId:org.id});
    return item;
  }));

  app.delete<{Params:{networkId:string;venueId:string};Body:{version:number}}>(root+'/:networkId/branches/:venueId',{
    schema:{...hidden,params:s.object({networkId:s.uuid,venueId:s.uuid}),body:s.object({version:s.version})},
  },async req=>access(req,req.params.networkId,owners,async(db,user,selected)=>{
    const org=venue(req.params.venueId);
    await lockOrganization(db,org);
    const result=await db.query(`UPDATE business_network_branches l SET state='removed',approved_by=NULL,
      allow_management=false,version=l.version+1,updated_at=now() FROM business_verification_reviews b
      WHERE l.network_id=$1 AND l.business_id=b.id AND b.venue_id=$2 AND l.version=$3 AND l.state<>'removed'`,
    [selected.id,org.id,req.body.version]);
    if(!result.rowCount) throw conflict();
    await log(db,selected.id,user,'network.branch_removed',{venueId:org.id});
    return {id:org.id};
  }));

  const branchRoot=orgPath+'/network-requests';
  const branchParams={kind:businessKind,id:s.uuid};
  app.get<{Params:Identity}>(branchRoot,{schema:{...hidden,params:s.object(branchParams)}},async req=>{
    const user=await current(req);
    return transaction(pool,db=>workspaceIn(db,req.params,user,allowTest,owners,async(db,business)=>{
      await requirePlatformFeature(db,'businessNetworks');
      const {rows}=await db.query(`SELECT n.id,n.name,l.state,l.version,l.allow_management AS "allowManagement"
        FROM business_network_branches l JOIN business_networks n ON n.id=l.network_id AND n.active
        WHERE l.business_id=$1 AND l.state<>'removed' ORDER BY l.updated_at DESC LIMIT 40`,[business]);
      return {items:rows};
    }));
  });
  app.put<{Params:Identity&{networkId:string};Body:{version:number;decision:'approve'|'remove';allowManagement:boolean}}>(
    branchRoot+'/:networkId',{schema:{...hidden,params:s.object({...branchParams,networkId:s.uuid}),
      body:s.object({version:s.version,decision:{type:'string',enum:['approve','remove']},allowManagement:{type:'boolean'}})}},
    async req=>{
      const user=await current(req);
      return transaction(pool,async db=>{
        await requirePlatformFeature(db,'businessNetworks');
        const {rows:[net]}=await db.query('SELECT id FROM business_networks WHERE id=$1 AND active FOR UPDATE',[req.params.networkId]);
        if(!net) throw notFound();
        return workspaceIn(db,req.params,user,allowTest,owners,async(db,business)=>{
          const {version,decision,allowManagement}=req.body;
          const {rows:[existing]}=await db.query(`SELECT state,version FROM business_network_branches
            WHERE network_id=$1 AND business_id=$2 FOR UPDATE`,[net.id,business]);
          if(!existing) throw notFound();
          if(existing.version!==version || existing.state==='removed') throw conflict();
          if(decision==='approve'&&(await db.query(`SELECT 1 FROM business_network_branches
            WHERE network_id<>$1 AND business_id=$2 AND state='approved'`,[net.id,business])).rowCount) throw conflict();
          const enabled=decision==='approve';
          const {rows:[item]}=await db.query(`UPDATE business_network_branches SET state=$3,approved_by=$4,
            allow_management=$5,version=version+1,updated_at=now() WHERE network_id=$1 AND business_id=$2 RETURNING state,version`,
          [net.id,business,enabled?'approved':'removed',enabled?user:null,enabled&&allowManagement]);
          await log(db,net.id,user,enabled?'network.branch_approved':'network.branch_removed',
            {venueId:req.params.id,allowManagement:enabled&&allowManagement});
          await audit(db,business,user,enabled?'network.joined':'network.left',{networkId:net.id});
          return item;
        });
      });
    });

  app.put<{Params:{networkId:string};Body:{handle:string;role:'manager'|'editor'|null}}>(root+'/:networkId/members',{
    schema:{...schema,body:s.object({handle:{type:'string',pattern:'^[a-zA-Z0-9_]{3,24}$'},role:{anyOf:[role,{type:'null'}]}})},
  },async req=>access(req,req.params.networkId,owners,async(db,user,selected)=>{
    const {handle,role}=req.body;
    const {rows:[member]}=await db.query(`SELECT u.id AS user_id FROM users u WHERE u.status='active'
      AND u.handle=lower($1) AND u.email_verified_at IS NOT NULL`,[handle]);
    if(!member) throw notFound();
    if(member.user_id===user) throw conflict();
    for(const branch of await branches(db,selected.id,allowTest)) await lockOrganization(db,venue(branch.venue_id));
    if(role) {
      const {rows:[budget]}=await db.query(`SELECT count(*)::int AS n FROM business_network_members
        WHERE network_id=$1 AND revoked_at IS NULL AND user_id<>$2`,[selected.id,member.user_id]);
      if(budget.n>=60) throw new ApiError(409,'NETWORK_TEAM_LIMIT','Достигнут лимит сотрудников сети');
      await db.query(`INSERT INTO business_network_members(network_id,user_id,role) VALUES($1,$2,$3)
        ON CONFLICT(network_id,user_id) DO UPDATE SET role=EXCLUDED.role,revoked_at=NULL,version=business_network_members.version+1`,
      [selected.id,member.user_id,role]);
    } else await db.query(`UPDATE business_network_members SET revoked_at=now(),version=version+1
      WHERE network_id=$1 AND user_id=$2 AND revoked_at IS NULL`,[selected.id,member.user_id]);
    await log(db,selected.id,user,'network.staff',{userId:member.user_id,role});
    return {userId:member.user_id,role};
  }));

  app.get<{Params:{networkId:string}}>(root+'/:networkId/analytics',{schema},async req=>
    access(req,req.params.networkId,roleNames,async(db,_user,selected)=>{
      const {rows}=await db.query(`SELECT v.venue_id AS id,v.name,
        (SELECT count(*)::int FROM organization_subscriptions f JOIN users u ON u.id=f.user_id AND u.status='active'
          WHERE f.venue_id=v.venue_id) AS followers,
        (SELECT count(*)::int FROM checkins c JOIN users u ON u.id=c.user_id AND u.status='active'
          JOIN user_profiles p ON p.user_id=u.id AND p.profile_visibility='public'
          WHERE c.venue_id=v.venue_id AND c.visibility='public' AND c.hidden_at IS NULL AND c.deleted_at IS NULL
            AND c.occurred_at>=now()-interval '30 days') AS checkins,
        (SELECT CASE WHEN e.first_day IS NULL THEN NULL ELSE
           coalesce((SELECT sum(d.views)::float8 FROM business_card_view_days d WHERE d.kind='venue' AND d.organization_id=v.venue_id
             AND d.day>=greatest(current_date-29,e.first_day)),0) END FROM business_card_view_epoch e WHERE e.singleton) AS views
        FROM business_network_active_branches v WHERE v.network_id=$1 AND v.allow_management AND ($2 OR NOT v.is_test) ORDER BY v.name`,
      [selected.id,allowTest]);
      return {periodDays:30,items:rows,followers:rows.reduce((sum,row)=>sum+row.followers,0),checkins:rows.reduce((sum,row)=>sum+row.checkins,0),
        views:rows.length&&rows.every(row=>row.views!==null)?rows.reduce((sum,row)=>sum+row.views,0):null};
    }));

  app.post<{Params:{networkId:string};Body:{name:string;sourceVenueId:string}}>(root+'/:networkId/templates',{
    schema:{...schema,body:s.object({name:shortText(120),sourceVenueId:s.uuid})},
  },async req=>access(req,req.params.networkId,managers,async(db,user,selected)=>{
    const approved=await targets(db,selected.id,[req.body.sourceVenueId],user,allowTest);
    const {org}=approved[0]!;
    const {menuData}=await snapshot(db,org,user,allowTest);
    if(!menuData.items.length) throw new ApiError(409,'MENU_REQUIRED','У филиала пока нет позиций меню');
    const {rows:[count]}=await db.query('SELECT count(*)::int AS n FROM business_network_menu_templates WHERE network_id=$1',[selected.id]);
    if(count.n>=12) throw new ApiError(409,'NETWORK_TEMPLATE_LIMIT','Можно сохранить до двенадцати шаблонов');
    const id=randomUUID();
    await db.query('INSERT INTO business_network_menu_templates(id,network_id,name,menu) VALUES($1,$2,$3,$4)',
      [id,selected.id,clean(req.body.name),JSON.stringify(menuData)]);
    await log(db,selected.id,user,'network.template_saved',{id,sourceVenueId:org.id});
    return {id};
  }));
  app.delete<{Params:{networkId:string;templateId:string}}>(root+'/:networkId/templates/:templateId',{
    schema:{...hidden,params:s.object({networkId:s.uuid,templateId:s.uuid})},
  },async req=>access(req,req.params.networkId,managers,async(db,user,selected)=>{
    const {templateId}=req.params;
    if(!(await db.query('DELETE FROM business_network_menu_templates WHERE id=$1 AND network_id=$2',[templateId,selected.id])).rowCount)
      throw notFound();
    await log(db,selected.id,user,'network.template_removed',{id:templateId});
    return {id:templateId};
  }));
  const revisions={type:'array',minItems:1,maxItems:40,items:s.object({id:s.uuid,revision:{...s.version,minimum:0}})};
  const confirmed={type:'boolean',enum:[true]};
  type Target={id:string;revision:number};
  app.post<{Params:{networkId:string};Body:{sourceVenueId:string|null;templateId:string|null;targets:Target[];confirmed:true}}>(
    root+'/:networkId/menu-copy',{schema:{...schema,body:s.object({sourceVenueId:uuidOrNull,templateId:uuidOrNull,targets:revisions,confirmed})}},
    async req=>access(req,req.params.networkId,managers,async(db,user,selected)=>{
      const {sourceVenueId,templateId,targets:requested}=req.body;
      const destinationIds=selections(requested.map(item=>item.id));
      const source=sourceVenueId?.toLowerCase();
      if(Boolean(source)===Boolean(templateId)||(source&&destinationIds.includes(source))) throw conflict();
      const assigned=await targets(db,selected.id,source?[...destinationIds,source]:destinationIds,user,allowTest);
      let data:Menu;
      if(source) data=(await snapshot(db,venue(source),user,allowTest)).menuData;
      else {
        const {rows:[template]}=await db.query('SELECT menu FROM business_network_menu_templates WHERE id=$1 AND network_id=$2',[templateId,selected.id]);
        if(!template) throw notFound();
        data=template.menu;
      }
      if(!data.items.length) throw new ApiError(409,'MENU_REQUIRED','В исходном меню нет позиций');
      const items=[];
      for(const {org,business} of assigned.filter(item=>item.org.id!==source)) {
        const expected=requested.find(item=>item.id.toLowerCase()===org.id)!.revision;
        await menu.lockVenue(db,org.id,allowTest);
        items.push(await saveDraft(db,user,org,business,expected,data,'network.menu_copied'));
      }
      await log(db,selected.id,user,'network.menu_copied',{items,sourceVenueId,templateId});
      return {items};
    }));
  app.post<{Params:{networkId:string};Body:{targets:Target[];positionIds:string[];available:boolean}}>(
    root+'/:networkId/availability',{schema:{...schema,body:s.object({targets:revisions,
      positionIds:{type:'array',minItems:1,maxItems:250,uniqueItems:true,items:s.uuid},available:{type:'boolean'}})}},
    async req=>access(req,req.params.networkId,managers,async(db,user,selected)=>{
      const requested=req.body.targets,selectedPositions=new Set(req.body.positionIds.map(value=>value.toLowerCase()));
      const assigned=await targets(db,selected.id,requested.map(item=>item.id),user,allowTest);
      const items=[];
      for(const {org,business} of assigned) {
        await menu.lockVenue(db,org.id,allowTest);
        const expected=requested.find(item=>item.id.toLowerCase()===org.id)!.revision;
        await menu.checkDraftRevision(db,org.id,expected);
        const {menuData}=await snapshot(db,org,user,allowTest);
        if(!menuData.items.some(item=>selectedPositions.has(item.positionId)&&item.available!==req.body.available)) continue;
        menuData.items=menuData.items.map(item=>selectedPositions.has(item.positionId)?{...item,available:req.body.available}:item);
        items.push(await saveDraft(db,user,org,business,expected,menuData,'network.availability'));
      }
      await log(db,selected.id,user,'network.availability',{items,available:req.body.available});
      return {items};
    }));
  app.post<{Params:{networkId:string};Body:{id:string;venueIds:string[];title:string;body:string;publish:boolean}}>(
    root+'/:networkId/publications',{schema:{...schema,body:s.object({id:s.uuid,venueIds,title:shortText(160),body:shortText(4000),publish:{type:'boolean'}})}},
    async req=>access(req,req.params.networkId,managers,async(db,user,selected)=>{
      const input=req.body,assigned=await targets(db,selected.id,input.venueIds,user,allowTest);
      const items=[];
      for(const {org,business} of assigned) {
        const post=await createPost(db,business,org,user,{id:postKey(input.id,business),kind:'news',title:clean(input.title),
          body:clean(input.body),imageId:null,publish:input.publish});
        items.push({venueId:org.id,id:post.id,state:post.state});
      }
      await log(db,selected.id,user,'network.publication',{items});
      return {items};
    }));

  app.get<{Params:{networkId:string}}>('/business/network/:networkId',{schema},async(req,reply)=>{
    if(!(await platformState(pool)).businessNetworks) throw notFound();
    const id=req.params.networkId;
    const {rows:[selected]}=await pool.query('SELECT name,description FROM business_networks WHERE id=$1 AND active',[id]);
    const publicBranches=await branches(pool,id,allowTest);
    if(!selected || !publicBranches.length) throw notFound();
    const {rows:menus}=await pool.query("SELECT venue_id FROM venue_menus WHERE state='published' AND venue_id=ANY($1::uuid[])",
      [publicBranches.map(branch=>branch.venue_id)]);
    const publishedMenus=new Set(menus.map(row=>row.venue_id));
    const cards=publicBranches.map(branch=>`<article class="card"><h2>${escaped(branch.name)}</h2>
      <p>${escaped(branch.city??'')}</p>${publishedMenus.has(branch.venue_id)
        ?`<a href="/business/menu/${branch.venue_id}">Меню заведения</a>`:''}</article>`).join('');
    return reply.type('text/html; charset=utf-8').send(`<!doctype html><html lang="ru"><head><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1"><title>${escaped(selected.name)}</title>
      <link rel="stylesheet" href="/business/style.css"></head><body><main class="public-menu stack"><h1>${escaped(selected.name)}</h1>
      <p>${escaped(selected.description)}</p><div class="grid">${cards}</div></main></body></html>`);
  });
}
