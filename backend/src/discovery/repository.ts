import {authorizeOperator,auditOperator,type PlatformOperator} from '../admin/operator.js';
import type pg from 'pg';
import {requireModerator} from '../catalog/proposals.js';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import {validDate} from '../checkins/queries.js';
import {distanceSql,nearby,type NearbyQuery} from '../venues/repository.js';
import {publishedEvent} from './visibility.js';

export interface EventInput {
  version:number; venueId:string|null; title:string; description:string; source:string;
  startsAt:string; endsAt:string; published:boolean;
  organizer?:string|null; adminState?:'draft'|'published'|'cancelled'|'archived';
  breweryId?:string|null; address?:string|null; minimumAge?:number|null; availableFrom?:string|null;
  availableUntil?:string|null; collectionItemId?:string|null;
}
export interface BadgeInput {
  version:number; venueId:string; eventId:string|null; title:string; description:string;
  startsAt:string; endsAt:string; active:boolean;
}

function verifyWindow(startsAt:string,endsAt:string) {
  if(!validDate(startsAt)||!validDate(endsAt)||Date.parse(startsAt)>=Date.parse(endsAt))
    throw new ApiError(422,'INVALID_WINDOW','Укажите начало и более позднее окончание');
}

async function verifyVenue(db:pg.PoolClient,id:string,allowTest:boolean) {
  const result=await db.query(
    "SELECT 1 FROM venues WHERE id=$1 AND status='verified' AND (NOT is_test OR $2) FOR SHARE",
    [id,allowTest],
  );
  if(!result.rowCount) throw notFound();
}

const eventDetails=`e.id,e.title,e.description,e.starts_at AS "startsAt",e.ends_at AS "endsAt",
       e.organizer,e.brewery_id AS "breweryId",e.minimum_age AS "minimumAge",
       (SELECT name FROM kra_item_definitions i WHERE i.id=e.collection_item_id) AS "collectionItemName",
       (SELECT id FROM media_assets a WHERE a.id=e.image_asset_id AND a.deleted_at IS NULL
         AND a.moderation_status='approved') AS "imageAssetId",
       ARRAY(SELECT r.title FROM local_badge_targets t JOIN badge_rules r ON r.id=t.rule_id
         WHERE t.event_id=e.id AND r.active ORDER BY r.title,r.id) AS "badgeTitles"`;
const eventFields=`${eventDetails}, p.id AS "venueId",p.name AS "venueName",p.city,coalesce(e.address_override,p.address) AS address`;

export async function venueEvents(pool:pg.Pool,venueId:string,allowTest:boolean) {
  const result=await pool.query(`SELECT ${eventFields}
    FROM discovery_events e JOIN venues p ON p.id=e.venue_id
    WHERE p.id=$1 AND p.status='verified' AND (NOT p.is_test OR $2)
      AND ${publishedEvent}
    ORDER BY e.starts_at,e.id LIMIT 31`,[venueId,allowTest]);
  return {items:result.rows.slice(0,30),truncated:result.rows.length>30};
}
export async function breweryEvents(pool:pg.Pool,id:string,allowTest:boolean) {
 const {rows}=await pool.query(`SELECT ${eventDetails},v.id AS "venueId",v.name AS "venueName",
    coalesce(v.city,b.city) AS city,coalesce(e.address_override,v.address,b.address) AS address
   FROM discovery_events e JOIN breweries b ON b.id=e.brewery_id LEFT JOIN venues v ON v.id=e.venue_id
   WHERE b.id=$1 AND b.verification_status='verified' AND ${publishedEvent}
    AND (v.id IS NULL OR v.status='verified' AND (NOT v.is_test OR $2))
   ORDER BY e.starts_at,e.id LIMIT 31`,[id,allowTest]);
 return {items:rows.slice(0,30),truncated:rows.length>30};
}

export async function nearbyDiscovery(pool:pg.Pool,q:NearbyQuery,allowTest:boolean) {
  const args=[q.latitude,q.longitude,q.radiusKm,allowTest];
  const scope=`SELECT v.id,v.name,v.city,v.address,${distanceSql('$1','$2')} AS distance
   FROM venues v WHERE v.status='verified' AND v.coordinates_source IS NOT NULL AND (NOT v.is_test OR $4)
   AND abs(v.latitude-$1::float8) <= $3::float8 / 110`;
  const [places,events,badges]=await Promise.all([
    nearby(pool,{...q,limit:4},allowTest),
    pool.query(`WITH places AS (${scope}) SELECT ${eventFields},p.distance AS "distanceKm"
       FROM discovery_events e JOIN places p ON p.id=e.venue_id
       WHERE ${publishedEvent} AND p.distance<=$3 ORDER BY e.starts_at,p.distance,e.id LIMIT 30`,args),
    pool.query(`WITH places AS (${scope}) SELECT r.id,r.title,r.description,t.event_id AS "eventId",e.title AS "eventTitle",
       t.starts_at AS "startsAt",t.ends_at AS "endsAt",p.id AS "venueId",p.name AS "venueName",p.distance AS "distanceKm"
       FROM local_badge_targets t JOIN places p ON p.id=t.venue_id JOIN badge_rules r ON r.id=t.rule_id
       LEFT JOIN discovery_events e ON e.id=t.event_id
       WHERE r.active AND t.ends_at>now() AND (t.event_id IS NULL OR (${publishedEvent}))
       AND p.distance<=$3 ORDER BY p.distance,t.starts_at,r.id LIMIT 30`,args),
  ]);
  return {places:places.items,events:events.rows,badges:badges.rows};
}

export async function saveEvent(pool:pg.Pool,actor:PlatformOperator,id:string,input:EventInput,allowTest:boolean) {
  return transaction(pool,db=>saveEventIn(db,actor,id,input,allowTest));
}

export async function saveEventIn(db:pg.PoolClient,actor:PlatformOperator,id:string,input:EventInput,allowTest:boolean) {
    await authorizeOperator(db,actor,'events');
    verifyWindow(input.startsAt,input.endsAt);
    if(input.venueId) await verifyVenue(db,input.venueId,allowTest);
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,220030))',[id.toLowerCase()]);
    const previous=(await db.query(`SELECT version,venue_id,published,admin_state,brewery_id,address_override,minimum_age,available_from,
      available_until,collection_item_id FROM discovery_events WHERE id=$1 FOR UPDATE`,[id])).rows[0];
    if(previous?previous.version!==input.version:input.version!==0) throw conflict();
    if(previous&&previous.venue_id!==(input.venueId?.toLowerCase()??null)) {
      if(typeof actor==='string'||(await db.query('SELECT 1 FROM local_badge_targets WHERE event_id=$1',[id])).rowCount) throw conflict();
    }
    const brewery=input.breweryId===undefined?(previous?.brewery_id??null):input.breweryId;
    if(!input.venueId&&!brewery) throw new ApiError(422,'EVENT_HOST_REQUIRED','Выберите заведение или пивоварню');
    if(brewery&&!(await db.query("SELECT 1 FROM breweries WHERE id=$1 AND verification_status='verified' AND duplicate_of IS NULL FOR SHARE",[brewery])).rowCount)
      throw notFound();
    const from=input.availableFrom===undefined?(previous?.available_from??null):input.availableFrom;
    const until=input.availableUntil===undefined?(previous?.available_until??null):input.availableUntil;
    if(from&&until&&+new Date(from)>=+new Date(until))
      throw new ApiError(422,'INVALID_AVAILABILITY','Окончание показа должно быть позже начала');
    const item=input.collectionItemId===undefined?(previous?.collection_item_id??null):input.collectionItemId;
    if(item&&!(await db.query('SELECT 1 FROM kra_item_definitions WHERE id=$1 FOR SHARE',[item])).rowCount) throw notFound();
    if(!input.title.trim()||!input.description.trim()||!input.source.trim())
      throw new ApiError(422,'SOURCE_REQUIRED','Укажите название, описание и источник события');
    const result=await db.query(`INSERT INTO discovery_events(id,venue_id,title,description,source,starts_at,ends_at,published,organizer,admin_state,
       brewery_id,address_override,minimum_age,available_from,available_until,collection_item_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
      ON CONFLICT(id) DO UPDATE SET title=excluded.title,description=excluded.description,source=excluded.source,
       venue_id=excluded.venue_id,starts_at=excluded.starts_at,ends_at=excluded.ends_at,published=excluded.published,
       organizer=CASE WHEN $10::text IS NULL THEN discovery_events.organizer ELSE excluded.organizer END,
       brewery_id=excluded.brewery_id,address_override=excluded.address_override,minimum_age=excluded.minimum_age,
       available_from=excluded.available_from,available_until=excluded.available_until,collection_item_id=excluded.collection_item_id,
       admin_state=excluded.admin_state,version=discovery_events.version+1
      RETURNING id,version`,
      [id,input.venueId,input.title.trim(),input.description.trim(),input.source.trim(),input.startsAt,input.endsAt,input.published,
       input.organizer?.trim()??null,input.adminState??null,brewery,input.address===undefined?previous?.address_override??null:input.address?.trim()||null,
       input.minimumAge===undefined?previous?.minimum_age??null:input.minimumAge,from,until,item]);
    await auditOperator(db,actor,{action:'discovery.event.save',type:'event',id,reason:input.source.trim(),
      ...(previous?{before:{version:previous.version,published:previous.published,state:previous.admin_state}}:{}),
      after:{version:result.rows[0].version,published:input.published,state:input.adminState??null}});
    return result.rows[0];
}

export async function saveBadge(pool:pg.Pool,actor:PlatformOperator,id:string,input:BadgeInput,allowTest:boolean) {
  return transaction(pool,async db=>{
    await authorizeOperator(db,actor,'badges');
    verifyWindow(input.startsAt,input.endsAt);
    await verifyVenue(db,input.venueId,allowTest);
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,220031))',[id.toLowerCase()]);
    if(input.eventId) {
      const event=await db.query('SELECT 1 FROM discovery_events WHERE id=$1 AND venue_id=$2 AND starts_at<=$3 AND ends_at>=$4',
        [input.eventId,input.venueId,input.startsAt,input.endsAt]);
      if(!event.rowCount) throw new ApiError(422,'INVALID_EVENT','Период значка должен входить в период события в этом месте');
    }
    if(!input.title.trim()||!input.description.trim())
      throw new ApiError(422,'INVALID_BADGE','Укажите название и условия получения значка');
    const existing=(await db.query(`SELECT r.version,r.metric,t.venue_id,t.event_id,t.starts_at,t.ends_at FROM badge_rules r
      LEFT JOIN local_badge_targets t ON t.rule_id=r.id WHERE r.id=$1 FOR UPDATE OF r`,[id])).rows[0];
    if(existing&&(existing.version!==input.version||existing.metric!=='local_attendance'||existing.venue_id!==input.venueId.toLowerCase()||
       existing.event_id!==(input.eventId?.toLowerCase()??null)||existing.starts_at.getTime()!==Date.parse(input.startsAt)||existing.ends_at.getTime()!==Date.parse(input.endsAt))) throw conflict();
    if(!existing&&input.version!==0) throw conflict();
    const result=await db.query(`INSERT INTO badge_rules(id,metric,target,title,description,icon_key,active)
      VALUES($1,'local_attendance',1,$2,$3,'people',$4)
      ON CONFLICT(id) DO UPDATE SET title=excluded.title,description=excluded.description,active=excluded.active,version=badge_rules.version+1
      RETURNING id,version`,[id,input.title.trim(),input.description.trim(),input.active]);
    if(!existing) await db.query('INSERT INTO local_badge_targets(rule_id,venue_id,event_id,starts_at,ends_at) VALUES($1,$2,$3,$4,$5)',
      [id,input.venueId,input.eventId,input.startsAt,input.endsAt]);
    await auditOperator(db,actor,{action:'discovery.badge.save',type:'badge',id,
      ...(existing?{before:{version:existing.version}}:{}),after:{version:result.rows[0].version,active:input.active}});
    return result.rows[0];
  });
}

export async function verifyAttendance(pool:pg.Pool,actor:string,ruleId:string,checkinId:string,evidence:string,allowTest:boolean) {
  return transaction(pool,async db=>{
    await requireModerator(db,actor);
    if(!evidence.trim()) throw new ApiError(422,'EVIDENCE_REQUIRED','Укажите основание подтверждения посещения');
    const result=await db.query(`SELECT e.user_id FROM eligible_local_badge_checkins e
      JOIN badge_rules r ON r.id=e.rule_id AND r.active
      JOIN local_badge_targets t ON t.rule_id=r.id
      JOIN venues v ON v.id=t.venue_id AND (NOT v.is_test OR $3)
      WHERE e.rule_id=$1 AND e.checkin_id=$2`,[ruleId,checkinId,allowTest]);
    const userId=result.rows[0]?.user_id;
    if(!userId) throw new ApiError(422,'ATTENDANCE_INELIGIBLE','Чекин не подходит по месту, времени или текущему статусу');
    if(userId===actor) throw new ApiError(403,'SELF_VERIFICATION','Собственное посещение подтверждает другой модератор');
    const changed=await db.query(`INSERT INTO local_badge_attendance(rule_id,user_id,checkin_id,verified_by)
      VALUES($1,$2,$3,$4) ON CONFLICT(rule_id,user_id) DO UPDATE SET checkin_id=excluded.checkin_id,
      verified_by=excluded.verified_by,verified_at=now() WHERE local_badge_attendance.checkin_id<>excluded.checkin_id`,
      [ruleId,userId,checkinId,actor]);
    if(changed.rowCount) await db.query("INSERT INTO audit_events(actor_id,action,entity_type,entity_id,reason) VALUES($1,'discovery.attendance.verify','checkin',$2,$3)",
      [actor,checkinId,evidence.trim()]);
    return {verified:true};
  });
}
