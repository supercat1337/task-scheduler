// @ts-check

import { CronExpressionParser } from 'cron-parser';
import { DatabaseManager } from '../db/manager.js';
import { JobQueue } from './queue.js';

export class Scheduler {
    /**
     * Construct a scheduler.
     * @param {DatabaseManager} dbManager - Database manager for tasks.
     * @param {JobQueue} jobQueue - Job queue for executing tasks.
     * @param {Object} [options] - Optional configuration.
     * @param {number} [options.checkInterval=10000] - Interval in ms to check for new tasks.
     */
    constructor(dbManager, jobQueue, { checkInterval = 10000 } = {}) {
        this.db = dbManager;
        this.queue = jobQueue;
        this.checkInterval = checkInterval;
        this.timer = null;
    }

    start() {
        if (this.timer) return;
        // Run immediately on start
        this._runOnce();
        this.timer = setInterval(() => this._runOnce(), this.checkInterval);
    }

    stop() {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
    }

    async _runOnce() {
        try {
            const tasks = this.db.getEnabledTasks().filter(task => !task.manualOnly);
            const now = new Date();

            for (const task of tasks) {
                if (this._shouldTrigger(task, now)) {
                    // 1. Mark as triggered immediately to prevent double-runs
                    this.db.updateTaskLastRun(task.id, now.toISOString());

                    // 2. Send to queue
                    try {
                        await this.queue.enqueue(task, {});
                    } catch (err) {
                        console.error(`[Scheduler] Queue error for task ${task.id}:`, err);
                    }
                }
            }
        } catch (err) {
            console.error('[Scheduler] Cycle error:', err);
        }
    }

    /**
     * Determine if a task should be triggered based on its cron expression and last run time.
     * @param {import('../db/manager.js').Task} task - Task to check.
     * @param {Date} now - Current date and time.
     * @returns {boolean} True if the task should be triggered, false otherwise.
     * @throws {Error} If the cron expression is invalid.
     */
    _shouldTrigger(task, now) {
        try {
            // If it never ran, assume it's due if current time matches cron
            // We use a 1-minute lookback window for the first run
            const lastRun = task.lastRunAt
                ? new Date(task.lastRunAt)
                : new Date(now.getTime() - 60000);

            const options = {
                currentDate: lastRun,
                endDate: now,
                iterator: true,
            };

            const interval = CronExpressionParser.parse(task.cron, options);

            // hasNext() returns true if there's at least one tick between lastRun and now
            return interval.hasNext();
        } catch (err) {
            return false; // No ticks found in range
        }
    }
}
