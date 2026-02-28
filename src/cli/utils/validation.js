// @ts-check
import fs from 'fs';
import { CronExpressionParser } from 'cron-parser';

/**
 * Checks if a cron expression is valid.
 * @param {string} cron
 * @returns {boolean}
 */
export function isValidCron(cron) {
    try {
        const parser = CronExpressionParser.parse(cron);
        parser.next();
        return true;
    } catch {
        return false;
    }
}

/**
 * Checks if a file exists and is accessible.
 * @param {string} filePath
 * @returns {boolean}
 */
export function fileExists(filePath) {
    try {
        fs.accessSync(filePath, fs.constants.R_OK);
        return true;
    } catch {
        return false;
    }
}