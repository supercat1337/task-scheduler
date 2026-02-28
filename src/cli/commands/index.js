// @ts-check
import start from './start.js';
import task from './task.js';
import run from './run.js';

/**
 * Register all commands.
 * @param {import('commander').Command} program
 */
export function registerAll(program) {
    start(program);
    task(program);
    run(program);
}
