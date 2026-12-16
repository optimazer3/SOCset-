import { readdir, readFile } from 'node:fs/promises';
import { createPool } from './db.ts';

const pool = createPool();
const migrations = new URL('./migrations/', import.meta.url);

try {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock(21850509)');
    await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)');

    for (const name of (await readdir(migrations)).filter(name => /^\d+_\w+\.sql$/.test(name)).sort()) {
      const applied = await db.query('SELECT name FROM schema_migrations WHERE name = $1', [name]);
      if (applied.rowCount) continue;
      await db.query(await readFile(new URL(name, migrations), 'utf8'));
      await db.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
      console.log('Applied migration', name);
    }
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {
    db.release();
  }
} finally {
  await pool.end();
}
