#!/usr/bin/env node
// examples/error-task.js
// A task that always fails.

export default async function run(config) {
    console.log('This task will fail.');
    throw new Error('Simulated task failure');
}