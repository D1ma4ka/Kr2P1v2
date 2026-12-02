import {createPool} from '../db/pool.js';

const url = process.env.CATALOG_AUDIT_DATABASE_URL;
if (!url) throw new Error('Set CATALOG_AUDIT_DATABASE_URL to an authorized database or restored snapshot');
const pool = createPool(url, 1);
try {
  const db = await pool.connect();
  try {
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await db.query("SET LOCAL statement_timeout = '30s'");
    const {rows:[result]} = await db.query(`
      WITH catalog AS MATERIALIZED (
        SELECT p.id,p.packaging,p.volume_ml,p.edition,p.variant,p.updated_at,
          r.name,r.brewery_id,r.abv,b.country,s.name AS style,
          m.id IS NOT NULL AS has_image
        FROM beer_positions p
        JOIN beer_releases r ON r.id=p.release_id
        JOIN breweries b ON b.id=r.brewery_id AND b.verification_status='verified' AND b.duplicate_of IS NULL
        LEFT JOIN styles s ON s.id=r.style_id
        LEFT JOIN media_assets m ON m.id=p.image_asset_id AND m.deleted_at IS NULL AND m.moderation_status='approved'
        WHERE p.status='verified' AND p.duplicate_of IS NULL
      ), verified_codes AS MATERIALIZED (
        SELECT a.gtin,a.position_id FROM barcode_mappings a JOIN catalog c ON c.id=a.position_id
        WHERE a.status='verified'
      ), exact_candidates AS (
        SELECT 1 FROM catalog GROUP BY brewery_id,catalog_normalize(name),catalog_normalize(packaging),
          volume_ml,catalog_normalize(edition),catalog_normalize(variant)
        HAVING count(*)>1
      ), code_conflicts AS (
        SELECT 1 FROM barcode_mappings WHERE status IN ('pending','verified')
        GROUP BY gtin HAVING count(DISTINCT position_id)>1
      ), country_groups AS (
        SELECT country,count(*)::int AS positions FROM catalog GROUP BY country
      ), style_groups AS (
        SELECT style,count(*)::int AS positions FROM catalog GROUP BY style
      )
      SELECT current_setting('server_version') AS postgres,
        pg_database_size(current_database())::text AS "databaseBytes",
        (SELECT count(*)::int FROM beer_positions) AS "allPositionRows",
        (SELECT count(*)::int FROM catalog) AS "canonicalVerifiedInDatabase",
        (SELECT count(*)::int FROM catalog WHERE abv IS NULL OR style IS NULL
          OR nullif(btrim(packaging),'') IS NULL OR volume_ml IS NULL) AS "canonicalWithMissingAttributes",
        (SELECT count(*)::int FROM catalog WHERE has_image) AS "canonicalWithApprovedImage",
        (SELECT count(DISTINCT gtin)::int FROM verified_codes) AS "verifiedCodesInDatabase",
        (SELECT count(DISTINCT position_id)::int FROM verified_codes) AS "canonicalWithCode",
        (SELECT count(*)::int FROM breweries WHERE verification_status='verified' AND duplicate_of IS NULL) AS "canonicalBreweries",
        (SELECT count(*)::int FROM venues WHERE status='verified' AND duplicate_of IS NULL AND NOT is_test) AS "canonicalVenuesExcludingTest",
        (SELECT count(*)::int FROM venues WHERE is_test) AS "testVenues",
        (SELECT count(*)::int FROM position_proposals WHERE status='pending') AS "pendingPositionProposals",
        (SELECT count(*)::int FROM beer_positions WHERE status='rejected') AS "rejectedPositionRows",
        (SELECT count(*)::int FROM exact_candidates) AS "potentialDuplicateGroups",
        (SELECT count(*)::int FROM code_conflicts) AS "codeConflictGroups",
        (SELECT max(updated_at) FROM catalog) AS "lastPositionUpdate",
        coalesce((SELECT json_agg(g ORDER BY positions DESC,country) FROM country_groups g),'[]'::json) AS "byCountry",
        coalesce((SELECT json_agg(g ORDER BY positions DESC,style) FROM style_groups g),'[]'::json) AS "byStyle"
    `);
    await db.query('COMMIT');
    console.log(JSON.stringify({
      recordedAt: new Date().toISOString(),
      ...result,
      p12VerifiedReal: null,
      scope: 'Stored moderation statuses. Real P12 counts require source and package evidence, separately from this database snapshot.',
    }, null, 2));
  } finally {
    db.release();
  }
} finally {
  await pool.end();
}
