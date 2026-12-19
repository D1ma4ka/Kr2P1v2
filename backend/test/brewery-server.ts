import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {createPool} from '../src/db/pool.js';

if (!process.send || process.env.NODE_ENV !== 'test' || !process.env.DATABASE_URL) {
  throw new Error('Expected isolated test worker');
}
const pool = createPool(process.env.DATABASE_URL);
const app = buildApp(readConfig({NODE_ENV: 'test', LOG_LEVEL: 'silent'}), pool);
process.once('disconnect', async () => {
  await app.close();
  await pool.end();
});
await app.listen({host: '127.0.0.1', port: 0});
const address = app.server.address();
if (!address || typeof address === "string") throw new Error("Expected TCP listener");
process.send(address.port);
