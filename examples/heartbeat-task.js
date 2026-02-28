#!/usr/bin/env node
// examples/heartbeat-task.js
// A long-running task that sends heartbeat every 10 seconds.

export default async function run(config) {
    console.log('Heartbeat task started, will run for 60 seconds');

    // Send heartbeat every 10 seconds
    const heartbeat = setInterval(() => {
        if (process.send) {
            process.send({ type: 'heartbeat' });
            console.log('Heartbeat sent');
        }
    }, 10000);
    heartbeat.unref();

    try {
        // Simulate 60 seconds of work
        for (let i = 0; i < 6; i++) {
            await new Promise(resolve => setTimeout(resolve, 10000));
            console.log(`Progress: ${(i+1)*10} seconds done`);
        }
        console.log('Heartbeat task completed.');
    } finally {
        clearInterval(heartbeat);
    }
}