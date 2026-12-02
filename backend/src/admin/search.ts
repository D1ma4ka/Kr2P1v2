import type pg from 'pg';
import {navigation, type AdminRole, type SectionId} from './access.js';

type Item = {id:string;title:string;detail:string;state:string;priority?:string;assignedLogin?:string;
  createdAt?:Date;lastActivity?:Date;emailVerified?:boolean;
  breweryName?:string;styleName?:string;abv?:number;packaging?:string;volumeMl?:number;city?:string;country?:string;address?:string};
type Result = Item & {section: SectionId};

// Each projection names only fields appropriate for display in the panel.
const sources = {
  users: `SELECT u.id::text, u.display_name AS title, coalesce(u.handle,'') AS detail,
    CASE WHEN u.status='active' AND u.access_restricted_until>now() THEN 'restricted' ELSE u.status END AS state,
    u.email,u.created_at,u.email_verified_at IS NOT NULL AS "emailVerified",
    greatest(b.window_start,(SELECT max(s.created_at) FROM sessions s WHERE s.user_id=u.id)) AS "lastActivity"
    FROM users u LEFT JOIN request_budgets b ON b.user_id=u.id WHERE u.status<>'deleted'`,
  catalog: `SELECT p.id::text, r.name AS title, concat_ws(' · ',b.name,p.variant,p.edition,p.packaging) AS detail,
    p.status AS state,b.name AS "breweryName",st.name AS "styleName",r.abv::float8,p.packaging,p.volume_ml AS "volumeMl",p.image_asset_id,p.duplicate_of
    FROM beer_positions p JOIN beer_releases r ON r.id=p.release_id
    JOIN breweries b ON b.id=r.brewery_id LEFT JOIN styles st ON st.id=r.style_id`,
  breweries: `SELECT id::text, name AS title, concat_ws(' · ',city,country) AS detail, verification_status AS state,city,country FROM breweries`,
  venues: `SELECT id::text, name AS title, concat_ws(' · ',city,address) AS detail, status AS state,city,address FROM venues
    WHERE NOT is_test OR $3::boolean`,
  reports: `SELECT r.id::text, CASE subject_type WHEN 'user' THEN 'Жалоба на профиль'
    WHEN 'checkin' THEN 'Жалоба на чекин' WHEN 'comment' THEN 'Жалоба на комментарий'
    WHEN 'photo' THEN 'Жалоба на фото' WHEN 'companion' THEN 'Жалоба на отметку'
    WHEN 'business_post' THEN 'Жалоба на публикацию организации' WHEN 'business_comment' THEN 'Жалоба на комментарий к публикации'
    WHEN 'venue' THEN 'Жалоба на заведение' ELSE 'Жалоба на карточку пива' END AS title,
    subject_id::text AS detail, CASE WHEN r.status='pending' AND EXISTS (
      SELECT 1 FROM report_questions q WHERE q.report_id=r.id AND q.answered_at IS NULL
    ) THEN 'needs_info' ELSE r.status END AS state,subject_type,r.created_at,priority,
    a.id AS reviewer,a.login AS "assignedLogin" FROM reports r LEFT JOIN admin_accounts a
    ON a.id=r.assigned_admin_id AND a.active AND a.role IN ('super_admin','administrator','moderator')`,
  proposals: `SELECT id::text,coalesce(proposed_data->>'name','Предложение') AS title,
    coalesce(proposed_data->>'breweryName','') AS detail,status AS state FROM position_proposals`,
  corrections: `SELECT id::text, target_label AS title, '' AS detail, status AS state FROM catalog_corrections`,
  events: `SELECT e.id::text, e.title, coalesce(v.name,b.name) AS detail, CASE WHEN e.published AND e.ends_at<=now() THEN 'finished'
      WHEN e.published AND (e.starts_at>now() OR e.available_from>now()) THEN 'scheduled'
      ELSE coalesce(e.admin_state,CASE WHEN e.published THEN 'published' ELSE 'draft' END) END AS state
    FROM discovery_events e LEFT JOIN venues v ON v.id=e.venue_id LEFT JOIN breweries b ON b.id=e.brewery_id
    WHERE (v.id IS NULL OR NOT v.is_test OR $3::boolean)`,
  badges: `SELECT id::text, title, '' AS detail, CASE WHEN active THEN 'active' ELSE 'inactive' END AS state FROM badge_rules`,
  pets: `SELECT id, name AS title, '' AS detail, CASE WHEN enabled THEN 'active' ELSE 'inactive' END AS state FROM kra_pet_definitions`,
} satisfies Partial<Record<SectionId, string>>;

export const listingSections = Object.keys(sources) as (keyof typeof sources)[];
const catalogQuality = {
  incomplete:`(item.abv IS NULL OR item."styleName" IS NULL OR nullif(btrim(item.packaging),'') IS NULL OR item."volumeMl" IS NULL)`,
  no_barcode:`NOT EXISTS(SELECT 1 FROM barcode_mappings m WHERE m.position_id=item.id::uuid AND m.status='verified')`,
  no_image:`NOT EXISTS(SELECT 1 FROM media_assets m WHERE m.id=item.image_asset_id AND m.deleted_at IS NULL AND m.moderation_status='approved')`,
  code_conflict:`EXISTS(SELECT 1 FROM barcode_mappings m JOIN barcode_mappings other ON other.gtin=m.gtin
    AND other.position_id<>m.position_id AND other.status IN ('pending','verified')
    WHERE m.position_id=item.id::uuid AND m.status IN ('pending','verified'))`,
} as const;
export type CatalogQualityFilter = keyof typeof catalogQuality;
export const catalogQualityFilters=Object.keys(catalogQuality) as CatalogQualityFilter[];


export async function searchSection(
  pool: pg.Pool, section: keyof typeof sources, allowTest: boolean, text: string, limit: number, offset = 0, id = '',
  options:{contact?:boolean;state?:string;subject?:string;sort?:string;priority?:string;assignment?:string;actorId?:string;quality?:CatalogQualityFilter} = {},
) {
  const source = sources[section];
  const isUser=section==='users';
  const email=isUser&&options.contact?"OR lower(item.email)=lower($1)":'';
  const isReport=section==='reports';
  const timeOrder=isUser?(options.sort==='recent'?'item.created_at DESC,'
    :options.sort==='active'?'item."lastActivity" DESC NULLS LAST,':''):'';
  const nameOrder=options.sort==='name_desc'?'lower(item.title) DESC':'lower(item.title)';
  const reportOrder=isReport?"CASE item.priority WHEN 'urgent' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,item.created_at,":'';
  const reportFields=isReport?',item.priority,item."assignedLogin"':'';
  const userFields=isUser?',item.created_at AS "createdAt",item."lastActivity",item."emailVerified"':'';
  const displayFields={catalog:',item."breweryName",item."styleName",item.abv,item.packaging,item."volumeMl"',
    breweries:',item.city,item.country',venues:',item.city,item.address'};
  const extraFields=section==='catalog'||section==='breweries'||section==='venues'?displayFields[section]:'';
  const reportFilter=isReport?`AND ($7::text='' OR item.subject_type=$7) AND ($8::text='' OR item.priority=$8)
    AND ($9::text='' OR ($9='mine' AND item.reviewer=$10::uuid) OR ($9='unassigned' AND item.reviewer IS NULL))`:'';
  const qualityFilter=section==='catalog'&&options.quality
    ?`AND item.state='verified' AND item.duplicate_of IS NULL AND ${catalogQuality[options.quality]}`:'';
  const args=[text,limit,allowTest,offset,id,options.state??''];
  const {rows} = await pool.query<Item>(`SELECT item.id,item.title,item.detail,item.state${reportFields}${userFields}${extraFields} FROM (${source}) AS item WHERE
    ($5::text = '' OR item.id=$5) AND ($1::text = '' OR item.id=lower($1) OR
      strpos(lower(item.title || ' ' || item.detail),lower($1)) > 0 ${email})
    AND $3::boolean IS NOT NULL AND ($6::text='' OR item.state=$6) ${reportFilter} ${qualityFilter}
    ORDER BY item.id=lower($1) DESC,item.state='pending' DESC,${reportOrder}${timeOrder}${nameOrder},item.id LIMIT $2 OFFSET $4`,
    isReport?[...args,options.subject??'',options.priority??'',options.assignment??'',options.actorId??null]:args);
  return rows;
}

export async function globalSearch(pool: pg.Pool, role: AdminRole, allowTest: boolean, text: string): Promise<Result[]> {
  const allowed = navigation(role);
  const sections = listingSections.filter(section => allowed.includes(section));
  // Sequential per request to avoid occupying the full connection pool for one search.
  const results: Result[] = [];
  for (const section of sections) {
    const rows = await searchSection(pool, section, allowTest, text, 4, 0, '', {contact:['super_admin','administrator'].includes(role)});
    results.push(...rows.map(item => ({...item, section})));
  }
  return results;
}
