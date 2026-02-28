// @ts-check
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.join(__dirname, '../../migrations');

/**
 * Apply all pending migrations to the database.
 * @param {import('better-sqlite3').Database} db - SQLite database instance.
 * @returns {Promise<void>}
 */
export async function applyMigrations(db) {
    // Ensure migrations table exists
    db.exec(`
    CREATE TABLE IF NOT EXISTS migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      appliedAt DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

    // Get list of already applied migrations
    // @ts-ignore
    const applied = db
        .prepare('SELECT name FROM migrations')
        .all()
        // @ts-ignore
        .map(row => row.name);

    // Read migration files
    const files = await fs.readdir(MIGRATIONS_DIR);
    const sqlFiles = files.filter(f => f.endsWith('.sql')).sort();

    for (const file of sqlFiles) {
        if (!applied.includes(file)) {
            const filePath = path.join(MIGRATIONS_DIR, file);
            const sql = await fs.readFile(filePath, 'utf8');
            db.exec(sql);
            db.prepare('INSERT INTO migrations (name) VALUES (?)').run(file);
            console.log(`Applied migration: ${file}`);
        }
    }
}
