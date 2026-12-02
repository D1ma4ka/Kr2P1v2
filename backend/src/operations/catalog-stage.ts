import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,readFile,rename,rm,stat,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {readCatalogImportRows,type Upload} from '../admin/catalog-import.js';
import {normalizeGtin} from '../catalog/gtin.js';

const fields = ['name','brewery','packaging','volume','abv','style','gtin','evidence','gtin_evidence',
 'quality','note','original_name','aliases','country','city','substyle','ibu','description','edition','variant'] as const;
type Field = typeof fields[number];
type Row = Record<Field,string>;
const statuses = ['VERIFIED','PARTIAL','CONFLICT','REVIEW','REJECTED'] as const;
type Quality = typeof statuses[number];
type Manifest = {
 file:string;format:Upload['format'];columns?:Partial<Record<Field,string>>;
 source:{id:string;kind:'real'|'synthetic';retrievedOn:string;url:string;reuseEvidence:string};
};
type Candidate = {
 record:Row;line:number;status:Quality;reason:string;gtin:string;codeEvidence:string;
};
const packagings = new Map([
 ['can','can'],['банка','can'],['ж/б','can'],['bottle','bottle'],['бутылка','bottle'],['стекло','bottle'],
 ['keg','keg'],['кег','keg'],['кега','keg'],['pet','pet'],['пэт','pet'],['plastic bottle','pet'],
]);
const normalized = (value:string)=>value.normalize('NFKC').toLowerCase().replaceAll('ё','е')
 .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const cell = (value:unknown)=>String(value??'').trim();
const csvCell = (value:string|number)=>'"'+String(value).replaceAll('"','""')+'"';
const csv = (table:(string|number)[][])=>table.map(row=>row.map(csvCell).join(',')).join('\n')+'\n';
const spreadsheet = (value:string)=>/^[=+\-@\t\r]/.test(value)?"'"+value:value;
function evidence(value:string) {
 try {
  const url = new URL(value);
  return value.length<=1000 && url.protocol==='https:' && !url.username && !url.password;
 } catch { return false; }
}

function readManifest(raw:Buffer):Manifest {
 const manifest=JSON.parse(raw.toString('utf8')) as Manifest;
 const source=manifest?.source;
 if (!source || !['real','synthetic'].includes(source.kind) || typeof source.id!=='string' ||
  !/^[a-z0-9][a-z0-9_-]{1,63}$/.test(source.id) || !evidence(source.url) ||
  typeof source.reuseEvidence!=='string' || !source.reuseEvidence.trim() || source.reuseEvidence.length>2000 ||
  typeof source.retrievedOn!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(source.retrievedOn) ||
  !Number.isFinite(Date.parse(source.retrievedOn)) || new Date(source.retrievedOn).toISOString().slice(0,10)!==source.retrievedOn ||
  !['csv','xlsx'].includes(manifest.format) || typeof manifest.file!=='string' || !manifest.file.trim()) {
  throw new Error('В манифесте укажите формат, файл, дату получения, HTTPS-источник и основание повторного использования');
 }
 if (manifest.columns && Object.entries(manifest.columns).some(([field,name])=>
  !fields.includes(field as Field) || typeof name!=='string' || !name.trim())) {
  throw new Error('columns сопоставляет известное поле с непустым заголовком');
 }
 return manifest;
}

function columns(header:unknown[],mapping:Manifest['columns']) {
 const names=header.map(value=>cell(value).normalize('NFC').toLowerCase());
 const result=new Map<Field,number>();
 const used=new Set<number>();
 for(const field of fields) {
  const mapped=mapping?.[field];
  const label=(mapped??field).trim().normalize('NFC').toLowerCase();
  const matches=names.flatMap((name,index)=>name===label?[index]:[]);
  if(matches.length>1 || (matches[0]!==undefined && used.has(matches[0])))
   throw new Error('Неоднозначный столбец: '+field);
  if(matches[0]!==undefined) {
   result.set(field,matches[0]);
   used.add(matches[0]);
  } else if(mapped || ['name','brewery','evidence','quality'].includes(field)) {
   throw new Error('Отсутствует столбец: '+field);
  }
 }
 return result;
}

function volumeMl(value:string) {
 const match=/^(\d{1,6}(?:[.,]\d{1,3})?)\s*(мл|ml|л|l)?$/iu.exec(value);
 if (!match) return '';
 const volume=Number(match[1]!.replace(',','.'))*(/^(л|l)$/iu.test(match[2]??'')?1000:1);
 const rounded=Math.round(volume);
 return Math.abs(volume-rounded)<1e-8 && rounded>0 && rounded<=100_000 ? String(rounded) : '';
}

function decimal(value:string,max:number) {
 const cleaned=value.replace(/\s*%$/u,'').replace(',','.');
 return /^\d{1,4}(?:\.\d{1,2})?$/.test(cleaned) && Number(cleaned)<=max ? String(Number(cleaned)) : '';
}

function candidate(raw:unknown[],map:Map<Field,number>,line:number):Candidate {
 const record=Object.fromEntries(fields.map(field=>[field,cell(raw[map.get(field)??-1])])) as Row;
 const input=record.quality.toUpperCase() as Quality;
 const row:Candidate={record,line,status:statuses.includes(input)?input:'REVIEW',reason:record.note,gtin:'',codeEvidence:''};
 const hold=(reason:string)=>{
  if(row.status==='VERIFIED'||row.status==='PARTIAL') row.status='REVIEW';
  row.reason=[row.reason,reason].filter(Boolean).join(' · ');
 };
 if(!statuses.includes(input)) hold('Нужен статус проверки');
 if(!record.name || record.name.length>200 || !record.brewery || record.brewery.length>200 ||
    !evidence(record.evidence) || Object.values(record).some(value=>value.includes('\0')))
  hold('Проверьте название, производителя и HTTPS-доказательство');
 if([record.name,record.brewery,record.style,record.description,record.edition,record.variant].some(value=>/^[=+\-@]/.test(value))) hold('Проверьте текстовое поле перед выгрузкой CSV');
 if(record.style.length>120) hold('Название стиля длиннее 120 знаков');
 const volume=volumeMl(record.volume);
 const packaging=packagings.get(record.packaging.normalize('NFKC').toLowerCase())??'';
 const abv=decimal(record.abv,100),ibu=decimal(record.ibu,1000);
 if((record.volume&&!volume)||(record.packaging&&!packaging)||(record.abv&&!abv)||(record.ibu&&!ibu))
  hold('Неверное или неоднозначное значение упаковки, объёма, ABV или IBU');
 if(record.gtin) {
  try {
   if(typeof raw[map.get('gtin')??-1]!=='string') throw new Error('Текстовый GTIN обязателен');
   row.gtin=normalizeGtin(record.gtin);
   row.codeEvidence=evidence(record.gtin_evidence)?record.gtin_evidence:'';
   if(!row.codeEvidence) hold('Нет доказательства связи GTIN с упаковкой');
  } catch { hold('GTIN должен быть текстом с допустимой длиной и контрольной цифрой'); }
 }
 if(record.description.length>5000||record.edition.length>120||record.variant.length>120)
  hold('Проверьте длину выпуска, варианта и описания');
 const aliases=record.aliases.split('|').map(value=>value.trim()).filter(Boolean);
 if(record.original_name.length>200||record.substyle.length>120||aliases.length>20||aliases.some(alias=>alias.length>200))
  hold('Проверьте длину оригинального названия, альтернатив и подстиля');
 if([record.original_name,record.substyle,...aliases].some(value=>/^[=+\-@]/.test(value)))
  hold('Проверьте расширенные поля перед выгрузкой CSV');
 record.volume=volume||record.volume;
 record.packaging=packaging||record.packaging;
 record.abv=abv||record.abv;
 record.ibu=ibu||record.ibu;
 if(row.status==='VERIFIED' && (!packaging||!volume||!abv||!record.style)) {
  row.status='PARTIAL';
  row.reason='Нет полного набора сведений об упаковке, объёме, стиле или крепости';
 }
 return row;
}

const identity = (row:Candidate)=>JSON.stringify([
 ...(['brewery','name','packaging'] as const).map(field=>normalized(row.record[field])), row.record.volume,
 ...(['edition','variant'] as const).map(field=>normalized(row.record[field])),
]);
function reviewDuplicates(rows:Candidate[]) {
 const byIdentity=new Map<string,Candidate>(),byCode=new Map<string,Candidate>();
 for(const row of rows) {
  if(row.status==='REJECTED'||!row.record.name||!row.record.brewery||!row.record.volume||!row.record.packaging) continue;
  const key=identity(row);
  const old=byIdentity.get(key);
  if(old) {
   const same = row.gtin===old.gtin && row.record.abv===old.record.abv && row.record.ibu===old.record.ibu &&
    normalized(row.record.style)===normalized(old.record.style) && normalized(row.record.substyle)===normalized(old.record.substyle);
   if(same && old.status==='VERIFIED' && row.status!=='CONFLICT') {
    row.status='REVIEW';
    row.reason='Повторяет строку '+old.line;
   } else {
    row.status=old.status='CONFLICT';
    row.reason='Совпадающая позиция требует сверки со строкой '+old.line;
    old.reason='Совпадающая позиция требует сверки со строкой '+row.line;
   }
  } else byIdentity.set(key,row);
  if(!row.gtin) continue;
  const other=byCode.get(row.gtin);
  if(other && identity(other)!==key) {
   row.status=other.status='CONFLICT';
   row.reason='Тот же GTIN заявлен для другой упаковки в строке '+other.line;
   other.reason='Тот же GTIN заявлен для другой упаковки в строке '+row.line;
  } else if(!other) byCode.set(row.gtin,row);
 }
}

async function writeImports(directory:string,rows:Candidate[]) {
 const header=csv([['name','brewery','packaging','volume','abv','style','gtin','source','gtinSource','ibu','description','edition','variant','originalName','aliases','substyle']]);
 const headerBytes=Buffer.byteLength(header);
 let count=0,bytes=headerBytes,lines:string[]=[];
 async function flush() {
  count++;
  await writeFile(join(directory,'admin-import-'+String(count).padStart(3,'0')+'.csv'),header+lines.join(''));
  lines=[];
  bytes=headerBytes;
 }
 for(const {record,gtin,codeEvidence} of rows) {
  const line=csv([[record.name,record.brewery,record.packaging,record.volume,record.abv,record.style,gtin,
   record.evidence,codeEvidence,record.ibu,record.description,record.edition,record.variant,record.original_name,record.aliases,record.substyle]]);
  const lineBytes=Buffer.byteLength(line);
  if (lines.length===1000 || bytes+lineBytes>4*1024*1024) await flush();
  lines.push(line);
  bytes+=lineBytes;
 }
 if(lines.length) await flush();
 return count;
}

const [manifestPath,stagingPath]=process.argv.slice(2);
if(!manifestPath||!stagingPath||process.argv.length!==4) throw new Error('Использование: catalog-stage.js MANIFEST.json ПАПКА');
process.umask(0o077);
const rawManifest=await readFile(manifestPath);
const manifest=readManifest(rawManifest);
const inputPath=resolve(dirname(manifestPath),manifest.file);
if((await stat(inputPath)).size>4*1024*1024) throw new Error('Разделите источник на файлы до 4 МБ');
const input=await readFile(inputPath);
const inputHash=createHash('sha256').update(input).digest('hex');
const digest=createHash('sha256').update('catalog-stage-v2\0').update(rawManifest).update(inputHash).digest('hex');
const destination=join(stagingPath,digest);
const prior=await readFile(join(destination,'summary.json'),'utf8').catch((error:NodeJS.ErrnoException)=>{
 if(error.code==='ENOENT') return null;
 throw error;
});
if(prior) {
 console.log(destination);
} else {
 const [header,...data]=await readCatalogImportRows({format:manifest.format,file:input.toString('base64')});
 const map=columns(header!,manifest.columns);
 const rows=data.map((raw,index)=>candidate(raw,map,index+2));
 reviewDuplicates(rows);
 await mkdir(stagingPath,{recursive:true});
 const work=await mkdtemp(join(stagingPath,'.pending-'));
 try {
  const reports=Object.fromEntries(statuses.map(status=>[status,rows.filter(row=>row.status===status)])) as Record<Quality,Candidate[]>;
  for(const status of statuses) {
   const data=reports[status].map(row=>[row.line,row.status,row.reason,...fields.map(field=>row.record[field])]);
   await writeFile(join(work,'krapiva_catalog_'+status.toLowerCase()+'.csv'),csv([
    ['line','status','reason',...fields],...data.map(row=>row.map(value=>typeof value==='string'?spreadsheet(value):value)),
   ]));
  }
  await writeFile(join(work,'krapiva_barcodes.csv'),csv([
   ['line','gtin','code_evidence','status'],...rows.filter(row=>row.gtin).map(row=>[
    row.line,row.gtin,row.codeEvidence,row.status,
   ]),
  ]));
  const eligible=manifest.source.kind==='real'?reports.VERIFIED:[];
  const importFiles=await writeImports(work,eligible);
  await writeFile(join(work,'summary.json'),JSON.stringify({
   source:manifest.source,inputSha256:inputHash,digest,processed:rows.length,
   counts:Object.fromEntries(statuses.map(status=>[status,reports[status].length])),
   candidatesForAdmin:eligible.length,importFiles,applied:0,
  },null,2)+'\n');
  try { await rename(work,destination); }
  catch(error) {
   if(!['EEXIST','ENOTEMPTY'].includes((error as NodeJS.ErrnoException).code??'')) throw error;
   if(!(await stat(join(destination,'summary.json'))).isFile()) throw error;
  }
  console.log(destination);
 } finally {
  await rm(work,{recursive:true,force:true});
 }
}
