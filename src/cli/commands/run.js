// @ts-check
import chalk from 'chalk';
import { openDB, closeDB } from '../utils/db.js';
import { printRunTable } from '../utils/format.js';

/**
 * Register run commands.
 * @param {import('commander').Command} program
 */
export default function register(program) {
    const run = program.command('run').description('View task runs');

    run.command('list')
        .description('List recent runs for a task')
        .requiredOption('--task-id <id>', 'Task ID', parseInt)
        .option('--limit <n>', 'Number of runs to show', parseInt, 20)
        .option('--db <path>', 'Database path', 'scheduler.db')
        .action(listRuns);
}

/**
 * List recent runs for a task.
 * @param {object} options
 * @param {number} options.taskId - ID of the task to list runs for
 * @param {number} [options.limit=20] - number of runs to show
 * @param {string} options.db - path to SQLite database file
 * @throws {Error} if task not found or error occurs while listing runs
 */
async function listRuns(options) {
    const db = await openDB(options.db);
    try {
        const task = db.getTask(options.taskId);
        if (!task) {
            console.error(chalk.red(`Task ${options.taskId} not found.`));
            process.exit(1);
        }
        const runs = db.getRunsByTask(task.id, options.limit);
        printRunTable(runs);
    } catch (e) {
        let err = e instanceof Error ? e : new Error(String(e));
        console.error(chalk.red('Error:'), err.message);
        process.exit(1);
    } finally {
        closeDB(db);
    }
}
