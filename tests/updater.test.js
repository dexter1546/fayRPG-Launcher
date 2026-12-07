const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { EventEmitter } = require('events');
const security = require('../src/main/release-security');
const release = require('../package.json').release;
const currentVersion = require('../package.json').version;
const nextParts = currentVersion.split('.').map(Number); nextParts[2]++;
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 3072 });
function fixture({ version = nextParts.join('.'), sequence = release.sequence + 1, corrupt = false, missingBoot = false, spawnError = false } = {}) {
    const raw = Buffer.from(`version=${version}\nchannel=${release.channel}\nsequence=${sequence}\n`);
    const sig = crypto.sign('RSA-SHA256', raw, privateKey);
    if (corrupt) sig[0] ^= 1;
    const states = []; let quit = 0, spawned = 0;
    const expected = path.join(process.env.ProgramData || 'C:\\ProgramData', release.channel === 'stable' ? 'fayRPG' : `fayRPG-${release.channel}`, 'fayRPG.exe');
    const context = vm.createContext({ module: { exports: {} }, process, Buffer, URL, Date, AbortSignal,
        setInterval() {},
        fetch: async (url) => new Response(url.includes('manifest.sig') ? sig : raw),
        require: (name) => {
            if (name === 'fs') return { existsSync: () => !missingBoot };
            if (['path', 'os'].includes(name)) return require(name);
            if (name === 'electron') return { app: { isPackaged: true, getVersion: () => currentVersion, quit: () => { quit++; } } };
            if (name === '../../package.json') return { release };
            if (name === './release-security') return { ...security, verifyManifest: (a, b, c) => security.verifyManifest(a, b, c, publicKey) };
            if (name === 'child_process') return { spawn: () => {
                spawned++;
                const emitter = new EventEmitter(); emitter.unref = () => {};
                queueMicrotask(() => emitter.emit(spawnError ? 'error' : 'spawn', spawnError ? new Error('failed') : undefined));
                return emitter;
            } };
            throw new Error(name);
        },
    });
    vm.runInContext(fs.readFileSync(require.resolve('../src/main/updater'), 'utf8'), context);
    const api = context.module.exports;
    api.init({ warn() {} }, (s) => states.push(s), { updateUrl: 'https://updates.example/stable/', bootstrapperPath: expected });
    return { api, states, quit: () => quit, spawned: () => spawned };
}
test('signed newer release is installable; launch failure does not quit app', async () => {
    const f = fixture(); await f.api.check();
    assert.equal(f.states.at(-1).state, 'ready');
    assert.equal((await f.api.install()).ok, true);
    assert.equal(f.quit(), 1);
    const broken = fixture({ spawnError: true }); await broken.api.check();
    assert.equal((await broken.api.install()).ok, false);
    assert.equal(broken.quit(), 0);
});
test('tampered, rollback and missing-bootstrapper releases cannot be installed', async () => {
    for (const options of [{ corrupt: true }, { version: '0.9.0' }, { missingBoot: true }, { sequence: release.sequence, version: '3.0.0' }]) {
        const f = fixture(options); await f.api.check();
        assert.equal(f.states.at(-1).state, 'error');
        assert.equal((await f.api.install()).ok, false);
        assert.equal(f.spawned(), 0);
    }
});
