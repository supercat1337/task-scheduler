// @ts-check
import ava from 'ava';
import sinon from 'sinon';
import { DatabaseManager } from '../../src/db/manager.js';

/** @typedef {{ manager: DatabaseManager }} MyContext */
/** @typedef {import('ava').TestFn<MyContext>} TestFn */

const test = /** @type {TestFn} */ (ava);

test.beforeEach(async t => {
    const manager = new DatabaseManager(':memory:');
    await manager.initialize();
    t.context.manager = manager;
});

test.afterEach(t => {
    t.context.manager.close();
});

test('create and retrieve a task', t => {
    const { manager } = t.context;
    const taskData = {
        name: 'Test Task',
        cron: '* * * * *',
        scriptPath: '/path/to/script.js',
        /** @type {'parallel' | 'exclusive'} */
        type: 'parallel',
        timeout: 60000,
        maxConcurrent: 2,
        minInterval: 0,
        /** @type {'skip' | 'queue'} */
        overlapPolicy: 'skip',
        enabled: 1,
        configSchema: null,
        defaultConfig: null,
    };
    const id = manager.createTask(taskData);
    t.true(typeof id === 'number');

    const task = manager.getTask(id);
    if (!task) {
        t.fail('task not found');
        return;
    }
    t.is(task.name, 'Test Task');
});

test('update a task', t => {
    const { manager } = t.context;
    const id = manager.createTask({
        name: 'Update Test',
        cron: '0 * * * *',
        scriptPath: '/path.js',
        /** @type {'parallel' | 'exclusive'} */
        type: 'exclusive',
        timeout: 0,
        maxConcurrent: 1,
        minInterval: 3600000,
        /** @type {'skip' | 'queue'} */
        overlapPolicy: 'queue',
        enabled: 1,
        configSchema: null,
        defaultConfig: null,
    });

    const updated = manager.updateTask(id, { name: 'Updated Name', enabled: 0 });
    t.true(updated);

    const task = manager.getTask(id);
    if (!task) {
        t.fail('task not found');
        return;
    }
    t.is(task.name, 'Updated Name');
    t.is(task.enabled, 0);
});

test('update task with configSchema and defaultConfig', t => {
    const { manager } = t.context;
    const id = manager.createTask({
        name: 'Config Test',
        cron: '* * * * *',
        scriptPath: '/path.js',
        /** @type {'parallel' | 'exclusive'} */
        type: 'parallel',
        timeout: 0,
        maxConcurrent: 1,
        minInterval: 0,
        /** @type {'skip' | 'queue'} */
        overlapPolicy: 'skip',
        enabled: 1,
        configSchema: null,
        defaultConfig: null,
    });

    const schema = { type: 'object', properties: { foo: { type: 'string' } } };
    const defaultConfig = { foo: 'bar' };
    const updated = manager.updateTask(id, { configSchema: schema, defaultConfig });
    t.true(updated);

    const task = manager.getTask(id);
    if (!task) {
        t.fail('task not found');
        return;
    }
    t.deepEqual(task.configSchema, schema);
    t.deepEqual(task.defaultConfig, defaultConfig);
});

test('update task with no changes returns false', t => {
    const { manager } = t.context;
    const id = manager.createTask({
        name: 'No Change',
        cron: '* * * * *',
        scriptPath: '/path.js',
        /** @type {'parallel' | 'exclusive'} */
        type: 'parallel',
        timeout: 0,
        maxConcurrent: 1,
        minInterval: 0,
        /** @type {'skip' | 'queue'} */
        overlapPolicy: 'skip',
        enabled: 1,
        configSchema: null,
        defaultConfig: null,
    });

    const updated = manager.updateTask(id, {});
    t.false(updated);
});

test('delete task', t => {
    const { manager } = t.context;
    const id = manager.createTask({
        name: 'Delete Me',
        cron: '* * * * *',
        scriptPath: '/path.js',
        /** @type {'parallel' | 'exclusive'} */
        type: 'parallel',
        timeout: 0,
        maxConcurrent: 1,
        minInterval: 0,
        /** @type {'skip' | 'queue'} */
        overlapPolicy: 'skip',
        enabled: 1,
        configSchema: null,
        defaultConfig: null,
    });

    const deleted = manager.deleteTask(id);
    t.true(deleted);
    const task = manager.getTask(id);
    t.falsy(task);
});

test('delete non-existent task returns false', t => {
    const { manager } = t.context;
    const deleted = manager.deleteTask(9999);
    t.false(deleted);
});

test('create a run with pid and retrieve it', t => {
    const { manager } = t.context;
    const taskId = manager.createTask({
        name: 'Run Test',
        cron: '* * * * *',
        scriptPath: '/path.js',
        /** @type {'parallel' | 'exclusive'} */
        type: 'parallel',
        timeout: 0,
        maxConcurrent: 1,
        minInterval: 0,
        /** @type {'skip' | 'queue'} */
        overlapPolicy: 'skip',
        enabled: 1,
        configSchema: null,
        defaultConfig: null,
    });

    const config = { foo: 'bar' };
    const pid = 12345;
    const runId = manager.createRun({ taskId, config, pid });
    t.true(typeof runId === 'number');

    const run = manager.getRun(runId);
    if (!run) {
        t.fail('Run not found');
        return;
    }
    t.is(run.taskId, taskId);
    t.is(run.status, 'running');
    t.is(run.pid, pid);
    t.deepEqual(run.config, config);
});

test('create run without pid', t => {
    const { manager } = t.context;
    const taskId = manager.createTask({
        name: 'Run No PID',
        cron: '* * * * *',
        scriptPath: '/path.js',
        /** @type {'parallel' | 'exclusive'} */
        type: 'parallel',
        timeout: 0,
        maxConcurrent: 1,
        minInterval: 0,
        /** @type {'skip' | 'queue'} */
        overlapPolicy: 'skip',
        enabled: 1,
        configSchema: null,
        defaultConfig: null,
    });

    const runId = manager.createRun({ taskId, config: { x: 1 } });
    const run = manager.getRun(runId);
    if (!run) {
        t.fail('Run not found');
        return;
    }
    t.is(run.pid, null);
});

test('update a run', t => {
    const { manager } = t.context;
    const taskId = manager.createTask({
        name: 'Run Update Test',
        cron: '* * * * *',
        scriptPath: '/path.js',
        type: 'parallel',
        timeout: 0,
        maxConcurrent: 1,
        minInterval: 0,
        /** @type {'skip' | 'queue'} */
        overlapPolicy: 'skip',
        enabled: 1,
        configSchema: null,
        defaultConfig: null,
    });

    const runId = manager.createRun({ taskId });
    const finishedAt = new Date().toISOString();
    const updated = manager.updateRun(runId, { status: 'success', exitCode: 0, finishedAt });
    t.true(updated);

    const run = manager.getRun(runId);
    if (!run) {
        t.fail('Run not found');
        return;
    }
    t.is(run.status, 'success');
    t.is(run.exitCode, 0);
    t.is(run.finishedAt, finishedAt);
});

test('update run with no changes returns false', t => {
    const { manager } = t.context;
    const taskId = manager.createTask({
        name: 'Run No Change',
        cron: '* * * * *',
        scriptPath: '/path.js',
        type: 'parallel',
        timeout: 0,
        maxConcurrent: 1,
        minInterval: 0,
        /** @type {'skip' | 'queue'} */
        overlapPolicy: 'skip',
        enabled: 1,
        configSchema: null,
        defaultConfig: null,
    });

    const runId = manager.createRun({ taskId });
    const updated = manager.updateRun(runId, {});
    t.false(updated);
});

test('getActiveRuns returns only unfinished runs', t => {
    const { manager } = t.context;
    const taskId = manager.createTask({
        name: 'Active Runs Test',
        cron: '* * * * *',
        scriptPath: '/path.js',
        type: 'parallel',
        timeout: 0,
        maxConcurrent: 1,
        minInterval: 0,
        /** @type {'skip' | 'queue'} */
        overlapPolicy: 'skip',
        enabled: 1,
        configSchema: null,
        defaultConfig: null,
    });

    const runId1 = manager.createRun({ taskId });
    const runId2 = manager.createRun({ taskId });
    const finishedAt = new Date().toISOString();
    manager.updateRun(runId1, { status: 'success', finishedAt });

    const active = manager.getActiveRuns();
    t.is(active.length, 1);
    t.is(active[0].id, runId2);
});

test('getRunsByTask respects limit', t => {
    const { manager } = t.context;
    const taskId = manager.createTask({
        name: 'Limit Test',
        cron: '* * * * *',
        scriptPath: '/path.js',
        type: 'parallel',
        timeout: 0,
        maxConcurrent: 1,
        minInterval: 0,
        /** @type {'skip' | 'queue'} */
        overlapPolicy: 'skip',
        enabled: 1,
        configSchema: null,
        defaultConfig: null,
    });

    manager.createRun({ taskId, config: { a: 1 } });
    manager.createRun({ taskId, config: { a: 2 } });
    manager.createRun({ taskId, config: { a: 3 } });

    const runs = manager.getRunsByTask(taskId, 2);
    t.is(runs.length, 2);
});

test('cleanupOrphanedRuns marks active runs as orphaned and sets finishedAt', t => {
    const { manager } = t.context;
    const taskId = manager.createTask({
        name: 'Cleanup Test',
        cron: '* * * * *',
        scriptPath: '/path.js',
        type: 'parallel',
        timeout: 0,
        maxConcurrent: 1,
        minInterval: 0,
        /** @type {'skip' | 'queue'} */
        overlapPolicy: 'skip',
        enabled: 1,
        configSchema: null,
        defaultConfig: null,
    });

    // Create some active runs
    const runId1 = manager.createRun({ taskId, config: { foo: 1 }, pid: 12345 });
    const runId2 = manager.createRun({ taskId, config: { foo: 2 } }); // without pid
    const runId3 = manager.createRun({ taskId, config: { foo: 3 }, pid: 67890 });

    // Stub process.kill to simulate process existence/absence
    const killStub = sinon.stub(process, 'kill');
    // For runId1 (pid 12345) – process exists (kill succeeds)
    killStub.withArgs(12345, 'SIGTERM').returns(true);
    // For runId3 (pid 67890) – process does not exist (throws ESRCH)
    killStub
        .withArgs(67890, 'SIGTERM')
        .throws(Object.assign(new Error('ESRCH'), { code: 'ESRCH' }));

    const count = manager.cleanupOrphanedRuns();

    t.is(count, 3);

    // Check each run is updated
    const run1 = manager.getRun(runId1);
    if (typeof run1 === 'undefined') {
        t.fail('Run not found');
        return;
    }

    t.is(run1.status, 'orphaned');
    t.truthy(run1.finishedAt);

    const run2 = manager.getRun(runId2);
    if (typeof run2 === 'undefined') {
        t.fail('Run not found');
        return;
    }

    t.is(run2.status, 'orphaned');
    t.truthy(run2.finishedAt);

    const run3 = manager.getRun(runId3);
    if (typeof run3 === 'undefined') {
        t.fail('Run not found');
        return;
    }
    t.is(run3.status, 'orphaned');
    t.truthy(run3.finishedAt);

    // Verify kill was called for pids
    t.true(killStub.calledWith(12345, 'SIGTERM'));
    t.true(killStub.calledWith(67890, 'SIGTERM'));

    killStub.restore();
});

test('cleanupOrphanedRuns handles kill errors other than ESRCH', t => {
    const { manager } = t.context;
    const taskId = manager.createTask({
        name: 'Kill Error Test',
        cron: '* * * * *',
        scriptPath: '/path.js',
        type: 'parallel',
        timeout: 0,
        maxConcurrent: 1,
        minInterval: 0,
        /** @type {'skip' | 'queue'} */
        overlapPolicy: 'skip',
        enabled: 1,
        configSchema: null,
        defaultConfig: null,
    });

    const runId = manager.createRun({ taskId, config: { foo: 1 }, pid: 12345 });

    // Stub process.kill to throw a non-ESRCH error (e.g., EPERM)
    const killStub = sinon.stub(process, 'kill');
    const error = new Error('EPERM');
    // @ts-ignore
    error.code = 'EPERM';
    killStub.withArgs(12345, 'SIGTERM').throws(error);

    // We just need to ensure it doesn't crash; the catch block logs a warning but we can't easily test that
    const count = manager.cleanupOrphanedRuns();

    t.is(count, 1);
    const run = manager.getRun(runId);
    if (!run) {
        t.fail('Run not found');
        return;
    }
    t.is(run.status, 'orphaned');
    t.truthy(run.finishedAt);

    killStub.restore();
});

test('cleanupOrphanedRuns does nothing if no active runs', t => {
    const { manager } = t.context;
    const taskId = manager.createTask({
        name: 'No Active',
        cron: '* * * * *',
        scriptPath: '/path.js',
        type: 'parallel',
        timeout: 0,
        maxConcurrent: 1,
        minInterval: 0,
        /** @type {'skip' | 'queue'} */
        overlapPolicy: 'skip',
        enabled: 1,
        configSchema: null,
        defaultConfig: null,
    });

    // Create a finished run
    const runId = manager.createRun({ taskId });
    const finishedAt = new Date().toISOString();
    manager.updateRun(runId, { status: 'success', finishedAt });

    const killStub = sinon.stub(process, 'kill');
    const count = manager.cleanupOrphanedRuns();
    t.is(count, 0);
    t.false(killStub.called);
    killStub.restore();
});

// Тест для покрытия ветки, когда updateRun получает undefined в полях
test('updateRun ignores undefined values', t => {
    const { manager } = t.context;
    const taskId = manager.createTask({
        name: 'Undefined Test',
        cron: '* * * * *',
        scriptPath: '/path.js',
        type: 'parallel',
        timeout: 0,
        maxConcurrent: 1,
        minInterval: 0,
        /** @type {'skip' | 'queue'} */
        overlapPolicy: 'skip',
        enabled: 1,
        configSchema: null,
        defaultConfig: null,
    });

    const runId = manager.createRun({ taskId });
    const finishedAt = new Date().toISOString();
    // Передаём undefined в одном из полей
    const updated = manager.updateRun(runId, {
        status: 'success',
        exitCode: undefined,
        finishedAt,
    });
    t.true(updated);
    const run = manager.getRun(runId);
    if (!run) {
        t.fail('Run not found');
        return;
    }
    t.is(run.status, 'success');
    t.is(run.exitCode, null); // исходно null
    t.is(run.finishedAt, finishedAt);
});

test('create and retrieve a task with note', t => {
    const { manager } = t.context;
    const taskData = {
        name: 'Note Test',
        cron: '* * * * *',
        scriptPath: '/path.js',
        /** @type {'parallel' | 'exclusive'} */
        type: 'parallel',
        timeout: 0,
        maxConcurrent: 1,
        minInterval: 0,
        /** @type {'skip' | 'queue'} */
        overlapPolicy: 'skip',
        enabled: 1,
        configSchema: null,
        defaultConfig: null,
        note: 'This is a test note',
    };
    const id = manager.createTask(taskData);
    const task = manager.getTask(id);
    if (!task) {
        t.fail('Task not found');
        return;
    }

    t.is(task.note, 'This is a test note');
});
