import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import type pg from 'pg';
import {migrationFiles} from './migrate.js';
// Relative to both src/db and dist/src/db: migrations live at backend/migrations.
const root=new URL(import.meta.url.includes('/dist/')?'../../../migrations/':'../../migrations/',import.meta.url);
let expected: Promise<{name:string;sha256:string}[]> | undefined;
function migrationChecksums() {
 return expected??=migrationFiles(root).then(files=>Promise.all(files.map(async name=>({
  name,sha256:createHash('sha256').update(await readFile(new URL(name,root))).digest('hex'),
 })))).catch(error=>{expected=undefined;throw error;});
}
export async function databaseReady(pool:pg.Pool) {
 const result=await pool.query<{name:string;sha256:string}>('SELECT name,sha256 FROM schema_migrations ORDER BY name');
 const wanted=await migrationChecksums();
 if(JSON.stringify(result.rows)!==JSON.stringify(wanted)) throw new Error('Migration history differs');
 // Resolve actual relations and privileges, not only the ledger. LIMIT 0 does not scan user rows.
 await pool.query(`SELECT c.evidence_image_id,m.role,i.token_hash,t.recipient_id,a.action,p.image_id,pc.post_id,
  pr.state,pp.version,pa.ends_at,fd.day,cv.views,ve.first_day,br.original_name,br.alternative_names,br.substyle,s.audience,ma.business_owner_id
  FROM business_claims c,business_members m,business_invitations i,business_transfers t,business_audit a,
  business_posts p,business_post_comments pc,business_proposals pr,business_plan_versions pp,business_plan_assignments pa,
  business_follower_days fd,business_card_view_days cv,business_card_view_epoch ve,beer_releases br,sessions s,media_assets ma LIMIT 0`);
 await pool.query('SELECT p.temporary_position_id,j.state,v.verification_status,f.version FROM position_proposals p,catalog_enrichment_jobs j,venue_external_verifications v,saved_catalog_filters f LIMIT 0');
 await pool.query('SELECT p.business_pos,i.enabled,x.state,m.position_id,v.pos_sync FROM platform_settings p,business_pos_integrations i,business_pos_runs x,business_pos_mappings m,business_plan_versions v LIMIT 0');
 await pool.query('SELECT p.business_trials,x.default_days,a.trial_revision FROM platform_settings p,business_trial_policy x,business_plan_assignments a LIMIT 0');
 await pool.query('SELECT p.business_reports,s.next_send_at,d.state,v.views,e.first_day,u.day FROM platform_settings p,business_report_preferences s,business_report_deliveries d,business_menu_view_days v,business_menu_view_epoch e,business_menu_view_visitors u LIMIT 0');
 await pool.query('SELECT p.business_menu_design,d.style,s.version FROM platform_settings p,business_menu_designs d,business_menu_design_presets s LIMIT 0');
 await pool.query('SELECT p.business_scheduling,q.post_id,z.timezone FROM platform_settings p,business_scheduled_posts q,business_publication_timezones z LIMIT 0');
 await pool.query('SELECT p.business_networks,n.id,b.venue_id FROM platform_settings p,business_networks n,business_network_access b LIMIT 0');
 await pool.query('SELECT p.business_menu_import,i.id FROM platform_settings p,business_menu_imports i LIMIT 0');
 await pool.query('SELECT p.business_tv,t.enabled FROM platform_settings p,business_tv_settings t LIMIT 0');
 await pool.query('SELECT ps.help_center,ps.business_menu_qr,hc.id,ha.published,i.status,v.idea_id FROM platform_settings ps,help_categories hc,help_articles ha,improvement_ideas i,improvement_votes v LIMIT 0');
 await pool.query('SELECT u.id,p.searchable,p.country_id,p.city_id,p.checkin_tagging,p.taste_visibility,p.preferred_style_ids,ps.taste_compatibility,ps.experience_training,ps.home_widgets,ps.pet_expressions,kpp.idle_seconds,kpl.phrase,ps.customer_support,ps.android_update,sr.status,se.fingerprint,v.menu_notice,u.access_restricted_until,r.priority,mn.user_id,v.operating_state,br.social_links,de.available_from,bv2.snapshot,ki.archived_at,ke.allow_checkin,pa.kind,pad.version,apc.id,vp.hidden_at,ct.hidden_at,ps.shop_sales,u.registered_via_profile_invitation,pi.id FROM users u, user_profiles p, profile_links pl, sessions s, checkins c, media_assets m, request_budgets b, catalog_search cs, position_proposals pp, email_verification_codes ev, password_reset_codes pr, moderation_holds mh, discovery_events de, local_badge_targets lbt, local_badge_attendance lba, user_saved_venues sv, kra_pet_definitions kp, kra_wallets kw, kra_item_definitions ki, kra_art ka, kra_event_participation kep, user_blocks ub, checkin_companions ct, catalog_corrections cc, catalog_correction_history ch, organization_subscriptions os, checkin_reaction_notices rn, kra_wallet_entries kwe, platform_maintenance pm, admin_accounts aa, admin_sessions ass, admin_attempts at, admin_access_links al, admin_catalog_imports ai, platform_settings ps, platform_announcements pa, admin_partner_campaigns apc, venue_photos vp, platform_announcement_deliveries pad, platform_announcement_preferences pap, business_verification_reviews bv, business_representative_reviews brw, admin_catalog_merges acm, moderation_notices mn, reports r, report_questions rq, platform_hourly_metrics hm, platform_job_status j, kra_active_days ad, badge_editor_versions bv2, kra_economy ke, breweries br, venues v, profile_invitations pi,kra_pet_personality kpp,kra_pet_lines kpl,support_reports sr,support_failure_events se LIMIT 0');
}
