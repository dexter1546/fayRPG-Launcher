// One-time provisioning. Never put the private key in the project or publish output.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
const privatePath = path.join(os.homedir(), '.codex', 'keys', 'fay-launcher', 'manifest-private.pem');
const publicPath = path.join(root, 'src', 'security', 'update-public.pem');
if (fs.existsSync(publicPath) || fs.existsSync(privatePath)) throw new Error('Keys already exist. Rotation must be planned explicitly.');
fs.mkdirSync(path.dirname(privatePath), { recursive: true });
if (process.platform === 'win32') {
    const user = execFileSync('whoami.exe', [], { encoding: 'utf8' }).trim();
    execFileSync('icacls.exe', [path.dirname(privatePath), '/inheritance:r', '/grant:r', `${user}:(OI)(CI)F`], { stdio: 'pipe' });
}
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 3072 });
fs.writeFileSync(privatePath, privateKey.export({ type: 'pkcs8', format: 'pem' }), { flag: 'wx', mode: 0o600 });
fs.writeFileSync(publicPath, publicKey.export({ type: 'spki', format: 'pem' }), { flag: 'wx' });
const jwk = publicKey.export({ format: 'jwk' });
const exponent = Buffer.from(jwk.e, 'base64url'), modulus = Buffer.from(jwk.n, 'base64url');
const header = Buffer.alloc(24);
[0x31415352, modulus.length * 8, exponent.length, modulus.length, 0, 0].forEach((v, i) => header.writeUInt32LE(v, i * 4));
const blob = Buffer.concat([header, exponent, modulus]);
fs.writeFileSync(path.join(root, 'native', 'bootstrap', 'update-key.h'),
    '// Generated public RSA key; private key is kept outside this repository.\n#pragma once\n' +
    `static const unsigned char kUpdatePublicKey[] = {${Array.from(blob).join(',')}};\n`);
console.log(`Private signing key (back up securely): ${privatePath}`);
console.log('Public key installed. Rebuild the bootstrapper before publishing.');
