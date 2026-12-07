const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const { release, version } = require('../package.json');
const { compareVersions } = require('../src/main/release-security');
const crypto = require('crypto');
compareVersions(version, version);
if (!release || !['stable', 'beta', 'dev'].includes(release.channel) || !Number.isSafeInteger(release.sequence) || release.sequence < 1) throw new Error('Invalid release configuration');
const jwk = crypto.createPublicKey(fs.readFileSync(path.join(root, 'src/security/update-public.pem'))).export({ format: 'jwk' });
const exponent = Buffer.from(jwk.e, 'base64url'), modulus = Buffer.from(jwk.n, 'base64url');
if (modulus.length !== 384) throw new Error('The native verifier requires an RSA-3072 public key.');
const header = Buffer.alloc(24);
[0x31415352, modulus.length * 8, exponent.length, modulus.length, 0, 0].forEach((v, i) => header.writeUInt32LE(v, i * 4));
const generated = fs.readFileSync(path.join(root, 'native/bootstrap/update-key.h'), 'utf8').match(/\{([\d,]+)\}/);
if (!generated || !Buffer.from(generated[1].split(',').map(Number)).equals(Buffer.concat([header, exponent, modulus]))) throw new Error('Native and Electron update keys differ. Plan key rotation before building.');
fs.writeFileSync(path.join(root, 'native/bootstrap/release-config.h'),
    `#pragma once\nstatic const char* kChannel = "${release.channel}";\nstatic const uint64_t kMinimumSequence = ${release.sequence}ULL;\nstatic const char* kMinimumVersion = "${version}";\n`);
if (version.split('.').some((part) => Number(part) > 65535)) throw new Error('Windows version components must fit in 16 bits.');
fs.writeFileSync(path.join(root, 'native/bootstrap/release-version.h'), `#define FAY_FILE_VERSION ${version.replace(/\./g, ',')},0\n#define FAY_FILE_VERSION_STRING "${version}"\n`);
