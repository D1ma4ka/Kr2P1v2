import {readConfig} from '../config.js';
import {databaseConfig} from '../db/config.js';
import {createPool} from '../db/pool.js';
import {recoverOwner} from '../admin/team.js';

try {
  const config = readConfig();
  const login = process.argv[2];
  if (!config.admin || !login || !process.stdout.isTTY)
    throw new Error('Admin configuration, owner login and a private terminal are required');
  const pool = createPool(databaseConfig().url,2);
  try {
    const link = await recoverOwner(pool,config.admin.totpKey,login);
    console.log(new URL('/admin/#setup/'+link.token,config.admin.current.origin).href);
    console.log('Ссылка действует 30 минут и заменяет прежние сеансы. Откройте её в своём браузере.');
  } finally { await pool.end(); }
} catch {
  console.error('Не удалось восстановить доступ. Проверьте логин владельца и наличие миграций.');
  process.exitCode = 1;
}
