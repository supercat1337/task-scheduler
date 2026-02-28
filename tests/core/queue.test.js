// @ts-check
import ava from 'ava';
import sinon from 'sinon';
import fs from 'fs/promises';
import { JobQueue, deps } from '../../src/core/queue.js';
import { promisify } from 'util';
import { DatabaseManager } from '../../src/db/manager.js';

/** @typedef {{ sandbox: sinon.SinonSandbox, runTaskStub: sinon.SinonStub, db: DatabaseManager, queue: JobQueue, clock: sinon.SinonFakeTimers }} MyContext */
/** @typedef {import('ava').TestFn<MyContext>} TestFn */

const test = /** @type {TestFn} */ (ava);

/**
 *
 * @param {object} obj
 * @returns {import('../../src/db/manager.js').Task}
 */
function asTask(obj) {
    // @ts-ignore
    return { ...obj };
}

const wait = promisify(setTimeout);

test.beforeEach(t => {
    // 1. Create a fresh sandbox for every test
    t.context.sandbox = sinon.createSandbox();

    // 2. STUB the global deps object safely
    // If it's already stubbed from a previous failed run, restore it first
    if (deps.runTask.restore) deps.runTask.restore();

    t.context.runTaskStub = t.context.sandbox.stub(deps, 'runTask').resolves({
        exitCode: 0,
        output: 'ok',
        timedOut: false,
        heartbeatTimedOut: false,
    });

    // 3. Mock DB
    t.context.db = {
        createRun: t.context.sandbox.stub().returns(123),
        updateRun: t.context.sandbox.stub().resolves(),
    };

    t.context.queue = new JobQueue(t.context.db);
});

test.afterEach.always(t => {
    // 4. Restore everything to original state
    t.context.sandbox.restore();
});

// --- NEW TESTS TO COVER MISSING LINES ---

test.serial('minInterval: should throttle tasks started too frequently', async t => {
    const { queue, clock } = t.context;
    // We need real timers or a very controlled mock for this
    const task = { id: 77, minInterval: 5000, maxConcurrent: 2, type: 'parallel' };

    await queue.enqueue(asTask(task), {});
    t.is(queue.activeCounts.get(77), 1);

    await queue.enqueue(asTask(task), {}); // Should go to waitingJobs because of minInterval
    t.is(queue.waitingJobs.length, 1);
});

test.serial('error handling: should handle runTask rejection', async t => {
    const { queue, runTaskStub, db } = t.context;

    // Force the task to fail immediately
    runTaskStub.rejects(new Error('Spawn failed'));

    const task = { id: 88, scriptPath: 'fail.js', maxConcurrent: 1, type: 'parallel' };

    await queue.enqueue(asTask(task), {});
    await queue.waitForIdle();
    await wait(50); // Give the 'catch' block time to call updateRun

    // Use sinon.match.any or sinon.match.number for the ID
    t.true(
        db.updateRun.calledWith(sinon.match.any, sinon.match({ status: 'error' })),
        'Should record error status in DB'
    );
});

test.serial('config: should handle invalid JSON in defaultConfig', async t => {
    const { queue } = t.context;
    // This triggers the empty catch {} in _prepareConfig
    const task = { id: 99, defaultConfig: '{ broken json', maxConcurrent: 1 };

    await queue.enqueue(asTask(task), { user: 'data' });
    await queue.parallelQueue.onIdle();

    t.pass(); // If no crash, the line was covered
});

test.serial('error handling: should handle _createConfigFile failure', async t => {
    const { queue } = t.context;
    t.context.sandbox.stub(fs, 'writeFile').rejects(new Error('Disk Full'));

    const task = { id: 55, maxConcurrent: 1 };
    await queue.enqueue(asTask(task), {});

    t.is(queue.activeCounts.has(55), false); // Should decrement active on error
});

test.serial('waiting queue: should process items when a slot opens', async t => {
    const { queue, runTaskStub } = t.context;
    const task = { id: 10, maxConcurrent: 1, type: 'parallel', overlapPolicy: 'wait' };

    // 1. Occupy the only slot
    /** @type {Function|undefined} */
    let resolveFirst;
    const firstTaskPromise = new Promise(res => {
        resolveFirst = res;
    });
    runTaskStub.onFirstCall().returns(firstTaskPromise);

    await queue.enqueue(asTask(task), {}); // Starts
    await queue.enqueue(asTask(task), {}); // Queued in waitingJobs

    t.is(queue.waitingJobs.length, 1);

    // 2. Resolve first task
    if (resolveFirst) resolveFirst({ exitCode: 0, output: 'ok' });
    await queue.parallelQueue.onIdle();
    await wait(20); // Wait for setImmediate(_processWaitingQueue)

    // 3. Second task should have started now
    t.is(runTaskStub.callCount, 2);
    t.is(queue.waitingJobs.length, 0);
});

test.serial('runTask statuses: should handle timeout and heartbeatTimeout', async t => {
    const { queue, runTaskStub, db } = t.context;

    // Test Timeout status
    runTaskStub.onFirstCall().resolves({ timedOut: true, exitCode: null });
    await queue.enqueue(asTask({ id: 1, maxConcurrent: 1 }), {});
    await queue.parallelQueue.onIdle();
    await wait(10);
    t.is(db.updateRun.firstCall.args[1].status, 'timeout');

    // Test Heartbeat Timeout status
    runTaskStub.onSecondCall().resolves({ heartbeatTimedOut: true, exitCode: null });
    await queue.enqueue(asTask({ id: 2, maxConcurrent: 1 }), {});
    await queue.parallelQueue.onIdle();
    await wait(10);
    t.is(db.updateRun.secondCall.args[1].status, 'killed');
});

test.serial('exclusive mode: 100% coverage for pause/start and flag toggling', async t => {
    const { queue, runTaskStub, db } = t.context;

    // 1. Setup a manual resolver for the exclusive task
    /** @type {Function|undefined} */
    let resolveExclusive;
    const exclusiveFinishSignal = new Promise(resolve => {
        resolveExclusive = resolve; // This assignment happens synchronously
    });

    // Configure stub:
    // - 1st call (exclusive) hangs until we call resolveExclusive()
    // - 2nd call (parallel) resolves immediately
    runTaskStub.onCall(0).returns(exclusiveFinishSignal);
    runTaskStub.onCall(1).resolves({
        exitCode: 0,
        output: 'parallel ok',
        timedOut: false,
        heartbeatTimedOut: false,
    });

    const excTask = { id: 100, type: 'exclusive', maxConcurrent: 1, scriptPath: 'ex.js' };
    const parTask = { id: 101, type: 'parallel', maxConcurrent: 1, scriptPath: 'pa.js' };

    // 2. Start Exclusive Task
    // We don't await the result of the task execution here, just the enqueueing
    await queue.enqueue(asTask(excTask), {});

    // Give Node.js a micro-tick to move the task from PQueue to the stub
    await wait(20);

    // ASSERT: Exclusive flag is set and parallel queue is paused
    t.is(runTaskStub.callCount, 1, 'Only exclusive task should have started');
    t.true(queue.isExclusiveRunning, 'isExclusiveRunning flag should be true');
    t.true(queue.parallelQueue.isPaused, 'Parallel queue must be paused');

    // 3. Enqueue Parallel Task
    // It should be accepted into the queue but NOT started (stub callCount remains 1)
    await queue.enqueue(asTask(parTask), {});
    await wait(20);

    t.is(runTaskStub.callCount, 1, 'Parallel task must remain pending while exclusive runs');

    // 4. Resolve the Exclusive Task manually
    if (resolveExclusive)
        resolveExclusive({
            exitCode: 0,
            output: 'exclusive ok',
            timedOut: false,
            heartbeatTimedOut: false,
        });

    // 5. Wait for everything to settle
    // waitForIdle waits for both parallel and exclusive internal PQueues
    await queue.waitForIdle();
    await wait(20); // Flush the setImmediate(_processWaitingQueue)

    // FINAL ASSERTIONS
    t.is(runTaskStub.callCount, 2, 'Both tasks should have executed');
    t.false(queue.isExclusiveRunning, 'Exclusive flag should be reset');
    t.false(queue.parallelQueue.isPaused, 'Parallel queue should be resumed');

    // Verify DB updates (ID 101 for exc, 102 for par based on our counter)
    const successCalls = db.updateRun.getCalls().filter(call => call.args[1].status === 'success');
    t.is(successCalls.length, 2, 'Both tasks should have successfully updated the DB');
});

test('internal: _decrementActive safety check', t => {
    const { queue } = t.context;
    // Calling decrement on a task that isn't active
    queue._decrementActive(9999);
    t.pass(); // Hits the 'if (current === undefined) return' line
});

test.serial('shutdown: cancels tasks already in queue but not started', async t => {
    const { queue, runTaskStub } = t.context;

    // 1. Pause queue to hold the task in the "pending" state
    queue.parallelQueue.pause();

    const task = { id: 200, type: 'parallel', maxConcurrent: 1, scriptPath: 'test.js' };

    // 2. Enqueue - this adds the task to PQueue, but it won't start yet
    await queue.enqueue(asTask(task), {});

    // 3. Set the flag manually (since we can't await shutdown() while paused)
    queue.isShuttingDown = true;

    // 4. Start the queue - the task moves from "pending" to "running"
    // and hits the "if (this.isShuttingDown)" check inside queue.add
    queue.parallelQueue.start();

    // 5. Now we can safely wait for idle
    await queue.parallelQueue.onIdle();
    await wait(20);

    // ASSERT: runTask was NEVER called because it hit the shutdown check
    t.is(runTaskStub.callCount, 0);

    // Manually clean up state for afterEach
    queue.isShuttingDown = false;
});

test.serial('coverage: reject task when shutting down', async t => {
    const { queue } = t.context;
    const warnSpy = t.context.sandbox.stub(console, 'warn');

    queue.isShuttingDown = true;
    await queue.enqueue(asTask({ id: 999 }), {});

    t.true(warnSpy.calledWith(sinon.match('is shutting down')));
    queue.isShuttingDown = false; // Reset for afterEach
});

test.serial('coverage: handle config file creation failure', async t => {
    const { queue } = t.context;
    const errorSpy = t.context.sandbox.stub(console, 'error');
    t.context.sandbox.stub(fs, 'writeFile').rejects(new Error('Disk Full'));

    const task = { id: 55, maxConcurrent: 1, type: 'parallel' };
    await queue.enqueue(asTask(task), {});

    t.true(errorSpy.calledWith(sinon.match('Failed to create config:')));
    t.is(queue.activeCounts.has(55), false, 'Should decrement active count on failure');
});

test.serial('coverage: waiting queue item still limited', async t => {
    const { queue } = t.context;

    const task = { id: 10, maxConcurrent: 1, minInterval: 5000 };
    queue.waitingJobs.push({ task: asTask(task), config: {} });

    // Manually trigger process. Since maxConcurrent is 1 and active is 0,
    // we make it fail by simulating a very recent lastStart.
    queue.lastStarts.set(10, Date.now());

    await queue._processWaitingQueue();

    t.is(queue.waitingJobs.length, 1, 'Should stay in waiting list');
});

test('coverage: record start timestamp', t => {
    const { queue } = t.context;
    const now = Date.now();
    queue._recordStart(500);
    t.true(queue.lastStarts.get(500) >= now);
});

test.serial('coverage: invalid JSON in defaultConfig', async t => {
    const { queue } = t.context;
    const warnSpy = t.context.sandbox.stub(console, 'warn');

    const task = { id: 1, defaultConfig: '{ bad json' };
    const config = queue._prepareConfig(asTask(task), {});

    t.true(warnSpy.calledWith('Invalid default config'));
    t.deepEqual(config, {});
});

test.serial('coverage: waiting queue item fails limits', async t => {
    const { queue } = t.context;

    const task = asTask({ id: 10, maxConcurrent: 1, type: 'parallel' });

    // Fill the slot
    queue.activeCounts.set(10, 1);

    // Manually push to waiting jobs
    queue.waitingJobs.push({ task: task, config: {} });

    // Trigger process - it should fail _checkLimits and go to stillWaiting
    await queue._processWaitingQueue();

    t.is(queue.waitingJobs.length, 1, 'Should remain in waiting list');
});

test('coverage: record start timestamp manually', t => {
    const { queue } = t.context;
    const now = Date.now();

    // Explicitly call the private method to ensure coverage
    queue._recordStart(500);

    const recorded = queue.lastStarts.get(500);
    t.true(recorded >= now, 'Timestamp should be recent');
});

test.serial('coverage: startup cleanup error', async t => {
    const errorStub = t.context.sandbox.stub(console, 'error');
    // Force readdir to throw an error
    t.context.sandbox.stub(fs, 'readdir').rejects(new Error('FS Fail'));

    // Create a new instance to trigger the constructor logic
    new JobQueue(t.context.db);

    await wait(50); // Wait for the async cleanup in constructor
    t.true(errorStub.calledWith(sinon.match('[JobQueue] Startup cleanup failed:')));
});

test.serial('coverage: waiting queue item still fails limits', async t => {
    const { queue } = t.context;
    const task = asTask({ id: 10, maxConcurrent: 1, type: 'parallel' });

    // 1. Manually fill the slot so limits are NOT met
    queue.activeCounts.set(10, 1);

    // 2. Put a job in the waiting list
    queue.waitingJobs.push({ task, config: {} });

    // 3. Process the queue
    await queue._processWaitingQueue();

    // 4. Verify it stayed in the waiting list (hit the 'else' branch)
    t.is(queue.waitingJobs.length, 1);
});

test.serial('coverage: prepareConfig handles invalid JSON', t => {
    const { queue } = t.context;
    const warnStub = t.context.sandbox.stub(console, 'warn');

    const task = asTask({ id: 1, defaultConfig: '{ broken }' });
    queue._prepareConfig(task, {});

    t.true(warnStub.calledWith('Invalid default config'));
});

test.serial('coverage: overlapPolicy skip branch (lines 68-84)', async t => {
    const { queue, db } = t.context;
    const task = asTask({
        id: 20,
        maxConcurrent: 1,
        overlapPolicy: 'skip',
        type: 'parallel',
    });

    // 1. Fill the slot manually
    queue.activeCounts.set(20, 1);

    // 2. Enqueue - should trigger the skip branch
    await queue.enqueue(task, { foo: 'bar' });

    // 3. Verify DB was called for the skip record
    t.true(db.createRun.calledOnce);
    t.true(db.updateRun.calledWith(sinon.match.any, sinon.match({ status: 'skipped' })));
    t.is(queue.waitingJobs.length, 0);
});

test.serial('coverage: config file failure (lines 103-109)', async t => {
    const { queue } = t.context;
    const errorSpy = t.context.sandbox.stub(console, 'error');

    // Force writeFile to fail
    t.context.sandbox.stub(fs, 'writeFile').rejects(new Error('Disk Full'));

    const task = asTask({ id: 55, maxConcurrent: 1, type: 'parallel' });

    await queue.enqueue(task, {});

    t.true(errorSpy.calledWith(sinon.match('[JobQueue] Failed to create config:')));
    t.is(queue.activeCounts.has(55), false, 'Active count should be decremented on FS error');
});

test('coverage: record start (line 291)', t => {
    const { queue } = t.context;
    const now = Date.now();
    queue._recordStart(777);
    t.true(queue.lastStarts.get(777) >= now);
});
