import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { q } from './db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA = process.env.SCHEMA_PATH || path.resolve(here, '../../db/schema.sql');

/** Applies the idempotent schema, then seeds demo data if the DB is empty and SEED_ON_EMPTY=true. */
export async function migrate() {
  for (let i = 0; ; i++) {
    try { await q('SELECT 1'); break; } catch (e) { if (i > 30) throw e; await new Promise((r) => setTimeout(r, 1000)); }
  }
  await q(await fs.readFile(SCHEMA, 'utf8'));
  const { rows } = await q('SELECT count(*)::int AS n FROM users');
  if (rows[0].n === 0 && process.env.SEED_ON_EMPTY === 'true') {
    const { seed } = await import('./seed.js');
    await seed();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) { await migrate(); process.exit(0); }
