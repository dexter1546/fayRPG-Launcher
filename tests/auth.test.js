const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const vm = require('vm');
const { EventEmitter } = require('events');
function fixture(base = 'https://auth.example/resource') {
    const calls = [], logs = [];
    let reply = { ok: true, session: { token: 'a'.repeat(48), expiresAt: Date.now() + 120000 } };
    const context = { require: (name) => {
        if (name === 'events') return { EventEmitter };
        if (name === 'electron') return { app: { getVersion: () => '1.0.0' } };
        if (name === './hwid') return { compute: async () => ({ serial: 'A'.repeat(32), strong: false, source: 'machine' }) };
        if (name === './http') return { fetchJson: async (url, options) => { calls.push({ url, options }); if (reply instanceof Error) throw reply; return reply; } };
        throw new Error(name);
    }, module: { exports: {} }, URL, Date };
    vm.runInNewContext(fs.readFileSync(require.resolve('../src/main/server'), 'utf8'), context);
    const server = new context.module.exports.ServerLink({ server: { host: 'example', port: 30120 }, resourceName: 'resource', auth: { apiBaseUrl: base } }, { info: (x) => logs.push(x) });
    return { server, calls, logs, reply: (value) => { reply = value; } };
}
test('no insecure or missing auth endpoint, no legacy-secret fallback', async () => {
    for (const url of ['', 'http://auth.example', 'https://user:pass@auth.example']) {
        const f = fixture(url);
        await assert.rejects(f.server.identify('handshake'));
        assert.equal(f.calls.length, 0);
    }
});
test('bearer is memory-only and not exposed; heartbeat uses it; HWID not logged', async () => {
    const f = fixture();
    const result = await f.server.identify('handshake');
    assert.equal(result.ok, true);
    assert.equal(result.session, undefined);
    assert.equal(f.calls[0].options.body.hwid.strong, false);
    assert.equal(f.calls[0].options.body.sig, undefined);
    assert.equal(f.logs.some((x) => x.includes('A'.repeat(32))), false);
    f.reply({ ok: true });
    await f.server.identify('heartbeat');
    assert.equal(f.calls[1].options.headers.Authorization, `Bearer ${'a'.repeat(48)}`);
});
test('expired session, server denial and malformed session fail closed', async () => {
    const f = fixture();
    await f.server.identify('handshake');
    f.server.session.expiresAt = Date.now() - 1;
    assert.equal((await f.server.identify('heartbeat')).ok, false);
    assert.equal(f.calls.length, 1);
    f.reply({ ok: true });
    await assert.rejects(f.server.identify('handshake'));
    assert.equal(f.server.session, null);
    f.reply({ ok: false, code: 'BANNED' });
    assert.equal((await f.server.identify('handshake')).code, 'BANNED');
});
test('heartbeat renewal rotates token; rejection revokes it', async () => {
    const f = fixture();
    await f.server.identify('handshake');
    f.reply({ ok: true, session: { token: 'b'.repeat(48), expiresAt: Date.now() + 120000 } });
    await f.server.identify('heartbeat');
    assert.equal(f.server.session.token, 'b'.repeat(48));
    f.reply({ ok: false, code: 'REVOKED' });
    assert.equal((await f.server.identify('heartbeat')).ok, false);
    assert.equal(f.server.session, null);
});
