import type {FastifyInstance,FastifyRequest} from 'fastify';
import type pg from 'pg';
import * as s from '../http/schemas.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import type {MediaService} from '../media/service.js';
import {platformState,requirePlatformFeature} from '../admin/platform-settings.js';
import {audit,card,workspace,type Identity} from './access.js';

const managers=['owner','manager'] as const;
const publicMenu='/business/menu/:id';
export const menuAnonymous='00000000-0000-0000-0000-000000000000';
const colors={type:'string',pattern:'^#[a-fA-F0-9]{6}$'};
export const menuPresetId={type:'string',pattern:'^[a-z][a-z0-9-]{1,39}$'};
const oneOf=(values:readonly string[])=>({type:'string',enum:values});
const fontStacks={sans:'system-ui,sans-serif',serif:'Georgia,serif',condensed:'"Arial Narrow",system-ui,sans-serif'};
const densities=['compact','extended'] as const;
const categories=['plain','line','card'] as const;
const textures=['plain','grid','stripe'] as const;
export type MenuStyle={primary:string;accent:string;background:string;font:keyof typeof fontStacks;
  density:typeof densities[number];category:typeof categories[number];texture:typeof textures[number]};
const colorKeys=['primary','accent','background'] as const;
export const menuStyleSchema=s.object({primary:colors,accent:colors,background:colors,font:oneOf(Object.keys(fontStacks)),
  density:oneOf(densities),category:oneOf(categories),texture:oneOf(textures)});
export const publicFields=['brewery','style','strength','bitterness','volume','price','rating','availability'] as const;
type Field=typeof publicFields[number];
export type MenuDesign={revision:number;presetId:string|null;style:MenuStyle;fields:Field[];logoId:string|null;photos:boolean};
const projection='revision,active,preset_id AS "presetId",style,fields,logo_id AS "logoId",photos';
const nullable=(item:object)=>({anyOf:[item,{type:'null'}]});
const draft=s.object({revision:{...s.version,minimum:0},presetId:nullable(menuPresetId),style:menuStyleSchema,
  fields:{type:'array',maxItems:publicFields.length,uniqueItems:true,items:oneOf(publicFields)},
  logoId:nullable(s.uuid),photos:{type:'boolean'}});
const defaultStyle:MenuStyle={primary:'#183128',accent:'#235b42',background:'#edf4ec',
  font:'sans',density:'extended',category:'plain',texture:'plain'};
type Db=pg.Pool | pg.PoolClient;

function luminance(color:string) {
  const values=color.slice(1).match(/.{2}/g)!.map(pair=>Number.parseInt(pair,16)/255);
  const channel=values.map(value=>value<=0.04045?value/12.92:((value+0.055)/1.055)**2.4);
  return channel[0]!*0.2126+channel[1]!*0.7152+channel[2]!*0.0722;
}
export function normalizedMenuStyle(input:MenuStyle) {
  const style={...input};
  for(const key of colorKeys) {
    if(!/^#[a-f0-9]{6}$/i.test(style[key])) throw new ApiError(422,'INVALID_MENU_COLOR','Укажите корректные цвета');
    style[key]=style[key].toLowerCase();
  }
  for(const color of [style.primary,style.accent]) {
    const [dark,light]=[luminance(style.background),luminance(color)].sort((a,b)=>a-b);
    if((light!+0.05)/(dark!+0.05)<4.5)
      throw new ApiError(422,'MENU_CONTRAST','Выберите основной и дополнительный цвета с достаточным контрастом к фону');
  }
  return style;
}
export async function publishedDesign(db:Db,id:string,enabled?:boolean) {
  if(!(enabled??(await platformState(db)).businessMenuDesign)) return null;
  const {rows:[data]}=await db.query<MenuDesign>(`SELECT ${projection} FROM business_menu_designs WHERE venue_id=$1 AND active`,[id]);
  return data??null;
}
export function enabledFields(design:MenuDesign|null) { return new Set(design?.fields??publicFields); }

async function approvedLogos(db:Db,id:string) {
  const {rows}=await db.query<{id:string;cover:boolean}>(`SELECT a.id,a.id=v.image_asset_id AS cover
    FROM venues v JOIN media_assets a ON a.id=v.image_asset_id OR EXISTS(
      SELECT 1 FROM venue_photos p WHERE p.venue_id=v.id AND p.media_id=a.id AND p.hidden_at IS NULL)
    WHERE v.id=$1 AND a.deleted_at IS NULL AND a.moderation_status='approved'
    ORDER BY cover DESC NULLS LAST,a.created_at LIMIT 13`,[id]);
  return rows;
}
async function hasMenu(db:Db,id:string) {
  if(!(await db.query("SELECT 1 FROM venue_menus WHERE venue_id=$1 AND state='published'",[id])).rowCount) throw notFound();
}
export async function menuPhotoIds(db:Db,id:string,positionId:string|null=null) {
  const {rows}=await db.query<{position_id:string;asset_id:string}>(`SELECT p.id AS position_id,a.id AS asset_id
    FROM venue_menu_items i JOIN beer_positions p ON p.id=i.position_id AND p.status='verified'
    JOIN beer_releases r ON r.id=p.release_id JOIN breweries b ON b.id=r.brewery_id AND b.verification_status='verified'
    JOIN media_assets a ON a.id=p.image_asset_id AND a.deleted_at IS NULL AND a.moderation_status='approved'
    WHERE i.venue_id=$1 AND i.state='published' AND NOT i.hidden AND ($2::uuid IS NULL OR p.id=$2)`,[id,positionId]);
  return new Map(rows.map(row=>[row.position_id,row.asset_id]));
}
export function designCss(style:MenuStyle) {
  const value=normalizedMenuStyle(style);
  return `:root[data-appearance]{--menu-primary:${value.primary};--menu-accent:${value.accent};--menu-background:${value.background};--menu-font:${fontStacks[value.font]??fontStacks.sans};}`;
}

export function menuDesignRoutes(app:FastifyInstance,pool:pg.Pool,allowTest:boolean,path:string,
  current:(req:FastifyRequest)=>Promise<string>,media?:MediaService) {
  const privatePath=path+'/menu/appearance';
  const schema={hide:true,params:s.object({kind:{type:'string',enum:['venue']},id:s.uuid})};
  const publicSchema={hide:true,params:s.idParams};
  app.get<{Params:Identity}>(privatePath,{schema},async req=>workspace(pool,req.params,await current(req),allowTest,managers,async db=>{
    await requirePlatformFeature(db,'businessMenuDesign');
    const id=req.params.id;
    const {rows:[existing]}=await db.query<MenuDesign&{active:boolean}>(`SELECT ${projection} FROM business_menu_designs WHERE venue_id=$1`,[id]);
    const {rows:presets}=await db.query('SELECT id,name,style FROM business_menu_design_presets WHERE published ORDER BY id');
    const logos=media?await approvedLogos(db,id):[];
    return {images:!!media,selected:existing?.active?existing:{revision:existing?.revision??0,active:false,presetId:null,style:defaultStyle,fields:publicFields,photos:false,
      logoId:logos.find(item=>item.cover)?.id??null},presets,logos};
  }));
  app.put<{Params:Identity;Body:MenuDesign}>(privatePath,{schema:{...schema,body:draft}},async req=>{
    const user=await current(req),id=req.params.id;
    return workspace(pool,req.params,user,allowTest,managers,async(db,business)=>{
      await requirePlatformFeature(db,'businessMenuDesign');
      const {revision,presetId,style,fields,logoId,photos}=req.body;
      const {rows:[before]}=await db.query<MenuDesign>(`SELECT ${projection} FROM business_menu_designs WHERE venue_id=$1`,[id]);
      if((before?.revision??0)!==revision) throw conflict();
      if(presetId&&presetId!==before?.presetId&&!(await db.query(
        'SELECT 1 FROM business_menu_design_presets WHERE id=$1 AND published',[presetId])).rowCount) throw notFound();
      if(photos&&!media) throw new ApiError(503,'MEDIA_UNAVAILABLE','Фотографии на сервере недоступны');
      if(logoId&&(!media||!(await approvedLogos(db,id)).some(logo=>logo.id===logoId))) throw notFound();
      const {rows:[saved]}=await db.query<MenuDesign>(`INSERT INTO business_menu_designs
        (venue_id,revision,preset_id,style,fields,logo_id,photos) VALUES($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT(venue_id) DO UPDATE SET revision=EXCLUDED.revision,active=true,preset_id=EXCLUDED.preset_id,style=EXCLUDED.style,
          fields=EXCLUDED.fields,logo_id=EXCLUDED.logo_id,photos=EXCLUDED.photos RETURNING ${projection}`,
      [id,revision+1,presetId,JSON.stringify(normalizedMenuStyle(style)),fields,logoId,photos]);
      await audit(db,business,user,'menu.appearance',{revision:saved!.revision,presetId});
      return saved;
    });
  });
  app.delete<{Params:Identity;Body:{revision:number}}>(privatePath,{schema:{...schema,body:s.object({revision:s.version})}},
    async req=>{
      const user=await current(req);
      return workspace(pool,req.params,user,allowTest,managers,async(db,business)=>{
        await requirePlatformFeature(db,'businessMenuDesign');
        const {rows:[result]}=await db.query(`UPDATE business_menu_designs SET active=false,revision=revision+1,logo_id=NULL
          WHERE venue_id=$1 AND revision=$2 AND active RETURNING revision`,[req.params.id,req.body.revision]);
        if(!result) throw conflict();
        await audit(db,business,user,'menu.appearance_reset',{revision:result.revision});
        return result;
      });
    });
  app.get<{Params:{id:string}}>(publicMenu+'/appearance.css',{schema:publicSchema},async(req,reply)=>{
    await card(pool,{id:req.params.id,kind:'venue'},allowTest);
    await hasMenu(pool,req.params.id);
    const design=await publishedDesign(pool,req.params.id);
    return reply.type('text/css; charset=utf-8').send(design?designCss(design.style):'');
  });
  if(media) {
    app.get<{Params:Identity&{assetId:string}}>(privatePath+'/logos/:assetId',{
      schema:{hide:true,params:s.object({kind:{type:'string',enum:['venue']},id:s.uuid,assetId:s.uuid})},
    },async(req,reply)=>{
      const user=await current(req),{id,assetId}=req.params;
      const bytes=await workspace(pool,req.params,user,allowTest,managers,async db=>{
        await requirePlatformFeature(db,'businessMenuDesign');
        if(!(await approvedLogos(db,id)).some(logo=>logo.id===assetId)) throw notFound();
        return media.get(menuAnonymous,assetId,true);
      });
      return reply.type('image/jpeg').send(bytes);
    });
    app.get<{Params:Identity&{positionId:string}}>(privatePath+'/photos/:positionId',{
      schema:{hide:true,params:s.object({kind:{type:'string',enum:['venue']},id:s.uuid,positionId:s.uuid})},
    },async(req,reply)=>{
      const user=await current(req),{id,positionId}=req.params;
      const bytes=await workspace(pool,req.params,user,allowTest,managers,async db=>{
        await requirePlatformFeature(db,'businessMenuDesign');
        const asset=(await menuPhotoIds(db,id,positionId)).get(positionId);
        if(!asset) throw notFound();
        return media.get(menuAnonymous,asset,true);
      });
      return reply.type('image/jpeg').send(bytes);
    });
    app.get<{Params:{id:string;assetId:string}}>(publicMenu+'/brand/:assetId',{
      schema:{hide:true,params:s.object({id:s.uuid,assetId:s.uuid})},
    },async(req,reply)=>{
      const {id,assetId}=req.params;
      await card(pool,{id,kind:'venue'},allowTest);
      await hasMenu(pool,id);
      const design=await publishedDesign(pool,id);
      if(design?.logoId!==assetId||!(await approvedLogos(pool,id)).some(logo=>logo.id===assetId)) throw notFound();
      return reply.type('image/jpeg').send(await media.get(menuAnonymous,assetId,true));
    });
    app.get<{Params:{id:string;positionId:string}}>(publicMenu+'/photos/:positionId',{
      schema:{hide:true,params:s.object({id:s.uuid,positionId:s.uuid})},
    },async(req,reply)=>{
      const {id,positionId}=req.params;
      await card(pool,{id,kind:'venue'},allowTest);
      if(!(await publishedDesign(pool,id))?.photos) throw notFound();
      const asset=(await menuPhotoIds(pool,id,positionId)).get(positionId);
      if(!asset) throw notFound();
      return reply.type('image/jpeg').send(await media.get(menuAnonymous,asset,true));
    });
  }
}
