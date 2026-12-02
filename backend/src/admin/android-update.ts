import {ApiError} from '../http/errors.js';
import * as s from '../http/schemas.js';

export const updateTypes=['optional','recommended','required'] as const;
const packageIds=['ru.krapiva.app','ru.krapiva.app.debug','ru.krapiva.app.staging'] as const;
const versionName={type:'string',minLength:1,maxLength:40,pattern:'^[a-zA-Z0-9._-]+$'};
const digest={type:'string',pattern:'^[a-f0-9]{64}$'};
const nullable=(item:unknown)=>({anyOf:[item,{type:'null'}]});
export const androidUpdateSchema=nullable(s.object({
  type:{type:'string',enum:updateTypes},
  versionName,minimumName:nullable(versionName),recommendedName:nullable(versionName),
  build:{type:'integer',minimum:1,maximum:999999999},
  minimumSdk:{type:'integer',minimum:26,maximum:100},
  packageName:{type:'string',enum:packageIds},
  source:{type:'string',minLength:1,maxLength:400},
  publishedAt:s.timestamp,
  notes:{type:'string',minLength:1,maxLength:2000,pattern:'\\S'},
  checksum:nullable(digest),certificate:nullable(digest),
}));

export type AndroidUpdate={
  type:typeof updateTypes[number];versionName:string;minimumName:string|null;recommendedName:string|null;
  build:number;minimumSdk:number;packageName:typeof packageIds[number];source:string;publishedAt:string;notes:string;
  checksum:string|null;certificate:string|null;
};

export function trustedAndroidSource(source:string,packageName:string) {
  let link:URL;
  try { link=new URL(source); } catch { return false; }
  if(link.protocol!=='https:'||link.username||link.password||link.port||link.hash||
    link.href!==source||/%|\\\\/.test(link.pathname)) return false;
  const github=link.origin==='https://github.com'&&
    /^\/D1ma4ka\/Kr2P1v2\/releases\/tag\/[A-Za-z0-9._-]+$/.test(link.pathname)&&!link.search;
  const play=link.origin==='https://play.google.com'&&link.pathname==='/store/apps/details'&&link.search==='?id='+packageName;
  const rustore=link.origin==='https://www.rustore.ru'&&link.pathname==='/catalog/app/'+packageName&&!link.search;
  return github||packageName==='ru.krapiva.app'&&(play||rustore);
}

export function validateAndroidUpdate(update:AndroidUpdate,minimum:number,recommended:number) {
  const validSource=trustedAndroidSource(update.source,update.packageName);
  const github=update.source.startsWith('https://github.com/');
  if(!validSource||github&&(!update.checksum||!update.certificate))
    throw new ApiError(422,'UPDATE_SOURCE','Проверьте доверенную ссылку, SHA-256 APK и сертификат подписи');
  if(update.build<recommended||update.build<minimum||update.type==='required'&&minimum===0)
    throw new ApiError(422,'UPDATE_VERSION','Проверьте текущую, рекомендуемую и минимальную сборки');
  if(!Number.isFinite(Date.parse(update.publishedAt))||update.notes.includes('\0'))
    throw new ApiError(422,'UPDATE_METADATA','Проверьте дату выпуска и описание');
}
