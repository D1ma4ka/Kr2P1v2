import type pg from 'pg';
import type {AdminPrincipal} from './access.js';

type AdminAudit = {
  action: string;
  actor?: AdminPrincipal;
  entity?: {type: string; id: string};
  result?: 'success' | 'denied';
  reason?: string;
  before?: object;
  after?: object;
};

export async function recordAdminAudit(db: pg.Pool | pg.PoolClient, entry: AdminAudit) {
  const {actor, entity} = entry;
  await db.query(`INSERT INTO audit_events(admin_actor_id, admin_role, action, entity_type, entity_id, reason,
     admin_result, before_value, after_value)
    VALUES($1,$2,$3,$4,coalesce($5,gen_random_uuid()),$6,$7,$8,$9)`,
    [actor?.id, actor?.role, entry.action, entity?.type ?? 'admin_session', entity?.id, entry.reason,
      entry.result ?? 'success', entry.before, entry.after]);
}
