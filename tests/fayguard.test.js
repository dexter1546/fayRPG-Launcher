const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
const { FayGuardMonitor } = require('../src/main/fayguard');

function fixture() {
    const children = [];
    const monitor = new FayGuardMonitor('guard.exe', { retryMs: 60000, spawn: (file, args, options) => {
        assert.equal(file, 'guard.exe');
        assert.deepEqual(args, ['watch-game']);
        assert.equal(options.windowsHide, true);
        const child = new EventEmitter();
        child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
        child.killed = false;
        child.kill = () => { child.killed = true; };
        children.push(child);
        return child;
    } });
    return { monitor, children, send: (message) => children.at(-1).stdout.write(JSON.stringify(message) + '\n') };
}
const state = { type: 'state', auditOnly: true, session: 1, pid: 1234, capabilities: 0x8000001f };
const event = { type: 'event', sequence: 1, kind: 2, pid: 1234, path: 'C:\\árvíztűrő\\modul.dll' };

test('guard accepts a session and split UTF-8 observations, stops stale output', () => {
    const f = fixture(); const observed = [];
    f.monitor.on('observation', (value) => observed.push(value));
    f.monitor.start(); f.monitor.start();
    assert.equal(f.children.length, 1);
    f.send(state);
    const bytes = Buffer.from(JSON.stringify(event) + '\n');
    const split = bytes.indexOf(Buffer.from('á')) + 1;
    f.children[0].stdout.write(bytes.subarray(0, split)); f.children[0].stdout.write(bytes.subarray(split));
    assert.equal(f.monitor.state.state, 'monitoring');
    assert.deepEqual(observed, [event]);
    f.monitor.stop(); f.send({ ...event, sequence: 2 });
    assert.equal(observed.length, 1);
    assert.equal(f.monitor.state.state, 'idle');
    f.children[0].emit('close', 0);
    assert.equal(f.monitor.timer, null);
});

test('driver errors cannot turn into monitoring in a later frame', () => {
    const f = fixture(); f.monitor.start();
    f.children[0].stdout.write(JSON.stringify({ type: 'error', code: 'DRIVER_CONNECT_FAILED', hresult: '0x80070002' }) + '\n' + JSON.stringify(state) + '\n');
    assert.equal(f.monitor.state.state, 'unavailable');
    assert.equal(f.monitor.state.hresult, '0x80070002');
    f.monitor.stop(); f.children[0].emit('close', 1);
});

test('out-of-order kernel observations invalidate the connection', () => {
    const f = fixture(); f.monitor.start(); f.send(state); f.send(event); f.send(event);
    assert.equal(f.monitor.state.code, 'INVALID_CLIENT_EVENT');
    assert.equal(f.children[0].killed, true);
    f.monitor.stop(); f.children[0].emit('close', 1);
});

test('missing game retries without claiming driver readiness', () => {
    const f = fixture(); f.monitor.start(); f.send({ type: 'error', code: 'GAME_NOT_FOUND' });
    assert.equal(f.monitor.state.state, 'waiting-game');
    f.children[0].emit('close', 3);
    assert.ok(f.monitor.timer);
    f.monitor.stop(); assert.equal(f.monitor.timer, null);
});

test('a late close from an old process cannot clear a new session', () => {
    const f = fixture(); f.monitor.start(); const old = f.children[0]; f.monitor.stop();
    f.monitor.start(); f.send(state); old.emit('close', 0);
    assert.equal(f.monitor.state.state, 'monitoring');
    f.monitor.stop(); f.children[1].emit('close', 0);
});

test('asynchronous signature results are tied to an observed sequence and the current game PID', () => {
    const f = fixture(); const results = [];
    f.monitor.on('signature', (value) => results.push(value));
    f.monitor.start(); f.send(state); f.send(event);
    const signature = { type: 'signature', sequence: 1, pid: state.pid, path: event.path,
        result: 'trusted', source: 'catalog', status: '0x00000000', offline: true };
    f.send(signature);
    assert.deepEqual(results, [signature]);
    assert.equal(f.monitor.state.state, 'monitoring');
    f.send({ ...signature, pid: state.pid + 1 });
    assert.equal(f.monitor.state.code, 'INVALID_SIGNATURE_RESULT');
    f.monitor.stop(); f.children[0].emit('close', 0);
});

test('unverified signatures remain observations; future sequences and online-policy claims are rejected', () => {
    for (const change of [{ sequence: 2 }, { offline: false }]) {
        const f = fixture(); const results = [];
        f.monitor.on('signature', (value) => results.push(value));
        f.monitor.start(); f.send(state); f.send(event);
        const signature = { type: 'signature', sequence: 1, pid: state.pid, path: event.path,
            result: 'unverified', source: 'none', status: '0x800b0109', offline: true };
        f.send(signature);
        assert.equal(results[0].result, 'unverified');
        assert.equal(f.monitor.state.state, 'monitoring');
        f.send({ ...signature, ...change });
        assert.equal(f.monitor.state.code, 'INVALID_SIGNATURE_RESULT');
        f.monitor.stop(); f.children[0].emit('close', 0);
    }
});
