// @ts-check
import chalk from 'chalk';

/**
 * Format a date for display.
 * @param {string|null|undefined} dateStr
 * @returns {string}
 */
export function formatDate(dateStr) {
    if (!dateStr) return '-';
    try {
        return new Date(dateStr).toLocaleString();
    } catch {
        return '-';
    }
}

/**
 * Returns a chalk color function based on run status.
 * @param {string} status
 * @returns {chalk}
 */
export function statusColor(status) {
    /** @type {Record<string, import('chalk').ChalkInstance>} */
    const colors = {
        success: chalk.green,
        error: chalk.red,
        timeout: chalk.yellow,
        killed: chalk.magenta,
        skipped: chalk.gray,
        orphaned: chalk.gray,
        running: chalk.blue,
    };
    return colors.hasOwnProperty(status)? colors[status]: chalk.white;
}

/**
 * Prints a table of tasks to console.
 * @param {Array<import('../../db/manager.js').Task>} tasks
 */
export function printTaskTable(tasks) {
    if (tasks.length === 0) {
        console.log(chalk.yellow('No tasks found.'));
        return;
    }
    console.table(
        tasks.map(t => ({
            ID: t.id,
            Name: t.name,
            Cron: t.cron,
            Type: t.type,
            Enabled: t.enabled ? '✓' : '✗',
            LastRun: formatDate(t.lastRunAt),
            MaxConc: t.maxConcurrent,
            MinInt: t.minInterval,
        }))
    );
}

/**
 * Prints detailed task info.
 * @param {import('../../db/manager.js').Task} task
 * @param {Array<import('../../db/manager.js').Run>} recentRuns
 */
export function printTaskDetail(task, recentRuns) {
    console.log(chalk.bold(`Task #${task.id}: ${task.name}`));
    console.log(`  Cron: ${task.cron}`);
    console.log(`  Script: ${task.scriptPath}`);
    console.log(`  Type: ${task.type}`);
    console.log(`  Timeout: ${task.timeout} ms`);
    console.log(`  Max concurrent: ${task.maxConcurrent}`);
    console.log(`  Min interval: ${task.minInterval} ms`);
    console.log(`  Overlap policy: ${task.overlapPolicy}`);
    console.log(`  Enabled: ${task.enabled ? 'yes' : 'no'}`);
    console.log(`  Last run: ${formatDate(task.lastRunAt)}`);
    console.log(`  Created: ${formatDate(task.createdAt)}`);
    console.log(`  Updated: ${formatDate(task.updatedAt)}`);

    if (recentRuns.length > 0) {
        console.log(chalk.bold('\nRecent runs:'));
        recentRuns.forEach(r => {
            const color = statusColor(r.status);
            console.log(
                `  ${formatDate(r.startedAt)} | ${color(r.status)} | exit: ${r.exitCode ?? '-'}`
            );
        });
    }
}

/**
 * Prints a table of runs.
 * @param {Array<import('../../db/manager.js').Run>} runs
 */
export function printRunTable(runs) {
    if (runs.length === 0) {
        console.log(chalk.yellow('No runs found.'));
        return;
    }
    console.table(
        runs.map(r => ({
            ID: r.id,
            Task: r.taskId,
            Started: formatDate(r.startedAt),
            Finished: formatDate(r.finishedAt),
            Status: r.status,
            ExitCode: r.exitCode ?? '-',
        }))
    );
}
