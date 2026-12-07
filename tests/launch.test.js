const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
function fixture(identify) {
    let launches = 0;
    const intervals = new Map(), timeouts = new Map(); let nextTimer = 0, now = Date.now();
    const fivem = { find: async () => 'C:\\FiveM\\FiveM.exe', launch: async () => { launches++; }, isRunning: async () => false };
    const config = { auth: { enabled: true, graceMs: 120000 }, discord: { enabled: false }, server: { host: 'example', port: 30120 }, intervals: { heartbeatMs: 60000 } };
    const server = { identify, session: {} };
    const context = vm.createContext({
        module: { exports: {} }, process: { argv: [] }, console, mockServer: server, Date: class extends Date { static now() { return now; } },
        setTimeout: (fn, ms) => { const id = ++nextTimer; timeouts.set(id, { fn, ms }); return id; },
        setInterval: (fn) => { const id = ++nextTimer; intervals.set(id, fn); return id; },
        clearInterval: (id) => intervals.delete(id),
        require: (name) => {
            if (['fs', 'path', 'url'].includes(name)) return require(name);
            if (name === 'electron') return { app: { isPackaged: false, requestSingleInstanceLock: () => false, quit: () => {} } };
            if (name === '../config') return config;
            if (name === './runtime') return { configure: () => ({ channel: 'stable', name: 'fayRPG-stable', appId: 'test', bootstrapper: 'C:\\test\\fayRPG.exe' }) };
            if (name === './url-policy') return require('../src/main/url-policy');
            if (name === './logger') return { info() {}, warn() {}, error() {} };
            if (name === './settings') return { get: () => ({ fivemPath: '' }) };
            if (name === './fivem') return fivem;
            if (name === './integrity') return { scan: async () => ({ available: true, found: [] }) };
            if (name === './hwid-attest') return { attest: async () => ({ verdict: 'unavailable' }) };
            if (name === './fayguard') return { FayGuardMonitor: class extends (require('events').EventEmitter) { start() {} stop() {} } };
            if (name === './screenshots') return { setActive() {} };
            if (name === './updater') return { check() {} };
            if (['./news', './discord', './server'].includes(name)) return {};
            throw new Error(name);
        },
        __dirname: path.join(__dirname, '../src/main'),
    });
    vm.runInContext(fs.readFileSync(require.resolve('../src/main/main'), 'utf8'), context);
    vm.runInContext('server = mockServer', context);
    vm.runInContext('win = { isDestroyed: () => false, isMinimized: () => false, show() {}, focus() {}, webContents: { id: 7, send() {} } }', context);
    return { context, fivem, server, intervals, timeouts, advance: (ms) => { now += ms; }, launches: () => launches, play: () => vm.runInContext('play()', context), state: () => vm.runInContext('state', context) };
}
test('denied handshake blocks launch even without requireLauncher flag', async () => {
    const f = fixture(async () => ({ ok: false, code: 'DENIED', requireLauncher: false }));
    assert.equal((await f.play()).ok, false);
    assert.equal(f.launches(), 0);
    assert.equal(f.state().game.state, 'idle');
});
test('auth outage blocks launch', async () => {
    const f = fixture(async () => { throw new Error('offline'); });
    assert.equal((await f.play()).code, 'AUTH_UNAVAILABLE');
    assert.equal(f.launches(), 0);
});
test('launch lock applies before first await', async () => {
    const f = fixture(async () => ({ ok: true }));
    let finish;
    f.fivem.find = () => new Promise((resolve) => { finish = resolve; });
    const first = f.play();
    assert.equal((await f.play()).code, 'BUSY');
    finish('C:\\FiveM\\FiveM.exe');
    assert.equal((await first).ok, true);
    assert.equal(f.launches(), 1);
});
test('explicit heartbeat rejection revokes session and stops heartbeat', async () => {
    let handshake = true;
    const f = fixture(async () => { if (handshake) return { ok: true }; return { ok: false, code: 'REVOKED' }; });
    await f.play(); handshake = false;
    assert.equal(f.intervals.size, 1);
    await Array.from(f.intervals.values())[0]();
    assert.equal(f.state().auth.state, 'rejected');
    assert.equal(f.server.session, null);
    assert.equal(f.intervals.size, 0);
});
test('IPC only accepts exact main document', () => {
    const f = fixture(async () => ({ ok: true }));
    vm.runInContext('win = { isDestroyed: () => false, webContents: { id: 7 } }', f.context);
    f.context.event = { sender: { id: 7 }, senderFrame: { parent: null, url: require('url').pathToFileURL(path.join(__dirname, '../src/renderer/index.html')).href } };
    assert.equal(vm.runInContext('fromOurPage(event)', f.context), true);
    f.context.event.senderFrame.url = 'file:///C:/other.html';
    assert.equal(vm.runInContext('fromOurPage(event)', f.context), false);
});
test('process-query failure cannot bypass the launch deadline', async () => {
    const f = fixture(async () => ({ ok: true }));
    await f.play();
    f.fivem.isRunning = async () => null;
    f.advance(91000);
    await Array.from(f.timeouts.values()).find((timer) => timer.ms === 3000).fn();
    assert.equal(f.state().launch.code, 'START_TIMEOUT');
    assert.equal(f.state().game.state, 'idle');
    assert.equal(f.intervals.size, 0);
});
test('cache deletion requires a successful stopped-process check', async () => {
    const f = fixture(async () => ({ ok: true }));
    await f.play();
    f.fivem.isRunning = async () => null;
    let deleted = false;
    f.fivem.clearCache = async () => { deleted = true; };
    assert.equal((await vm.runInContext('clearCache()', f.context)).ok, false);
    assert.equal(deleted, false);
});
test('pending handshake is visibly pending and requires explicit pairing', async () => {
    const f = fixture(async (kind) => kind === 'handshake' ? { ok: true, pairingRequired: true } : { ok: true });
    assert.equal((await f.play()).pairingRequired, true);
    assert.equal(f.state().auth.state, 'pairing-required');
    assert.equal((await vm.runInContext("pairLauncher('ABCD-1234-EF56-7890')", f.context)).ok, true);
    assert.equal(f.state().auth.state, 'authenticated');
});
