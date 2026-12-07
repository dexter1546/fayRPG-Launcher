const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const root = path.resolve(__dirname, '..');
const resources = path.resolve(root, '../resources');
const stage = path.join(root, 'artifacts', `server-windows-${Date.now()}`);
function copy(from, to) {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.cpSync(from, to, { recursive: true, errorOnExist: true, force: false });
}
for (const rel of ['fxmanifest.lua', 'config.lua', 'news.json', 'server/main.lua', 'server/session.js', 'server/session-core.js']) {
    copy(path.join(resources, 'fay_launcher', rel), path.join(stage, 'resources/fay_launcher', rel));
}
for (const rel of ['fxmanifest.lua', 'server/sourceS.lua']) {
    copy(path.join(resources, 'fay_connection', rel), path.join(stage, 'patches/fay_connection', rel));
}
copy(path.join(resources, 'fay_launcher/deploy'), path.join(stage, 'proxy'));
const binary = path.join(root, 'artifacts/caddy/bin/caddy.exe');
if (!fs.existsSync(binary)) throw new Error('The verified official Caddy binary is missing.');
const info = JSON.parse(fs.readFileSync(path.join(root, 'artifacts/caddy/release-info.json'), 'utf8').replace(/^\uFEFF/, ''));
const binaryHash = require('crypto').createHash('sha256').update(fs.readFileSync(binary)).digest('hex');
if (binaryHash !== info.binarySha256) throw new Error('The Caddy binary no longer matches the verified extraction.');
for (const file of fs.readdirSync(path.dirname(binary))) copy(path.join(path.dirname(binary), file), path.join(stage, 'proxy', file === 'caddy.exe' ? file : `caddy-${file}`));
copy(path.join(root, 'artifacts/caddy/release-info.json'), path.join(stage, 'proxy/caddy-release-info.json'));
fs.writeFileSync(path.join(stage, 'READ-FIRST.txt'), 'Read proxy/WINDOWS.md first. This archive contains no player identity databases and no proxy secret. Preserve the live serials.json and identities.json. The launcher client must be distributed separately as a signed release.\r\n');
const zip = `${stage}.zip`;
// Native PowerShell file arguments avoid shell interpolation of paths.
const packer = path.join(stage, 'pack.ps1');
fs.writeFileSync(packer, 'param([string]$Source,[string]$Output)\r\n$ErrorActionPreference="Stop"\r\nCompress-Archive -Path (Join-Path $Source "*") -DestinationPath $Output\r\n');
execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', packer, '-Source', stage, '-Output', zip], { stdio: 'inherit' });
console.log(`Prepared Windows server bundle: ${zip}`);
