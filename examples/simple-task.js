#!/usr/bin/env node
// examples/simple-task.js
// A simple task that just logs the config and exits.

export default async function run(config) {
    console.log('Simple task started at', new Date().toISOString());
    console.log('Received config:', JSON.stringify(config, null, 2));
    // Simulate some work
    await new Promise(resolve => setTimeout(resolve, 2000));
    console.log('Simple task finished.');
}