import type pg from 'pg';
import {ApiError} from '../http/errors.js';
import type {AdminRole} from './access.js';

export const periods = ['today','yesterday','7','30','90','all','custom'] as const;
type Period = typeof periods[number];
export type PeriodQuery = {period?: Period; from?: string; to?: string};
type Range = {from: string | null; to: string};
type Metric = {section: string; value: number; period: boolean};

function validateDates(query: PeriodQuery) {
  if (query.period !== 'custom') {
    if (query.from !== undefined || query.to !== undefined)
      throw new ApiError(422, 'PERIOD', 'Выберите произвольный период, чтобы указать даты');
    return;
  }
  const {from, to} = query;
  const valid = (date: string) => {
    const parsed = new Date(date+'T00:00:00Z');
    return /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= '2000-01-01' && date <= '9998-12-31' &&
      !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date+'T');
  };
  if (!from || !to || !valid(from) || !valid(to) || from > to)
    throw new ApiError(422, 'PERIOD', 'Укажите корректные даты начала и конца периода');
}

export async function platformMetrics(pool: pg.Pool, role: AdminRole, timezone: string, allowTest: boolean, query: PeriodQuery) {
  validateDates(query);
  const period = query.period ?? '7';
  const result = await pool.query<{range: Range; metrics: Record<string, Metric>}>(`
    WITH today AS (SELECT timezone($1, now())::date AS day),
    dates AS (
      SELECT CASE $2
        WHEN 'all' THEN NULL WHEN 'custom' THEN $3::date WHEN 'today' THEN day
        WHEN 'yesterday' THEN day-1 ELSE day-($2::int-1) END AS from_date,
      CASE $2 WHEN 'custom' THEN $4::date WHEN 'yesterday' THEN day-1 ELSE day END AS to_date FROM today
    ), bounds AS (
      SELECT *, coalesce(from_date::timestamp AT TIME ZONE $1,'-infinity') AS start_at,
        least((to_date+1)::timestamp AT TIME ZONE $1,now()) AS end_at FROM dates
    )
    SELECT jsonb_build_object('from',from_date,'to',to_date) AS range, jsonb_build_object(
      'registrations',jsonb_build_object('section','users','period',true,'value',
        (SELECT count(*) FROM users WHERE status <> 'deleted' AND created_at >= start_at AND created_at < end_at)),
      'users',jsonb_build_object('section','users','period',false,'value',
        (SELECT count(*) FROM users WHERE status <> 'deleted')),
      'catalog',jsonb_build_object('section','catalog','period',false,'value',
        (SELECT count(*) FROM beer_positions WHERE status='verified' AND duplicate_of IS NULL)),
      'breweries',jsonb_build_object('section','breweries','period',false,'value',
        (SELECT count(*) FROM breweries WHERE verification_status='verified' AND duplicate_of IS NULL)),
      'venues',jsonb_build_object('section','venues','period',false,'value',
        (SELECT count(*) FROM venues WHERE status='verified' AND duplicate_of IS NULL AND (NOT is_test OR $5))),
      'checkins',jsonb_build_object('section','analytics','period',true,'value',
        (SELECT count(*) FROM checkins WHERE deleted_at IS NULL AND hidden_at IS NULL
          AND created_at >= start_at AND created_at < end_at)),
      'pets',jsonb_build_object('section','pets','period',true,'value',
        (SELECT count(*) FROM kra_pets WHERE acquired_at >= start_at AND acquired_at < end_at)),
      'reports',jsonb_build_object('section','reports','period',false,'value',
        (SELECT count(*) FROM reports WHERE status='pending')),
      'corrections',jsonb_build_object('section','corrections','period',false,'value',
        (SELECT count(*) FROM catalog_corrections WHERE status='pending'))
    ) AS metrics FROM bounds`, [timezone, period, query.from ?? null, query.to ?? null, allowTest]);
  const {range, metrics} = result.rows[0]!;
  const allowed = role === 'moderator' ? ['users','catalog','breweries','venues','reports','corrections']
    : role === 'content_manager' ? ['catalog','breweries','venues','pets'] : null;
  return {period, range, timezone, metrics: Object.fromEntries(Object.entries(metrics)
    .filter(([, metric]) => !allowed || allowed.includes(metric.section)))};
}
