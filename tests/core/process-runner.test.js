// @ts-check
import ava from 'ava';
import sinon from 'sinon';
import { EventEmitter } from 'events';
import { runTask, internal } from '../../src/core/process-runner.js';

/** @typedef {{ clock: sinon.SinonFakeTimers, queue: { enqueue: sinon.SinonStub}, forkStub: sinon.SinonStub, child: MockChild }} MyContext */
/** @typedef {import('ava').TestFn<MyContext>} TestFn */

const test = /** @type {TestFn} */ (ava);

/**
 * Mock child process class for testing.
 * @extends EventEmitter
 */
class MockChild extends EventEmitter {
    constructor() {
        super();
        this.pid = 12345;
        this.connected = true;
        this.stdout = new EventEmitter();
        this.stderr = new EventEmitter();
        this.send = sinon.stub();
        this.kill = sinon.stub().callsFake(signal => {
            // Simulate process exit after kill
            setImmediate(() => this.emit('close', null, signal));
        });
        this.disconnect = sinon.stub();
    }
}

test.beforeEach(t => {
    // Create a fresh mock child for each test
    const child = new MockChild();

    // Stub fork to return this mock child
    // @ts-ignore
    t.context.forkStub = sinon.stub(internal, 'fork').returns(child);

    // Store child for assertions
    t.context.child = child;

    // Setup fake timers
    t.context.clock = sinon.useFakeTimers();
});

test.afterEach(t => {
    t.context.clock.restore();
    sinon.restore();
});

test.serial('script timeout triggers SIGTERM and resolves', async t => {
    const { child, clock } = t.context;

    const promise = runTask({
        scriptPath: 'dummy.js',
        configPath: 'dummy.json',
        timeout: 1000,
    });

    await clock.tickAsync(1000);

    t.true(child.kill.calledWith('SIGTERM'));

    child.emit('close', null, 'SIGTERM');

    const result = await promise;
    t.true(result.timedOut);
    t.is(result.signal, 'SIGTERM');
});

test.serial('maxBuffer limits output size', async t => {
    const { child } = t.context;

    const promise = runTask({
        scriptPath: 'dummy.js',
        configPath: 'dummy.json',
        maxBuffer: 10,
        timeout: 0,
    });

    child.stdout.emit('data', Buffer.from('large '));
    child.stdout.emit('data', Buffer.from('data string'));

    child.emit('close', 0, null);

    const result = await promise;

    t.is(result.output.length, 10);
    t.is(result.output, 'large data');
});

test.serial('cleans up abort listener on completion', async t => {
    const { child } = t.context;
    const controller = new AbortController();

    const addSpy = sinon.spy(controller.signal, 'addEventListener');
    const removeSpy = sinon.spy(controller.signal, 'removeEventListener');

    const promise = runTask({
        scriptPath: 'dummy.js',
        configPath: 'dummy.json',
        signal: controller.signal,
        timeout: 0,
    });

    child.emit('close', 0, null);
    await promise;

    t.true(addSpy.calledWith('abort'));
    t.true(removeSpy.calledWith('abort'));
});
