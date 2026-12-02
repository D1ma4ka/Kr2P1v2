import type pg from 'pg';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import type {AdminPrincipal} from '../admin/access.js';
import {auditOperator,authorizeOperator} from '../admin/operator.js';
import {catalogUuid} from '../admin/pet-editor.js';

export const phraseContexts=['greet','touch','treat','wardrobe','room'] as const;
export type PhraseContext=typeof phraseContexts[number];

interface Configuration {
  version:number;
  idleSeconds:number;
  touch:boolean;
  treat:boolean;
  wardrobe:boolean;
  room:boolean;
  idle:boolean;
}
interface Phrase {
  id:string;
  context:PhraseContext;
  phrase:string;
  enabled:boolean;
  version:number;
}

const configuration='version,idle_seconds AS "idleSeconds",touch,treat,wardrobe,room,idle';

export async function personality(pool:pg.Pool,id:string,operator=false) {
  const {rows:[result]}=await pool.query<Configuration & {phrases:Phrase[]}>(`
    SELECT ${configuration},
      coalesce((SELECT jsonb_agg(to_jsonb(l)-'definition_id' ORDER BY l.context,l.phrase,l.id)
        FROM kra_pet_lines l WHERE l.definition_id=c.definition_id AND ($2 OR l.enabled)),'[]') AS phrases
    FROM kra_pet_personality c WHERE definition_id=$1
      AND ($2 OR (SELECT pet_expressions FROM platform_settings ORDER BY version DESC LIMIT 1))`,[id,operator]);
  if(!result) throw notFound();
  return result;
}

export async function savePersonality(pool:pg.Pool,actor:AdminPrincipal,id:string,input:Configuration) {
  return transaction(pool,async db=>{
    await authorizeOperator(db,actor,'pets');
    const before=(await db.query<Configuration>(`SELECT ${configuration} FROM kra_pet_personality
      WHERE definition_id=$1 FOR UPDATE`,[id])).rows[0];
    if(!before) throw notFound();
    if(before.version!==input.version) throw conflict();
    const after=(await db.query<Configuration>(`UPDATE kra_pet_personality SET version=version+1,idle_seconds=$2,
      touch=$3,treat=$4,wardrobe=$5,room=$6,idle=$7 WHERE definition_id=$1 RETURNING ${configuration}`,
    [id,input.idleSeconds,input.touch,input.treat,input.wardrobe,input.room,input.idle])).rows[0]!;
    await auditOperator(db,actor,{action:'pet.personality.save',type:'pet_definition',id:catalogUuid(id),before,after});
    return after;
  });
}

export async function savePhrase(pool:pg.Pool,actor:AdminPrincipal,definition:string,id:string,input:Omit<Phrase,'id'>) {
  const phrase=input.phrase.trim();
  if(!phrase || /[\u0000-\u001f]/u.test(phrase)) throw new ApiError(422,'INVALID_PET_PHRASE','Введите одну строку текста');
  return transaction(pool,async db=>{
    await authorizeOperator(db,actor,'pets');
    if(!(await db.query('SELECT 1 FROM kra_pet_personality WHERE definition_id=$1',[definition])).rowCount) throw notFound();
    const before=(await db.query<Phrase>(`SELECT id,context,phrase,enabled,version FROM kra_pet_lines
      WHERE definition_id=$1 AND id=$2 FOR UPDATE`,[definition,id])).rows[0];
    if((before?.version??0)!==input.version) throw conflict();
    const after=await db.query<Phrase>(`INSERT INTO kra_pet_lines(id,definition_id,context,phrase,enabled)
      VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO UPDATE SET context=excluded.context,phrase=excluded.phrase,
      enabled=excluded.enabled,version=kra_pet_lines.version+1
      WHERE kra_pet_lines.definition_id=excluded.definition_id AND kra_pet_lines.version=$6
      RETURNING id,context,phrase,enabled,version`,
    [id,definition,input.context,phrase,input.enabled,input.version]).catch(error=>{
      if(error.code==='23505') throw conflict();
      throw error;
    });
    if(!after.rows[0]) throw conflict();
    await auditOperator(db,actor,{action:'pet.phrase.save',type:'pet_phrase',id, ...(before?{before}:{}),after:after.rows[0]});
    return after.rows[0];
  });
}
