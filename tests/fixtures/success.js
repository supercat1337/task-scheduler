// @ts-check
// Simple script that exits with 0
import fs from 'fs';
const configPath = process.argv[2];
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
console.log('Config:', config);
process.exit(0);