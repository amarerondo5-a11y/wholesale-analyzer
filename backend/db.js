import pg from 'pg';
const { Pool } = pg;

const isLocal = !process.env.DATABASE_URL || process.env.DATABASE_URL.includes('localhost') || process.env.DATABASE_URL.includes('127.0.0.1');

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
