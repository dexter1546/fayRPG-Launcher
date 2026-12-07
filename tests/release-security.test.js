const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { verifyManifest, compareVersions, readLimited } = require('../src/main/release-security');
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 3072 });
const expected = { channel: 'stable', sequence: 4 };
function signed(text) {
    const raw = Buffer.from(text);
    return [raw, crypto.sign('RSA-SHA256', raw, privateKey), expected, publicKey];
}
test('valid signed metadata; numeric version comparison', () => {
    assert.equal(verifyManifest(...signed('version=1.10.0\nchannel=stable\nsequence=5\n')).sequence, 5);
    assert.equal(compareVersions('1.10.0', '1.9.0'), 1);
    assert.equal(compareVersions('1.0.0', '2.0.0'), -1);
    assert.throws(() => compareVersions('1.0', '1.0.0'));
});
test('tampered metadata and wrong key are rejected', () => {
    const args = signed('version=1.0.0\nchannel=stable\nsequence=5\n');
    args[0][8] ^= 1;
    assert.throws(() => verifyManifest(...args));
    const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const valid = signed('version=1.0.0\nchannel=stable\nsequence=5\n');
    valid[3] = other.publicKey;
    assert.throws(() => verifyManifest(...valid));
});
test('old sequence, foreign channel, malformed/duplicate metadata rejected', () => {
    for (const text of [
        'version=1.0.0\nchannel=stable\nsequence=3\n',
        'version=1.0.0\nchannel=beta\nsequence=5\n',
        'version=1.0.0\nchannel=stable\nsequence=5x\n',
        'version=1.0.0\nversion=2.0.0\nchannel=stable\nsequence=5\n',
        'version=01.0.0\nchannel=stable\nsequence=5\n',
    ]) assert.throws(() => verifyManifest(...signed(text)));
});
test('bounded reads reject oversized or unsuccessful responses', async () => {
    assert.equal((await readLimited(new Response('abc'), 3)).toString(), 'abc');
    await assert.rejects(readLimited(new Response('abcd'), 3));
    await assert.rejects(readLimited(new Response('no', { status: 500 }), 10));
});
