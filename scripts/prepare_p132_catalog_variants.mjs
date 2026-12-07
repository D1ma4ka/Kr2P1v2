import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createPool } from '../backend/dist/src/db/pool.js';

if (process.env.NODE_ENV !== 'development' || new URL(process.env.DATABASE_URL).hostname !== '127.0.0.1') {
  throw new Error('Local development fixture only');
}
const fixture = JSON.parse(await readFile('work/p4-android.json', 'utf8'));
const api = 'http://127.0.0.1:53000/v1';
let response = await fetch(`${api}/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: fixture.email, password: fixture.password }),
});
if (!response.ok) throw new Error(`Fixture sign-in failed: ${response.status}`);
const authorization = `Bearer ${(await response.json()).accessToken}`;
response = await fetch(`${api}/media`, {
  method: 'POST',
  headers: { Authorization: authorization, 'Content-Type': 'image/png' },
  body: await readFile('assets/brand/avatar.png'),
});
if (!response.ok) throw new Error(`Fixture image upload failed: ${response.status}`);
const photo = await response.json();
const db = createPool(process.env.MIGRATION_DATABASE_URL);
try {
  const approved = await db.query(
    `UPDATE media_assets SET moderation_status='approved'
      WHERE id=$1 AND owner_id=(SELECT id FROM users WHERE email=$2)`,
    [photo.id, fixture.email],
  );
  if (approved.rowCount !== 1) throw new Error('The isolated catalog image was not approved');
  const updated = await db.query(
    `UPDATE beer_positions SET image_asset_id=$1,image_source='Synthetic catalog acceptance image'
      WHERE id=$2 AND source='Synthetic Android acceptance fixture'`,
    [photo.id, fixture.positionId],
  );
  if (updated.rowCount !== 1) throw new Error('The isolated catalog position was not updated');
} finally {
  await db.end();
}
response = await fetch(`${api}/positions/${fixture.positionId}`, { headers: { Authorization: authorization } });
if (!response.ok || (await response.json()).imageAssetId !== photo.id) {
  throw new Error('The approved fixture image is missing from the catalog response');
}
response = await fetch(`${api}/checkins`, {
  method: 'POST',
  headers: { Authorization: authorization, 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
  body: JSON.stringify({
    positionId: fixture.positionId,
    ratingQuarters: 17,
    body: 'Synthetic catalog rating',
    occurredAt: new Date().toISOString(),
    visibility: 'private',
  }),
});
if (!response.ok) throw new Error(`Fixture check-in failed: ${response.status}`);
