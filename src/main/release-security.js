const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const MAX_MANIFEST = 1024 * 1024;
function versionParts(v) {
    if (typeof v !== 'string' || !/^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/.test(v)) throw new Error('Invalid release version');
    return v.split('.').map(Number);
}
function compareVersions(a, b) {
    const x = versionParts(a), y = versionParts(b);
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
    return 0;
}
function verifyManifest(raw, signature, expected, publicKey = fs.readFileSync(path.join(__dirname, '..', 'security', 'update-public.pem'))) {
    if (!Buffer.isBuffer(raw) || raw.length > MAX_MANIFEST || !Buffer.isBuffer(signature) || signature.length > 512 ||
        !crypto.verify('RSA-SHA256', raw, { key: publicKey, padding: crypto.constants.RSA_PKCS1_PADDING }, signature)) throw new Error('Invalid manifest signature');
    const fields = {};
    for (const line of raw.toString('utf8').split('\n')) {
        const match = /^(version|channel|sequence)=(.+)$/.exec(line);
        if (match) { if (fields[match[1]]) throw new Error('Duplicate metadata'); fields[match[1]] = match[2]; }
    }
    versionParts(fields.version);
    const sequence = Number(fields.sequence);
    if (!/^[1-9]\d{0,14}$/.test(fields.sequence) || !Number.isSafeInteger(sequence) || fields.channel !== expected.channel || sequence < expected.sequence) throw new Error('Release channel or sequence rejected');
    return { version: fields.version, channel: fields.channel, sequence };
}
async function readLimited(response, limit) {
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    const chunks = []; let size = 0;
    for await (const chunk of response.body) {
        size += chunk.length;
        if (size > limit) throw new Error('Response too large');
        chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
}
module.exports = { verifyManifest, compareVersions, readLimited, MAX_MANIFEST };
