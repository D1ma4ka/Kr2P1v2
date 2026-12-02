import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {promisify} from 'node:util';

const exec=promisify(execFile);

test('catalog staging preserves GTIN text and quarantines unproved, incomplete and conflicting rows',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'krapiva-synthetic-catalog-stage-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 const source=join(directory,'source.csv'),manifest=join(directory,'manifest.json'),out=join(directory,'out');
 const product='https://example.invalid/synthetic/product';
 const pack='https://example.invalid/synthetic/package';
 const lines=[
  ['name','brewery','packaging','volume','abv','style','gtin','evidence','gtin_evidence','quality','ibu'],
  ['Synthetic sample','Synthetic producer','банка','0,33 л','6,5%','IPA','00012345600012',product,pack,'VERIFIED','0'],
  ['Synthetic sample','Synthetic producer','бутылка?','0,5 л','6.5','IPA','',product,'','VERIFIED',''],
  ['Synthetic sample','Synthetic producer','бутылка','0,5 л','6.5','IPA','',product,'','VERIFIED',''],
  ['Synthetic conflict','Synthetic producer','can','500','4','Lager','4006381333931',product,pack,'VERIFIED',''],
  ['Synthetic other','Synthetic producer','can','330','4','Lager','04006381333931',product,pack,'VERIFIED',''],
  ['Synthetic invalid GTIN','Synthetic producer','can','330','4','Lager','4006381333932',product,pack,'VERIFIED',''],
  ['Synthetic unproved GTIN','Synthetic producer','can','330','4','Lager','96385074',product,'','VERIFIED',''],
  ['Synthetic partial','Synthetic producer','can','','4','Lager','',product,'','VERIFIED',''],
  ['Synthetic rejected','Synthetic producer','','','','','',product,'','REJECTED',''],
 ];
 await writeFile(source,lines.map(row=>row.map(value=>JSON.stringify(value)).join(',')).join('\n'));
 const run=async()=> (await exec(process.execPath,['dist/src/operations/catalog-stage.js',manifest,out])).stdout.trim();
 const configuration={file:'source.csv',format:'csv',source:{
  id:'synthetic-input',kind:'real',url:product,retrievedOn:'2026-12-02',reuseEvidence:'Isolated test fixture',
 }};
 await writeFile(manifest,JSON.stringify(configuration));
 const staged=await run();
 const result=JSON.parse(await readFile(join(staged,'summary.json'),'utf8'));
 assert.equal(result.processed,9);
 assert.deepEqual(result.counts,{VERIFIED:2,PARTIAL:1,CONFLICT:2,REVIEW:3,REJECTED:1});
 assert.equal(result.candidatesForAdmin,2);
 assert.equal(result.applied,0);
 const admin=await readFile(join(staged,'admin-import-001.csv'),'utf8');
 assert.match(admin,/"can","330","6.5","IPA","00012345600012"/);
 assert.match(admin,/"bottle","500","6.5","IPA","","https:/);
 assert.match(admin,/"https:\/\/example.invalid\/synthetic\/package","0"/);
 assert.doesNotMatch(admin,/Synthetic conflict|Synthetic unproved GTIN/);
 assert.equal(await run(),staged);
 assert.deepEqual(await readdir(out),[result.digest]);
 configuration.source.kind='synthetic';
 await writeFile(manifest,JSON.stringify(configuration));
 const synthetic=await run();
 assert.notEqual(staged,synthetic);
 assert.equal(JSON.parse(await readFile(join(synthetic,'summary.json'),'utf8')).candidatesForAdmin,0);
 assert.ok(!(await readdir(synthetic)).some(name=>name.startsWith('admin-import-')));
});
