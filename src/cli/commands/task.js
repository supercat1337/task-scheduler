// @ts-check
import path from 'path';
import enquirer from 'enquirer';
import chalk from 'chalk';
import { openDB, closeDB } from '../utils/db.js';
import { printTaskTable, printTaskDetail } from '../utils/format.js';
import { isValidCron, fileExists } from '../utils/validation.js';

/**
 * Register task commands.
 * @param {import('commander').Command} program
 */
export default function register(program) {
    const task = program.command('task').description('Manage tasks');

    // task add
    task.command('add')
        .description('Add a new task')
        .option('-n, --name <name>', 'Task name')
        .option('-c, --cron <expression>', 'Cron expression')
        .option('-s, --script <path>', 'Path to script')
        .option('-t, --type <type>', 'Task type: parallel or exclusive')
        .option('--timeout <ms>', 'Timeout in milliseconds', parseInt)
        .option('--max-concurrent <number>', 'Max concurrent instances', parseInt)
        .option('--min-interval <ms>', 'Minimum interval between runs', parseInt)
        .option('--overlap-policy <policy>', 'Overlap policy: skip or queue')
        .option('--enabled', 'Enable task immediately', true)
        .option('--db <path>', 'Database path', 'scheduler.db')
        .option('--note <text>', 'Optional note')
        .option('--manual-only', 'Manual only', parseInt)
        .action(addTask);

    // task list
    task.command('list')
        .description('List all tasks')
        .option('--db <path>', 'Database path', 'scheduler.db')
        .action(listTasks);

    // task show <id>
    task.command('show <id>')
        .description('Show detailed information about a task')
        .option('--db <path>', 'Database path', 'scheduler.db')
        .action(showTask);

    // task update <id>
    task.command('update <id>')
        .description('Update a task (fields are optional, prompts if not provided)')
        .option('-n, --name <name>', 'New name')
        .option('-c, --cron <expression>', 'New cron expression')
        .option('-s, --script <path>', 'New script path')
        .option('-t, --type <type>', 'New type')
        .option('--timeout <ms>', 'New timeout', parseInt)
        .option('--max-concurrent <number>', 'New max concurrent', parseInt)
        .option('--min-interval <ms>', 'New min interval', parseInt)
        .option('--overlap-policy <policy>', 'New overlap policy')
        .option('--enabled', 'Set enabled (use --no-enabled to disable)')
        .option('--db <path>', 'Database path', 'scheduler.db')
        .option('--note <text>', 'New note')
        .option('--manual-only', 'Manual only', parseInt)
        .action(updateTask);

    // task delete <id>
    task.command('delete <id>')
        .description('Delete a task (with confirmation)')
        .option('--db <path>', 'Database path', 'scheduler.db')
        .option('-f, --force', 'Skip confirmation')
        .action(deleteTask);

    // task enable <id>
    task.command('enable <id>')
        .description('Enable a task')
        .option('--db <path>', 'Database path', 'scheduler.db')
        .action(enableTask);

    // task disable <id>
    task.command('disable <id>')
        .description('Disable a task')
        .option('--db <path>', 'Database path', 'scheduler.db')
        .action(disableTask);
}

// ---- Handlers ----

/**
 * Adds a new task to the database.
 *
 * Prompts for missing information and validates inputs.
 *
 * @param {object} options - CLI options
 * @param {string} options.db - path to SQLite database file (default: `scheduler.db`)
 * @param {string} [options.name] - task name
 * @param {string} [options.cron] - cron expression
 * @param {string} [options.script] - path to script
 * @param {string} [options.type] - task type (`parallel` or `exclusive`)
 * @param {number} [options.timeout] - timeout in milliseconds (0 for no timeout)
 * @param {number} [options.maxConcurrent] - max concurrent instances
 * @param {number} [options.minInterval] - minimum interval in milliseconds
 * @param {string} [options.overlapPolicy] - overlap policy (`skip` or `queue`)
 * @param {boolean} [options.enabled] - set enabled (use `--no-enabled` to disable)
 * @param {string} [options.note] - optional note
 * @param {0|1} [options.manualOnly = 0]
 */
async function addTask(options) {
    const db = await openDB(options.db);
    try {
        const questions = [];
        if (!options.name) questions.push({ type: 'input', name: 'name', message: 'Task name:' });
        if (!options.cron)
            questions.push({ type: 'input', name: 'cron', message: 'Cron expression:' });
        if (!options.script)
            questions.push({ type: 'input', name: 'script', message: 'Path to script:' });
        if (!options.type) {
            questions.push({
                type: 'select',
                name: 'type',
                message: 'Task type:',
                choices: ['parallel', 'exclusive'],
            });
        }
        if (options.timeout === undefined) {
            questions.push({
                type: 'numeral',
                name: 'timeout',
                message: 'Timeout (ms, 0 for no timeout):',
                initial: 0,
            });
        }
        if (options.maxConcurrent === undefined) {
            questions.push({
                type: 'numeral',
                name: 'maxConcurrent',
                message: 'Max concurrent instances:',
                initial: 1,
            });
        }
        if (options.minInterval === undefined) {
            questions.push({
                type: 'numeral',
                name: 'minInterval',
                message: 'Minimum interval (ms):',
                initial: 0,
            });
        }
        if (!options.overlapPolicy) {
            questions.push({
                type: 'select',
                name: 'overlapPolicy',
                message: 'Overlap policy:',
                choices: ['skip', 'queue'],
            });
        }

        let answers = questions.length > 0 ? await enquirer.prompt(questions) : {};

        const cronExpr = options.cron || answers.cron;
        if (!isValidCron(cronExpr)) {
            console.error(chalk.red('Invalid cron expression.'));
            process.exit(1);
        }

        const scriptPath = path.resolve(options.script || answers.script);
        if (!fileExists(scriptPath)) {
            console.error(chalk.red(`Script file not found: ${scriptPath}`));
            process.exit(1);
        }

        const taskData = {
            name: options.name || answers.name,
            cron: cronExpr,
            scriptPath,
            type: options.type || answers.type,
            timeout: options.timeout ?? answers.timeout ?? 0,
            maxConcurrent: options.maxConcurrent ?? answers.maxConcurrent ?? 1,
            minInterval: options.minInterval ?? answers.minInterval ?? 0,
            overlapPolicy: options.overlapPolicy || answers.overlapPolicy || 'skip',
            enabled: options.enabled ? 1 : 0,
            configSchema: null,
            defaultConfig: null,
            manualOnly: options.manualOnly ? 1 : 0,
        };

        const id = db.createTask(taskData);
        console.log(chalk.green(`Task added with ID: ${id}`));
    } catch (e) {
        let err = e instanceof Error ? e : new Error(String(e));
        console.error(chalk.red('Error:'), err.message);
        process.exit(1);
    } finally {
        closeDB(db);
    }
}

/**
 * List all tasks in a table.
 * @param {object} options
 * @param {string} options.db - path to SQLite database file (default: `scheduler.db`)
 * @throws {Error} if error occurs while listing tasks
 */
async function listTasks(options) {
    const db = await openDB(options.db);
    try {
        const tasks = db.getAllTasks();
        printTaskTable(tasks);
    } catch (e) {
        let err = e instanceof Error ? e : new Error(String(e));
        console.error(chalk.red('Error:'), err.message);
        process.exit(1);
    } finally {
        closeDB(db);
    }
}

/**
 * Show details of a task.
 * @param {string} id - task ID
 * @param {object} options
 * @param {string} options.db - path to SQLite database file (default: `scheduler.db`)
 * @throws {Error} if task not found
 */

async function showTask(id, options) {
    const db = await openDB(options.db);
    try {
        const task = db.getTask(parseInt(id, 10));
        if (!task) {
            console.error(chalk.red(`Task ${id} not found.`));
            process.exit(1);
        }
        const runs = db.getRunsByTask(task.id, 10);
        printTaskDetail(task, runs);
    } catch (e) {
        let err = e instanceof Error ? e : new Error(String(e));
        console.error(chalk.red('Error:'), err.message);
        process.exit(1);
    } finally {
        closeDB(db);
    }
}

/**
 * Update a task.
 * @param {string} id - task ID
 * @param {object} options
 * @param {string} options.db - path to SQLite database file (default: `scheduler.db`)
 * @param {string} [options.name] - new name for the task
 * @param {string} [options.cron] - new cron expression for the task
 * @param {string} [options.script] - new script path for the task
 * @param {'parallel'|'exclusive'} [options.type] - new type for the task
 * @param {number} [options.timeout] - new timeout for the task
 * @param {number} [options.maxConcurrent] - new max concurrent runs for the task
 * @param {number} [options.minInterval] - new min interval between runs for the task
 * @param {'skip'|'queue'} [options.overlapPolicy] - new overlap policy for the task
 * @param {boolean} [options.enabled] - new enabled state for the task
 * @param {0|1} [options.manualOnly = 0]
 * @throws {Error} if task not found or invalid option
 */
async function updateTask(id, options) {
    const db = await openDB(options.db);
    try {
        const task = db.getTask(parseInt(id, 10));
        if (!task) {
            console.error(chalk.red(`Task ${id} not found.`));
            process.exit(1);
        }

        const updates = {};
        if (options.name) updates.name = options.name;
        if (options.cron) {
            if (!isValidCron(options.cron)) {
                console.error(chalk.red('Invalid cron expression.'));
                process.exit(1);
            }
            updates.cron = options.cron;
        }
        if (options.script) {
            const scriptPath = path.resolve(options.script);
            if (!fileExists(scriptPath)) {
                console.error(chalk.red(`Script file not found: ${scriptPath}`));
                process.exit(1);
            }
            updates.scriptPath = scriptPath;
        }
        if (options.type) {
            if (!['parallel', 'exclusive'].includes(options.type)) {
                console.error(chalk.red('Type must be "parallel" or "exclusive".'));
                process.exit(1);
            }
            updates.type = options.type;
        }
        if (options.timeout !== undefined) updates.timeout = options.timeout;
        if (options.maxConcurrent !== undefined) updates.maxConcurrent = options.maxConcurrent;
        if (options.minInterval !== undefined) updates.minInterval = options.minInterval;
        if (options.overlapPolicy) {
            if (!['skip', 'queue'].includes(options.overlapPolicy)) {
                console.error(chalk.red('Overlap policy must be "skip" or "queue".'));
                process.exit(1);
            }
            updates.overlapPolicy = options.overlapPolicy;
        }
        if (options.enabled !== undefined) updates.enabled = options.enabled ? 1 : 0;

        if (Object.keys(updates).length === 0) {
            console.log(chalk.yellow('No updates provided.'));
            return;
        }

        if (options.manualOnly !== undefined) {
            updates.manualOnly = options.manualOnly == 0 ? 0 : 1;
        }

        db.updateTask(task.id, updates);
        console.log(chalk.green(`Task ${id} updated.`));
    } catch (e) {
        let err = e instanceof Error ? e : new Error(String(e));
        console.error(chalk.red('Error:'), err.message);
        process.exit(1);
    } finally {
        closeDB(db);
    }
}

/**
 * Delete a task.
 * @param {string} id
 * @param {object} options
 * @param {string} options.db - path to SQLite database file (default: `scheduler.db`)
 * @param {boolean} [options.force=false] - do not prompt for confirmation
 */
async function deleteTask(id, options) {
    const db = await openDB(options.db);
    try {
        const task = db.getTask(parseInt(id, 10));
        if (!task) {
            console.error(chalk.red(`Task ${id} not found.`));
            process.exit(1);
        }

        if (!options.force) {
            const { confirm } = await enquirer.prompt({
                type: 'confirm',
                name: 'confirm',
                message: `Delete task "${task.name}" (ID: ${id})?`,
                initial: false,
            });
            if (!confirm) {
                console.log(chalk.yellow('Deletion cancelled.'));
                return;
            }
        }

        db.deleteTask(task.id);
        console.log(chalk.green(`Task ${id} deleted.`));
    } catch (e) {
        let err = e instanceof Error ? e : new Error(String(e));
        console.error(chalk.red('Error:'), err.message);
        process.exit(1);
    } finally {
        closeDB(db);
    }
}

/**
 * Enable a task.
 * @param {string} id
 * @param {object} options
 * @param {string} options.db - path to SQLite database file (default: `scheduler.db`)
 */

async function enableTask(id, options) {
    const db = await openDB(options.db);
    try {
        const task = db.getTask(parseInt(id, 10));
        if (!task) {
            console.error(chalk.red(`Task ${id} not found.`));
            process.exit(1);
        }
        db.updateTask(task.id, { enabled: 1 });
        console.log(chalk.green(`Task ${id} enabled.`));
    } catch (e) {
        let err = e instanceof Error ? e : new Error(String(e));
        console.error(chalk.red('Error:'), err.message);
        process.exit(1);
    } finally {
        closeDB(db);
    }
}

/**
 * Disable a task.
 * @param {string} id - task ID
 * @param {object} options
 * @param {string} options.db - path to SQLite database file (default: `scheduler.db`)
 * @throws {Error} if task not found
 */
async function disableTask(id, options) {
    const db = await openDB(options.db);
    try {
        const task = db.getTask(parseInt(id, 10));
        if (!task) {
            console.error(chalk.red(`Task ${id} not found.`));
            process.exit(1);
        }
        db.updateTask(task.id, { enabled: 0 });
        console.log(chalk.green(`Task ${id} disabled.`));
    } catch (e) {
        let err = e instanceof Error ? e : new Error(String(e));
        console.error(chalk.red('Error:'), err.message);
        process.exit(1);
    } finally {
        closeDB(db);
    }
}
