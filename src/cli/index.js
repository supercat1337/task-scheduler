#!/usr/bin/env node

// @ts-check
import { program } from 'commander';
import { registerAll } from './commands/index.js';

process.on('unhandledRejection', (reason) => {
    console.error('[CLI] Unhandled Rejection:', reason);
    process.exit(1);
});

program
    .name('task-scheduler')
    .description('Cron-like task scheduler with queue and heartbeat')
    .version('1.0.0');

registerAll(program);

program.parse(process.argv);