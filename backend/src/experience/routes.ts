import type {FastifyInstance} from 'fastify';
import type pg from 'pg';
import {transaction} from '../db/pool.js';
import {ApiError,notFound} from '../http/errors.js';
import * as s from '../http/schemas.js';
import {russianCityCenter} from '../profiles/locations.js';

const trainingVersion=1;
const bool={type:'boolean'};
const city=s.object({
  id:s.cityId,city:{type:'string'},regionCode:s.nullableText(20),latitude:{type:'number'},longitude:{type:'number'},
});
const experience=s.object({
  trainingEnabled:bool,trainingVersion:{type:'integer'},offerIntro:bool,
  styles:{type:'array',items:s.object({id:s.uuid,name:{type:'string'}})},
  city:{anyOf:[city,{type:'null'}]},
});

interface ExperienceChanges {styleIds:string[];city:{id:number;name:string}|null;finishIntro:boolean}

async function preferences(db:pg.Pool|pg.PoolClient,user:string) {
  const {rows:[current]}=await db.query<{
    trainingEnabled:boolean;offerIntro:boolean;styles:{id:string;name:string}[];cityId:number|null;cityName:string|null;
  }>(`
    SELECT current.experience_training AS "trainingEnabled",
      current.experience_training AND p.intro_eligible AND p.intro_completed_version<$2 AS "offerIntro",
      p.discovery_city_id AS "cityId",p.discovery_city_name AS "cityName",
      coalesce((SELECT jsonb_agg(jsonb_build_object('id',s.id,'name',s.name) ORDER BY chosen.ordinality)
        FROM unnest(p.preferred_style_ids) WITH ORDINALITY AS chosen(id,ordinality)
        JOIN styles s ON s.id=chosen.id),'[]') AS styles
    FROM user_profiles p CROSS JOIN LATERAL
      (SELECT experience_training FROM platform_settings ORDER BY version DESC LIMIT 1) current
    WHERE p.user_id=$1`,[user,trainingVersion]);
  if(!current) throw notFound();
  const {cityId,cityName,...response}=current;
  return {...response,trainingVersion,city:cityId===null||cityName===null?null:await russianCityCenter(cityId,cityName)};
}

export function experienceRoutes(app:FastifyInstance,pool:pg.Pool) {
  const path='/v1/me/experience';
  const secured={security:[{bearerAuth:[]}],response:{...s.errors,200:experience}};
  app.get(path,{schema:secured},req=>preferences(pool,req.userId));
  app.put<{Body:ExperienceChanges}>(path,{schema:{...secured,body:s.object({
    styleIds:{type:'array',items:s.uuid,maxItems:5,uniqueItems:true},
    city:{anyOf:[s.object({id:s.cityId,name:{type:'string',minLength:1,maxLength:120}}),{type:'null'}]},finishIntro:bool,
  })}},async req=>{
    const {styleIds,city,finishIntro}=req.body;
    if(city&&!await russianCityCenter(city.id,city.name)) {
      throw new ApiError(422,'INVALID_CITY','Выберите город из списка');
    }
    return transaction(pool,async db=>{
      if(styleIds.length) {
        const {rowCount}=await db.query('SELECT id FROM styles s WHERE id=ANY($1::uuid[]) AND EXISTS(SELECT 1 FROM catalog_search c WHERE c.style_id=s.id)',[styleIds]);
        if(rowCount!==styleIds.length) throw new ApiError(422,'INVALID_STYLES','Выберите стили из каталога');
      }
      const updated=await db.query(`UPDATE user_profiles SET preferred_style_ids=$2,discovery_city_id=$3,discovery_city_name=$4,
        intro_completed_version=greatest(intro_completed_version,$5) WHERE user_id=$1`,
      [req.userId,styleIds,city?.id??null,city?.name??null,finishIntro?trainingVersion:0]);
      if(!updated.rowCount) throw notFound();
      return preferences(db,req.userId);
    });
  });
}
