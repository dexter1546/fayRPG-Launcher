const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fay-bootstrap-test-'));
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 3072 });
const jwk = publicKey.export({ format: 'jwk' });
const e = Buffer.from(jwk.e, 'base64url'), n = Buffer.from(jwk.n, 'base64url');
const header = Buffer.alloc(24);
[0x31415352, n.length * 8, e.length, n.length, 0, 0].forEach((v, i) => header.writeUInt32LE(v, i * 4));
fs.writeFileSync(path.join(dir, 'test-public-key.h'), `static const unsigned char kUpdatePublicKey[] = {${Array.from(Buffer.concat([header, e, n])).join(',')}};`);
const boot = Buffer.from('test bootstrap');
fs.writeFileSync(path.join(dir, 'boot.bin'), boot);
const sha = (value) => crypto.createHash('sha256').update(value).digest('hex');
const release = require('../package.json').release;
const currentVersion = require('../package.json').version;
const nextVersion = currentVersion.split('.').map(Number); nextVersion[2]++;
for (const [index, name] of ['first', 'second', 'older'].entries()) {
    const out = path.join(dir, name);
    fs.mkdirSync(path.join(out, 'files'), { recursive: true });
    const pack = (data) => {
        const plain = path.join(dir, `${sha(data)}.plain`), compressed = path.join(out, 'files', `${sha(data)}.pack`);
        fs.writeFileSync(plain, data);
        execFileSync(path.join(root, 'native/bin/fayRPG.exe'), ['--pack', plain, compressed]);
        return `${sha(data)}|${data.length}|${fs.statSync(compressed).size}`;
    };
    const version = index === 2 ? '1.0.0' : index ? nextVersion.join('.') : currentVersion;
    const content = Buffer.from(index === 2 ? 'version0' : index ? 'version2' : 'version1');
    const raw = Buffer.from(`version=${version}\nchannel=${release.channel}\nsequence=${index === 2 ? 1 : release.sequence + index}\nbootstrapper=${pack(boot)}\n${pack(content)}|fayRPG.exe\n`);
    fs.writeFileSync(path.join(out, 'manifest.txt'), raw);
    fs.writeFileSync(path.join(out, 'manifest.sig'), crypto.sign('RSA-SHA256', raw, privateKey));
}
execFileSync('cmd.exe', ['/d', '/c', path.join(root, 'tests/build-native.cmd'), dir], { stdio: 'inherit' });
execFileSync(path.join(dir, 'bootstrap-test.exe'), [dir], { stdio: 'inherit' });
execFileSync(path.join(dir, 'hwid-test.exe'), [require('../src/main/hwid-format').componentsFromValues({ board: 'BOARD SERIAL' }).board], { stdio: 'inherit' });
console.log(`Test fixtures retained at ${dir}`);
