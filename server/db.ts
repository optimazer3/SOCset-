import { loadEnvFile } from 'node:process';
import pg from 'pg';

try {
  loadEnvFile();
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
}

export function createPool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is required');

  return new pg.Pool({ connectionString, connectionTimeoutMillis: 5_000 });
}
