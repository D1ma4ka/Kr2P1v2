import type {FastifyInstance} from 'fastify';
import type pg from 'pg';
import {active} from '../checkins/queries.js';
import {notFound} from '../http/errors.js';
import * as s from '../http/schemas.js';
import {compareTaste, type RatedPosition} from './taste-score.js';

type Visibility = 'friends' | 'nobody';
const visibility = s.object({visibility: {type: 'string', enum: ['friends', 'nobody']}});
const names = {type: 'array', items: {type: 'string'}};
const preference = {type: 'string', enum: ['above', 'typical', 'below']};
const result = {oneOf: [
  s.object({status: {type: 'string', enum: ['unavailable', 'insufficient']}}),
  s.object({
    status: {type: 'string', const: 'ready'},
    score: {type: 'integer', minimum: 0, maximum: 100},
    confidence: {type: 'string', enum: ['low', 'medium', 'high']},
    commonPositions: {type: 'integer', minimum: 0},
    averageRatingDifference: {anyOf: [{type: 'number', minimum: 0, maximum: 5}, {type: 'null'}]},
    favoriteStyles: names,
    favoriteBreweries: names,
    differentStyles: names,
    favoriteTags: names,
    styles: {type: 'array', items: s.object({name: {type: 'string'}, own: preference, friend: preference})},
  }),
]};

async function readComparison(pool: pg.Pool, viewer: string, friend: string) {
  // Check authorization and sample both participants in one PostgreSQL snapshot.
  const {rows: [comparison]} = await pool.query<{allowed: boolean; own: RatedPosition[]; friend: RatedPosition[]}>(`
    WITH pair AS MATERIALIZED (
      SELECT (own.taste_visibility='friends' AND other.taste_visibility='friends'
        AND own.profile_visibility IN ('friends','public')
        AND other.profile_visibility IN ('friends','public')) AS allowed
      FROM friendships f
      JOIN users a ON a.id=$1 AND a.status='active'
      JOIN users b ON b.id=$2 AND b.status='active'
      JOIN user_profiles own ON own.user_id=a.id
      JOIN user_profiles other ON other.user_id=b.id
      WHERE f.user_low=least(a.id,b.id) AND f.user_high=greatest(a.id,b.id)
        AND NOT users_blocked(a.id,b.id)
        AND (SELECT social AND taste_compatibility FROM platform_settings ORDER BY version DESC LIMIT 1)
    ), recent AS MATERIALIZED (
      SELECT participant.id AS user_id, sample.*
      FROM pair CROSS JOIN (VALUES ($1::uuid),($2::uuid)) participant(id)
      CROSS JOIN LATERAL (
        SELECT c.id,c.position_id,c.rating_quarters FROM checkins c
        JOIN beer_positions bp ON bp.id=c.position_id AND bp.status='verified'
        WHERE pair.allowed AND c.user_id=participant.id AND ${active}
          AND c.visibility IN ('public','friends') AND c.rating_quarters IS NOT NULL
        ORDER BY c.occurred_at DESC,c.id DESC LIMIT 1500
      ) sample
    ), ratings AS (
      SELECT user_id,position_id,avg(rating_quarters)::float8 AS rating
      FROM recent GROUP BY user_id,position_id
    ), tags AS (
      SELECT recent.user_id,recent.position_id,jsonb_agg(DISTINCT jsonb_build_object('id',t.id,'name',t.label)) AS items
      FROM recent JOIN checkin_tags ct ON ct.checkin_id=recent.id JOIN taste_tags t ON t.id=ct.tag_id
      GROUP BY recent.user_id,recent.position_id
    ), ranked AS (
      SELECT ratings.user_id,bp.id,ratings.rating,
        CASE WHEN st.id IS NOT NULL THEN jsonb_build_object('id',st.id,'name',st.name) END AS style,
        jsonb_build_object('id',b.id,'name',b.name) AS brewery,coalesce(tags.items,'[]') AS tags
      FROM ratings JOIN beer_positions bp ON bp.id=ratings.position_id
      JOIN beer_releases r ON r.id=bp.release_id JOIN breweries b ON b.id=r.brewery_id
      LEFT JOIN styles st ON st.id=r.style_id
      LEFT JOIN tags ON tags.user_id=ratings.user_id AND tags.position_id=ratings.position_id
    ), samples AS (
      SELECT user_id,jsonb_agg(to_jsonb(ranked)-'user_id' ORDER BY id) AS positions
      FROM ranked GROUP BY user_id
    )
    SELECT allowed,
      coalesce((SELECT positions FROM samples WHERE user_id=$1),'[]') AS own,
      coalesce((SELECT positions FROM samples WHERE user_id=$2),'[]') AS friend
    FROM pair`, [viewer, friend]);
  if (!comparison) throw notFound();
  if (!comparison.allowed) return {status: 'unavailable'};
  return compareTaste(comparison.own, comparison.friend);
}

export function tasteRoutes(app: FastifyInstance, pool: pg.Pool) {
  const secure = {security: [{bearerAuth: []}]};
  const setting = {...secure, response: {...s.errors, 200: visibility}};
  const path = '/v1/me/taste-visibility';
  app.get(path, {schema: setting}, async req => {
    const {rows: [profile]} = await pool.query<{visibility: Visibility}>(
      'SELECT taste_visibility AS visibility FROM user_profiles WHERE user_id=$1', [req.userId]);
    if (!profile) throw notFound();
    return profile;
  });
  app.put<{Body: {visibility: Visibility}}>(path, {schema: {...setting, body: visibility}}, async req => {
    const {rows: [profile]} = await pool.query<{visibility: Visibility}>(
      'UPDATE user_profiles SET taste_visibility=$2 WHERE user_id=$1 RETURNING taste_visibility AS visibility',
      [req.userId, req.body.visibility]);
    if (!profile) throw notFound();
    return profile;
  });
  app.get<{Params: {id: string}}>('/v1/users/:id/taste-compatibility', {
    schema: {...secure, params: s.idParams, response: {...s.errors, 200: result}},
  }, req => readComparison(pool, req.userId, req.params.id));
}
