// FiveM: felismerés, indítás, folyamatfigyelés, cache-törlés, telepítő letöltése.
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');

const LOCAL_APPDATA = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const DEFAULT_EXE = path.join(LOCAL_APPDATA, 'FiveM', 'FiveM.exe');

// Ezeket a mappákat szokás törölni "cache-törléskor". A game-storage (letöltött GTA-adatok)
// és a nui-storage (szerverek UI-mentései) MARAD.
const CACHE_DIRS = ['cache', 'server-cache', 'server-cache-priv'];

// FiveM_GTAProcess.exe, FiveM_b3717_GTAProcess.exe, FiveM.exe
const PROCESS_RE = /^fivem(_b\d+)?(_gtaprocess)?\.exe$/i;

function powershell(script, timeout = 10000) {
    return new Promise((resolve) => {
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
            { windowsHide: true, timeout }, (err, stdout) => resolve(err ? '' : String(stdout)));
    });
}

// PowerShell-idézőjelek közé tehető útvonal ('...' → a ' duplázása).
const psQuote = (s) => `'${String(s).replace(/'/g, "''")}'`;

async function isFile(p) {
    try { return (await fsp.stat(p)).isFile(); } catch { return false; }
}

// "C:\...\FiveM.exe" "%1"  →  C:\...\FiveM.exe
function exeFromCommand(line) {
    const s = line.trim();
    const quoted = s.match(/^"([^"]+?\.exe)"/i);
    if (quoted) return quoted[1];
    const plain = s.match(/^(.+?\.exe)\b/i);
    return plain ? plain[1] : null;
}

// A FiveM felhasználónként (HKCU) regisztrálja magát: uninstall-kulcs + fivem:// protokoll-kezelő.
// PowerShell-lel olvassuk, mert a reg.exe kimenete ékezetes útvonalaknál elrontja a kódolást.
async function registryCandidates() {
    const out = await powershell([
        '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
        "$u = (Get-ItemProperty -LiteralPath 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\CitizenFX_FiveM' -ErrorAction SilentlyContinue).InstallLocation",
        "if ($u) { Join-Path $u 'FiveM.exe' }",
        "foreach ($k in 'HKCU:\\Software\\Classes\\FiveM.ProtocolHandler\\shell\\open\\command', 'HKCU:\\Software\\Classes\\fivem\\shell\\open\\command') { (Get-ItemProperty -LiteralPath $k -ErrorAction SilentlyContinue).'(default)' }",
    ].join('; '));
    return out.split(/\r?\n/).map(exeFromCommand).filter(Boolean);
}

async function find(overridePath) {
    if (overridePath && await isFile(overridePath)) return overridePath;
    if (await isFile(DEFAULT_EXE)) return DEFAULT_EXE;
    for (const candidate of await registryCandidates()) {
        if (await isFile(candidate)) return candidate;
    }
    return null;
}

function listProcesses() {
    return new Promise((resolve) => {
        execFile('tasklist', ['/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 10000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
            if (err) return resolve(null);
            resolve(String(stdout).split(/\r?\n/).map((l) => (l.match(/^"([^"]+)"/) || [])[1]).filter(Boolean));
        });
    });
}

// true / false, vagy null, ha a folyamatlistát nem sikerült lekérni.
async function isRunning() {
    const names = await listProcesses();
    return names ? names.some((n) => PROCESS_RE.test(n)) : null;
}

// A FiveM csak akkor indul el, ha a shell (Intéző) vagy egy böngésző indítja ("This application should be
// launched directly from the shell or a web browser"), ezért nem mi futtatjuk a FiveM.exe-t, hanem az Intézőnek
// adjuk át a fivem://connect/<cím> linket — mintha egy weboldalon kattintottak volna rá.
// Ha a FiveM már fut, a futó példány kapja meg a címet.
// A fivem:// protokollhoz regisztrált FiveM.exe útvonal(ak). A FiveM többféleképp regisztrálhat:
// közvetlenül (fivem\shell\open\command), vagy a FiveM.ProtocolHandler ProgID-n keresztül — ezért minden
// ismert helyet megnézünk (HKCU\Software\Classes és HKCR), és a fivem kulcs ProgID-ját is követjük.
async function protocolExecutables() {
    const out = await powershell([
        '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
        "foreach ($root in 'HKCU:\\Software\\Classes','Registry::HKEY_CLASSES_ROOT') {",
        "  $id = (Get-ItemProperty -LiteralPath \"$root\\fivem\" -ErrorAction SilentlyContinue).'(default)'",
        "  foreach ($p in @('fivem', $id, 'FiveM.ProtocolHandler')) {",
        "    if ($p -match '^[A-Za-z0-9_.-]+$') {",
        "      (Get-ItemProperty -LiteralPath \"$root\\$p\\shell\\open\\command\" -ErrorAction SilentlyContinue).'(default)'",
        "    }",
        "  }",
        "}",
    ].join('\n'));
    const resolved = out.split(/\r?\n/).map(exeFromCommand).filter(Boolean).map((e) => path.resolve(e));
    return [...new Set(resolved)];
}

async function launch(exe, target) {
    if (typeof target !== 'string' || !/^(?:[A-Za-z0-9.-]+:[0-9]{1,5}|cfx\.re\/join\/[A-Za-z0-9]+)$/.test(target)) {
        throw Object.assign(new Error('Érvénytelen FiveM-csatlakozási cím.'), { code: 'INVALID_TARGET' });
    }
    if (!target.startsWith('cfx.re/join/')) {
        const [host, port] = target.split(':');
        if (!host.split('.').every((part) => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(part)) || Number(port) < 1 || Number(port) > 65535) {
            throw Object.assign(new Error('Érvénytelen FiveM-szervercím vagy port.'), { code: 'INVALID_TARGET' });
        }
    }
    const registered = await protocolExecutables();
    const selected = path.resolve(exe).toLowerCase();
    const match = registered.find((r) => r.toLowerCase() === selected);
    if (!match || !(await isFile(match))) {
        throw Object.assign(new Error('A Windows FiveM-hivatkozása nem a kiválasztott telepítésre mutat. Javítsd a FiveM telepítését, vagy válaszd a regisztrált FiveM.exe fájlt.'), { code: 'PROTOCOL_MISMATCH' });
    }
    return new Promise((resolve, reject) => {
        const child = spawn('explorer.exe', [`fivem://connect/${target}`], { detached: true, stdio: 'ignore' });
        child.once('error', reject);
        child.once('spawn', () => { child.unref(); resolve(); });
    });
}

function dataDir(exe) {
    return path.join(path.dirname(exe), 'FiveM.app', 'data');
}

async function dirSize(dir) {
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return 0; }
    let total = 0;
    for (const e of entries) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) total += await dirSize(p);
        else if (e.isFile()) {
            try { total += (await fsp.stat(p)).size; } catch { /* közben törölték */ }
        }
    }
    return total;
}

async function cacheSize(exe) {
    const base = dataDir(exe);
    let total = 0;
    for (const name of CACHE_DIRS) total += await dirSize(path.join(base, name));
    return total;
}

async function clearCache(exe) {
    const base = dataDir(exe);
    let freed = 0;
    const failed = [];
    for (const name of CACHE_DIRS) {
        const dir = path.join(base, name);
        const size = await dirSize(dir);
        try {
            await fsp.rm(dir, { recursive: true, force: true, maxRetries: 2 });
            freed += size;
        } catch {
            failed.push(name);
        }
    }
    return { freed, failed };
}

// A hivatalos FiveM telepítő letöltése a TEMP-be, folyamatjelzéssel.
async function downloadInstaller(url, onProgress) {
    const dir = path.join(os.tmpdir(), 'fayrpg-launcher');
    await fsp.mkdir(dir, { recursive: true });
    const file = path.join(dir, 'FiveM.exe');

    const res = await fetch(url, { signal: AbortSignal.timeout(10 * 60 * 1000) });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const total = Number(res.headers.get('content-length')) || 0;

    let received = 0;
    let lastEmit = 0;
    const counter = new Transform({
        transform(chunk, _enc, cb) {
            received += chunk.length;
            const now = Date.now();
            if (now - lastEmit > 120) { lastEmit = now; onProgress(received, total); }
            cb(null, chunk);
        },
    });
    await pipeline(Readable.fromWeb(res.body), counter, fs.createWriteStream(file));
    onProgress(received, total);
    return file;
}

// Csak érvényes digitális aláírású (Rockstar / Cfx.re) telepítőt futtatunk.
async function verifySignature(file) {
    const out = await powershell(
        `$s = Get-AuthenticodeSignature -LiteralPath ${psQuote(file)}; "$($s.Status)|$($s.SignerCertificate.Subject)"`);
    const [status, subject = ''] = out.trim().split('|');
    return status === 'Valid' && /Rockstar Games|Cfx\.re|CitizenFX/i.test(subject);
}

function runDetached(exe) {
    return new Promise((resolve, reject) => {
        const child = spawn(exe, [], { cwd: path.dirname(exe), detached: true, stdio: 'ignore' });
        child.once('error', reject);
        child.once('spawn', () => { child.unref(); resolve(); });
    });
}

module.exports = {
    DEFAULT_EXE,
    find,
    isRunning,
    launch,
    protocolExecutables,
    dataDir,
    cacheSize,
    clearCache,
    downloadInstaller,
    verifySignature,
    runDetached,
};
