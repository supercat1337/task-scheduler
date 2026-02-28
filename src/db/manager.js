// @ts-check
import Database from 'better-sqlite3';
import { applyMigrations } from './migrations.js';

/**
 * @typedef {Object} Task
 * @property {number|bigint} id - Unique task identifier
 * @property {string} name - Human-readable task name
 * @property {string} cron - Cron expression defining the schedule
 * @property {number} manualOnly - 1 if task should not be automatically scheduled (manual only)
 * @property {string} scriptPath - Absolute path to the Node.js script to execute
 * @property {'parallel'|'exclusive'} type - Execution type: parallel (runs with other parallel tasks) or exclusive (blocks all other tasks)
 * @property {number} timeout - Maximum allowed execution time in milliseconds (0 = no timeout)
 * @property {number} maxConcurrent - Maximum number of simultaneous instances of this task
 * @property {number} minInterval - Minimum time between successive starts in milliseconds (0 = no limit)
 * @property {'skip'|'queue'} overlapPolicy - What to do when a new trigger occurs but limits prevent execution: 'skip' (ignore) or 'queue' (wait for slot)
 * @property {number} enabled - Whether the task is active (1) or inactive (0)
 * @property {object|null} configSchema - JSON Schema object for validating user-provided configuration (optional)
 * @property {object|null} defaultConfig - Default configuration object (merged with user config)
 * @property {string|null} note - Optional note or description about the task
 * @property {string} createdAt - ISO timestamp of task creation
 * @property {string} updatedAt - ISO timestamp of last task update
 * @property {string|null} lastRunAt - ISO timestamp of the last time the task was triggered
 */

/**
 * @typedef {Object} TaskCreateInput
 * @property {string} name - Task name (required)
 * @property {string} cron - Cron expression (required)
 * @property {string} scriptPath - Path to script (required)
 * @property {'parallel'|'exclusive'} type - Task type (required)
 * @property {number} [timeout] - Timeout in ms (default 0)
 * @property {number} [maxConcurrent] - Max concurrent instances (default 1)
 * @property {number} [minInterval] - Min interval in ms (default 0)
 * @property {'skip'|'queue'} [overlapPolicy] - Overlap policy (default 'skip')
 * @property {number} [enabled] - 1 or 0 (default 1)
 * @property {object|null} [configSchema] - JSON Schema object (default null)
 * @property {object|null} [defaultConfig] - Default config object (default null)
 * @property {string|null} [note] - Optional note (default null)
 * @property {number} [manualOnly = 0] - 1 if task should not be automatically scheduled (manual only)
 */

/**
 * @typedef {Object} TaskUpdateInput
 * @property {string} [name]
 * @property {string} [cron]
 * @property {string} [scriptPath]
 * @property {'parallel'|'exclusive'} [type]
 * @property {number} [timeout]
 * @property {number} [maxConcurrent]
 * @property {number} [minInterval]
 * @property {'skip'|'queue'} [overlapPolicy]
 * @property {number} [enabled]
 * @property {object|null} [configSchema]
 * @property {object|null} [defaultConfig]
 * @property {string|null} [note]
 * @property {number} [manualOnly = 0] 
 */

/**
 * @typedef {Object} Run
 * @property {number|bigint} id - Unique run identifier
 * @property {number|bigint} taskId - ID of the task that this run belongs to
 * @property {string} startedAt - ISO timestamp when the run started
 * @property {string|null} finishedAt - ISO timestamp when the run finished (null if still running)
 * @property {'running'|'success'|'error'|'timeout'|'killed'|'skipped'|'orphaned'} status - Current status of the run
 * @property {number|null} exitCode - Exit code of the child process (if finished)
 * @property {string|null} output - Captured stdout/stderr output (or path to log file)
 * @property {object|null} config - Actual configuration object used for this run
 * @property {number|null} pid - Process ID of the spawned child process (if applicable)
 */

/**
 * @typedef {Object} RunCreateInput
 * @property {number|bigint} taskId - ID of the task (required)
 * @property {object} [config] - Configuration object for this run (default {})
 * @property {number|null} [pid] - Process ID of the spawned child (optional)
 */

/**
 * @typedef {Object} RunUpdateInput
 * @property {string} [finishedAt] - ISO timestamp when finished
 * @property {'running'|'success'|'error'|'timeout'|'killed'|'skipped'|'orphaned'} [status] - New status
 * @property {number|null} [exitCode] - Exit code of the process
 * @property {string|null} [output] - Output or path to log file
 * @property {object|null} [config] - Updated config (rarely needed)
 * @property {number|null} [pid] - Updated PID (rarely needed)
 */

export class DatabaseManager {
    /**
     * @param {string} dbPath - Path to SQLite database file.
     */
    constructor(dbPath) {
        this.dbPath = dbPath;
        /** @type {import('better-sqlite3').Database|null} */
        this.db = null;
    }

    /**
     * Initialize database connection and apply migrations.
     * @returns {Promise<void>}
     */
    async initialize() {
        this.db = new Database(this.dbPath);
        this.db.pragma('foreign_keys = ON');
        await applyMigrations(this.db);
    }

    /**
     * Close database connection.
     */
    close() {
        if (this.db) {
            this.db.close();
            this.db = null;
        }
    }

    // ========== Tasks ==========

    /**
     * Parse JSON fields in a task row.
     * @private
     * @param {any} row
     * @returns {Task}
     */
    _parseTask(row) {
        if (!row) return row;
        if (row.configSchema) {
            try {
                row.configSchema = JSON.parse(row.configSchema);
            } catch {
                row.configSchema = null;
            }
        }
        if (row.defaultConfig) {
            try {
                row.defaultConfig = JSON.parse(row.defaultConfig);
            } catch {
                row.defaultConfig = null;
            }
        }
        return row;
    }

    /**
     * Get all tasks.
     * @returns {Task[]}
     */
    getAllTasks() {
        if (!this.db) throw new Error('Database not initialized');
        // @ts-ignore
        const rows = this.db.prepare('SELECT * FROM tasks ORDER BY id').all();
        return rows.map(row => this._parseTask(row));
    }

    /**
     * Get enabled tasks.
     * @returns {Task[]}
     */
    getEnabledTasks() {
        if (!this.db) throw new Error('Database not initialized');
        // @ts-ignore
        let rows = this.db.prepare('SELECT * FROM tasks WHERE enabled = 1 ORDER BY id').all();
        return rows.map(row => this._parseTask(row));
    }

    /**
     * Get task by id.
     * @param {number|bigint} id
     * @returns {Task|undefined}
     */
    getTask(id) {
        if (!this.db) throw new Error('Database not initialized');
        // @ts-ignore
        let row = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) || undefined;
        return this._parseTask(row);
    }

    /**
     * Create a new task.
     * @param {TaskCreateInput} data
     * @returns {number|bigint} inserted id
     */
    createTask(data) {
        if (!this.db) throw new Error('Database not initialized');

        // @ts-ignore
        const { id, createdAt, updatedAt, lastRunAt, ...cleanData } = data;

        const taskData = {
            timeout: 0,
            maxConcurrent: 1,
            minInterval: 0,
            overlapPolicy: 'skip',
            enabled: 1,
            configSchema: null,
            defaultConfig: null,
            note: null,
            manualOnly: 0,
            ...cleanData,
        };

        const stmt = this.db.prepare(`
      INSERT INTO tasks (
        name, cron, scriptPath, type, timeout, maxConcurrent, minInterval,
        overlapPolicy, enabled, configSchema, defaultConfig, note
      ) VALUES (
        @name, @cron, @scriptPath, @type, @timeout, @maxConcurrent, @minInterval,
        @overlapPolicy, @enabled, @configSchema, @defaultConfig, @note
      )
    `);
        const result = stmt.run({
            ...taskData,
            configSchema: taskData.configSchema ? JSON.stringify(taskData.configSchema) : null,
            defaultConfig: taskData.defaultConfig ? JSON.stringify(taskData.defaultConfig) : null,
        });

        return result.lastInsertRowid;
    }

    /**
     * Update an existing task.
     * @param {number|bigint} id
     * @param {TaskUpdateInput} data
     * @returns {boolean} true if updated
     */
    updateTask(id, data) {
        if (!this.db) throw new Error('Database not initialized');

        // @ts-ignore
        const { id: _, createdAt, updatedAt, lastRunAt, ...cleanData } = data;

        const fields = [];
        const params = { id };
        for (const [key, value] of Object.entries(cleanData)) {
            if (value !== undefined) {
                if (key === 'configSchema' || key === 'defaultConfig') {
                    // @ts-ignore
                    params[key] = value ? JSON.stringify(value) : null;
                } else {
                    // @ts-ignore
                    params[key] = value;
                }
                fields.push(`${key} = @${key}`);
            }
        }
        if (fields.length === 0) return false;

        fields.push('updatedAt = CURRENT_TIMESTAMP');
        const sql = `UPDATE tasks SET ${fields.join(', ')} WHERE id = @id`;
        const stmt = this.db.prepare(sql);
        const result = stmt.run(params);
        return result.changes > 0;
    }

    /**
     * Update the last scheduled run time for a task.
     * @param {number|bigint|string} id - Task ID
     * @param {string} isoDate - ISO Date string
     */
    updateTaskLastRun(id, isoDate) {
        if (!this.db) throw new Error('Database not initialized');
        const stmt = this.db.prepare('UPDATE tasks SET lastRunAt = ? WHERE id = ?');
        const result = stmt.run(isoDate, id);
        return result.changes > 0;
    }

    /**
     * Delete a task.
     * @param {number|bigint} id
     * @returns {boolean} true if deleted
     */
    deleteTask(id) {
        if (!this.db) throw new Error('Database not initialized');
        const stmt = this.db.prepare('DELETE FROM tasks WHERE id = ?');
        const result = stmt.run(id);
        return result.changes > 0;
    }

    // ========== Runs ==========

    /**
     * Parse JSON fields in a run row.
     * @private
     * @param {any} row
     * @returns {Run}
     */
    _parseRun(row) {
        if (!row) return row;
        if (row.config) {
            try {
                row.config = JSON.parse(row.config);
            } catch {
                row.config = null;
            }
        }
        return row;
    }

    /**
     * Create a new run record.
     * @param {RunCreateInput} input
     * @returns {number|bigint} inserted run id
     */
    createRun({ taskId, config = {}, pid = null }) {
        if (!this.db) throw new Error('Database not initialized');
        const stmt = this.db.prepare(`
      INSERT INTO runs (taskId, config, status, pid)
      VALUES (?, ?, 'running', ?)
    `);
        const result = stmt.run(taskId, JSON.stringify(config), pid);
        return result.lastInsertRowid;
    }

    /**
     * Update a run record.
     * @param {number|bigint} runId
     * @param {RunUpdateInput} updates
     * @returns {boolean} true if updated
     */
    updateRun(runId, updates) {
        if (!this.db) throw new Error('Database not initialized');

        // @ts-ignore
        const { id: _, taskId, startedAt, ...cleanUpdates } = updates;

        const fields = [];
        const params = { runId };

        for (const [key, value] of Object.entries(cleanUpdates)) {
            if (value !== undefined) {
                if (key === 'config') {
                    //@ts-ignore
                    params[key] = value ? JSON.stringify(value) : null;
                } else {
                    //@ts-ignore
                    params[key] = value;
                }
                fields.push(`${key} = @${key}`);
            }
        }

        if (fields.length === 0) return false;

        const sql = `UPDATE runs SET ${fields.join(', ')} WHERE id = @runId`;
        const stmt = this.db.prepare(sql);
        const result = stmt.run(params);
        return result.changes > 0;
    }

    /**
     * Get a specific run by ID.
     * @param {number|bigint} runId
     * @returns {Run|undefined}
     */
    getRun(runId) {
        if (!this.db) throw new Error('Database not initialized');
        const row = this.db.prepare('SELECT * FROM runs WHERE id = ?').get(runId);
        return this._parseRun(row);
    }

    /**
     * Get runs that are currently running (no finishedAt).
     * @returns {Run[]}
     */
    getActiveRuns() {
        if (!this.db) throw new Error('Database not initialized');
        // @ts-ignore
        const rows = this.db.prepare('SELECT * FROM runs WHERE finishedAt IS NULL').all();
        return rows.map(row => this._parseRun(row));
    }

    /**
     * Get runs for a task.
     * @param {number|bigint} taskId
     * @param {number} [limit] - optional limit
     * @returns {Run[]}
     */
    getRunsByTask(taskId, limit) {
        if (!this.db) throw new Error('Database not initialized');
        let sql = 'SELECT * FROM runs WHERE taskId = ? ORDER BY startedAt DESC';
        if (limit) sql += ` LIMIT ${limit}`;
        // @ts-ignore
        const rows = this.db.prepare(sql).all(taskId);
        return rows.map(row => this._parseRun(row));
    }

    /**
     * Clean up orphaned runs after an unclean shutdown.
     * This method should be called during service startup.
     * It finds all runs with finishedAt IS NULL, attempts to kill the associated process if it exists,
     * and marks them as orphaned with a finished timestamp.
     * @returns {number} number of cleaned runs
     */
    cleanupOrphanedRuns() {
        if (!this.db) throw new Error('Database not initialized');
        const activeRuns = this.getActiveRuns();
        const now = new Date().toISOString();

        for (const run of activeRuns) {
            // If the run has a pid, try to terminate the process
            if (run.pid) {
                try {
                    // Check if process exists
                    process.kill(run.pid, 0);
                    // Process exists, send SIGTERM for graceful shutdown
                    process.kill(run.pid, 'SIGTERM');
                    // Optionally wait a bit, but we don't wait here to avoid blocking.
                    // We just mark as orphaned; the process will eventually die or be reaped.
                } catch (e) {
                    let err = e instanceof Error ? e : new Error(String(e));
                    // ESRCH means no such process; otherwise ignore
                    // @ts-ignore
                    if (err.code !== 'ESRCH') {
                        // Other errors (permission) – log but continue
                        console.warn(`Failed to check/terminate process ${run.pid}:`, err.message);
                    }
                }
            }

            // Mark the run as orphaned
            this.updateRun(run.id, {
                status: 'orphaned',
                finishedAt: now,
            });
        }

        return activeRuns.length;
    }
}
