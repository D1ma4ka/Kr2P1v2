import type {FastifyInstance} from 'fastify';
import type pg from 'pg';
import QRCode from 'qrcode';
import * as s from '../http/schemas.js';
import {notFound} from '../http/errors.js';
import {readMenu} from '../menus/repository.js';
import {card} from './access.js';

const replacements:Record<string,string>={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
const escaped=(value:string)=>value.replace(/[&<>"']/g,char=>replacements[char]!);
type MenuItem={sectionId:string;name:string;breweryName:string;volumeMl:number|null;price:number|null;currency:string|null;available:boolean};
export function publicMenus(app:FastifyInstance,pool:pg.Pool,allowTest:boolean,origin:string) {
 const schema={hide:true,params:s.idParams};
 const path='/business/menu/:id';
 app.get<{Params:{id:string}}>(path,{schema},async(req,reply)=>{
  const id=req.params.id,org=await card(pool,{id,kind:'venue'},allowTest);
  const {menu}=await readMenu(pool,'00000000-0000-0000-0000-000000000000',id,allowTest,'published',null,true);
  if(!menu) throw notFound();
  const sections=menu.sections.map((section:{id:string;name:string})=>{
   const items=(menu.items as MenuItem[]).filter(item=>item.sectionId===section.id);
   if(!items.length) return '';
   return `<section class="card"><h2>${escaped(section.name)}</h2>${items.map(item=>{
    const price=item.price===null?'':new Intl.NumberFormat('ru',{style:'currency',currency:item.currency!}).format(item.price);
    return `<article><h3>${escaped(item.name)}</h3><p class="muted">${escaped(item.breweryName)}${item.volumeMl?' · '+item.volumeMl+' мл':''}</p>
     <p>${escaped(price)}${item.available?'':' · Сейчас нет в наличии'}</p></article>`;
   }).join('')}</section>`;
  }).join('');
  return reply.type('text/html; charset=utf-8').send(`<!doctype html><html lang="ru"><head><meta charset="utf-8">
   <meta name="viewport" content="width=device-width, initial-scale=1"><title>Меню · ${escaped(org.name)}</title>
   <link rel="stylesheet" href="/business/style.css"></head><body><main class="public-menu stack">
   <h1>${escaped(org.name)}</h1><p class="muted">Меню заведения</p>${sections||'<p>Позиции появятся после обновления меню.</p>'}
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
