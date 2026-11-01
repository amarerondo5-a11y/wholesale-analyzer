import pg from 'pg';
const { Pool } = pg;

// A hostname without a dot (e.g. a compose service name) is never a managed
// remote database, so it is treated as local and connected without SSL.
const isLocal = (() => {
  if (!process.env.DATABASE_URL) return true;
  try {
    const host = new URL(process.env.DATABASE_URL).hostname;
    return !host.includes('.') || host === 'localhost' || host === '127.0.0.1';
  } catch {
    return false;
  }
})();

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: isLocal ? false : { rejectUnauthorized: false },
});

export async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS deals (
      id          TEXT        PRIMARY KEY,
      data        JSONB       NOT NULL,
      created_at  TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS settings (
      id    INTEGER PRIMARY KEY DEFAULT 1,
      data  JSONB   NOT NULL    DEFAULT '{}',
      CHECK (id = 1)
    );

    INSERT INTO settings (id, data) VALUES (1, '{}') ON CONFLICT DO NOTHING;
  `);
}
