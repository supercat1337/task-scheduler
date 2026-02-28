// @ts-check
import { DatabaseManager } from './db/manager.js';
import { JobQueue, deps } from './core/queue.js'; // Import deps to set real runTask
import { Scheduler } from './core/scheduler.js';
import { runTask } from './core/process-runner.js';
import { createApi } from './api/server.js';
import http from 'http';

export class SchedulerService {
    /**
     * @param {object} config
     * @param {string} config.dbPath
     * @param {number} [config.parallelConcurrency]
     * @param {string} [config.tempDir]
     * @param {number} [config.checkInterval] - Scheduler check interval
     * @param {boolean} [config.apiEnabled] - Enable HTTP API
     * @param {number} [config.apiPort] - Port for HTTP API
     */
    constructor(config) {
        this.config = config;
        this.db = new DatabaseManager(config.dbPath);
        /** @type {JobQueue|null} */
        this.queue = null;
        /** @type {Scheduler|null} */
        this.scheduler = null;
        this.isRunning = false;
        /** @type {http.Server|null} */
        this.apiServer = null;

        // Ensure the real runTask is used by the queue (ESM mocking support)
        deps.runTask = runTask;
    }

    async start() {
        if (this.isRunning) return;

        try {
            await this.db.initialize();

            const orphanedCount = this.db.cleanupOrphanedRuns();
            if (orphanedCount > 0) {
                console.log(`[Service] Cleaned up ${orphanedCount} orphaned runs.`);
            }

            this.queue = new JobQueue(this.db, {
                parallelConcurrency: this.config.parallelConcurrency,
                tempDir: this.config.tempDir,
            });

            this.scheduler = new Scheduler(this.db, this.queue, {
                checkInterval: this.config.checkInterval,
            });

            this.scheduler.start();
            this.isRunning = true;
            console.log('[Service] Scheduler started.');

            // Start HTTP API if enabled
            if (this.config.apiEnabled !== false) {
                const app = createApi(this.db);
                this.apiServer = app.listen(this.config.apiPort || 3000, () => {
                    console.log(`[Service] API listening on port ${this.config.apiPort || 3000}`);
                });
            }
        } catch (err) {
            console.error('[Service] Failed to start:', err);
            throw err; // Re-throw to allow caller to handle failure
        }
    }

    async stop() {
        if (!this.isRunning) return;

        console.log('[Service] Stopping...');

        if (this.scheduler) this.scheduler.stop();

        if (this.apiServer) {
            await new Promise(resolve => this.apiServer?.close(resolve));
            console.log('[Service] API stopped.');
        }

        if (this.queue) await this.queue.shutdown();

        this.db.close();
        this.isRunning = false; // Set early to prevent double-shutdown
        console.log('[Service] Stopped.');
    }

    setupSignalHandlers() {
        /**
         * Shutdown the service.
         * Called when the process receives a shutdown signal (e.g., SIGINT, SIGTERM).
         * @param {string} signal - Shutdown signal received.
         * @throws {Error} - If stopping the service fails.
         */
        const shutdown = async signal => {
            console.log(`[Service] Received ${signal}.`);
            try {
                // Set a forced exit timeout in case stop() hangs
                const forceExit = setTimeout(() => {
                    console.error('[Service] Force exiting after timeout.');
                    process.exit(1);
                }, 10000);
                forceExit.unref();

                await this.stop();
                process.exit(0);
            } catch (err) {
                console.error('[Service] Error during shutdown:', err);
                process.exit(1);
            }
        };

        process.once('SIGTERM', () => shutdown('SIGTERM'));
        process.once('SIGINT', () => shutdown('SIGINT'));
    }
}
