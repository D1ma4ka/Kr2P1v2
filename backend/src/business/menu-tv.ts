import type {FastifyInstance,FastifyRequest} from 'fastify';
import type pg from 'pg';
import QRCode from 'qrcode';
import * as s from '../http/schemas.js';
import {platformState,requirePlatformFeature} from '../admin/platform-settings.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import type {MediaService} from '../media/service.js';
import {readMenu} from '../menus/repository.js';
import {audit,card,roles,workspace,type Identity} from './access.js';
import {enabledFields,menuAnonymous,menuPhotoIds,publishedDesign} from './menu-design.js';
import {qrStudioOrigin} from './menu-qr.js';

const publicRoot='/business/menu/:id/tv';
const managers=['owner','manager'] as const;
const columns=`revision,enabled,orientation,resolution,theme,interval_seconds AS "intervalSeconds",show_prices AS "showPrices"`;
type Display={revision:number;enabled:boolean;orientation:'portrait'|'landscape';resolution:'1080p'|'2160p';
  theme:'light'|'dark';intervalSeconds:number;showPrices:boolean};
const defaults:Display={revision:0,enabled:false,orientation:'landscape',resolution:'1080p',
  theme:'dark',intervalSeconds:12,showPrices:true};
const displaySchema=s.object({revision:{...s.version,minimum:0},enabled:{type:'boolean'},
  orientation:{type:'string',enum:['portrait','landscape']},resolution:{type:'string',enum:['1080p','2160p']},
  theme:{type:'string',enum:['light','dark']},intervalSeconds:{type:'integer',minimum:5,maximum:120},showPrices:{type:'boolean'}});
type Item={positionId:string;sectionId:string;name:string;breweryName:string;styleName:string|null;abv:number|null;ibu:number|null;
  volumeMl:number|null;servingFormat:string|null;price:number|null;currency:string|null;publicAverageRating:number|null;available:boolean};

async function readSettings(db:pg.Pool|pg.PoolClient,id:string):Promise<Display> {
  const {rows:[data]}=await db.query<Display>(`SELECT ${columns} FROM business_tv_settings WHERE venue_id=$1`,[id]);
  return data??defaults;
}

async function cover(db:pg.Pool,id:string) {
  const {rows:[row]}=await db.query<{id:string}>(`SELECT a.id FROM venues v JOIN media_assets a ON a.id=v.image_asset_id
    WHERE v.id=$1 AND a.deleted_at IS NULL AND a.moderation_status='approved'`,[id]);
  return row?.id??null;
}

export function menuTvRoutes(app:FastifyInstance,pool:pg.Pool,allowTest:boolean,origin:string,path:string,html:Buffer,
  current:(req:FastifyRequest)=>Promise<string>,media?:MediaService) {
  const canonical=qrStudioOrigin(origin,allowTest);
  const adminPath=path+'/menu/tv';
  const secured={hide:true,params:s.object({kind:{type:'string',enum:['venue']},id:s.uuid})};
  const publicSchema={hide:true,params:s.idParams};
  app.get<{Params:Identity}>(adminPath,{schema:secured},async req=>{
    const user=await current(req);
    return workspace(pool,req.params,user,allowTest,roles,async db=>{
      await requirePlatformFeature(db,'businessTv');
      return readSettings(db,req.params.id);
    });
  });
  app.put<{Params:Identity;Body:Display}>(adminPath,{schema:{...secured,body:displaySchema}},async req=>{
    const user=await current(req),id=req.params.id,settings=req.body;
    if(!canonical) throw new ApiError(503,'PUBLIC_ADDRESS_REQUIRED','Настройте HTTPS-адрес публичного меню');
    return workspace(pool,req.params,user,allowTest,managers,async(db,business)=>{
      await requirePlatformFeature(db,'businessTv');
      const before=await readSettings(db,id);
      if(before.revision!==settings.revision) throw conflict();
      const {rows:[after]}=await db.query<Display>(`INSERT INTO business_tv_settings AS t
        (venue_id,revision,enabled,orientation,resolution,theme,interval_seconds,show_prices)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8)
        ON CONFLICT(venue_id) DO UPDATE SET revision=EXCLUDED.revision,enabled=EXCLUDED.enabled,
          orientation=EXCLUDED.orientation,resolution=EXCLUDED.resolution,theme=EXCLUDED.theme,
          interval_seconds=EXCLUDED.interval_seconds,show_prices=EXCLUDED.show_prices RETURNING ${columns}`,
      [id,before.revision+1,settings.enabled,settings.orientation,settings.resolution,settings.theme,
        settings.intervalSeconds,settings.showPrices]);
      await audit(db,business,user,'menu.tv_settings',{before,after});
      return after!;
    });
  });

  async function display(id:string) {
    if(!canonical) throw notFound();
    const [platform,settings]=await Promise.all([platformState(pool),readSettings(pool,id)]);
    if(!platform.businessTv || !settings.enabled) throw notFound();
    const venue=await card(pool,{id,kind:'venue'},allowTest);
    return {venue,settings};
  }
  async function published(id:string) {
    const {venue,settings}=await display(id);
    const {menu}=await readMenu(pool,menuAnonymous,id,allowTest,'published',null,true);
    if(!menu) throw notFound();
    return {venue,settings,menu};
  }
  app.get<{Params:{id:string}}>(publicRoot,{schema:publicSchema},async(req,reply)=>{
    await display(req.params.id);
    return reply.type('text/html; charset=utf-8').send(html);
  });
  app.get<{Params:{id:string}}>(publicRoot+'/data',{schema:publicSchema},async req=>{
    const id=req.params.id;
    const {venue,settings,menu}=await published(id);
    const design=await publishedDesign(pool,id),fields=enabledFields(design);
    const logo=media&&!design?await cover(pool,id):null;
    const photos=media&&design?.photos?await menuPhotoIds(pool,id):new Map();
    const publicRoot='/business/menu/'+id.toLowerCase();
    const itemsBySection=new Map<string,object[]>();
    for(const item of menu.items as Item[]) {
      const items=itemsBySection.get(item.sectionId)??[];
      const {name,breweryName,styleName,abv,ibu,volumeMl,servingFormat,publicAverageRating,available}=item;
      items.push({name,
        ...(fields.has('brewery')?{breweryName}:{}),...(fields.has('style')?{styleName}:{}),
        ...(fields.has('strength')?{abv}:{}),...(fields.has('bitterness')?{ibu}:{}),
        ...(fields.has('volume')?{volumeMl,servingFormat}:{}),...(fields.has('rating')?{publicAverageRating}:{}),
        ...(fields.has('availability')?{available}:{}),
        ...(settings.showPrices&&fields.has('price')?{price:item.price,currency:item.currency}:{}),
        ...(photos.has(item.positionId)?{photo:publicRoot+'/photos/'+item.positionId}:{}),
      });
      itemsBySection.set(item.sectionId,items);
    }
    const root=publicRoot+'/tv';
    const appearance=design?.style??null;
    return {name:venue.name,logo:design?.logoId?publicRoot+'/brand/'+design.logoId:logo?root+'/logo/'+logo:null,
      qr:root+'/qr',updatedAt:menu.updatedAt,appearance,
      orientation:settings.orientation,resolution:settings.resolution,theme:settings.theme,
      intervalSeconds:settings.intervalSeconds,sections:menu.sections.map((section:{id:string;name:string})=>
        ({name:section.name,items:itemsBySection.get(section.id)??[]})).filter((section:{items:object[]})=>section.items.length)};
  });
  app.get<{Params:{id:string}}>(publicRoot+'/qr',{schema:publicSchema},async(req,reply)=>{
    const id=req.params.id;
    await display(id);
    if(!(await pool.query("SELECT 1 FROM venue_menus WHERE venue_id=$1 AND state='published'",[id])).rowCount) throw notFound();
    const svg=await QRCode.toString(canonical+'/business/menu/'+id.toLowerCase(),{type:'svg',margin:4,errorCorrectionLevel:'Q'});
    return reply.type('image/svg+xml').send(svg);
  });
  if(media) app.get<{Params:{id:string;asset:string}}>(publicRoot+'/logo/:asset',{
    schema:{hide:true,params:s.object({id:s.uuid,asset:s.uuid})},
  },async(req,reply)=>{
    const {id,asset}=req.params;
    await display(id);
    if(asset!==await cover(pool,id)) throw notFound();
    return reply.type('image/jpeg').send(await media.get(menuAnonymous,asset,true));
  });
}
