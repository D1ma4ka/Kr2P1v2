import type pg from 'pg';
import {transaction} from '../db/pool.js';
import {ApiError, conflict} from '../http/errors.js';
import type {AdminPrincipal} from './access.js';
import {recordAdminAudit} from './audit.js';

type Maintenance = {enabled: boolean; previousEnabled: boolean | null; version: number; changedAt: Date};
const fields = 'enabled, previous_enabled AS "previousEnabled", version, changed_at AS "changedAt"';

export async function maintenance(db: pg.Pool | pg.PoolClient, lock = false) {
  const state = (await db.query<Maintenance>(
    `SELECT ${fields} FROM platform_maintenance WHERE singleton${lock ? ' FOR UPDATE' : ''}`)).rows[0];
  if (!state) throw new ApiError(503, 'UNAVAILABLE', 'Состояние технических работ недоступно');
  return state;
}

export async function changeMaintenance(pool: pg.Pool, actor: AdminPrincipal, action: 'enable' | 'disable' | 'rollback', version: number) {
  return transaction(pool, async db => {
    const before = await maintenance(db, true);
    if (before.version !== version) throw conflict();
    const enabled = action === 'rollback' ? before.previousEnabled : action === 'enable';
    if (enabled === null || before.enabled === enabled) throw conflict();
    const after = (await db.query<Maintenance>(`UPDATE platform_maintenance SET
      enabled=$1, previous_enabled=enabled, version=version+1, changed_at=now()
      WHERE singleton RETURNING ${fields}`, [enabled])).rows[0]!;
    await recordAdminAudit(db, {
      action:'maintenance.'+action, actor, entity:{type:'platform',id:'00000000-0000-4000-8000-000000000001'},
      before:{enabled:before.enabled,version:before.version},
      after:{enabled:after.enabled,version:after.version},
    });
    return after;
  });
}
