const { test } = require('node:test');
const assert = require('node:assert/strict');
const { checkAuth } = require('../scripts/check-auth');
test('publishing requires an authenticated proxy, not merely a reachable FiveM status page', async () => {
    const fetch = async () => new Response(JSON.stringify({ authProtocol: 2, pairingRequired: true, authReady: false }));
    await assert.rejects(checkAuth('https://auth.example/fay_launcher', fetch));
    await assert.rejects(checkAuth('http://auth.example/fay_launcher', fetch));
    assert.equal(await checkAuth('https://auth.example/fay_launcher', async (_url, options) => {
        assert.equal(options.redirect, 'error');
        return new Response(JSON.stringify({ authProtocol: 2, pairingRequired: true, authReady: true }));
    }), true);
});
