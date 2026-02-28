// @ts-check
import PQueue from 'p-queue';
import fs from 'fs/promises';
import { existsSync, mkdirSync } from 'fs';
import path from 'path';
import os from 'os';
import { runTask as defaultRunTask } from './process-runner.js';

import { runTask as originalRunTask } from './process-runner.js';

// Create a wrapper for testing
export const deps = { runTask: originalRunTask };

/**
 * @typedef {import('../db/manager.js').DatabaseManager} DatabaseManager
 * @typedef {import('../db/manager.js').Task} Task
 */

/**
 * @typedef {Object} Job
 * @property {Task} task
 * @property {Record<string,any>} config
 */

export class JobQueue {
    /**
     * @param {DatabaseManager} dbManager
     * @param {object} [options]
     * @param {number} [options.parallelConcurrency=4]
     * @param {string} [options.tempDir]
     * @param {import('./process-runner.js').runTask} [options.runTask]
     */
    constructor(
        dbManager,
        { parallelConcurrency = 4, tempDir = os.tmpdir(), runTask = defaultRunTask } = {}
    ) {
        this.db = dbManager;
        this.tempDir = path.join(tempDir, 'my-app-tasks');
        this.runTask = runTask;

        if (!existsSync(this.tempDir)) {
            mkdirSync(this.tempDir, { recursive: true });
        }

        this.parallelQueue = new PQueue({ concurrency: parallelConcurrency });
        this.exclusiveQueue = new PQueue({ concurrency: 1 });

        this.activeCounts = new Map();
        this.lastStarts = new Map();
        this.isExclusiveRunning = false;
        /** @type {{ task: Task, config:object }[]} */
        this.waitingJobs = [];

        /** @type {boolean} */
        this.isShuttingDown = false;

        this._cleanupTempDir().catch(err =>
            console.error('[JobQueue] Startup cleanup failed:', err)
        );
    }

    /**
     * Gracefully shuts down the queue.
     * Stops accepting new jobs and waits for active ones to finish.
     * @returns {Promise<void>}
     */
    async shutdown() {
        if (this.isShuttingDown) return;
        this.isShuttingDown = true;

        console.log('[JobQueue] Shutdown initiated. Waiting for active tasks...');

        // 1. Clear the waiting list - these tasks will never start
        this.waitingJobs = [];

        // 2. Wait for both queues to become idle
        // Using Promise.all to wait for both parallel and exclusive tasks
        await Promise.all([this.parallelQueue.onIdle(), this.exclusiveQueue.onIdle()]);

        // 3. Final cleanup of any potential leftover files
        await this._cleanupTempDir();

        console.log('[JobQueue] Shutdown complete.');
    }

    /**
     * Enqueue a task for execution.
     * @param {Task} task
     * @param {Record<string, any>} userConfig
     * @returns {Promise<void>}
     */
    async enqueue(task, userConfig) {
        // Reject new tasks if shutting down
        if (this.isShuttingDown) {
            console.warn(`[JobQueue] Rejecting task ${task.id}: Queue is shutting down.`);
            return;
        }

        const config = this._prepareConfig(task, userConfig);

        if (!this._checkLimits(task)) {
            if (task.overlapPolicy === 'skip') {
                const runId = this.db.createRun({taskId: task.id, config});
                this.db.updateRun(runId, {
                    status: 'skipped',
                    finishedAt: new Date().toISOString(),
                });
                return;
            }
            this.waitingJobs.push({ task, config });
            return;
        }

        this._incrementActive(task.id);
        this._recordStart(task.id);

        let configPath;
        try {
            configPath = await this._createConfigFile(task, config);
        } catch (err) {
            this._decrementActive(task.id);
            console.error(`[JobQueue] Failed to create config:`, err);
            return;
        }

        const queue = task.type === 'exclusive' ? this.exclusiveQueue : this.parallelQueue;

        queue.add(async () => {
            // Check shutdown status again before starting the actual process
            if (this.isShuttingDown) {
                await fs.unlink(configPath).catch(() => {});
                this._decrementActive(task.id);
                return;
            }

            let runId;
            try {
                runId = this.db.createRun({ taskId: task.id, config });

                if (task.type === 'exclusive') {
                    this.isExclusiveRunning = true;
                    this.parallelQueue.pause();
                }

                const result = await deps.runTask({
                    scriptPath: task.scriptPath,
                    configPath,
                    timeout: task.timeout,
                });

                const status = result.timedOut
                    ? 'timeout'
                    : result.heartbeatTimedOut
                      ? 'killed'
                      : result.exitCode === 0
                        ? 'success'
                        : 'error';

                await this.db.updateRun(runId, {
                    status,
                    exitCode: result.exitCode,
                    output: result.output,
                    finishedAt: new Date().toISOString(),
                });
            } catch (err) {
                if (runId) {
                    await this.db.updateRun(runId, {
                        status: 'error',
                        finishedAt: new Date().toISOString(),
                    });
                }
                console.error(`[JobQueue] Execution error:`, err);
            } finally {
                await fs.unlink(configPath).catch(() => {});
                this._decrementActive(task.id);

                if (task.type === 'exclusive') {
                    this.isExclusiveRunning = false;
                    this.parallelQueue.start();
                }

                // Don't process waiting queue if shutting down
                if (!this.isShuttingDown) {
                    setImmediate(() => this._processWaitingQueue());
                }
            }
        });
    }

    /**
     * Checks if a task should be executed based on its limits.
     * @param {Task} task - Task to check.
     * @returns {boolean} True if the task should be executed, false otherwise.
     */
    _checkLimits(task) {
        if (this.isExclusiveRunning && task.type === 'parallel') return false;
        const active = this.activeCounts.get(task.id) || 0;
        if (active >= task.maxConcurrent) return false;
        if (task.minInterval > 0) {
            const lastStart = this.lastStarts.get(task.id) || 0;
            if (Date.now() - lastStart < task.minInterval) return false;
        }
        return true;
    }

    async _processWaitingQueue() {
        if (this.waitingJobs.length === 0 || this.isShuttingDown) return;
        const currentBatch = [...this.waitingJobs];
        this.waitingJobs = [];
        const stillWaiting = [];
        for (const job of currentBatch) {
            if (this._checkLimits(job.task)) {
                this.enqueue(job.task, job.config);
            } else {
                stillWaiting.push(job);
            }
        }
        this.waitingJobs.push(...stillWaiting);
    }

    /**
     * Creates a temporary JSON file with the task configuration.
     * @param {Task} task - Task object
     * @param {Object} config - Task configuration
     * @returns {Promise<string>} - Path to the created JSON file
     */
    async _createConfigFile(task, config) {
        const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const configPath = path.join(this.tempDir, `task-${task.id}-${unique}.json`);
        const payload = {
            ...config,
            _meta: { taskId: task.id, timestamp: new Date().toISOString() },
        };
        await fs.writeFile(configPath, JSON.stringify(payload, null, 2));
        return configPath;
    }

    async _cleanupTempDir() {
        try {
            const files = await fs.readdir(this.tempDir);
            await Promise.all(
                files.map(file => fs.unlink(path.join(this.tempDir, file)).catch(() => {}))
            );
        } catch (err) {
            if (/** @type {any} */ (err).code !== 'ENOENT') throw err;
        }
    }

    /**
     * Prepares the task configuration by merging the default config
     * (if any) with the user-provided config.
     * @param {Task} task - Task object
     * @param {Object|string} userConfig - User-provided task configuration
     * @returns {Object} - Merged task configuration
     */
    _prepareConfig(task, userConfig) {
        let defaultConfig = {};

        // task.defaultConfig is already parsed as object by DatabaseManager,
        // but we keep a fallback for safety (e.g., tests or old data)
        if (task.defaultConfig) {
            if (typeof task.defaultConfig === 'string') {
                try {
                    defaultConfig = JSON.parse(task.defaultConfig);
                } catch {
                    defaultConfig = {};
                    console.warn(`Invalid default config`);
                }
            } else if (typeof task.defaultConfig === 'object') {
                defaultConfig = task.defaultConfig;
            }
        }

        if (typeof userConfig === 'string') {
            return defaultConfig;
        } else {
            return { ...defaultConfig, ...userConfig };
        }
    }

    /**
     * Increments the active task count for the given task ID.
     * @param {number|bigint} taskId - Task ID to increment the count for.
     */
    _incrementActive(taskId) {
        this.activeCounts.set(taskId, (this.activeCounts.get(taskId) || 0) + 1);
    }
    /**
     * Decrements the active task count for the given task ID.
     * If the count reaches 0, the task ID is removed from the map.
     * @param {number|bigint} taskId - Task ID to decrement the count for.
     */
    _decrementActive(taskId) {
        const current = this.activeCounts.get(taskId) || 0;
        if (current <= 1) this.activeCounts.delete(taskId);
        else this.activeCounts.set(taskId, current - 1);
    }
    /**
     * Records the current timestamp as the last start time for the given task ID.
     * @param {number|bigint} taskId - Task ID to record the last start time for.
     */
    _recordStart(taskId) {
        this.lastStarts.set(taskId, Date.now());
    }

    async waitForIdle() {
        await this.parallelQueue.onIdle();
        await this.exclusiveQueue.onIdle();
    }
}
