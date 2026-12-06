import pg from 'pg';

// numeric -> JS number, bigint stays string (seq cursors)
pg.types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v)));

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
export const q = (text, params) => pool.query(text, params);

/** Run fn inside a transaction; commits on success, rolls back on throw. */
export async function tx(fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

export const audit = (userId, action, entity, entityId, details = {}) =>
  q('INSERT INTO audit_log(user_id,action,entity,entity_id,details) VALUES ($1,$2,$3,$4,$5)', [
    userId, action, entity, String(entityId ?? ''), details,
  ]).catch(() => {});
