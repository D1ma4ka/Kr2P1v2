import type {MediaService,MediaSection} from '../media/service.js';
import {mergePreview,mergeWithHistory,restoreMerge} from './catalog-merge.js';
import type pg from 'pg';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import * as s from '../http/schemas.js';
import {notFound} from '../http/errors.js';
import {requireSection,type AdminPrincipal} from './access.js';
import {canEdit} from './operator.js';
import {confirmAdmin,type Credentials} from './auth.js';
import {proofFields} from './team-routes.js';
import {breweryEditor,positionEditor,saveBrewery,savePosition,type BreweryInput,type PositionInput} from './catalog-edit.js';
import {inputFields,similarQuery} from '../catalog/schemas.js';
import * as proposals from '../catalog/proposals.js';
import * as corrections from '../catalog/corrections.js';
import * as moderation from '../moderation/repository.js';
import {reportHistory,reportPriorities,reportReviewers,triageReport,type ReportTriage} from '../moderation/queue.js';
import {askReporter,questionHistory} from '../moderation/questions.js';
import {restrictionHours,saveRestriction,type Restriction} from '../moderation/restrictions.js';
import * as venues from '../venues/repository.js';
import {changeVenuePhoto,venuePhotoList} from '../venues/photos.js';
import {venueInput} from '../venues/routes.js';
import * as menus from '../menus/repository.js';
import {draftInput} from '../menus/routes.js';
import {ApiError} from '../http/errors.js';
import {directoryLinkFields,operatingStates} from '../organizations/directory-fields.js';
import {catalogCardHistory,organizationCard} from './organization-card.js';
import {reviewErasure} from './user-review.js';

const text = (maxLength:number) => ({type:'string',minLength:1,maxLength,pattern:'\\S'});
const reason = text(1500);
const status = {type:'string',enum:['active','suspended']};
const details = {
  users:`SELECT u.id,u.display_name AS name,u.handle,u.status,u.created_at AS "createdAt",
      CASE WHEN $2 THEN u.email ELSE NULL END AS email, u.email_verified_at IS NOT NULL AS "emailVerified",
      (CASE WHEN $2 THEN (SELECT max(created_at) FROM sessions WHERE user_id=u.id) END) AS "lastSession",
      greatest((SELECT max(s.created_at) FROM sessions s WHERE s.user_id=u.id),
        (SELECT window_start FROM request_budgets WHERE user_id=u.id)) AS "lastActivity",
      ($2 AND EXISTS(SELECT 1 FROM user_profiles p JOIN media_assets a ON a.id=p.avatar_asset_id
        WHERE p.user_id=u.id AND a.deleted_at IS NULL AND a.moderation_status<>'hidden')) AS "hasAvatar",
      (SELECT count(*)::int FROM checkins WHERE user_id=u.id AND deleted_at IS NULL) AS checkins,
      (SELECT count(*)::int FROM comments c JOIN checkins p ON p.id=c.checkin_id
        WHERE c.author_user_id=u.id AND c.deleted_at IS NULL AND c.hidden_at IS NULL AND p.visibility='public'
        AND p.deleted_at IS NULL AND p.hidden_at IS NULL) AS comments,
      (SELECT count(*)::int FROM friendships f WHERE f.user_low=u.id OR f.user_high=u.id) AS friends,
      (SELECT count(*)::int FROM reports WHERE subject_id=u.id AND subject_type='user') AS reports,
      (CASE WHEN $2 THEN (SELECT name FROM kra_pets WHERE user_id=u.id ORDER BY acquired_at LIMIT 1) END) AS pet,
      (CASE WHEN $3 THEN (SELECT balance FROM kra_wallets WHERE user_id=u.id) END) AS balance,
      (CASE WHEN u.access_restricted_until>now() THEN u.access_restricted_until END) AS "accessRestrictedUntil",
      (CASE WHEN u.publishing_restricted_until>now() THEN u.publishing_restricted_until END) AS "publishingRestrictedUntil",
      u.restriction_version AS "restrictionVersion",
      (CASE WHEN $2 THEN (SELECT erase_after FROM account_deletion_requests WHERE user_id=u.id AND completed_at IS NULL) END) AS "eraseAfter"
    FROM users u WHERE id=$1 AND status<>'deleted'`,
  reports:`SELECT r.id,subject_type AS "subjectType",subject_id AS "subjectId",reason,status,version,r.created_at AS "createdAt",
      priority,assigned_admin_id AS "assignedAdminId",a.login AS "assignedLogin",
      EXISTS (SELECT 1 FROM moderation_holds h WHERE h.subject_type=r.subject_type AND h.subject_id=r.subject_id) AS "subjectHidden"
    FROM reports r LEFT JOIN admin_accounts a ON a.id=r.assigned_admin_id WHERE r.id=$1`,
  proposals:`SELECT id,status,version,proposed_data AS proposal,decision_reason AS decision,position_id AS "positionId"
    FROM position_proposals WHERE id=$1`,
  corrections:`SELECT id,status,version,target_label AS name,field,comment,before_value AS previous,
    proposed_value AS proposed,decision FROM catalog_corrections WHERE id=$1`,
  venues:`SELECT id,version,name,type,city,country,address,source,latitude,longitude,coordinates_source AS "coordinatesSource",
    image_asset_id AS "imageAssetId",image_source AS "imageSource",is_test AS "testOnly",
    status='verified' AS verified,opening_hours AS "openingHours",contacts,menu_notice AS "menuNotice",status,
    description,social_links AS "socialLinks",operating_state AS "operatingState"
    FROM venues WHERE id=$1 AND (NOT is_test OR $2)`,
} as const;

const subjectPreview = {
  user:"SELECT display_name AS title,NULL AS detail FROM users WHERE id=$1 AND status<>'deleted'",
  venue:"SELECT name AS title,city AS detail FROM venues WHERE id=$1 AND (NOT is_test OR $2)",
  checkin:"SELECT 'Чекин' AS title,left(body,1000) AS detail FROM checkins WHERE id=$1 AND deleted_at IS NULL AND visibility='public'",
  comment:`SELECT 'Комментарий' AS title,left(c.body,1000) AS detail FROM comments c JOIN checkins p ON p.id=c.checkin_id
    WHERE c.id=$1 AND c.deleted_at IS NULL AND p.deleted_at IS NULL AND p.visibility='public'`,
  position:`SELECT r.name AS title,p.packaging AS detail FROM beer_positions p JOIN beer_releases r ON r.id=p.release_id WHERE p.id=$1`,
  photo:`SELECT 'Фотография в чекине' AS title,NULL AS detail FROM media_assets
    WHERE id=$1 AND owner_id IS NOT NULL AND deleted_at IS NULL`,
  business_post:"SELECT title,left(body,1000) AS detail FROM business_posts WHERE id=$1",
  business_comment:"SELECT 'Комментарий к публикации' AS title,left(body,1000) AS detail FROM business_post_comments WHERE id=$1 AND deleted_at IS NULL",
  companion:`SELECT 'Отметка в чекине' AS title,'Автор: '||u.display_name||' · Отмечен: '||tagged.display_name AS detail
    FROM checkin_companions t JOIN checkins c ON c.id=t.checkin_id JOIN users u ON u.id=c.user_id
    JOIN users tagged ON tagged.id=t.user_id WHERE t.id=$1 AND c.deleted_at IS NULL`,
} satisfies Record<moderation.Subject,string>;

const breweryFields = {
  version:{type:'string',pattern:'^([0-9]{1,10})?$'}, name:text(200), country:s.nullableText(100),
  city:s.nullableText(120),address:s.nullableText(500),website:s.nullableText(1000),description:s.nullableText(5000),
  source:text(2000),verified:{type:'boolean'},
};
const breweryBody=s.object({...breweryFields,socialLinks:directoryLinkFields},Object.keys(breweryFields));
const positionFields = {
  version:{type:'string',pattern:'^([0-9]{1,10}:[0-9]{1,10})?$'}, name:inputFields.name, breweryId:s.uuid,
  styleName:inputFields.styleName,abv:inputFields.abv,ibu:inputFields.ibu,description:inputFields.description,
  packaging:inputFields.packaging,volumeMl:inputFields.volumeMl,edition:inputFields.edition,variant:inputFields.variant,
  source:inputFields.source,barcodes:{type:'array',maxItems:20,items:inputFields.gtin.anyOf[0]},
  published:{type:'boolean'},newVariantOf:s.uuid,
};
const positionBody = s.object({...positionFields,...proofFields},Object.keys(positionFields).filter(key=>key!=='newVariantOf'));
const venueFields={...venueInput.properties,openingHours:s.nullableText(2000),contacts:s.nullableText(2000),menuNotice:s.nullableText(2000)};
const venueBody=s.object({...venueFields,description:s.nullableText(5000),socialLinks:directoryLinkFields,
  operatingState:{type:'string',enum:operatingStates}},Object.keys(venueFields));
const permitted = (actor:AdminPrincipal,section:Parameters<typeof canEdit>[1]) => {
  requireSection(actor,section);
  if (!canEdit(actor,section)) throw new ApiError(403,'FORBIDDEN','У вашей роли нет права на это действие');
  return actor;
};

export function manageRoutes(app:FastifyInstance,path:string,pool:pg.Pool,key:Buffer,allowTest:boolean,
 current:(request:FastifyRequest)=>Promise<AdminPrincipal>,media?:MediaService) {
  const base=path+'/work';
  const schema={hide:true,params:s.idParams};
  const decision=(actions:string[])=>({version:s.version,reason,action:{type:'string',enum:actions}});
  const confirm=(req:FastifyRequest,actor:AdminPrincipal,body:Credentials)=>confirmAdmin(pool,key,req.ip,actor,body);

  app.get<{Querystring:{q?:string;page?:string}}>(base+'/moderation/checkins',{schema:{hide:true,querystring:s.object({
    q:{type:'string',maxLength:100},page:{type:'string',pattern:'^[1-9][0-9]{0,2}$'},
  },[])}},async req=>{
    requireSection(await current(req),'reports');
    return moderation.visibleCheckins(pool,req.query.q?.trim()??'',Number(req.query.page??1));
  });

  if(media) {
    const imageParams=s.object({section:{type:'string',enum:['catalog','breweries','venues','events','badges']},id:s.uuid});
    type Attachment={section:MediaSection;id:string};
    type ImageBody={contentType:string;file:string;source:string};
    const imageBody={contentType:{type:'string',enum:['image/jpeg','image/png','image/webp']},
      file:{type:'string',minLength:4,maxLength:6_990_508,pattern:'^[A-Za-z0-9+/]+={0,2}$'},
      source:text(1000),rightsConfirmed:{type:'boolean',const:true}};
    app.get<{Params:Attachment}>(base+'/:section/:id/image',{schema:{hide:true,params:imageParams}},async(req,reply)=>{
      requireSection(await current(req),req.params.section);
      return reply.type('image/jpeg').send(await media.getCatalogImage(req.params.section,req.params.id,allowTest));
    });
    app.post<{Params:Attachment;Body:ImageBody}>(base+'/:section/:id/image',{
      bodyLimit:7*1024*1024,schema:{hide:true,params:imageParams,body:s.object(imageBody)}},async req=>{
        const actor=permitted(await current(req),req.params.section);
        return media.uploadCatalogImage(actor,req.params.section,req.params.id,allowTest,
          req.body.source.trim(),Buffer.from(req.body.file,'base64'),req.body.contentType);
      });
    const photos=base+'/venues/:id/photos';
    const photoParams=s.object({id:s.uuid,asset:s.uuid});
    type Photo={id:string;asset:string};
    app.get<{Params:{id:string}}>(photos,{schema},async req=>{
      requireSection(await current(req),'venues');
      return venuePhotoList(pool,req.params.id,allowTest);
    });
    app.get<{Params:Photo}>(photos+'/:asset',{schema:{...schema,params:photoParams}},async(req,reply)=>{
      requireSection(await current(req),'venues');
      return reply.type('image/jpeg').send(await media.getVenuePhoto(req.params.id,req.params.asset,allowTest));
    });
    app.post<{Params:{id:string};Body:ImageBody&{version:number}}>(photos,{
      bodyLimit:7*1024*1024,schema:{...schema,body:s.object({...imageBody,version:s.version})},
    },async req=>{
      const actor=permitted(await current(req),'venues');
      return media.uploadVenuePhoto(actor,req.params.id,allowTest,req.body.version,req.body.source.trim(),
        Buffer.from(req.body.file,'base64'),req.body.contentType);
    });
    app.put<{Params:Photo;Body:Credentials&{version:number;hidden:boolean}}>(photos+'/:asset',{
      schema:{...schema,params:photoParams,body:s.object({...proofFields,version:s.version,hidden:{type:'boolean'}})},
    },async req=>{
      const actor=permitted(await current(req),'venues');
      await confirm(req,actor,req.body);
      return changeVenuePhoto(pool,actor,req.params.id,allowTest,req.body.version,req.params.asset,req.body.hidden);
    });
    app.get<{Params:{id:string}}>(base+'/reports/:id/photo',{schema},async(req,reply)=>{
      requireSection(await current(req),'reports');
      return reply.type('image/jpeg').send(await media.getReportedPhoto(req.params.id));
    });
    app.get<{Params:{id:string}}>(base+'/users/:id/avatar',{schema},async(req,reply)=>{
      const actor=await current(req);
      requireSection(actor,'users');
      if(!['super_admin','administrator'].includes(actor.role))
        throw new ApiError(403,'FORBIDDEN','Фото профиля доступно администраторам');
      return reply.type('image/jpeg').send(await media.getAdminAvatar(req.params.id));
    });
  }
  for (const section of [...Object.keys(details),'breweries','catalog'] as (keyof typeof details|'breweries'|'catalog')[]) {
    app.get<{Params:{id:string}}>(base+'/'+section+'/:id',{schema},async req=>{
      const actor=await current(req);
      requireSection(actor,section);
      const {id}=req.params;
      if (section==='breweries') {
        const brewery=await breweryEditor(pool,id);
        return {...brewery,...await organizationCard(pool,section,id,allowTest)};
      }
      if (section==='catalog') {
        const position=await positionEditor(pool,id);
        return {...position,history:await catalogCardHistory(pool,id)};
      }
      const canReviewAccount=['super_admin','administrator'].includes(actor.role);
      const values= section==='venues' ? [id,allowTest]
        : section==='users' ? [id,canReviewAccount,actor.role==='super_admin'] : [id];
      const row=(await pool.query(details[section],values)).rows[0];
      if (!row) throw notFound();
      if (section==='venues') return {...row,...await organizationCard(pool,section,id,allowTest)};
      if (section==='users') {
        const {rows}=await pool.query(`SELECT action,reason,created_at AS "createdAt",admin_role AS role
          FROM audit_events WHERE entity_type='user' AND entity_id=$1
            AND ($2 OR action<>'user.deletion.review') ORDER BY created_at DESC LIMIT 20`,[id,canReviewAccount]);
        return {...row,history:rows};
      }
      if (section==='reports') {
        const type=row.subjectType as moderation.Subject;
        const preview=(await pool.query(subjectPreview[type],type==='venue'?[row.subjectId,allowTest]:[row.subjectId])).rows[0]??null;
        const [history,questions]=await Promise.all([reportHistory(pool,id,row.subjectId),questionHistory(pool,id)]);
        return {...row,preview,history,questions};
      }
      if(section==='corrections') {
        const {rows}=await pool.query(`SELECT action,note AS reason,created_at AS "createdAt"
         FROM catalog_correction_history WHERE correction_id=$1 ORDER BY version DESC LIMIT 50`,[id]);
        return {...row,history:rows};
      }
      if(section==='proposals') {
        const {rows}=await pool.query(`
          SELECT action,reason,created_at AS "createdAt" FROM audit_events WHERE entity_type='position_proposal' AND entity_id=$1
          UNION ALL
          SELECT 'catalog.proposal.edit',NULL,changed_at FROM proposal_revisions WHERE proposal_id=$1
          UNION ALL
          SELECT 'catalog.proposal.submitted',NULL,created_at FROM position_proposals WHERE id=$1
          ORDER BY "createdAt" DESC LIMIT 50`,[id]);
        return {...row,history:rows};
      }
      return row;
    });
  }

  app.put<{Params:{id:string};Body:BreweryInput}>(base+'/breweries/:id',{schema:{...schema,body:breweryBody}},
    async req=>saveBrewery(pool,permitted(await current(req),'breweries'),req.params.id,req.body));
  app.put<{Params:{id:string};Body:PositionInput&Partial<Credentials>}>(base+'/catalog/:id',{schema:{...schema,body:positionBody}},
    async req=>{
      const actor=permitted(await current(req),'catalog');
      const {password,code,...position}=req.body;
      if (position.version && !position.published && (await positionEditor(pool,req.params.id)).published) {
        if (!password||!code) throw new ApiError(403,'CONFIRMATION_REQUIRED','Подтвердите архивирование паролем и свежим кодом');
        await confirm(req,actor,{password,code});
      }
      return savePosition(pool,actor,req.params.id,position);
    });
  app.get<{Querystring:Parameters<typeof proposals.similarPositions>[1]}>(base+'/similar',{
    schema:{hide:true,querystring:s.object({...similarQuery.properties,styleName:{type:'string',minLength:1,maxLength:120}},similarQuery.required)}},async req=>{
    requireSection(await current(req),'catalog');
    return {items:await proposals.similarPositions(pool,req.query)};
  });
  app.get<{Params:{id:string};Querystring:{target?:string}}>(base+'/catalog/:id/merge',{
    schema:{...schema,querystring:s.object({target:s.uuid},[])}},async req=>{
    permitted(await current(req),'catalog');
    if(req.query.target) return mergePreview(pool,req.params.id,req.query.target);
    const active=(await pool.query('SELECT target_id AS "targetId" FROM admin_catalog_merges WHERE source_id=$1 AND restored_at IS NULL',
      [req.params.id])).rows[0];
    return {canRestore:Boolean(active),targetId:active?.targetId??null};
  });
  app.post<{Params:{id:string};Body:Credentials&{target:string;review:string;reason:string}}>(base+'/catalog/:id/merge',{
    schema:{...schema,body:s.object({...proofFields,reason,target:s.uuid,review:{type:'string',pattern:'^[a-f0-9]{64}$'}})}},async req=>{
    const actor=permitted(await current(req),'catalog');
    await confirm(req,actor,req.body);
    return mergeWithHistory(pool,actor,req.params.id,req.body.target,req.body.review,req.body.reason);
  });
  app.post<{Params:{id:string};Body:Credentials&{reason:string}}>(base+'/catalog/:id/merge/restore',{
    schema:{...schema,body:s.object({...proofFields,reason})}},async req=>{
    const actor=permitted(await current(req),'catalog');
    await confirm(req,actor,req.body);
    return restoreMerge(pool,actor,req.params.id,req.body.reason);
  });
  app.put<{Params:{id:string};Body:venues.VenueInput}>(base+'/venues/:id',{schema:{...schema,body:venueBody}},
    async req=>venues.save(pool,permitted(await current(req),'venues'),req.params.id,req.body,allowTest));
  app.get<{Params:{id:string}}>(base+'/venues/:id/menu',{schema},async req=>{
    const actor=await current(req);
    return {draft:(await menus.readMenu(pool,actor,req.params.id,allowTest,'draft')).menu,
      published:(await menus.readMenu(pool,actor,req.params.id,allowTest,'published')).menu};
  });
  app.put<{Params:{id:string};Body:menus.Draft}>(base+'/venues/:id/menu',{bodyLimit:256*1024,schema:{...schema,body:draftInput}},
    async req=>menus.saveDraft(pool,permitted(await current(req),'venues'),req.params.id,allowTest,req.body));
  app.post<{Params:{id:string};Body:Credentials&{version:number}}>(base+'/venues/:id/menu/publish',{
    schema:{...schema,body:s.object({...proofFields,version:s.version})}},async req=>{
    const actor=permitted(await current(req),'venues');
    await confirm(req,actor,req.body);
    return menus.publish(pool,actor,req.params.id,allowTest,req.body.version);
  });

  app.post<{Params:{id:string};Body:Credentials & Parameters<typeof moderation.manageUser>[3]}>(base+'/users/:id',{
    schema:{...schema,body:s.object({...proofFields,reason,expectedStatus:status,
      action:{type:'string',enum:['hide','restore','revoke','warn']}})}},async req=>{
    const actor=permitted(await current(req),'users');
    await confirm(req,actor,req.body);
    return moderation.manageUser(pool,actor,req.params.id,req.body);
  });
  app.post<{Params:{id:string};Body:Credentials&Restriction}>(base+'/users/:id/restrictions',{schema:{...schema,
    body:s.object({...proofFields,reason,version:s.version,scope:{type:'string',enum:['access','publishing']},
     hours:{anyOf:[{type:'integer',enum:restrictionHours},{type:'null'}]}})}},async req=>{
    const actor=permitted(await current(req),'users');
    await confirm(req,actor,req.body);
    return saveRestriction(pool,actor,req.params.id,req.body);
  });
  app.post<{Params:{id:string};Body:{reason:string}}>(base+'/users/:id/deletion-review',{schema:{...schema,body:s.object({reason})}},
    async req=>reviewErasure(pool,permitted(await current(req),'users'),req.params.id,req.body.reason));
  app.get(base+'/report-reviewers',{schema:{hide:true}},async req=>{
    permitted(await current(req),'reports');
    return reportReviewers(pool);
  });
  app.put<{Params:{id:string};Body:ReportTriage}>(base+'/reports/:id/triage',{schema:{...schema,
    body:s.object({version:s.version,priority:{type:'string',enum:reportPriorities},
      assignedAdminId:{anyOf:[s.uuid,{type:'null'}]}})}},async req=>
    triageReport(pool,permitted(await current(req),'reports'),req.params.id,req.body));
  app.post<{Params:{id:string};Body:{version:number;question:string}}>(base+'/reports/:id/questions',{schema:{...schema,
    body:s.object({version:s.version,question:reason})}},async req=>
    askReporter(pool,permitted(await current(req),'reports'),req.params.id,req.body.version,req.body.question));
  app.post<{Params:{id:string};Body:Partial<Credentials>&Parameters<typeof moderation.decide>[3]}>(base+'/reports/:id',{
    schema:{...schema,body:s.object({...decision(['hide','restore','dismiss']),...proofFields},['version','reason','action'])}},async req=>{
    const actor=permitted(await current(req),'reports');
    const {code,password,...input}=req.body;
    if (input.action!=='dismiss') {
      if (!code||!password) throw new ApiError(403,'CONFIRMATION_REQUIRED','Подтвердите действие свежим кодом и паролем');
      await confirm(req,actor,{code,password});
    }
    return moderation.decide(pool,actor,req.params.id,input);
  });
  app.post<{Params:{id:string};Body:proposals.Decision}>(base+'/proposals/:id',{schema:{...schema,
    body:s.object({...decision(['accept','link','reject']),positionId:s.uuid,allowDuplicate:{type:'boolean'}},
     ['version','reason','action'])}},async req=>proposals.decide(pool,permitted(await current(req),'proposals'),req.params.id,req.body));
  app.post<{Params:{id:string};Body:Credentials&{version:number;reason:string}}>(base+'/proposals/:id/reopen',{
    schema:{...schema,body:s.object({...proofFields,version:s.version,reason})}},async req=>{
      const actor=permitted(await current(req),'proposals');
      await confirm(req,actor,req.body);
      return proposals.reopenProposal(pool,actor,req.params.id,req.body.version,req.body.reason);
    });
  app.post<{Params:{id:string};Body:Partial<Credentials>&Parameters<typeof corrections.decide>[3]}>(base+'/corrections/:id',{
    schema:{...schema,body:s.object({...decision(['accepted','rejected','needs_info','restored']),...proofFields,value:text(5000)},['version','reason','action'])}},async req=>{
    const actor=permitted(await current(req),'corrections');
    const {code,password,...input}=req.body;
    if (input.action==='restored') {
      if (!code||!password) throw new ApiError(403,'CONFIRMATION_REQUIRED','Подтвердите восстановление свежим кодом и паролем');
      await confirm(req,actor,{code,password});
    }
    return corrections.decide(pool,actor,req.params.id,input,allowTest);
  });
}
