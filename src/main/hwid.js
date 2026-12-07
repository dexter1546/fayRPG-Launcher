// Identity collection: native helper, WMI, then a weak machine/user fallback.
// Legacy serial schemes remain distinct; v2 component hashes support a future
// server-controlled replacement flow. None of these values proves client integrity.
const { execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app } = require('electron');
const { PLACEHOLDER, componentsFromValues, parseNativeOutput } = require('./hwid-format');

// ── 1) natív kliens ──────────────────────────────────────────────────────────
function nativeExePath() {
    if (!app.isPackaged && process.env.FAY_HWID_EXE) return process.env.FAY_HWID_EXE;
    if (app.isPackaged) return path.join(process.resourcesPath, 'fayhwid.exe');
    return path.join(__dirname, '..', '..', 'native', 'bin', 'fayhwid.exe');
}

function fromNative() {
    return new Promise((resolve) => {
        const exe = nativeExePath();
        if (!fs.existsSync(exe)) return resolve(null);
        execFile(exe, [], { windowsHide: true, timeout: 15000, maxBuffer: 64 * 1024 }, (err, stdout) => {
            if (err) return resolve(null);
            resolve(parseNativeOutput(String(stdout)));
        });
    });
}

// ── 2) WMI (PowerShell) ──────────────────────────────────────────────────────
const WMI_SCRIPT = [
    "$ErrorActionPreference = 'SilentlyContinue'",
    '$uuid = (Get-CimInstance Win32_ComputerSystemProduct).UUID',
    '$board = (Get-CimInstance Win32_BaseBoard).SerialNumber',
    '$cpu = (Get-CimInstance Win32_Processor | Select-Object -First 1).ProcessorId',
    '$disk = (Get-Disk | Where-Object { $_.IsBoot } | Select-Object -First 1).SerialNumber',
    'if (-not $disk) { $disk = (Get-CimInstance Win32_DiskDrive | Sort-Object Index | Select-Object -First 1).SerialNumber }',
    '"$uuid|$board|$cpu|$disk"',
].join('; ');

// gyári/üres helyőrzők, amiket sok alaplap ad vissza – ezek nem azonosítanak semmit

function powershell(script) {
    return new Promise((resolve) => {
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
            { windowsHide: true, timeout: 20000 }, (err, stdout) => resolve(err ? '' : String(stdout)));
    });
}

const hash = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 32).toUpperCase();

async function fromWmi() {
    const parts = (await powershell(WMI_SCRIPT)).trim().split('|').map((p) => p.trim().replace(/\s+/g, ' '));
    const valid = parts.filter((p) => p && !PLACEHOLDER.test(p));
    if (parts.length === 4 && valid.length >= 2) {
        return { serial: hash(parts.map((p) => (PLACEHOLDER.test(p) ? '' : p.toUpperCase())).join('|')), strong: true, source: 'wmi', identityScheme: 'wmi-v1', componentSchema: 2,
            components: componentsFromValues({ smbios: parts[0], board: parts[1], cpu: parts[2], systemDisk: parts[3] }) };
    }
    return null;
}

// ── 3) gép+felhasználó fallback ──────────────────────────────────────────────
function fromMachine() {
    let user = '';
    try { user = os.userInfo().username; } catch { /* nincs felhasználónév */ }
    const cpu = (os.cpus()[0] || {}).model || '';
    return { serial: hash([os.hostname(), user, cpu, os.totalmem()].join('|')), strong: false, source: 'machine', identityScheme: 'machine-v1', componentSchema: 2, components: {} };
}

// { serial, strong }  — strong=false, ha nem jutottunk elég hardveradathoz
async function compute() {
    try {
        const native = await fromNative();
        if (native && native.strong) return native;
        const wmi = await fromWmi();
        if (wmi) return wmi;
        if (native) return native;   // gyenge natív (pl. csak CPU/kötet) is jobb a gép+user fallbacknél
        return fromMachine();
    } catch {
        return fromMachine();
    }
}

module.exports = { compute };
