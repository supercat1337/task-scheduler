// @ts-check
import { DatabaseManager } from '../../db/manager.js';

/**
 * Opens a database connection and returns it.
 * Automatically initializes the database.
 * @param {string} dbPath - Path to SQLite database file.
 * @returns {Promise<DatabaseManager>}
 */
export async function openDB(dbPath) {
    const db = new DatabaseManager(dbPath);
    await db.initialize();
    return db;
}

/**
 * Closes the database connection.
 * @param {DatabaseManager} db
 */
export function closeDB(db) {
    if (db) db.close();
}
