import type {FastifyInstance,FastifyRequest} from 'fastify';
import type pg from 'pg';
import * as s from '../http/schemas.js';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import type {MediaService} from '../media/service.js';
import {requireSection,type AdminPrincipal} from '../admin/access.js';
import {confirmAdmin,type Credentials} from '../admin/auth.js';
import {auditOperator,authorizeOperator} from '../admin/operator.js';
import {catalogUuid} from '../admin/pet-editor.js';
import {proofFields} from '../admin/team-routes.js';
import {articleFields,bool,ideaProjection,ideaStatuses,lockIdeas,nullable,slug,text} from './routes.js';

type Category={version:number;title:string};
type Article=Category & {category:string;body:string;destination:string|null;popular:boolean;published:boolean};
type Review={version:number;status:typeof ideaStatuses[number];published:boolean;officialReply:string|null};
const version={...s.version,minimum:0};
const sort={type:'string',enum:['new','popular']};
const articleColumns='id,category,title,body,destination,popular,published,version';

function clean(value:string) {
  if(value.includes('\0')) throw new ApiError(422,'INVALID_TEXT','Проверьте текст');
  return value.trim();
}

export function adminHelpRoutes(app:FastifyInstance,path:string,pool:pg.Pool,key:Buffer,
  current:(req:FastifyRequest)=>Promise<AdminPrincipal>,media?:MediaService) {
  const root=path+'/help';
  const schema={hide:true};
  async function operator(req:FastifyRequest,proof:Credentials) {
    const actor=await current(req);
    requireSection(actor,'help');
    await confirmAdmin(pool,key,req.ip,actor,proof);
    return actor;
  }
  app.get(root+'/faq',{schema},async req=>{
    requireSection(await current(req),'help');
    const [categories,articles]=await Promise.all([
      pool.query('SELECT id,title,version FROM help_categories ORDER BY title,id'),
      pool.query(`SELECT ${articleColumns} FROM help_articles ORDER BY category,id`),
    ]);
    return {categories:categories.rows,articles:articles.rows};
  });
  app.put<{Params:{id:string};Body:Credentials&Category}>(root+'/categories/:id',{
    schema:{...schema,params:s.object({id:slug}),body:s.object({...proofFields,version,title:text(100)})},
  },async req=>{
    const actor=await operator(req,req.body);
    const id=req.params.id;
    const title=clean(req.body.title);
    return transaction(pool,async db=>{
      await authorizeOperator(db,actor,'help');
      const {rows:[before]}=await db.query('SELECT id,title,version FROM help_categories WHERE id=$1 FOR UPDATE',[id]);
      if((before?.version??0)!==req.body.version) throw conflict();
      const {rows:[after]}=await db.query(`INSERT INTO help_categories(id,title) VALUES($1,$2)
         ON CONFLICT(id) DO UPDATE SET title=EXCLUDED.title,version=help_categories.version+1
         WHERE help_categories.version=$3 RETURNING id,title,version`,[id,title,req.body.version]);
      if(!after) throw conflict();
      await auditOperator(db,actor,{action:'help.category.save',type:'help_category',id:catalogUuid(id),before,after});
      return after;
    });
  });
  app.put<{Params:{id:string};Body:Credentials&Article}>(root+'/articles/:id',{
    schema:{...schema,params:s.object({id:slug}),body:s.object({...proofFields,...articleFields,version,published:bool})},
  },async req=>{
    const actor=await operator(req,req.body);
    const id=req.params.id;
    const {category,destination,body,popular,published,title}=req.body;
    return transaction(pool,async db=>{
      await authorizeOperator(db,actor,'help');
      if(!(await db.query('SELECT 1 FROM help_categories WHERE id=$1',[category])).rowCount) throw notFound();
      const {rows:[before]}=await db.query(`SELECT ${articleColumns} FROM help_articles WHERE id=$1 FOR UPDATE`,[id]);
      if((before?.version??0)!==req.body.version) throw conflict();
      const {rows:[after]}=await db.query(`INSERT INTO help_articles(id,category,title,body,destination,popular,published)
        VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(id) DO UPDATE SET category=EXCLUDED.category,title=EXCLUDED.title,
        body=EXCLUDED.body,destination=EXCLUDED.destination,popular=EXCLUDED.popular,published=EXCLUDED.published,
        version=help_articles.version+1,updated_at=now() WHERE help_articles.version=$8 RETURNING ${articleColumns}`,
      [id,category,clean(title),clean(body),destination,popular,published,req.body.version]);
      if(!after) throw conflict();
      await auditOperator(db,actor,{action:'help.article.save',type:'help_article',id:catalogUuid(id),before,after});
      return after;
    });
  });
  app.get<{Querystring:{sort?:'new'|'popular'}}>(root+'/ideas',{
    schema:{...schema,querystring:s.object({sort},[])},
  },async req=>{
    requireSection(await current(req),'help');
    const order=req.query.sort==='popular'?'votes DESC,':'';
    const {rows}=await pool.query(`SELECT ${ideaProjection},i.version FROM improvement_ideas i
      ORDER BY ${order} i.created_at DESC,i.id LIMIT 200`,[null]);
    return {items:rows};
  });
  app.put<{Params:{id:string};Body:Credentials&Review}>(root+'/ideas/:id',{
    schema:{...schema,params:s.idParams,body:s.object({...proofFields,version:s.version,
      status:{type:'string',enum:ideaStatuses},published:bool,officialReply:nullable({type:'string',maxLength:2000})})},
  },async req=>{
    const actor=await operator(req,req.body);
    const {status,published,officialReply}=req.body;
    const id=req.params.id;
    if(published&&status==='reviewing') throw new ApiError(422,'IDEA_NOT_REVIEWED','Сначала рассмотрите предложение');
    return transaction(pool,async db=>{
      await authorizeOperator(db,actor,'help');
      const [row]=await lockIdeas(db,[id]);
      if(!row) throw notFound();
      if(row.version!==req.body.version || row.merged_into) throw conflict();
      const before={status:row.status,published:row.published,officialReply:row.official_reply};
      const {rows:[after]}=await db.query(`UPDATE improvement_ideas SET status=$2,published=$3,official_reply=$4,
        version=version+1 WHERE id=$1 RETURNING status,published,official_reply AS "officialReply",version`,
      [id,status,published,officialReply===null?null:clean(officialReply)||null]);
      await auditOperator(db,actor,{action:'help.idea.review',type:'improvement_idea',id,before,after});
      return after;
    });
  });
  app.post<{Params:{id:string};Body:Credentials&{targetId:string;version:number}}>(root+'/ideas/:id/merge',{
    schema:{...schema,params:s.idParams,body:s.object({...proofFields,targetId:s.uuid,version:s.version})},
  },async req=>{
    const actor=await operator(req,req.body);
    const sourceId=req.params.id.toLowerCase(),targetId=req.body.targetId.toLowerCase();
    if(sourceId===targetId) throw conflict();
    return transaction(pool,async db=>{
      await authorizeOperator(db,actor,'help');
      const rows=await lockIdeas(db,[sourceId,targetId]);
      const source=rows.find(row=>row.id===sourceId),target=rows.find(row=>row.id===targetId);
      if(!source || !target) throw notFound();
      if(source.version!==req.body.version || source.merged_into || target.merged_into || !target.published) throw conflict();
      await db.query(`INSERT INTO improvement_votes(idea_id,user_id)
        SELECT $2,user_id FROM improvement_votes WHERE idea_id=$1 ON CONFLICT DO NOTHING`,[sourceId,targetId]);
      await db.query('DELETE FROM improvement_votes WHERE idea_id=$1',[sourceId]);
      await db.query('UPDATE improvement_ideas SET merged_into=$2 WHERE merged_into=$1',[sourceId,targetId]);
      await db.query('UPDATE improvement_ideas SET merged_into=$2,published=false,version=version+1 WHERE id=$1',[sourceId,targetId]);
      await auditOperator(db,actor,{action:'help.idea.merge',type:'improvement_idea',id:sourceId,after:{targetId}});
      return {id:targetId};
    });
  });
  if(media) app.get<{Params:{id:string}}>(root+'/ideas/:id/image',{schema:{...schema,params:s.idParams}},async(req,reply)=>{
    requireSection(await current(req),'help');
    return reply.header('Cache-Control','private, no-store').type('image/jpeg').send(await media.getIdeaImage(req.params.id));
  });
}
