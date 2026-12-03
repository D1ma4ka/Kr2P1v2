import {createHash,randomUUID} from 'node:crypto';
import type pg from 'pg';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import * as s from '../http/schemas.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import {requirePlatformFeature} from '../admin/platform-settings.js';
import {readCatalogImportRows,type Upload} from '../admin/catalog-import.js';
import {activePlan,requirePlanFeature} from './plans.js';
import {audit,workspace,type Identity} from './access.js';
import * as menu from '../menus/repository.js';

type Provider='file'|'fixture';
type Mode='availability'|'assortment';
type Scenario='baseline'|'stock-change';
type Row={externalId:string;listed:boolean;available?:boolean;category?:string;volumeMl?:number;price?:number;currency?:string};
type Entry={id:string;provider:Provider;enabled:boolean;version:number};
type Operation={externalId:string;positionId:string|null;name?:string;action:'add'|'update'|'remove'|'unchanged'|'conflict';message?:string};
type PreviewRequest={mode:Mode;scenario?:Scenario;upload?:Upload};
type Draft={sections:menu.Draft['sections'];items:menu.Draft['items']};
const managers=['owner','manager'] as const;
const provider={type:'string',enum:['file','fixture']};
const mode={type:'string',enum:['availability','assortment']};
const external={type:'string',minLength:1,maxLength:120,pattern:'\\S'};
const checksum={type:'string',pattern:'^[a-f0-9]{64}$'};
const runColumns=`id,mode,state,details,checksum,draft_revision AS "draftRevision",applied_revision AS "appliedRevision",created_at AS "createdAt"`;
const problem=(message:string)=>new ApiError(422,'INVALID_POS_SOURCE',message);
const header='Внешний ID;Категория;Наличие;Действие;Цена;Валюта;Объём, мл';
const currencies=new Set(Intl.supportedValuesOf('currency'));

export interface PosAdapter {
  read(input:PreviewRequest):Promise<Row[]>;
}
const adapters:Record<Provider,PosAdapter>={
  file:{async read(input) {
    if(!input.upload||input.scenario) throw problem('Загрузите файл CSV или XLSX');
    const [heads,...data]=await readCatalogImportRows(input.upload);
    if(data.length>250) throw problem('В файле может быть до 250 позиций');
    const labels=heads!.map(value=>String(value??'').trim().toLowerCase().replaceAll('ё','е'));
    const expected=header.toLowerCase().replaceAll('ё','е').split(';');
    const [id,section,available,action,price,currency,volume]=expected.map(label=>labels.indexOf(label));
    if(id===-1||new Set(labels.filter(Boolean)).size!==labels.filter(Boolean).length)
      throw problem('Проверьте заголовок «Внешний ID» и дубликаты столбцов');
    const text=(line:unknown[],index:number)=>String(line[index]??'').trim();
    return data.filter(values=>values.some(value=>value!==null&&String(value).trim())).map((values,index)=>{
      const externalId=text(values,id!);
      const category=text(values,section!);
      const stock=text(values,available!).toLowerCase();
      const change=text(values,action!).toLowerCase();
      const rawPrice=text(values,price!).replace(',','.');
      const rawVolume=text(values,volume!);
      const money=text(values,currency!).toUpperCase()||'RUB';
      const validStock=['','да','нет','1','0','true','false'].includes(stock);
      if(!externalId||externalId.length>120||category.length>120||/[\u0000-\u001f]/.test(externalId+category) ||
        !validStock||!['','оставить','убрать'].includes(change)||rawPrice&&!/^\d{1,7}(\.\d{1,2})?$/.test(rawPrice) ||
        rawVolume&&(!/^\d{1,6}$/.test(rawVolume)||+rawVolume<1||+rawVolume>100000) || rawPrice&&!currencies.has(money))
        throw problem('Проверьте идентификатор, действие и значения строки '+(index+2));
      return {externalId,listed:change!=='убрать',...(category?{category}:{}),
        ...(stock?{available:['да','1','true'].includes(stock)}:{}),
        ...(rawPrice?{price:+rawPrice,currency:money}:{}),...(rawVolume?{volumeMl:+rawVolume}:{})};
    });
  }},
  fixture:{async read(input) {
    if(input.upload||!input.scenario) throw problem('Выберите синтетический сценарий');
    return [
      {externalId:'fixture-a',listed:true,available:input.scenario==='baseline',category:'Синтетическое меню',volumeMl:330},
      {externalId:'fixture-b',listed:true,available:true,category:'Синтетическое меню',volumeMl:500},
    ];
  }},
};

async function checkedPosition(db:pg.PoolClient,id:string) {
  return (await db.query(`SELECT 1 FROM beer_positions p JOIN beer_releases r ON r.id=p.release_id
    JOIN breweries b ON b.id=r.brewery_id WHERE p.id=$1 AND p.status='verified' AND p.duplicate_of IS NULL
      AND b.verification_status='verified' AND b.duplicate_of IS NULL`,[id])).rowCount===1;
}
async function loadDraft(db:pg.PoolClient,user:string,id:string,allowTest:boolean) {
  const current=(await menu.readMenu(db,user,id,allowTest,'draft',null,true)).menu;
  const source=current??(await menu.readMenu(db,user,id,allowTest,'published',null,true)).menu;
  const input:Draft={sections:source?.sections??[],items:(source?.items??[]).map((item:menu.Draft['items'][number])=>({
    positionId:item.positionId,sectionId:item.sectionId,ordinal:item.ordinal,available:item.available,hidden:item.hidden??false,
    volumeMl:item.volumeMl,price:item.price,currency:item.currency,servingFormat:item.servingFormat,
  }))};
  return {input,revision:(current?.revision as number|null)??0};
}
async function syncPlan(db:pg.PoolClient,integration:Entry,org:Identity,user:string,rows:Row[],mode:Mode,allowTest:boolean) {
  const {input,revision}=await loadDraft(db,user,org.id,allowTest);
  const {rows:links}=await db.query<{external_id:string;id:string;name:string}>(`SELECT m.external_id,p.id,r.name
    FROM business_pos_mappings m JOIN beer_positions p ON p.id=m.position_id AND p.status='verified' AND p.duplicate_of IS NULL
    JOIN beer_releases r ON r.id=p.release_id JOIN breweries b ON b.id=r.brewery_id AND b.verification_status='verified' AND b.duplicate_of IS NULL
    WHERE m.integration_id=$1`,[integration.id]);
  const mapping=new Map(links.map(item=>[item.external_id,item]));
  const known=new Set<string>();
  const items=new Map(input.items.map(item=>[item.positionId,item]));
  const sections=[...input.sections];
  const sectionsByName=new Map(sections.map(section=>[section.name.trim().toLowerCase(),section]));
  function sectionId(category:string) {
    const key=category.trim().toLowerCase();
    const previous=sectionsByName.get(key);
    if(previous) return previous.id;
    // Keep planned section IDs stable across preview and confirmation.
    const hash=createHash('sha256').update(org.id+':'+key).digest('hex');
    const id=hash.slice(0,8)+'-'+hash.slice(8,12)+'-4'+hash.slice(13,16)+'-8'+hash.slice(17,20)+'-'+hash.slice(20,32);
    const section={id,name:category};
    sectionsByName.set(key,section);
    sections.push(section);
    return id;
  }
  const ops:Operation[]=rows.map(row=>{
    const link=mapping.get(row.externalId);
    const base={externalId:row.externalId,positionId:link?.id??null,...(link?{name:link.name}:{})};
    if(known.has(row.externalId)) return {...base,action:'conflict',message:'Внешний идентификатор повторяется'};
    known.add(row.externalId);
    if(!link) return {...base,action:'conflict',message:'Нет сопоставленной проверенной позиции'};
    const existing=items.get(link.id);
    if(mode==='availability') {
      if(!existing) return {...base,action:row.listed?'conflict':'unchanged',message:'Позиции нет в черновике'};
      const available=row.listed&&(row.available??existing.available);
      if(existing.available===available) return {...base,action:'unchanged'};
      items.set(link.id,{...existing,available});
      return {...base,action:'update'};
    }
    if(!row.listed) {
      if(!items.delete(link.id)) return {...base,action:'unchanged'};
      return {...base,action:'remove'};
    }
    const next={positionId:link.id,sectionId:row.category?sectionId(row.category):existing?.sectionId??sectionId('Импорт из кассы'),
      ordinal:existing?.ordinal??items.size,available:row.available??existing?.available??true,
      price:row.price??existing?.price??null,currency:row.currency??existing?.currency??null,
      volumeMl:row.volumeMl??existing?.volumeMl??null,servingFormat:existing?.servingFormat??null,hidden:existing?.hidden??false};
    if(existing&&JSON.stringify(next)===JSON.stringify({
      positionId:existing.positionId,sectionId:existing.sectionId,ordinal:existing.ordinal,available:existing.available,
      price:existing.price,currency:existing.currency,volumeMl:existing.volumeMl,servingFormat:existing.servingFormat,hidden:existing.hidden,
    })) return {...base,action:'unchanged'};
    items.set(link.id,next);
    return {...base,action:existing?'update':'add'};
  });
  const errors=[];
  if(!rows.length) errors.push('Источник не содержит позиций');
  if(items.size>250||sections.length>40) errors.push('Синхронизация превышает лимит меню');
  const details={items:ops,errors};
  const hash=createHash('sha256').update(JSON.stringify({version:integration.version,mode,revision,
    rows:rows.map(row=>[row.externalId,row.listed,row.available??null,row.category??null,row.volumeMl??null,row.price??null,row.currency??null]),details})).digest('hex');
  return {revision,hash,details,ready:!errors.length&&!ops.some(item=>item.action==='conflict'),
    changed:ops.some(item=>['add','update','remove'].includes(item.action)),draft:{
      sections,items:[...items.values()].map((item,ordinal)=>({...item,ordinal})),
    }};
}

export function posRoutes(app:FastifyInstance,pool:pg.Pool,allowTest:boolean,path:string,current:(req:FastifyRequest)=>Promise<string>) {
  const root=path+'/pos';
  const params={kind:{type:'string',enum:['venue']},id:s.uuid};
  const schema={hide:true,params:s.object(params)};
  const linked={hide:true,params:s.object({...params,integrationId:s.uuid})};
  function withWorkspace<T>(req:FastifyRequest&{params:Identity},user:string,handler:(db:pg.PoolClient,business:string)=>Promise<T>) {
    return workspace(pool,req.params,user,allowTest,managers,async(db,business)=>{
      await requirePlatformFeature(db,'businessPos');
      return handler(db,business);
    });
  }
  async function connection(db:pg.PoolClient,business:string,id:string,requireEnabled=true) {
    const {rows:[current]}=await db.query<Entry>(`SELECT id,provider,enabled,version FROM business_pos_integrations
      WHERE id=$1 AND business_id=$2 AND provider IN ('file','fixture')`,[id,business]);
    if(!current||current.provider==='fixture'&&!allowTest) throw notFound();
    if(requireEnabled&&!current.enabled) throw new ApiError(409,'POS_DISABLED','Подключение отключено');
    if(requireEnabled&&current.provider!=='fixture') requirePlanFeature(await activePlan(db,business),'posSync');
    return current;
  }
  app.get<{Params:Identity}>(root,{schema},async req=>withWorkspace(req,await current(req),async(db,business)=>{
    const {rows}=await db.query(`SELECT i.id,i.provider,i.enabled,i.version,
      (SELECT count(*)::int FROM business_pos_mappings m WHERE m.integration_id=i.id) AS mappings
      FROM business_pos_integrations i WHERE i.business_id=$1 AND (i.provider<>'fixture' OR $2) ORDER BY i.provider`,[business,allowTest]);
    return {items:rows,fixture:allowTest,file:(await activePlan(db,business)).posSync};
  }));
  app.get<{Params:Identity}>(root+'/template',{schema},async(req,reply)=>{
    await withWorkspace(req,await current(req),async()=>undefined);
    return reply.type('text/csv; charset=utf-8').header('Content-Disposition','attachment; filename="krapiva-pos.csv"')
      .send('\uFEFF'+header+'\r\n');
  });
  app.post<{Params:Identity;Body:{provider:Provider}}>(root,{schema:{...schema,body:s.object({provider})}},async req=>{
    const user=await current(req),{provider}=req.body;
    return withWorkspace(req,user,async(db,business)=>{
      if(provider==='fixture'&&!allowTest) throw notFound();
      if(provider==='file') requirePlanFeature(await activePlan(db,business),'posSync');
      const {rows:[old]}=await db.query('SELECT id,provider,enabled,version FROM business_pos_integrations WHERE business_id=$1 AND provider=$2',[business,provider]);
      if(old) return old;
      const {rows:[created]}=await db.query(`INSERT INTO business_pos_integrations(id,business_id,provider,enabled)
        VALUES($1,$2,$3,true) RETURNING id,provider,enabled,version`,[randomUUID(),business,provider]);
      await audit(db,business,user,'pos.connected',{integrationId:created.id,provider});
      return created;
    });
  });
  app.put<{Params:Identity&{integrationId:string};Body:{version:number;enabled:boolean}}>(root+'/:integrationId',{
    schema:{...linked,body:s.object({version:s.version,enabled:{type:'boolean'}})},
  },async req=>{
    const user=await current(req);
    return withWorkspace(req,user,async(db,business)=>{
      const item=await connection(db,business,req.params.integrationId,false);
      if(item.version!==req.body.version) throw conflict();
      if(req.body.enabled&&item.provider==='file') requirePlanFeature(await activePlan(db,business),'posSync');
      const {rows:[saved]}=await db.query(`UPDATE business_pos_integrations SET enabled=$2,version=version+1
        WHERE id=$1 RETURNING id,provider,enabled,version`,[item.id,req.body.enabled]);
      await audit(db,business,user,'pos.access',{integrationId:item.id,enabled:req.body.enabled});
      return saved;
    });
  });
  app.get<{Params:Identity&{integrationId:string}}>(root+'/:integrationId',{schema:linked},async req=>
    withWorkspace(req,await current(req),async(db,business)=>{
      const item=await connection(db,business,req.params.integrationId,false);
      const {rows:mappings}=await db.query(`SELECT m.external_id AS "externalId",p.id AS "positionId",r.name,b.name AS "breweryName"
        FROM business_pos_mappings m JOIN beer_positions p ON p.id=m.position_id JOIN beer_releases r ON r.id=p.release_id
        JOIN breweries b ON b.id=r.brewery_id WHERE m.integration_id=$1 ORDER BY m.external_id`,[item.id]);
      const {rows:runs}=await db.query(`SELECT ${runColumns} FROM business_pos_runs WHERE integration_id=$1 ORDER BY created_at DESC,id LIMIT 30`,[item.id]);
      return {item,mappings,runs};
    }));
  app.put<{Params:Identity&{integrationId:string};Body:{externalId:string;positionId:string|null}}>(root+'/:integrationId/mapping',{
    schema:{...linked,body:s.object({externalId:external,positionId:{anyOf:[s.uuid,{type:'null'}]}})},
  },async req=>{
    const user=await current(req);
    return withWorkspace(req,user,async(db,business)=>{
      const item=await connection(db,business,req.params.integrationId);
      const externalId=req.body.externalId.trim(),{positionId}=req.body;
      if(/[\u0000-\u001f]/.test(externalId)) throw problem('Проверьте внешний идентификатор');
      if(!positionId) await db.query('DELETE FROM business_pos_mappings WHERE integration_id=$1 AND external_id=$2',[item.id,externalId]);
      else {
        if(!await checkedPosition(db,positionId)) throw notFound();
        if((await db.query('SELECT 1 FROM business_pos_mappings WHERE integration_id=$1 AND position_id=$2 AND external_id<>$3',
          [item.id,positionId,externalId])).rowCount) throw conflict();
        const {rows:[limit]}=await db.query(`SELECT count(*)::int AS n FROM business_pos_mappings
          WHERE integration_id=$1 AND external_id<>$2`,[item.id,externalId]);
        if(limit.n>=250) throw problem('Можно сохранить до 250 сопоставлений');
        await db.query(`INSERT INTO business_pos_mappings(integration_id,external_id,position_id) VALUES($1,$2,$3)
          ON CONFLICT(integration_id,external_id) DO UPDATE SET position_id=EXCLUDED.position_id`,[item.id,externalId,positionId]);
      }
      await db.query('UPDATE business_pos_integrations SET version=version+1 WHERE id=$1',[item.id]);
      await audit(db,business,user,'pos.mapping',{integrationId:item.id,externalId,positionId});
      return {externalId,positionId};
    });
  });
  async function preview(db:pg.PoolClient,item:Entry,business:string,user:string,org:Identity,rows:Row[],mode:Mode) {
    const planned=await syncPlan(db,item,org,user,rows,mode,allowTest);
    await db.query(`DELETE FROM business_pos_runs WHERE id IN (SELECT id FROM business_pos_runs
      WHERE integration_id=$1 AND state<>'applied' AND created_at<now()-interval '30 days' ORDER BY created_at LIMIT 50)`,[item.id]);
    const {rows:[run]}=await db.query(`INSERT INTO business_pos_runs(id,integration_id,business_id,mode,state,source,details,checksum,draft_revision)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${runColumns}`,[randomUUID(),item.id,business,mode,planned.ready?'prepared':'conflict',
      JSON.stringify(rows),JSON.stringify(planned.details),planned.hash,planned.revision]);
    return run;
  }
  app.post<{Params:Identity&{integrationId:string};Body:PreviewRequest}>(root+'/:integrationId/preview',{
    bodyLimit:6*1024*1024,schema:{...linked,body:s.object({mode,scenario:{type:'string',enum:['baseline','stock-change']},
      upload:s.object({format:{type:'string',enum:['csv','xlsx']},
        file:{type:'string',minLength:4,maxLength:5_592_408,pattern:'^[a-zA-Z0-9+/]+={0,2}$'}})},['mode'])},
  },async req=>{
    const user=await current(req),id=req.params.integrationId;
    const item=await withWorkspace(req,user,(db,business)=>connection(db,business,id));
    const rows=await adapters[item.provider].read(req.body);
    return withWorkspace(req,user,async(db,business)=>preview(db,await connection(db,business,id),business,user,req.params,rows,req.body.mode));
  });
  const runParams={hide:true,params:s.object({...params,integrationId:s.uuid,runId:s.uuid})};
  app.post<{Params:Identity&{integrationId:string;runId:string}}>(root+'/:integrationId/runs/:runId/retry',{schema:runParams},
    async req=>{
      const user=await current(req);
      return withWorkspace(req,user,async(db,business)=>{
        const item=await connection(db,business,req.params.integrationId);
        const {rows:[run]}=await db.query<{source:Row[];mode:Mode}>(
          'SELECT source,mode FROM business_pos_runs WHERE integration_id=$1 AND id=$2',[item.id,req.params.runId]);
        if(!run) throw notFound();
        return preview(db,item,business,user,req.params,run.source,run.mode);
      });
    });
  app.post<{Params:Identity&{integrationId:string;runId:string};Body:{checksum:string;confirmed:true}}>(
    root+'/:integrationId/runs/:runId/apply',{schema:{...runParams,body:s.object({checksum,confirmed:{type:'boolean',enum:[true]}})}},
    async req=>{
      const user=await current(req);
      const result=await withWorkspace(req,user,async(db,business)=>{
        const item=await connection(db,business,req.params.integrationId);
        await menu.lockVenue(db,req.params.id,allowTest);
        const {rows:[run]}=await db.query(`SELECT ${runColumns},source FROM business_pos_runs WHERE integration_id=$1 AND id=$2 FOR UPDATE`,
          [item.id,req.params.runId]);
        if(!run) throw notFound();
        if(run.checksum!==req.body.checksum) throw conflict();
        if(run.state==='applied') {
          const {source:ignored,...result}=run;
          return result;
        }
        if(run.state!=='prepared') throw conflict();
        const planned=await syncPlan(db,item,req.params,user,run.source,run.mode,allowTest);
        if(!planned.ready||planned.hash!==run.checksum) {
          await db.query(`UPDATE business_pos_runs SET state='conflict',details=jsonb_set(details,'{errors}',
            '["Меню или сопоставление изменилось. Повторите предпросмотр."]') WHERE id=$1`,[run.id]);
          return null;
        }
        const updated=planned.changed?await menu.writeDraft(db,user,req.params.id,{...planned.draft,expectedRevision:planned.revision,
          source:'Синхронизация KraPiva for Business'}):{revision:planned.revision};
        if(planned.changed) await db.query(`INSERT INTO business_menu_history(business_id,revision,action)
          VALUES($1,$2,'saved') ON CONFLICT DO NOTHING`,[business,updated.revision]);
        const {rows:[done]}=await db.query(`UPDATE business_pos_runs SET state='applied',applied_revision=$2 WHERE id=$1
          RETURNING ${runColumns}`,[run.id,updated.revision]);
        await audit(db,business,user,'pos.sync',{integrationId:item.id,runId:run.id,revision:updated.revision,changed:planned.changed});
        return done;
      });
      if(!result) throw conflict();
      return result;
    });
}
