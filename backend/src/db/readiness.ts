import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import type pg from 'pg';
// Relative to both src/db and dist/src/db: migrations live at backend/migrations.
const root=new URL(import.meta.url.includes('/dist/')?'../../../migrations/':'../../migrations/',import.meta.url);
const expected=Promise.all(['001_foundation.sql','002_request_budgets.sql','003_accounts.sql','004_catalog.sql','005_catalog_batch_projection.sql','006_proposal_media_review.sql','007_diary.sql','008_social.sql','009_email_verification_codes.sql','010_places_badges_moderation.sql','011_password_reset_codes.sql','012_user_handles.sql','013_local_discovery.sql','014_saved_venues.sql','015_venue_menus.sql','016_verified_release_dates.sql','017_krapet.sql','018_krapet_content.sql','019_krapet_metrics.sql','020_profile_locations_and_links.sql','021_pet_activity_rewards.sql','022_pet_shop_collectibles.sql','023_account_erasure.sql','024_legal_acceptances.sql','025_user_blocks.sql','026_checkin_companions.sql','027_catalog_corrections.sql','028_organization_subscriptions.sql','029_checkin_reactions.sql','030_admin_foundation.sql','031_admin_access.sql','032_admin_catalog_import.sql','033_admin_content.sql','034_platform_settings.sql'].map(async name=>({name,
 sha256:createHash('sha256').update(await readFile(new URL(name,root))).digest('hex')})));
export async function databaseReady(pool:pg.Pool) {
 const result=await pool.query<{name:string;sha256:string}>('SELECT name,sha256 FROM schema_migrations ORDER BY name');
 const wanted=await expected;
 if(JSON.stringify(result.rows)!==JSON.stringify(wanted)) throw new Error('Migration history differs');
 // Resolve actual relations and privileges, not only the ledger. LIMIT 0 does not scan user rows.
 await pool.query('SELECT u.id,p.country_id,p.city_id,p.checkin_tagging,v.menu_notice FROM users u, user_profiles p, profile_links pl, sessions s, checkins c, media_assets m, request_budgets b, catalog_search cs, position_proposals pp, email_verification_codes ev, password_reset_codes pr, moderation_holds mh, discovery_events de, local_badge_targets lbt, local_badge_attendance lba, user_saved_venues sv, kra_pet_definitions kp, kra_wallets kw, kra_item_definitions ki, kra_art ka, kra_event_participation kep, user_blocks ub, checkin_companions ct, catalog_corrections cc, catalog_correction_history ch, organization_subscriptions os, checkin_reaction_notices rn, kra_wallet_entries kwe, platform_maintenance pm, admin_accounts aa, admin_sessions ass, admin_attempts at, admin_access_links al, admin_catalog_imports ai, platform_settings ps, platform_announcements pa, platform_announcement_preferences pap, venues v LIMIT 0');
}
