import assert from 'node:assert/strict'
import {setTimeout as pause} from 'node:timers/promises'
import {buildApp} from '../../backend/dist/src/app.js'
import {readConfig} from '../../backend/dist/src/config.js'
import {testDatabase} from '../../backend/dist/test/database.js'
import {migrate} from '../../backend/dist/src/db/migrate.js'
import {fixtures} from '../../backend/dist/test/fixtures.js'
// Created from backend with a local test-only DSN. No external traffic or app session.
if (process.env.NODE_ENV === 'production' ||
    !['127.0.0.1','localhost','[::1]'].includes(new URL(process.env.TEST_DATABASE_URL).hostname)) {
 throw Error('A local test database is required')
}
const db=await testDatabase()
const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent'}),db.pool)
try {
 await migrate(db.pool)
 const {a,b,position}=await fixtures(db.pool)
 await db.pool.query("UPDATE users SET handle='masterbear',display_name='Мастер Севера' WHERE id=$1",[b.id])
 await db.pool.query("UPDATE user_profiles SET profile_visibility='public',searchable=true WHERE user_id=$1",[b.id])
 const url=await app.listen({host:"127.0.0.1",port:0})
 const runs=[['positions',['Synthetic position','Synth','position','zznomatches'],'id',position],['users',['@MasterBear','mas','Севера','zznomatches'],'userId',b.id]]
 const times={users:[],positions:[]}
 async function get([path,queries,field,id],i,empty=false){
  const t=performance.now()
  const res=await fetch(url+'/v1/'+path+'?q='+encodeURIComponent(queries[i]),{headers:{authorization:'Bearer '+a.token},signal:AbortSignal.timeout(6000)})
  const body=await res.json(),ms=+(performance.now()-t).toFixed(2)
  assert.equal(res.status,200)
  if(i===3||empty)assert.equal(body.items.length,0)
  else assert.equal(body.items[0]?.[field],id,path+' index '+i)
  return ms
 }
 for(const r of runs)console.log(r[0],'warmup',await get(r,0))
 for(let i=0;i<20;i++){
  if(i%4===2) await pause(60000)
  for(const r of runs)times[r[0]].push(await get(r,i%4))
  console.log(i+1,times.positions.at(-1),times.users.at(-1))
 }
 await db.pool.query("UPDATE user_profiles SET searchable=false WHERE user_id=$1",[b.id])
 await get(runs[1],0,true)
 console.log('hidden PASS')
 for(const [path,v] of Object.entries(times)){
  const s=v.toSorted((a,b)=>a-b)
  console.log(path,v.join(' '),'median',((s[9]+s[10])/2).toFixed(2),'p95',s[18])
 }
} finally {await app.close();await db.close()}
