import {randomBytes} from 'node:crypto';
import {readConfig} from '../config.js';
import {databaseConfig} from '../db/config.js';
import {createPool} from '../db/pool.js';
import {bootstrapAdmin} from '../admin/auth.js';
import {base32} from '../admin/totp.js';

try {
  const config = readConfig();
  if (!config.admin || !process.stdout.isTTY) throw new Error('Admin configuration and a private terminal are required');
  const login = process.argv[2] ?? 'owner';
  const password = randomBytes(24).toString('base64url');
  const factor = randomBytes(20);
  const pool = createPool(databaseConfig().url, 2);
  try { await bootstrapAdmin(pool, config.admin.totpKey, login, password, factor); }
  finally { await pool.end(); }
  console.log(`Логин: ${login}\nПароль: ${password}\nКлюч приложения кодов: ${base32(factor)}\nСохраните данные в менеджере паролей. Они показаны один раз.`);
} catch {
  console.error('Не удалось создать первого администратора. Проверьте настройку панели, миграции и наличие учётной записи.');
  process.exitCode = 1;
}
