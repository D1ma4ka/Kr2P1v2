import {createHash,randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type pg from 'pg';
import * as s from '../http/schemas.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import {readCatalogImportRows,type Upload} from '../admin/catalog-import.js';
import {requirePlatformFeature} from '../admin/platform-settings.js';
import {normalizeGtin} from '../catalog/gtin.js';
import {submitProposal} from '../catalog/proposals.js';
import * as menu from '../menus/repository.js';
import {audit,workspace,type Identity} from './access.js';

const managers=['owner','manager'] as const;
const modeNames=['append','update','replace'] as const;
type Mode=typeof modeNames[number];
const labels={
  name:['Название','name','beer'],
  brewery:['Пивоварня','brewery','producer'],
  style:['Стиль','style'],
  abv:['Крепость','abv'],
  gtin:['Штрихкод','gtin','ean','upc','barcode'],
  volume:['Объём','Объем, мл','Объём, мл','volume','volume ml'],
  price:['Цена','price'],
  currency:['Валюта','currency'],
  category:['Категория меню','Категория','Раздел','category','section'],
  available:['Наличие','В наличии','available','in stock'],
} as const;
type Column=keyof typeof labels;
type Mapping=Partial<Record<Column,number>>;
const columns=Object.keys(labels) as Column[];
const uploadSchema={format:{type:'string',enum:['csv','xlsx']},
  file:{type:'string',minLength:4,maxLength:5_592_408,pattern:'^[a-zA-Z0-9+/]+={0,2}$'}};
const previewSchema={...uploadSchema,mode:{type:'string',enum:modeNames},
  mapping:s.object(Object.fromEntries(columns.map(name=>[name,{type:'integer',minimum:0,maximum:79}])),['name']),
  choices:{type:'array',maxItems:250,items:s.object({line:{type:'integer',minimum:2,maximum:251},positionId:s.uuid})}};
const checksum={type:'string',pattern:'^[0-9a-f]{64}$'};
const importRowLimit=250;
const metadata=`id,filename,mode,imported,revision,created_at AS "createdAt",rolled_back_revision AS "rolledBackRevision"`;
const validCurrencies=new Set(Intl.supportedValuesOf('currency'));
const problem=(message:string)=>new ApiError(422,'MENU_IMPORT_INVALID',message);
const key=(value:string)=>value.toLowerCase().replaceAll('ё','е').trim().replace(/ +/g,' ');
type Preview=Upload&{mode:Mode;mapping:Mapping;choices:{line:number;positionId:string}[]};
type Apply=Preview&{id:string;name:string;checksum:string;expectedRevision:number;confirmed:true};
type Fact={line:number;name:string;brewery:string;style:string;abv:number|null;gtin:string|null;volumeMl:number|null;
  price:number|null;currency:string|null;category:string;available:boolean};
type Candidate={id:string;name:string;brewery:string;packaging:string|null;volumeMl:number|null;needsConfirmation:boolean};
type Choice=Fact&{matches:Candidate[];positionId:string|null;state:'apply'|'skip'|'error';message:string|null};
type Previous={sections:menu.Draft['sections'];items:menu.Draft['items']};
const sample='Название;Пивоварня;Стиль;Крепость;Штрихкод;Объём, мл;Цена;Валюта;Категория меню;Наличие\r\n';

async function table(upload:Upload) {
  const values=await readCatalogImportRows(upload);
  if(values.length>importRowLimit+1) throw problem('Загрузите файл с количеством позиций до 250');
  const [header,...data]=values.map(row=>row.map(cell=>String(cell??'').trim()));
  return {header:header!.map(cell=>cell.slice(0,120)),data};
}

function guess(headers:string[]):Mapping {
  const aliases=headers.map(key);
  const matching:Mapping={};
  for(const name of columns) {
    const index=aliases.findIndex(value=>labels[name].some(alias=>key(alias)===value));
    if(index>=0) matching[name]=index;
  }
  return matching;
}

function readNumber(value:string,label:string,max:number,decimal:boolean):number|null {
  if(!value) return null;
  const normalized=value.replace(',','.');
  if(!(decimal?/^\d+(?:\.\d{1,2})?$/:/^\d+$/).test(normalized) || Number(normalized)>max)
    throw problem('Проверьте поле «'+label+'»');
  return Number(normalized);
}

function fact(values:string[],mapping:Mapping,line:number):Fact {
  function cell(column:Column,limit=120) {
    const position=mapping[column];
    const value=position===undefined?'':values[position]??'';
    if(value.length>limit || /[\u0000-\u001f]/.test(value)) throw problem('Проверьте поле «'+labels[column][0]+'»');
    return value;
  }
  const name=cell('name',200);
  if(!name) throw problem('Укажите название позиции');
  const volume=readNumber(cell('volume'),'Объём, мл',100000,false);
  if(volume===0) throw problem('Объём должен быть больше нуля');
  const price=readNumber(cell('price'),'Цена',1_000_000,true);
  const currency=price===null?null:cell('currency',3).toUpperCase()||'RUB';
  if(currency!==null&&!validCurrencies.has(currency)) throw problem('Укажите валюту по ISO, например RUB');
  const available=key(cell('available'));
  const yes=['','1','да','есть','в наличии','true','yes'];
  const no=['0','нет','нет в наличии','false','no'];
  if(!yes.includes(available)&&!no.includes(available)) throw problem('Для наличия укажите «Да» или «Нет»');
  const barcode=cell('gtin',14);
  return {line,name,brewery:cell('brewery',160),style:cell('style'),
    abv:readNumber(cell('abv'),'Крепость',100,true),gtin:barcode?normalizeGtin(barcode):null,
    volumeMl:volume,price,currency,category:cell('category')||'Импорт',available:yes.includes(available)};
}

async function currentDraft(db:pg.PoolClient,user:string,id:string,allowTest:boolean) {
  const draft=(await menu.readMenu(db,user,id,allowTest,'draft',null,true)).menu;
  const base=draft??(await menu.readMenu(db,user,id,allowTest,'published',null,true)).menu;
  const snapshot=(entry:typeof draft):Previous=>({
    sections:entry?.sections??[],
    items:(entry?.items??[]).map(({positionId,sectionId,ordinal,price,currency,volumeMl,servingFormat,available,hidden}:menu.Draft['items'][number])=>
      ({positionId,sectionId,ordinal,price,currency,volumeMl,servingFormat,available,hidden:hidden??false})),
  });
  return {revision:(draft?.revision as number|null)??0,base:snapshot(base),previous:snapshot(draft??base)};
}

async function candidates(db:pg.PoolClient,rows:Fact[]) {
  if(!rows.length) return new Map<number,Candidate[]>();
  const {rows:found}=await db.query<{line:number;matches:Candidate[]}>(`
    SELECT input.line,coalesce(jsonb_agg(to_jsonb(match) ORDER BY match.id) FILTER(WHERE match.id IS NOT NULL),'[]') AS matches
    FROM jsonb_to_recordset($1::jsonb) AS input(line int,name text,brewery text,style text,abv numeric,gtin text)
    LEFT JOIN LATERAL (
     SELECT bp.id,r.name,b.name AS brewery,bp.packaging,bp.volume_ml AS "volumeMl",
      input.gtin IS NOT NULL AND (catalog_normalize(r.name)<>catalog_normalize(input.name)
        OR (input.brewery<>'' AND catalog_normalize(b.name)<>catalog_normalize(input.brewery))) AS "needsConfirmation"
     FROM beer_positions bp JOIN beer_releases r ON r.id=bp.release_id JOIN breweries b ON b.id=r.brewery_id
      LEFT JOIN styles st ON st.id=r.style_id
     WHERE ${menu.verifiedPosition} AND bp.duplicate_of IS NULL AND b.duplicate_of IS NULL AND (
      (input.gtin IS NOT NULL AND bp.id=(SELECT bm.position_id FROM barcode_mappings bm WHERE bm.gtin=input.gtin AND bm.status='verified'))
      OR (input.gtin IS NULL AND bp.id IN (SELECT c.position_id FROM catalog_search c WHERE c.name_key COLLATE "C"=catalog_normalize(input.name))
        AND (input.brewery='' OR catalog_normalize(b.name)=catalog_normalize(input.brewery))
        AND (input.style='' OR catalog_normalize(st.name)=catalog_normalize(input.style))
        AND (input.abv IS NULL OR abs(r.abv-input.abv)<=0.15)))
     ORDER BY bp.id LIMIT 8
    ) match ON true GROUP BY input.line`,[JSON.stringify(rows)]);
  return new Map(found.map(row=>[row.line,row.matches]));
}

async function inspect(db:pg.PoolClient,user:string,id:string,allowTest:boolean,input:Preview,parse:Awaited<ReturnType<typeof table>>) {
  const assigned=Object.values(input.mapping);
  const terms=new Map(input.choices.map(row=>[row.line,row.positionId.toLowerCase()]));
  if(input.mapping.name===undefined || new Set(assigned).size!==assigned.length ||
    assigned.some(value=>value>=parse.header.length) || terms.size!==input.choices.length ||
    [...terms.keys()].some(value=>value>parse.data.length+1)) throw problem('Проверьте сопоставление колонок и выбранные позиции');
  const {base,previous,revision}=await currentDraft(db,user,id,allowTest);
  const errors:{line:number;message:string}[]=[];
  const facts:Fact[]=[];
  for(const [index,values] of parse.data.entries()) {
    if(!values.some(Boolean)) continue;
    try { facts.push(fact(values,input.mapping,index+2)); }
    catch(error) {
      if(!(error instanceof ApiError)) throw error;
      errors.push({line:index+2,message:error.message});
    }
  }
  const matches=await candidates(db,facts);
  const existing=new Map(base.items.map(item=>[item.positionId,item]));
  const used=new Set<string>();
  const entries:Choice[]=facts.map(row=>{
    const found=matches.get(row.line)??[];
    const selection=terms.get(row.line);
    const chosen=selection?found.find(item=>item.id===selection):found.length===1&&!found[0]!.needsConfirmation?found[0]:undefined;
    const entry={...row,matches:found,positionId:chosen?.id??null};
    if(!chosen) return {...entry,state:'error',message:found.length===1&&found[0]!.needsConfirmation?'Штрихкод и название расходятся. Подтвердите позицию':
      found.length?'Выберите точную позицию':'Совпадений в каталоге нет'};
    if(used.has(chosen.id)) return {...entry,state:'error',message:'Позиция уже встречается в файле'};
    used.add(chosen.id);
    if(input.mode==='append'&&existing.has(chosen.id)) return {...entry,state:'skip',message:'Позиция уже в меню'};
    if(input.mode==='update'&&!existing.has(chosen.id)) return {...entry,state:'skip',message:'Позиции ещё нет в меню'};
    return {...entry,state:'apply',message:null};
  });
  const applying=entries.filter(item=>item.state==='apply');
  const baseSectionCount=input.mode==='replace'?[]:base.sections.map(section=>key(section.name));
  const newSections=applying.filter(row=>input.mode==='replace'||input.mapping.category!==undefined||!existing.has(row.positionId!))
    .map(row=>key(row.category));
  const sectionSize=input.mode==='replace'?new Set(newSections).size:
    base.sections.length+new Set(newSections.filter(name=>!baseSectionCount.includes(name))).size;
  const size=input.mode==='append'?base.items.length+applying.length:input.mode==='update'?base.items.length:applying.length;
  const limits=size>250?'В меню может быть до 250 позиций':sectionSize>40?'В меню может быть до 40 разделов':null;
  const hash=createHash('sha256').update(Buffer.from(input.file,'base64')).update(JSON.stringify({
    mode:input.mode,mapping:columns.map(column=>input.mapping[column]??null),revision,
    entries:entries.map(row=>[row.line,row.positionId,row.state]),errors,limits,
  })).digest('hex');
  return {base,previous,revision,entries,applying,errors,limits,hash};
}

function merge(base:Previous,rows:Choice[],mode:Mode,mapping:Mapping):Previous {
  const sections=mode==='replace'?[]:[...base.sections];
  const items=mode==='replace'?[]:[...base.items];
  const targets=new Map(sections.map(section=>[key(section.name),section.id]));
  for(const row of rows) {
    const label=key(row.category);
    const index=items.findIndex(item=>item.positionId===row.positionId);
    const old=items[index];
    let sectionId=old&&mapping.category===undefined?old.sectionId:targets.get(label);
    if(!sectionId) {
      sectionId=randomUUID();
      sections.push({id:sectionId,name:row.category});
      targets.set(label,sectionId);
    }
    const entry={positionId:row.positionId!,sectionId,ordinal:0,
      available:mapping.available===undefined?old?.available??true:row.available,
      volumeMl:mapping.volume===undefined?old?.volumeMl??null:row.volumeMl,
      price:mapping.price===undefined?old?.price??null:row.price,
      currency:mapping.price===undefined?old?.currency??null:row.currency,
      servingFormat:old?.servingFormat??null,hidden:old?.hidden??false};
    if(old) items[index]=entry;
    else items.push(entry);
  }
  return {sections,items:items.map((item,ordinal)=>({...item,ordinal}))};
}

export function menuImportRoutes(app:FastifyInstance,pool:pg.Pool,allowTest:boolean,path:string,
  current:(req:FastifyRequest)=>Promise<string>) {
  const root=path+'/menu-imports';
  const params={kind:{type:'string',enum:['venue']},id:s.uuid};
  const hide={hide:true,params:s.object(params)};
  const payloadLimit=6*1024*1024;
  function inWorkspace<T>(req:FastifyRequest&{params:Identity},user:string,handler:(db:pg.PoolClient,business:string)=>Promise<T>) {
    return workspace(pool,req.params,user,allowTest,managers,async(db,business)=>{
      await requirePlatformFeature(db,'businessMenuImport');
      return handler(db,business);
    });
  }
  app.get<{Params:Identity}>(root+'/template',{schema:hide},async(req,reply)=>{
    await inWorkspace(req,await current(req),async()=>undefined);
    return reply.type('text/csv; charset=utf-8').header('Content-Disposition','attachment; filename="krapiva-menu.csv"').send('\uFEFF'+sample);
  });
  app.get<{Params:Identity}>(root,{schema:hide},async req=>inWorkspace(req,await current(req),async(db,business)=>{
    const {rows}=await db.query(`SELECT ${metadata} FROM business_menu_imports WHERE business_id=$1
      ORDER BY created_at DESC,id LIMIT 30`,[business]);
    return {items:rows};
  }));
  app.post<{Params:Identity;Body:Upload}>(root+'/headers',{
    bodyLimit:payloadLimit,schema:{...hide,body:s.object(uploadSchema)},
  },async req=>{
    await inWorkspace(req,await current(req),async()=>undefined);
    const parsed=await table(req.body);
    return {headers:parsed.header,mapping:guess(parsed.header),total:parsed.data.length};
  });
  app.post<{Params:Identity;Body:Preview}>(root+'/preview',{
    bodyLimit:payloadLimit,schema:{...hide,body:s.object(previewSchema)},
  },async req=>{
    const user=await current(req);
    await inWorkspace(req,user,async()=>undefined);
    const parsed=await table(req.body);
    return inWorkspace(req,user,async db=>{
      const result=await inspect(db,user,req.params.id,allowTest,req.body,parsed);
      return {revision:result.revision,checksum:result.hash,entries:result.entries,errors:result.errors,limits:result.limits,
        ready:result.applying.length>0&&result.errors.length===0&&!result.limits&&result.entries.every(row=>row.state!=='error'),
        count:result.applying.length};
    });
  });
  app.post<{Params:Identity;Body:Apply}>(root+'/apply',{
    bodyLimit:payloadLimit,schema:{...hide,body:s.object({...previewSchema,id:s.uuid,checksum,expectedRevision:{...s.version,minimum:0},
      name:{type:'string',minLength:1,maxLength:240},confirmed:{type:'boolean',enum:[true]}})},
  },async req=>{
    const user=await current(req),input=req.body,id=req.params.id;
    await inWorkspace(req,user,async()=>undefined);
    const parsed=await table(input);
    return inWorkspace(req,user,async(db,business)=>{
      const {rows:[past]}=await db.query(`SELECT ${metadata},checksum FROM business_menu_imports WHERE business_id=$1 AND id=$2`,[business,input.id]);
      if(past) {
        if(past.checksum!==input.checksum) throw conflict();
        const {checksum:ignored,...result}=past;
        return result;
      }
      await menu.lockVenue(db,id,allowTest);
      await menu.checkDraftRevision(db,id,input.expectedRevision);
      const result=await inspect(db,user,id,allowTest,input,parsed);
      if(result.hash!==input.checksum || result.revision!==input.expectedRevision) throw conflict();
      if(!result.applying.length||result.errors.length||result.limits||result.entries.some(row=>row.state==='error'))
        throw problem('Исправьте ошибки предпросмотра перед сохранением');
      const draft=merge(result.base,result.applying,input.mode,input.mapping);
      const {revision}=await menu.writeDraft(db,user,id,{...draft,expectedRevision:result.revision,source:'Импорт KraPiva for Business'});
      const filename=input.name.split(/[\\/]/).at(-1)?.replace(/[\u0000-\u001f]/g,'').trim().slice(0,120)||'Меню';
      const {rows:[saved]}=await db.query(`INSERT INTO business_menu_imports(business_id,id,actor_id,filename,mode,checksum,imported,revision,previous_draft)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${metadata}`,
      [business,input.id,user,filename,input.mode,result.hash,result.applying.length,revision,JSON.stringify(result.previous)]);
      await db.query("INSERT INTO business_menu_history(business_id,revision,action) VALUES($1,$2,'saved') ON CONFLICT DO NOTHING",[business,revision]);
      await audit(db,business,user,'menu.import',{id:input.id,revision,imported:result.applying.length,mode:input.mode});
      return saved;
    });
  });
  app.post<{Params:Identity&{importId:string};Body:{confirmed:true}}>(root+'/:importId/rollback',{
    schema:{...hide,params:s.object({...params,importId:s.uuid}),body:s.object({confirmed:{type:'boolean',enum:[true]}})},
  },async req=>{
    const user=await current(req),venue=req.params.id;
    return inWorkspace(req,user,async(db,business)=>{
      await menu.lockVenue(db,venue,allowTest);
      const {rows:[saved]}=await db.query(`SELECT revision,previous_draft,rolled_back_revision FROM business_menu_imports
        WHERE business_id=$1 AND id=$2 FOR UPDATE`,[business,req.params.importId]);
      if(!saved) throw notFound();
      if(saved.rolled_back_revision) return {revision:saved.rolled_back_revision};
      await menu.checkDraftRevision(db,venue,saved.revision);
      const {revision}=await menu.writeDraft(db,user,venue,{...saved.previous_draft,expectedRevision:saved.revision,source:'Откат импорта KraPiva'});
      await db.query('UPDATE business_menu_imports SET rolled_back_revision=$3 WHERE business_id=$1 AND id=$2',[business,req.params.importId,revision]);
      await db.query("INSERT INTO business_menu_history(business_id,revision,action) VALUES($1,$2,'saved') ON CONFLICT DO NOTHING",[business,revision]);
      await audit(db,business,user,'menu.import_rollback',{id:req.params.importId,revision});
      return {revision};
    });
  });
  app.post<{Params:Identity;Body:{id:string;name:string;brewery:string;style?:string;abv?:number|null;gtin?:string|null}}>(
    root+'/proposal',{schema:{...hide,body:s.object({id:s.uuid,name:{type:'string',minLength:1,maxLength:200},
      brewery:{type:'string',minLength:1,maxLength:160},style:{type:'string',maxLength:120},
      abv:{anyOf:[{type:'number',minimum:0,maximum:100},{type:'null'}]},gtin:s.nullableText(14)},['id','name','brewery'])}},
    async req=>{
      const user=await current(req);
      return inWorkspace(req,user,async(db,business)=>{
        const {id,name,brewery,style,abv,gtin}=req.body;
        if([name,brewery,style,gtin].some(value=>value?.includes('\0'))) throw problem('Проверьте текст предложения');
        const proposal=await submitProposal(db,user,id,{name,breweryName:brewery,styleName:style||null,abv:abv??null,gtin:gtin??null,
          source:'Представитель заведения, импорт меню KraPiva'});
        await audit(db,business,user,'menu.import_proposal',{id:proposal.id});
        return {id:proposal.id,status:proposal.status};
      });
    });
}
