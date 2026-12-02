import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {crc32,deflateRawSync} from 'node:zlib';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {bootstrapAdmin} from '../src/admin/auth.js';
import {factorCode} from '../src/admin/totp.js';
import {testDatabase} from './database.js';
import {positions} from '../src/catalog/repository.js';

function zip(entries:Record<string,string>) {
 const locals:Buffer[]=[],directories:Buffer[]=[];
 let offset=0;
 for (const [name,text] of Object.entries(entries)) {
  const filename=Buffer.from(name),data=Buffer.from(text),packed=deflateRawSync(data);
  const local=Buffer.alloc(30),directory=Buffer.alloc(46);
  local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);local.writeUInt16LE(8,8);
  local.writeUInt32LE(crc32(data),14);local.writeUInt32LE(packed.length,18);local.writeUInt32LE(data.length,22);
  local.writeUInt16LE(filename.length,26);
  directory.writeUInt32LE(0x02014b50);directory.writeUInt16LE(20,4);directory.writeUInt16LE(20,6);
  local.copy(directory,10,8,12);local.copy(directory,16,14,28);directory.writeUInt32LE(offset,42);
  locals.push(local,filename,packed);directories.push(directory,filename);
  offset+=local.length+filename.length+packed.length;
 }
 const end=Buffer.alloc(22),directory=Buffer.concat(directories);
 end.writeUInt32LE(0x06054b50);end.writeUInt16LE(Object.keys(entries).length,8);end.writeUInt16LE(Object.keys(entries).length,10);
 end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);
 return Buffer.concat([...locals,directory,end]);
}

function xlsx(rows:string[][]) {
 const content=rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((cell,j)=>
  '<c r="'+String.fromCharCode(65+j)+(i+1)+'" t="inlineStr"><is><t>'+cell+'</t></is></c>').join('')+'</row>').join('');
 return zip({
  '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
  '_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  'xl/workbook.xml':'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Каталог" sheetId="1" r:id="rId1"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
  'xl/worksheets/sheet1.xml':'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+content+'</sheetData></worksheet>',
 });
}

test('platform validates 10,000 CSV and XLSX rows, applies once, and safely rolls back an unused import',async t=>{
 const db=await testDatabase();
 await migrate(db.pool);
 await db.pool.query("INSERT INTO breweries(name,source,verification_status) VALUES('Тестовая пивоварня','Проверка импорта','verified')");
 const origin='http://127.0.0.1:53000';
 const key=randomBytes(32),factor=randomBytes(20),password=randomBytes(24).toString('base64url');
 const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_ADMIN_ORIGIN:origin,KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex')}),db.pool);
 t.after(async()=>{await app.close();await db.close();});
 await bootstrapAdmin(db.pool,key,'owner',password,factor);
 let clock=Date.now();
 t.mock.method(Date,'now',()=>clock);
 const proof=()=>({password,code:factorCode(factor,Math.floor(clock/30_000))});
 const next=()=>{clock+=30_000;return proof();};
 const signIn=await app.inject({method:'POST',url:'/admin/api/login',headers:{origin},payload:{login:'owner',...proof()}});
 assert.equal(signIn.statusCode,204,signIn.body);
 const cookie=String(signIn.headers['set-cookie']).split(';')[0]!;
 const call=async(path:string,body:object,status=200)=>{
  const response=await app.inject({method:'POST',url:'/admin/api/catalog/imports/'+path,headers:{origin,cookie},payload:body});
  assert.equal(response.statusCode,status,response.body);
  return response.json();
 };
 const rows=[['Название','Пивоварня','Источник'],...Array.from({length:10_000},(_,i)=>[
  'Импорт тест '+(i+1),'Тестовая пивоварня','Проверка импорта',
 ])];
 const mapping={name:0,brewery:1,source:2};
 const csv={format:'csv',file:Buffer.from(rows.map(row=>row.join(';')).join('\n')).toString('base64'),mapping};
 const excel={format:'xlsx',file:xlsx(rows).toString('base64')};
 const excelHeaders=await call('columns',excel);
 assert.equal(excelHeaders.total,10_000);
 const xlsxPreview=await call('preview',{...excel,mapping});
 assert.equal(xlsxPreview.accepted,10_000);
 const preview=await call('preview',csv);
 assert.equal(preview.total,10_000);
 assert.equal(preview.accepted,10_000);
 assert.deepEqual(preview.errors,[]);
 const before=(await db.pool.query('SELECT count(*)::int AS n FROM beer_positions')).rows[0].n;
 assert.equal(before,0);
 const batch=randomUUID();
 const request={...csv,checksum:preview.checksum};
 const saved=await call(batch,{...request,...next()});
 assert.equal(saved.count,10_000);
 assert.equal((await call(batch,{...request,...next()})).count,10_000);
 assert.equal((await db.pool.query("SELECT count(*)::int AS n FROM beer_positions WHERE status='verified'")).rows[0].n,10_000);
 const duplicate=await call('preview',{...csv,file:Buffer.from(rows.slice(0,2).map(row=>row.join(';')).join('\n')).toString('base64')});
 assert.equal(duplicate.errors.length,1);
 assert.equal((await call(batch+'/rollback',next())).count,10_000);
 assert.equal((await db.pool.query("SELECT count(*)::int AS n FROM beer_positions WHERE status='rejected'")).rows[0].n,10_000);
 const excelJob=await call(randomUUID(),{...excel,mapping,checksum:xlsxPreview.checksum,...next()});
 assert.equal(excelJob.count,10_000);
 const detailedRows=[
  'name,brewery,source,packaging,volume,gtin,gtinSource,ibu,description,edition,variant,originalName,aliases,substyle',
  'Synthetic detail,Тестовая пивоварня,https://example.invalid/product,bottle,500,00012345600012,https://example.invalid/package,37,Own facts,2026,Winter,Original winter,Снежный выпуск|Cold season,Winter IPA',
  'Synthetic detail,Тестовая пивоварня,https://example.invalid/product,bottle,500,,,0,,2026,Summer',
 ];
 const detailedMapping={name:0,brewery:1,source:2,packaging:3,volume:4,gtin:5,gtinSource:6,ibu:7,description:8,edition:9,variant:10,originalName:11,aliases:12,substyle:13};
 const detailed={format:'csv',file:Buffer.from(detailedRows.join('\n')).toString('base64'),mapping:detailedMapping};
 const details=await call('preview',detailed);
 assert.equal(details.accepted,2);
 assert.equal((await call(randomUUID(),{...detailed,checksum:details.checksum,...next()})).count,2);
 const {rows:[savedDetail]}=await db.pool.query(`SELECT p.edition,p.variant,r.ibu::float8,r.description,r.original_name,r.alternative_names,r.substyle,b.gtin,b.source
  FROM beer_positions p JOIN beer_releases r ON p.release_id=r.id JOIN barcode_mappings b ON p.id=b.position_id
  WHERE r.name='Synthetic detail'`);
 assert.deepEqual(savedDetail,{edition:'2026',variant:'Winter',ibu:37,description:'Own facts',
  gtin:'00012345600012',source:'https://example.invalid/package',
  original_name:'Original winter',alternative_names:['Снежный выпуск','Cold season'],substyle:'Winter IPA'});
 for(const q of ['original winter','snezhnyy vypusk','cold season','winter ipa']) {
  const match=await positions(db.pool,{q});
  assert.equal(match.items.length,1,q);
  assert.equal(match.items[0]?.variant,'Winter',q);
 }
 const unclear={...detailed,file:Buffer.from(detailedRows[0]+'\nSynthetic detail,Тестовая пивоварня,https://example.invalid/product,bottle,500')
  .toString('base64')};
 assert.equal((await call('preview',unclear)).accepted,0);
 const damaged={format:'xlsx',file:zip({'xl/vbaProject.bin':'denied'}).toString('base64')};
 await call('columns',damaged,422);
});
