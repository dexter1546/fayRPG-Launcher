const { test } = require('node:test');
const assert = require('node:assert/strict');
const { allowedUrl, externalOrigins } = require('../src/main/url-policy');
const { identity } = require('../src/main/runtime');
const { componentsFromValues, parseNativeOutput } = require('../src/main/hwid-format');

test('external URL policy only accepts exact configured HTTPS origins', () => {
    const origins = externalOrigins({ links: { website: 'https://fayrpg.com', discord: 'https://discord.gg/abc' } });
    assert.equal(allowedUrl('/rules', origins, 'https://fayrpg.com/news'), 'https://fayrpg.com/rules');
    for (const value of ['http://fayrpg.com', 'https://fayrpg.com.evil.example', 'https://evil.example/?fayrpg.com', 'https://fayrpg.com@evil.example', 'https://user:pass@fayrpg.com', 'https://fayrpg.com:444', 'file:///C:/test', 'javascript:alert(1)', 'https://fayrpg.com\n', 'https://fayrpg.com\\@evil.example']) {
        assert.equal(allowedUrl(value, origins), '', value);
    }
});

test('stable beta dev and local development use distinct identities', () => {
    const all = ['stable', 'beta', 'dev'].flatMap((channel) => [identity(channel, true), identity(channel, false)]);
    assert.equal(new Set(all.map((item) => item.name)).size, 6);
    assert.equal(new Set(all.map((item) => item.appId)).size, 6);
    assert.throws(() => identity('../stable', true));
});

test('component hashes normalize input and isolate changed parts; BIOS/MAC are excluded', () => {
    const a = componentsFromValues({ board: ' board  serial ', systemDisk: 'disk1', smbios: 'UNKNOWN', bios: 'v1', mac: '123' });
    const b = componentsFromValues({ board: 'BOARD SERIAL', systemDisk: 'disk2', bios: 'v2' });
    assert.equal(a.board, b.board);
    assert.notEqual(a.systemDisk, b.systemDisk);
    assert.equal(a.smbios, undefined);
    assert.equal(a.bios, undefined);
    assert.equal(a.mac, undefined);
    assert.match(a.board, /^[a-f0-9]{64}$/);
});

test('native HWID parser rejects malformed or ambiguous output', () => {
    const output = { message: 'ready', payload: { serial: 'A'.repeat(32), strong: true, algorithm: 1, componentSchema: 2, components: { board: 'a'.repeat(64) } } };
    const valid = JSON.stringify(output);
    assert.equal(parseNativeOutput(valid).identityScheme, 'native-v1');
    assert.equal(parseNativeOutput(valid + '\n' + valid), null);
    output.payload.components.board = 'raw-serial';
    assert.equal(parseNativeOutput(JSON.stringify(output)), null);
    output.payload.components = { unexpected: 'a'.repeat(64) };
    assert.equal(parseNativeOutput(JSON.stringify(output)), null);
});
