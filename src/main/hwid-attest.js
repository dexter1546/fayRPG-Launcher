// Cross-check the SMBIOS UUID the FayGuard driver reads from firmware (in the
// kernel) against the value the launcher reads in user mode via WMI. Most HWID
// spoofers hook the user-mode path (WMI/registry), so a mismatch between the two
// is a strong sign of a user-mode spoofer. It does NOT catch a kernel-level
// firmware-table spoofer, and a placeholder/empty UUID is treated as "unknown".
const { execFile } = require('child_process');
const crypto = require('crypto');

const PLACEHOLDER = /^(0{32}|f{32})$/i;

function normHex(value) {
    return (typeof value === 'string' ? value : '').replace(/[^0-9a-f]/gi, '').toUpperCase();
}

// SMBIOS 2.6+ stores the first three UUID fields little-endian; WMI presents the
// byte-swapped "display" form while the kernel returns the raw table bytes.
// Accept either ordering so a legitimate machine is never flagged.
function swap422(hex) {
    if (hex.length !== 32) return hex;
    const b = hex.match(/.{2}/g);
    return [b[3], b[2], b[1], b[0], b[5], b[4], b[7], b[6], ...b.slice(8)].join('');
}

function wmiUuid(run = execFile) {
    return new Promise((resolve) => {
        run('powershell.exe',
            ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
                '(Get-CimInstance Win32_ComputerSystemProduct).UUID'],
            { windowsHide: true, timeout: 20000 }, (err, stdout) => resolve(err ? '' : String(stdout)));
    });
}

// kernelUuidHex: the driver's smbiosUuidRaw (32 hex) or null/empty.
// Returns { verdict: 'consistent' | 'mismatch' | 'unknown', reason? }.
// A stable id derived from the kernel-read UUID, so the server can bind a license
// to the firmware identity the kernel sees (not the spoofable user-mode value).
function kernelHwidOf(kernelHex) {
    return crypto.createHash('sha256').update(`fay-kernel-uuid-v1|${kernelHex}`).digest('hex').slice(0, 32).toUpperCase();
}

async function attest(kernelUuidHex, options = {}) {
    const kernel = normHex(kernelUuidHex);
    if (kernel.length !== 32 || PLACEHOLDER.test(kernel)) return { verdict: 'unknown', reason: 'missing-kernel-uuid' };
    const kernelHwid = kernelHwidOf(kernel);
    const wmi = normHex(await wmiUuid(options.run || execFile));
    if (wmi.length !== 32 || PLACEHOLDER.test(wmi)) return { verdict: 'unknown', reason: 'missing-usermode-uuid', kernelHwid };
    const match = wmi === kernel || wmi === swap422(kernel);
    return match ? { verdict: 'consistent', kernelHwid } : { verdict: 'mismatch', reason: 'kernel-usermode-uuid-differ', kernelHwid };
}

module.exports = { attest, swap422, normHex, wmiUuid };
