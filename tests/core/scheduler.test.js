// @ts-check
import ava from 'ava';
import sinon from 'sinon';
import { Scheduler } from '../../src/core/scheduler.js';
import { JobQueue } from '../../src/core/queue.js';

/** @typedef {{ sandbox: sinon.SinonSandbox, clock: sinon.SinonFakeTimers, db: any, scheduler: Scheduler, queue: { enqueue: sinon.SinonStub} }} MyContext */
/** @typedef {import('ava').TestFn<MyContext>} TestFn */

const test = /** @type {TestFn} */ (ava);

test.beforeEach(t => {
    t.context.sandbox = sinon.createSandbox();
    // 1. Setup Fake Timers at a specific point in time (e.g., 50th second of a minute)
    // 2023-01-01 12:00:50
    t.context.clock = t.context.sandbox.useFakeTimers(new Date('2023-01-01T12:00:50Z').getTime());

    // 2. Mock Database Manager
    t.context.db = {
        getEnabledTasks: t.context.sandbox.stub(),
        updateTaskLastRun: t.context.sandbox.stub().returns(true),
    };

    // 3. Mock Job Queue
    t.context.queue = {
        enqueue: t.context.sandbox.stub().resolves(),
    };

    // 4. Initialize Scheduler (10s check interval)
    // @ts-ignore
    t.context.scheduler = new Scheduler(t.context.db, t.context.queue, { checkInterval: 10000 });
});

test.afterEach.always(t => {
    t.context.scheduler.stop();
    t.context.sandbox.restore();
});

test.serial('triggers task only when cron time is reached', async t => {
    const { scheduler, db, queue, clock } = t.context;

    const task = {
        id: 1,
        cron: '* * * * *', // Every minute
        lastRunAt: '2023-01-01T12:00:00Z', // Last run was exactly 1 minute ago
    };
    db.getEnabledTasks.returns([task]);

    scheduler.start();

    // --- Tick 1: 12:00:50 (Still 10 seconds to go) ---
    // Note: start() calls _runOnce immediately
    t.is(queue.enqueue.callCount, 0, 'Should not trigger at 12:00:50');

    // --- Tick 2: 12:01:00 (EXACTLY ON TIME) ---
    await clock.tickAsync(10000);

    t.is(queue.enqueue.callCount, 1, 'Should trigger at 12:01:00');
    t.true(db.updateTaskLastRun.calledWith(1, sinon.match.string), 'Should update lastRunAt in DB');

    // --- Tick 3: 12:01:10 (Already ran this minute) ---
    // We must update the task mock for the next cycle to simulate DB state change
    task.lastRunAt = '2023-01-01T12:01:00Z';

    await clock.tickAsync(10000);
    t.is(queue.enqueue.callCount, 1, 'Should not trigger again 10 seconds later');
});

test.serial('handles catch-up if task was missed (e.g. server was down)', async t => {
    const { scheduler, db, queue, clock } = t.context;

    const task = {
        id: 2,
        cron: '*/5 * * * *', // Every 5 minutes
        lastRunAt: '2023-01-01T11:00:00Z', // 1 hour ago!
    };
    db.getEnabledTasks.returns([task]);

    scheduler.start(); // Runs immediately at 12:00:50

    t.is(queue.enqueue.callCount, 1, 'Should trigger immediately to catch up missed runs');
});

test.serial('handles invalid cron strings gracefully', async t => {
    const { scheduler, db, queue } = t.context;

    const task = {
        id: 3,
        cron: 'invalid-cron-string',
        lastRunAt: null,
    };
    db.getEnabledTasks.returns([task]);

    await scheduler._runOnce();

    t.is(queue.enqueue.callCount, 0, 'Should not crash or trigger on invalid cron');
});
