// @ts-check
import { fork } from 'child_process';

export const deps = { runTask };

/**
 * @typedef {Object} RunResult
 * @property {number|null} exitCode
 * @property {string|null} signal
 * @property {string} output
 * @property {boolean} timedOut
 * @property {boolean} heartbeatTimedOut
 */

export const internal = {
    /** @type {typeof fork} */
    // @ts-ignore
    fork: (...args) => fork(...args),
};

/**
 * @param {object} options
 * @param {string} options.scriptPath
 * @param {string} options.configPath
 * @param {number} options.timeout
 * @param {number} [options.heartbeatInterval]
 * @param {number} [options.heartbeatTimeout]
 * @param {number} [options.maxBuffer] - Maximum output buffer size in bytes (default: 5MB)
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<RunResult>}
 */
export async function runTask({
    scriptPath,
    configPath,
    timeout,
    heartbeatInterval = 0,
    heartbeatTimeout = 0,
    maxBuffer = 5 * 1024 * 1024,
    signal,
}) {
    return new Promise((resolve, reject) => {
        /** @type {string[]} */
        const outputChunks = [];
        let currentBufferSize = 0;
        let finished = false;
        let timedOut = false;
        let heartbeatTimedOut = false;
        let lastHeartbeat = Date.now();

        /** @type {NodeJS.Timeout|null} */
        let overallTimer = null;
        /** @type {NodeJS.Timeout|null} */
        let heartbeatTimer = null;

        const child = internal.fork(scriptPath, [configPath], {
            stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
            serialization: 'json',
        });

        /**
         *
         * @param {BinaryType} chunk
         */
        const onData = chunk => {
            const str = chunk.toString();
            const remainingSpace = maxBuffer - currentBufferSize;
            if (remainingSpace > 0) {
                const slice = str.slice(0, remainingSpace);
                outputChunks.push(slice);
                currentBufferSize += slice.length;
            }
        };

        child.stdout?.on('data', onData);
        child.stderr?.on('data', onData);

        /**
         *
         * @param {*} msg
         */
        const onMessage = msg => {
            if (msg?.type === 'heartbeat') lastHeartbeat = Date.now();
        };
        child.on('message', onMessage);

        /**
         *
         * @param {RunResult |Error} result
         * @returns
         */
        const finish = result => {
            if (finished) return;
            finished = true;

            cleanup();

            // Если процесс еще жив — убиваем
            if (child.connected || child.exitCode === null) {
                child.kill('SIGTERM');
                const killTimer = setTimeout(() => !child.killed && child.kill('SIGKILL'), 2000);
                killTimer.unref();
            }

            if (result instanceof Error) reject(result);
            else resolve(result);
        };

        const cleanup = () => {
            if (overallTimer) clearTimeout(overallTimer);
            if (heartbeatTimer) clearInterval(heartbeatTimer);
            child.removeListener('message', onMessage);
            child.stdout?.removeListener('data', onData);
            child.stderr?.removeListener('data', onData);
            if (signal) signal.removeEventListener('abort', onAbort);
        };

        const onAbort = () => finish(new Error('Aborted by signal'));
        if (signal) {
            if (signal.aborted) return onAbort();
            signal.addEventListener('abort', onAbort, { once: true });
        }

        // wait 'close' event
        child.on('close', (exitCode, signalCode) => {
            finish({
                exitCode,
                signal: signalCode,
                output: outputChunks.join(''),
                timedOut,
                heartbeatTimedOut,
            });
        });

        child.on('error', err => finish(new Error(`Process error: ${err.message}`)));

        if (timeout > 0) {
            overallTimer = setTimeout(() => {
                timedOut = true;
                finish({
                    exitCode: null,
                    signal: 'SIGTERM',
                    output: outputChunks.join(''),
                    timedOut: true,
                    heartbeatTimedOut: false,
                });
            }, timeout).unref();
        }

        if (heartbeatInterval > 0 && heartbeatTimeout > 0) {
            heartbeatTimer = setInterval(() => {
                if (Date.now() - lastHeartbeat > heartbeatTimeout) {
                    heartbeatTimedOut = true;
                    finish({
                        exitCode: null,
                        signal: 'SIGTERM',
                        output: outputChunks.join(''),
                        timedOut: false,
                        heartbeatTimedOut: true,
                    });
                }
            }, heartbeatInterval).unref();
        }
    });
}
