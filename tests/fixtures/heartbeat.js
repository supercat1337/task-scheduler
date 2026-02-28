// @ts-check
// Script that sends heartbeat every 100ms and exits after 1 second
import fs from 'fs';
const configPath = process.argv[2];
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

const interval = setInterval(() => {
  if (process.send) {
    process.send({ type: 'heartbeat', timestamp: Date.now() });
  }
}, 100);

setTimeout(() => {
  clearInterval(interval);
  console.log('Done');
  process.exit(0);
}, 1000);