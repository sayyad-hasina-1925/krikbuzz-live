import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import bcrypt from 'bcryptjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const { Pool } = pg;

const isSsl =
  process.env.DATABASE_SSL === 'true' ||
  (process.env.DATABASE_URL &&
    (process.env.DATABASE_URL.includes('neon.tech') ||
      process.env.DATABASE_URL.includes('render.com') ||
      process.env.DATABASE_URL.includes('sslmode=require')));

export const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    'postgresql://postgres:Asdfg@localhost:5432/krikbuzz_live',
  ssl: isSsl ? { rejectUnauthorized: false } : false,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

pool.on('error', (err) => {
  console.error('[db] Unexpected idle client error:', err.message);
});

export async function initDb() {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');

  const client = await pool.connect();
  try {
    await client.query(schemaSql);

    // Ensure demo match exists
    await client.query(
      `INSERT INTO matches (id, team_a, team_b, status, current_innings)
       VALUES ('demo', 'India', 'Australia', 'LIVE', 1)
       ON CONFLICT (id) DO NOTHING`
    );

    // Auto-seed default test accounts (idempotent)
    const seedUsers = [
      {
        name: 'Match Admin',
        email: 'admin@krikbuzz.live',
        password: process.env.SEED_ADMIN_PASSWORD || 'Admin@123',
        role: 'admin',
      },
      {
        name: 'Stadium Fan',
        email: 'fan@krikbuzz.live',
        password: process.env.SEED_FAN_PASSWORD || 'Fan@123',
        role: 'fan',
      },
    ];

    for (const u of seedUsers) {
      const existing = await client.query(
        'SELECT id FROM users WHERE email = $1',
        [u.email]
      );
      if (existing.rowCount === 0) {
        const hash = await bcrypt.hash(u.password, 10);
        await client.query(
          `INSERT INTO users (name, email, password_hash, role, points)
           VALUES ($1, $2, $3, $4, 0)
           ON CONFLICT (email) DO NOTHING`,
          [u.name, u.email, hash, u.role]
        );
      }
    }

    console.log('[db] Schema applied and seed data verified.');
  } finally {
    client.release();
  }
}

export default pool;
