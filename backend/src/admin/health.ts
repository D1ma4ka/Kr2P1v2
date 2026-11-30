import type pg from 'pg';
import {databaseReady} from '../db/readiness.js';
import {ApiError} from '../http/errors.js';
import type {AccountMailer} from '../mail/accounts.js';
import type {MediaService} from '../media/service.js';
import type {AdminEnvironment} from './config.js';

type ServiceState = 'ready' | 'unavailable' | 'unknown';
export type Health = {server: ServiceState; database: ServiceState; media: ServiceState; mail: ServiceState};

async function check(action?: () => Promise<unknown>): Promise<ServiceState> {
  if (!action) return 'unknown';
  try {await action(); return 'ready';}
  catch {return 'unavailable';}
}

export async function adminHealth(pool: pg.Pool, media: MediaService | undefined, mail: AccountMailer): Promise<Health> {
  const [database, storage, smtp] = await Promise.all([
    check(() => databaseReady(pool)),
    check(media && (() => media.ready())),
    check(mail.verify && (() => mail.verify!())),
  ]);
  return {server:'ready', database, media:storage, mail:smtp};
}

export function ensureReady(health: Health) {
  if (health.database !== 'ready' || health.media === 'unavailable' || health.mail === 'unavailable')
    throw new ApiError(503, 'UNAVAILABLE', 'Сервисы недоступны. Действие отменено, настройки сохранены');
}

export async function checkOtherEnvironment(target: AdminEnvironment) {
  try {
    const response = await fetch(new URL('/admin/probe',target.origin), {
      redirect:'error', signal:AbortSignal.timeout(5000), headers:{accept:'application/json'},
    });
    if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'application/json') throw new Error();
    const data = await response.json() as {id?: unknown; stage?: unknown; ready?: unknown};
    if (data.id !== target.id || data.stage !== target.stage || data.ready !== true) throw new Error();
  } catch {
    throw new ApiError(503, 'ENVIRONMENT_UNAVAILABLE', 'Выбранное окружение недоступно. Продолжайте в текущем окне');
  }
}
