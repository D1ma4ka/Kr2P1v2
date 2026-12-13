import {servingParts} from '../menus/serving.js';
import type {FastifyInstance} from 'fastify';
import type pg from 'pg';
import QRCode from 'qrcode';
import * as s from '../http/schemas.js';
import {notFound} from '../http/errors.js';
import {readMenu,type Serving} from '../menus/repository.js';
import {platformState} from '../admin/platform-settings.js';
import {recordMenuVisit} from './menu-views.js';
import {enabledFields,menuAnonymous,menuPhotoIds,publishedDesign} from './menu-design.js';
import {card} from './access.js';

const replacements:Record<string,string>={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
const escaped=(value:string)=>value.replace(/[&<>"']/g,char=>replacements[char]!);
type MenuItem={offers:Serving[];positionId:string;sectionId:string;name:string;breweryName:string;styleName:string|null;
 abv:number|null;ibu:number|null;volumeMl:number|null;price:number|null;currency:string|null;available:boolean;publicAverageRating:number|null};
export function publicMenus(app:FastifyInstance,pool:pg.Pool,allowTest:boolean,origin:string) {
 const schema={hide:true,params:s.idParams};
 const path='/business/menu/:id';
 app.get<{Params:{id:string}}>(path,{schema},async(req,reply)=>{
  const id=req.params.id,org=await card(pool,{id,kind:'venue'},allowTest);
  const [{menu},flags]=await Promise.all([readMenu(pool,menuAnonymous,id,allowTest,'published',null,true),platformState(pool)]);
  if(!menu) throw notFound();
  const design=await publishedDesign(pool,id,flags.businessMenuDesign);
  const fields=design?enabledFields(design):new Set(['brewery','volume','price','availability']);
  const route='/business/menu/'+id.toLowerCase();
  if(req.method==='GET'&&flags.businessReports&&!flags.maintenance) await recordMenuVisit(pool,id,origin.startsWith('https:'),req,reply);
  const photos=design?.photos?await menuPhotoIds(pool,id):new Map();
  const sections=menu.sections.map((section:{id:string;name:string})=>{
   const items=(menu.items as MenuItem[]).filter(item=>item.sectionId===section.id);
   if(!items.length) return '';
   return `<section class="card menu-category"><h2>${escaped(section.name)}</h2>${items.map(item=>{
    const servings=item.offers.map(raw=>{
     const offer={...raw,...servingParts(raw)};
     const label=[fields.has('volume')&&offer.volumeMl&&offer.volumeMl+' мл',
      fields.has('volume')&&offer.servingFormat,
      fields.has('price')&&offer.price!==null&&new Intl.NumberFormat('ru',{style:'currency',currency:offer.currency!}).format(offer.price),
      fields.has('availability')&&!offer.available&&'Сейчас нет в наличии'].filter(Boolean).join(' · ');
     return label?`<p>${escaped(label)}</p>`:'';
    }).join('');
    const details=[fields.has('brewery')&&item.breweryName,fields.has('style')&&item.styleName,
     fields.has('strength')&&item.abv!=null&&item.abv+' % ABV',fields.has('bitterness')&&item.ibu!=null&&item.ibu+' IBU',
     fields.has('rating')&&item.publicAverageRating!=null&&'★ '+new Intl.NumberFormat('ru',{maximumFractionDigits:2}).format(item.publicAverageRating)]
      .filter(Boolean).join(' · ');
    const image=photos.has(item.positionId)?`<img class="menu-photo" loading="lazy" src="${route}/photos/${item.positionId}" alt="">`:'';
    return `<article class="public-position">${image}<div><h3>${escaped(item.name)}</h3>${details?`<p class="muted">${escaped(details)}</p>`:''}
     ${servings}</div></article>`;
   }).join('')}</section>`;
  }).join('');
  const appearance=design?`data-appearance data-density="${escaped(design.style.density)}" data-category="${escaped(design.style.category)}" data-texture="${escaped(design.style.texture)}"`:'';
  const skin=design?`<link rel="stylesheet" href="/business/menu-design.css"><link rel="stylesheet" href="${route}/appearance.css">`:'';
  const logo=design?.logoId?`<img class="menu-logo" src="${route}/brand/${design.logoId}" alt="">`:'';
  return reply.type('text/html; charset=utf-8').send(`<!doctype html><html lang="ru" ${appearance}><head><meta charset="utf-8">
   <meta name="viewport" content="width=device-width, initial-scale=1"><title>Меню · ${escaped(org.name)}</title>
   <link rel="stylesheet" href="/business/style.css">${skin}</head><body><main class="public-menu stack">
   <header class="menu-heading">${logo}<div><p class="menu-brand muted">KraPiva · меню заведения</p><h1>${escaped(org.name)}</h1></div></header>
   ${sections||'<p>Позиции появятся после обновления меню.</p>'}
   </main></body></html>`);
 });
 app.get<{Params:{id:string}}>(path+'/qr',{schema},async(req,reply)=>{
  if(!origin.startsWith('https:')) throw notFound();
  const id=req.params.id;
  await card(pool,{id,kind:'venue'},allowTest);
  if(!(await pool.query("SELECT 1 FROM venue_menus WHERE venue_id=$1 AND state='published'",[id])).rowCount) throw notFound();
  const png=await QRCode.toBuffer(origin+'/business/menu/'+id,{width:480,errorCorrectionLevel:'M'});
  return reply.type('image/png').header('Content-Disposition','attachment; filename="krapiva-menu.png"').send(png);
 });
}
