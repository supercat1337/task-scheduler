// @ts-check
import path from 'path';
import os from 'os';
import chalk from 'chalk';
import { SchedulerService } from '../../index.js';

/**
 * Register the start command.
 * @param {import('commander').Command} program
 */
export default function register(program) {
    program
        .command('start')
        .description('Start the scheduler daemon')
        .option('--db <path>', 'Path to SQLite database', 'scheduler.db')
        .option('--concurrency <number>', 'Max parallel tasks', v => parseInt(v, 10), 4)
        .option(
            '--temp-dir <path>',
            'Temp directory for configs',
            path.join(os.tmpdir(), 'task-scheduler')
        )
        .option(
            '--check-interval <ms>',
            'Scheduler check interval in ms',
            v => parseInt(v, 10),
            10000
        )
        .option('--api-port <port>', 'Port for HTTP API (0 to disable)', v => parseInt(v, 10), 3000)
        .option('--no-api', 'Disable HTTP API')
        .action(async options => {
            try {
                const service = new SchedulerService({
                    dbPath: path.resolve(options.db),
                    parallelConcurrency: options.concurrency,
                    tempDir: path.resolve(options.tempDir),
                    checkInterval: options.checkInterval,
                    apiEnabled: options.api !== false, // if --no-api then api=false
                    apiPort: options.apiPort,
                });

                service.setupSignalHandlers();
                await service.start();

                console.log(chalk.green(`[CLI] Scheduler initialized with DB: ${options.db}`));
                if (options.api !== false) {
                    console.log(
                        chalk.green(`[CLI] API available at http://localhost:${options.apiPort}`)
                    );
                }
            } catch (e) {
                let err = e instanceof Error ? e : new Error(String(e));
                console.error(chalk.red('[CLI] Fatal error during startup:'), err.message);
                process.exit(1);
            }
        });
}
