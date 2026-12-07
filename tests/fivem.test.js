const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const vm = require('vm');
const { EventEmitter } = require('events');
function fixture(registered) {
    let launched = 0;
    const context = { module: { exports: {} }, process, Buffer,
        require: (name) => {
            if (name === 'child_process') return {
                execFile: (_exe, _args, _options, cb) => cb(null, registered ? `"${registered}" "%1"` : ''),
                spawn: () => { launched++; const emitter = new EventEmitter(); emitter.unref = () => {}; queueMicrotask(() => emitter.emit('spawn')); return emitter; },
            };
            if (name === 'fs') return { promises: { stat: async () => ({ isFile: () => true }) } };
            return require(name);
        },
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../src/main/fivem'), 'utf8'), context);
    return { api: context.module.exports, launched: () => launched };
}
test('FiveM launch verifies that the protocol points at the selected installation', async () => {
    const f = fixture('C:\\FiveM\\FiveM.exe');
    await f.api.launch('C:\\FiveM\\FiveM.exe', 'example.com:30120');
    assert.equal(f.launched(), 1);
    await assert.rejects(f.api.launch('C:\\Other\\FiveM.exe', 'example.com:30120'), { code: 'PROTOCOL_MISMATCH' });
    assert.equal(f.launched(), 1);
    await assert.rejects(fixture(null).api.launch('C:\\FiveM\\FiveM.exe', 'example.com:30120'), { code: 'PROTOCOL_MISMATCH' });
});
test('invalid targets never reach the shell', async () => {
    const f = fixture('C:\\FiveM\\FiveM.exe');
    for (const target of ['example.com:0', 'example.com:65536', '.:30120', 'example..com:30120', 'example.com:30120 --arg', 'https://evil.example']) {
        await assert.rejects(f.api.launch('C:\\FiveM\\FiveM.exe', target), { code: 'INVALID_TARGET' });
    }
    assert.equal(f.launched(), 0);
});
