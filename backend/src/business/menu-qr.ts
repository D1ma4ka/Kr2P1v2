import type {FastifyInstance,FastifyRequest} from 'fastify';
import type pg from 'pg';
import QRCode from 'qrcode';
import sharp from 'sharp';
import * as s from '../http/schemas.js';
import {requirePlatformFeature} from '../admin/platform-settings.js';
import {ApiError,notFound} from '../http/errors.js';
import type {MediaService} from '../media/service.js';
import {card,roles,workspace,type Identity} from './access.js';

const formats={a4:[210,297],a5:[148,210],a6:[105,148],table:[100,150],square:[120,120]} as const;
const themes={
  minimal:['#ffffff','#455a55'],dark:['#19181c','#ddbf8e'],craft:['#ead7b2','#8c562b'],
  light:['#ecf5f2','#2d7060'],krapiva:['#0b2f26','#c2ed73'],custom:['#ffffff','#295b42'],
} as const;
const outputTypes={svg:'image/svg+xml',png:'image/png',pdf:'application/pdf'} as const;
const enumOf=(value:Record<string,unknown>)=>({type:'string',enum:Object.keys(value)});
const color={type:'string',pattern:'^#[0-9a-fA-F]{6}$'};
const options=s.object({paper:enumOf(formats),theme:enumOf(themes),format:enumOf(outputTypes),
  background:color,accent:color,pattern:{type:'string',enum:['plain','border','dots']},
  qr:{type:'string',enum:['top','middle','bottom']},logo:s.uuid,
  title:{type:'string',maxLength:100},caption:{type:'string',maxLength:120},download:{type:'string',enum:['true']}},[]);
type Settings={paper?:keyof typeof formats;theme?:keyof typeof themes;format?:keyof typeof outputTypes;
  background?:string;accent?:string;pattern?:'plain'|'border'|'dots';qr?:'top'|'middle'|'bottom';
  title?:string;caption?:string;download?:'true';logo?:string};
const xmlEntities:Record<string,string>={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'};
const escaped=(value:string)=>value.replace(/[&<>"']/g,char=>xmlEntities[char]!);
const segmenter=new Intl.Segmenter('ru',{granularity:'grapheme'});

export function qrStudioOrigin(origin:string,allowTest:boolean) {
  const url=new URL(origin);
  if(url.protocol==='https:' || allowTest&&url.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(url.hostname))
    return url.origin;
  return null;
}

function contrastText(background:string) {
  const channels=background.slice(1).match(/.{2}/g)!.map(pair=>Number.parseInt(pair,16)/255);
  const [red,green,blue]=channels.map(value=>value<=0.04045?value/12.92:((value+0.055)/1.055)**2.4);
  return 0.2126*red!+0.7152*green!+0.0722*blue!>0.179?'#000000':'#ffffff';
}

function label(value:string,y:number,size:number,width:number,lineLimit:number,color:string,bold=false) {
  // Shape lines conservatively for Cyrillic, wide characters, and long unbroken words.
  const text=value.replace(/[\u0000-\u0020\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/ +/g,' ').trim();
  const max=Math.floor(width/(size*0.76));
  const glyphs=[...segmenter.segment(text)].map(({segment})=>segment);
  const lines:string[]=[];
  while(glyphs.length && lines.length<lineLimit) {
    const candidate=glyphs.slice(0,max);
    const space=candidate.lastIndexOf(' ');
    const count=glyphs.length<=max||space<max/2?max:space+1;
    const final=lines.length===lineLimit-1 && glyphs.length>count;
    lines.push(glyphs.splice(0,final?count-1:count).join('').trimEnd()+(final?'…':''));
  }
  const spans=lines.map((line,index)=>`<tspan x="500" dy="${index?size*1.25:0}">${escaped(line)}</tspan>`).join('');
  return `<text x="500" y="${y}" text-anchor="middle" fill="${color}" font-family="DejaVu Sans, sans-serif" font-size="${size}"${bold?' font-weight="bold"':''}>${spans}</text>`;
}

function artwork(settings:Settings,name:string,menuUrl:string,logo?:Buffer) {
  const paper=settings.paper??'a5',[widthMm,heightMm]=formats[paper];
  const height=Math.round(1000*heightMm/widthMm);
  const [defaultBackground,defaultAccent]=themes[settings.theme??'krapiva'];
  const background=settings.theme==='custom'?settings.background??defaultBackground:defaultBackground;
  const accent=settings.theme==='custom'?settings.accent??defaultAccent:defaultAccent;
  const foreground=contrastText(background);
  const qr=QRCode.create(menuUrl,{errorCorrectionLevel:'Q'}).modules;
  const moduleSize=Math.floor(525/(qr.size+8));
  const square=moduleSize*(qr.size+8);
  const x=Math.floor((1000-square)/2);
  const placement=settings.qr??'middle';
  const position=placement==='top'?78:placement==='bottom'?height-square-130:Math.floor((height-square)/2)+24;
  const markY=4*moduleSize;
  const path:string[]=[];
  for(let row=0;row<qr.size;row++) for(let col=0;col<qr.size;col++) {
    if(qr.get(row,col)) path.push(`M${(col+4)*moduleSize} ${row*moduleSize+markY}h${moduleSize}v${moduleSize}h-${moduleSize}z`);
  }
  const bodyY=placement==='top'?position+square+210:position+square+60;
  const headerY=placement==='top'?position+square+110:logo?135:107;
  const titleY=placement==='top'?bodyY:headerY+58;
  const captionY=placement==='bottom'?titleY+125:placement==='top'?bodyY+104:position+square+72;
  const decoration=settings.pattern==='plain'?'':
    `<rect x="25" y="25" width="950" height="${height-50}" rx="14" fill="none" stroke="${accent}" stroke-width="8"${settings.pattern==='dots'?' stroke-dasharray="2 18" stroke-linecap="round"':''}/>`;
  const logoTag=logo?`<image href="data:image/jpeg;base64,${logo.toString('base64')}" x="436" y="${placement==='top'?position+square+32:50}" width="128" height="70" preserveAspectRatio="xMidYMid meet"/>`:'';
  const title=settings.title?.trim()||name;
  const caption=settings.caption===undefined?'Откройте актуальное меню':settings.caption;
  const body=[
    `<rect width="1000" height="${height}" fill="${background}"/>`,decoration,logoTag,
    label(title,titleY,50,850,2,foreground,true),
    `<g transform="translate(${x} ${position})" shape-rendering="crispEdges"><rect width="${square}" height="${square}" fill="#ffffff"/><path d="${path.join('')}" fill="#000000"/></g>`,
    label(caption,captionY,30,850,2,foreground),
  ];
  const svg=(width:string,svgHeight:string)=>Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${svgHeight}" viewBox="0 0 1000 ${height}">${body.join('')}</svg>`);
  return {svg,widthMm,heightMm};
}

export function pdfPage(jpeg:Buffer,pixelWidth:number,pixelHeight:number,mmWidth:number,mmHeight:number) {
  const width=(mmWidth*72/25.4).toFixed(2),height=(mmHeight*72/25.4).toFixed(2);
  const draw=`q\n${width} 0 0 ${height} 0 0 cm\n/MenuImage Do\nQ\n`;
  const parts:Buffer[]=[Buffer.from('%PDF-1.4\n%'),Buffer.from([226,227,207,211,10])];
  const offsets=[0];
  let length=parts.reduce((sum,part)=>sum+part.length,0);
  const add=(...buffers:Buffer[])=>{parts.push(...buffers);length+=buffers.reduce((sum,part)=>sum+part.length,0);};
  function object(id:number,content:string,stream?:Buffer) {
    offsets.push(length);
    add(Buffer.from(`${id} 0 obj\n${content}\n`));
    if(stream) add(Buffer.from('stream\n'),stream,Buffer.from('\nendstream\n'));
    add(Buffer.from('endobj\n'));
  }
  object(1,'<< /Type /Catalog /Pages 2 0 R >>');
  object(2,'<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  object(3,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /MenuImage 5 0 R >> >> /Contents 4 0 R >>`);
  object(4,`<< /Length ${Buffer.byteLength(draw)} >>`,Buffer.from(draw));
  object(5,`<< /Type /XObject /Subtype /Image /Width ${pixelWidth} /Height ${pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`,jpeg);
  const xref=length;
  add(Buffer.from(`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
  return Buffer.concat(parts,length);
}

export function menuQrRoutes(app:FastifyInstance,pool:pg.Pool,allowTest:boolean,origin:string,path:string,
  current:(req:FastifyRequest)=>Promise<string>,media?:MediaService) {
  const canonical=qrStudioOrigin(origin,allowTest);
  let rendering=0;
  app.get<{Params:Identity;Querystring:Settings}>(path+'/menu/qr-studio',{
    schema:{hide:true,params:s.object({kind:{type:'string',enum:['venue']},id:s.uuid}),querystring:options},
  },async(req,reply)=>{
    if(!canonical) throw notFound();
    const settings=req.query;
    const org=req.params;
    const user=await current(req);
    const {name,logo}=await workspace(pool,org,user,allowTest,roles,async(db,business)=>{
      await requirePlatformFeature(db,'businessMenuQr');
      if(!(await db.query("SELECT 1 FROM venue_menus WHERE venue_id=$1 AND state='published'",[org.id])).rowCount) throw notFound();
      const organization=await card(db,org,allowTest);
      if(!settings.logo) return {name:organization.name,logo:undefined};
      if(!media || !(await db.query(`SELECT 1 FROM media_assets a JOIN venues v ON v.id=$1
        WHERE a.id=$2 AND a.business_owner_id=$3 AND a.deleted_at IS NULL AND a.moderation_status='approved'
          AND (v.image_asset_id=a.id OR EXISTS(SELECT 1 FROM venue_photos p
            WHERE p.venue_id=v.id AND p.media_id=a.id AND p.hidden_at IS NULL))`,[org.id,settings.logo,business])).rowCount) throw notFound();
      return {name:organization.name,logo:await media.getBusinessImage(db,business,settings.logo)};
    });
    const asset=artwork(settings,name,canonical+'/business/menu/'+org.id.toLowerCase(),logo);
    const format=settings.format??'svg';
    if(settings.download || format==='pdf')
      reply.header('Content-Disposition',`attachment; filename="krapiva-menu-${settings.paper??'a5'}.${format}"`);
    reply.header('Cache-Control','private, no-store').type(outputTypes[format]);
    if(format==='svg') return reply.header('Content-Security-Policy',"default-src 'none'; img-src data:; sandbox")
      .send(asset.svg(asset.widthMm+'mm',asset.heightMm+'mm'));
    if(rendering>=2) throw new ApiError(429,'EXPORT_BUSY','Повторите экспорт чуть позже');
    rendering++;
    try {
      const pixels=(mm:number)=>String(Math.round(mm*300/25.4));
      const image=sharp(asset.svg(pixels(asset.widthMm),pixels(asset.heightMm))).flatten({background:'white'});
      if(format==='png') return reply.send(await image.withDensity(300).png().toBuffer());
      const {data,info}=await image.jpeg({quality:98,chromaSubsampling:'4:4:4'}).toBuffer({resolveWithObject:true});
      return reply.send(pdfPage(data,info.width,info.height,asset.widthMm,asset.heightMm));
    } finally {rendering--;}
  });
}
