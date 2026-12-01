type Stage = 'local' | 'test' | 'production';
export type AdminEnvironment = {id: string; label: string; origin: string; stage: Stage};
export type AdminConfig = {
  current: AdminEnvironment;
  environments: AdminEnvironment[];
  totpKey: Buffer;
  timezone: string;
  androidRelease: {version: string; build: number} | null;
};

function environment(value: unknown): AdminEnvironment {
  if (typeof value !== 'object' || value === null) throw new Error('Invalid admin environment');
  const {id, label, origin, stage} = value as Partial<AdminEnvironment>;
  if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{1,24}$/.test(id) ||
      typeof label !== 'string' || label.trim() !== label || label.length < 2 || label.length > 55 ||
      typeof origin !== 'string' || !stage || !['local', 'test', 'production'].includes(stage))
    throw new Error('Invalid admin environment');
  const url = new URL(origin);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.origin !== origin || (url.protocol !== 'https:' && !(loopback && stage !== 'production' && url.protocol === 'http:')))
    throw new Error('Admin requires an HTTPS origin or a local loopback');
  return {id, label, origin, stage};
}

export function readAdminConfig(env: NodeJS.ProcessEnv, production: boolean): AdminConfig | undefined {
  if (!env.KRAPIVA_ADMIN_ORIGIN) return undefined;
  if (!/^[a-f0-9]{64}$/i.test(env.KRAPIVA_ADMIN_TOTP_KEY ?? ''))
    throw new Error('A dedicated admin encryption key is required');
  const current = environment({
    id: env.KRAPIVA_ADMIN_ENVIRONMENT_ID ?? (production ? 'production' : 'local'),
    label: env.KRAPIVA_ADMIN_ENVIRONMENT_LABEL ?? (production ? 'Рабочее окружение' : 'Локальное окружение'),
    origin: env.KRAPIVA_ADMIN_ORIGIN,
    stage: env.KRAPIVA_ADMIN_ENVIRONMENT_STAGE ?? (production ? 'production' : 'local'),
  });
  if (production && !current.origin.startsWith('https:')) throw new Error('Admin requires HTTPS in production mode');
  const configured: unknown = JSON.parse(env.KRAPIVA_ADMIN_ENVIRONMENTS ?? '[]');
  if (!Array.isArray(configured) || configured.length > 8) throw new Error('Invalid admin environment list');
  const environments = [current, ...configured.map(environment)];
  if (new Set(environments.map(item => item.id)).size !== environments.length ||
      new Set(environments.map(item => item.origin)).size !== environments.length)
    throw new Error('Duplicate admin environment');
  const timezone = env.KRAPIVA_ADMIN_TIMEZONE ?? 'Europe/Moscow';
  new Intl.DateTimeFormat('ru', {timeZone: timezone});
  const version=env.KRAPIVA_ANDROID_RELEASE_VERSION ?? '';
  const build=env.KRAPIVA_ANDROID_RELEASE_BUILD ?? '';
  if ((version || build) && (!/^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/.test(version) || !/^[1-9][0-9]{0,8}$/.test(build)))
    throw new Error('Android release version and build must describe the same distributed APK');
  const androidRelease=version ? {version,build:Number(build)} : null;
  return {current, environments, timezone, androidRelease, totpKey: Buffer.from(env.KRAPIVA_ADMIN_TOTP_KEY!, 'hex')};
}
