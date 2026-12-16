import { fileURLToPath } from 'node:url';
import staticFiles from '@fastify/static';
import { createApp } from './app.ts';
import { createPool } from './db.ts';

const db = createPool();
const production = process.env.NODE_ENV === 'production';
const origin = new URL(process.env.APP_ORIGIN ?? 'http://localhost:5173');
if (production && origin.protocol !== 'https:' && origin.hostname !== 'localhost') {
  throw new Error('APP_ORIGIN must use HTTPS in production');
}

const app = await createApp(db, origin.origin, process.env.TRUST_PROXY === '1');
db.on('error', error => app.log.error(error));

const cleanup = setInterval(() => {
  db.query('DELETE FROM sessions WHERE expires_at <= now()').catch(error => app.log.error(error));
}, 60 * 60 * 1_000).unref();

app.addHook('onClose', async () => {
  clearInterval(cleanup);
  await db.end();
});

if (production) {
  await app.register(staticFiles, { root: fileURLToPath(new URL('../dist/', import.meta.url)) });
}

try {
  await db.query('SELECT 1');
  await app.listen({ host: process.env.HOST ?? '127.0.0.1', port: Number(process.env.PORT ?? 3000) });
} catch (error) {
  app.log.error(error);
  await app.close();
  process.exitCode = 1;
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => { void app.close(); });
}
