#!/usr/bin/env node
// examples/backup-task.js
// A task that takes source and destination from config.

import fs from 'fs/promises';
import path from 'path';

export default async function run(config) {
    const { source, dest, compress = false } = config;
    console.log(`Backup task: copying ${source} to ${dest}, compress=${compress}`);

    // Check source exists
    try {
        await fs.access(source);
    } catch {
        throw new Error(`Source path does not exist: ${source}`);
    }

    // Ensure dest directory exists
    await fs.mkdir(path.dirname(dest), { recursive: true });

    // Simulate copy
    console.log('Copying files...');
    await new Promise(resolve => setTimeout(resolve, 3000));

    if (compress) {
        console.log('Compressing...');
        await new Promise(resolve => setTimeout(resolve, 2000));
    }

    console.log('Backup completed.');
}