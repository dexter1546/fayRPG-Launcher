const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { EventEmitter } = require('events');
const corePath = path.resolve(__dirname, '../../resources/fay_launcher/server/session-core.js');
test('launcher and real resource protocol pair, renew and revoke without exposing bearer', { skip: !fs.existsSync(corePath) }, async () => {
    const { Sessions } = require(corePath);
    const secret = 'a'.repeat(64), core = new Sessions({ proxySecret: secret });
    const context = { module: { exports: {} }, Date, URL,
        require: (name) => {
            if (name === 'events') return { EventEmitter };
            if (name === 'electron') return { app: { getVersion: () => '1.0.0' } };
            if (name === './hwid') return { compute: async () => ({ serial: 'A'.repeat(32), source: 'native', identityScheme: 'native-v1', componentSchema: 2, components: {}, strong: true }) };
            if (name === './http') return { fetchJson: async (url, options) => {
                const result = core.request(url.split('/').at(-1), options.body, { peer: '127.0.0.1', clientIp: '1.2.3.4', proxySecret: secret, authorization: options.headers.Authorization });
                delete result.internalBinding; // Lua validates/persists this before sending the HTTP response.
                return result;
            } };
            throw new Error(name);
        },
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../src/main/server'), 'utf8'), context);
    const server = new context.module.exports.ServerLink({ server: { host: 'test', port: 30120 }, resourceName: 'fay_launcher', auth: { apiBaseUrl: 'https://auth.example/fay_launcher' } }, { info() {} });
    const hello = await server.identify('handshake');
    assert.equal(hello.pairingRequired, true);
    const old = server.session.token;
    assert.equal((await server.identify('pair', '0000-0000-0000-0000')).ok, false);
    assert.equal(server.session.token, old);
    const code = core.begin('7', 'license:aaaa').code;
    const result = await server.identify('pair', code);
    assert.equal(result.ok, true);
    assert.equal(result.pairingRequired, false);
    assert.notEqual(server.session.token, old);
    assert.equal(JSON.stringify(result).includes(server.session.token), false);
    core.joining('7', '42');
    assert.equal((await server.identify('heartbeat')).connected, true);
    core.revokeSource('42');
    assert.equal((await server.identify('heartbeat')).ok, false);
    assert.equal(server.session, null);
});
