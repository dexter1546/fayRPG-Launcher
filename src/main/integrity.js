// fayRPG — integritás-ellenőrzés: ismert HTTP-elemző és FiveM-dumper eszközök észlelése.
//
// Csak Windows. A futó folyamatokat a `tasklist` listázza, és a fájlnevükre szűrünk.
// FONTOS: a névre szűrés a lusta/alkalmi felhasználót állítja meg; aki átnevezi az exét
// (vagy VM-ben, elrejtve futtatja), azt nem. Ez a lécet emeli, NEM feltörhetetlen, és a
// szerver-oldali ellenőrzést nem váltja ki — a kliens-oldali jelzés megkerülhető.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

// Pontos egyezés a fájlnévre (kisbetűvel, .exe nélkül).
const EXACT = [
    // HTTP-debuggerek / proxyk
    'fiddler', 'fiddler everywhere',
    'charles',
    'mitmproxy', 'mitmdump', 'mitmweb',
    'httpdebuggerui',
    'wireshark', 'dumpcap',
    'burpsuitecommunity', 'burpsuitepro',
    'proxifier',
    // debuggerek (dumperek gyakran ezekre építenek)
    'x64dbg', 'x32dbg', 'ollydbg', 'ida64', 'ida',
];

// Tartalmazás-minták — a változó/gyanús nevű eszközökhöz (a teljes fájlnévben keresünk).
const CONTAINS = [
    'fxez', 'dumper', 'httpdebugger', 'fiddler', 'mitmproxy',
];

// Soha nem jelzünk rájuk, még ha a "contains" minta illeszkedne is. A HTTP Debugger háttérszolgáltatása
// telepítve mindig fut (akkor is, ha az ablak be van zárva), ezért csak az ablakára (HTTPDebuggerUI) szűrünk.
const IGNORE = new Set(['httpdebuggersvc']);

// A megadott config.integrity.exact / .contains tömbökkel bővítjük az alapértelmezettet.
function rules(config) {
    const extra = (config && config.integrity) || {};
    const lower = (a) => (Array.isArray(a) ? a.map((s) => String(s).toLowerCase()).filter(Boolean) : []);
    return {
        exact: new Set([...EXACT, ...lower(extra.exact)]),
        contains: [...CONTAINS, ...lower(extra.contains)],
    };
}

// A futó folyamatok fájlnevei. null = nem tudtuk lekérdezni (ilyenkor NEM blokkolunk).
function listImageNames() {
    return new Promise((resolve) => {
        execFile('tasklist.exe', ['/fo', 'csv', '/nh'],
            { windowsHide: true, timeout: 5000, maxBuffer: 8 * 1024 * 1024 },
            (err, stdout) => {
                if (err || !stdout) return resolve(null);
                const names = [];
                for (const line of stdout.split(/\r?\n/)) {
                    const m = /^"([^"]*)"/.exec(line);   // a CSV első mezője az Image Name
                    if (m && m[1]) names.push(m[1]);
                }
                resolve(names);
            });
    });
}

// Visszaad: { available, found }. available=false → nem tudtunk nézni (ne blokkoljunk emiatt).
async function scan(config) {
    const names = await listImageNames();
    if (names === null) return { available: false, found: [] };
    const { exact, contains } = rules(config);
    const found = new Set();
    for (const raw of names) {
        const name = raw.toLowerCase();
        const base = name.endsWith('.exe') ? name.slice(0, -4) : name;
        if (IGNORE.has(base)) continue;
        if (exact.has(base) || contains.some((c) => name.includes(c))) found.add(raw);
    }
    return { available: true, found: [...found] };
}

// ── Játékfájl-ellenőrzés (RPF / mod-jelek) ──────────────────────────────────────────────────────────
// A GTA V mappája: a FiveM saját CitizenFX.ini-jéből (IVPath), tartaléknak a Rockstar registry-kulcsból.
async function gtaPath(fivemExe) {
    try {
        const ini = await fs.promises.readFile(path.join(path.dirname(fivemExe), 'FiveM.app', 'CitizenFX.ini'), 'utf8');
        const m = /^IVPath=(.+)$/mi.exec(ini);
        if (m && m[1].trim()) return m[1].trim();
    } catch { /* nincs ini */ }
    return new Promise((resolve) => {
        execFile('reg.exe', ['query', 'HKLM\\SOFTWARE\\WOW6432Node\\Rockstar Games\\Grand Theft Auto V', '/v', 'InstallFolder'],
            { windowsHide: true, timeout: 5000 }, (err, out) => {
                const m = !err && /InstallFolder\s+REG_SZ\s+(.+)/i.exec(String(out));
                resolve(m ? m[1].trim() : null);
            });
    });
}

const isDir = async (p) => { try { return (await fs.promises.stat(p)).isDirectory(); } catch { return false; } };
const readdir = async (p) => { try { return await fs.promises.readdir(p); } catch { return []; } };

// Van-e a mappában (bármilyen mélyen) legalább egy fájl? A korlát védi a futási időt.
async function hasFiles(dir, limit = 400) {
    let seen = 0;
    const walk = async (d) => {
        for (const e of await fs.promises.readdir(d, { withFileTypes: true }).catch(() => [])) {
            if (++seen > limit) return true;
            if (e.isFile()) return true;
            if (e.isDirectory() && await walk(path.join(d, e.name))) return true;
        }
        return false;
    };
    return walk(dir);
}

// A GTA-mappában lévő .rpf fájlok relatív útvonalai ("x64a.rpf", "update/update.rpf") + méretük.
// Ezt használja a scripts/rpf-baseline.js is egy TISZTA telepítésből a szerver-oldali lista (rpf.json) elkészítéséhez.
async function listRpf(gta, maxDepth = 3) {
    const out = {};
    const walk = async (dir, rel, depth) => {
        for (const e of await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [])) {
            const r = rel ? `${rel}/${e.name}` : e.name;
            if (e.isFile() && e.name.toLowerCase().endsWith('.rpf')) {
                const st = await fs.promises.stat(path.join(dir, e.name)).catch(() => null);
                if (st) out[r] = st.size;
            } else if (e.isDirectory() && depth < maxDepth && !/^(mods|bin|docs|battleye)$/i.test(e.name)) {
                await walk(path.join(dir, e.name), r, depth + 1);
            }
        }
    };
    await walk(gta, '', 0);
    return out;
}

// Csaló-eszközre utaló fájlnevek. Szóhatáros, hogy ne találjon ártalmas szavakat ("respray", "desperado", "shackle").
// Ez a név-szűrő megkerülhető (átnevezés) — az engedélyezőlista / méret-mérce a tényleges védelem, ez csak a nyilvánvalókat fogja meg.
const SUSPICIOUS_NAME = /(wall[\s_-]?hack|aim[\s_-]?(bot|assist|lock)|trigger[\s_-]?bot|no[\s_-]?recoil|x[\s_-]?ray|cheat|god[\s_-]?mode|(^|[^a-z])esp([^a-z]|$)|(^|[^a-z])hack(s|er|ed)?([^a-z]|$))/i;
const suspiciousName = (name) => SUSPICIOUS_NAME.test(name);

// A FiveM.app\mods mappa ujjlenyomata: a fájlok (relatív útvonal kisbetűvel + méret) rendezett listájának SHA-256-ja.
// Ugyanaz a csomag minden gépen ugyanazt adja. null = üres / nincs mods mappa. A szerver engedélyezőlistával dönt.
// Méret-alapú: az azonos méretű, átírt fájlt nem veszi észre (a teljes tartalom hash-elése gigabájtokat olvasna).
async function modsFingerprint(dir, limit = 50000) {
    const lines = [];
    const suspicious = [];
    let bytes = 0;
    const walk = async (d, rel) => {
        for (const e of await fs.promises.readdir(d, { withFileTypes: true }).catch(() => [])) {
            if (lines.length >= limit) return;
            const r = rel ? `${rel}/${e.name}` : e.name;
            if (suspiciousName(e.name) && suspicious.length < 5) suspicious.push(r);
            if (e.isDirectory()) await walk(path.join(d, e.name), r);
            else if (e.isFile()) {
                const st = await fs.promises.stat(path.join(d, e.name)).catch(() => null);
                if (st) { lines.push(`${r.toLowerCase()}|${st.size}`); bytes += st.size; }
            }
        }
    };
    await walk(dir, '');
    if (!lines.length) return null;
    lines.sort();
    return { count: lines.length, bytes, suspicious, hash: crypto.createHash('sha256').update(lines.join('\n')).digest('hex') };
}

// A szerver a /rpf végponton adja a mércét: { files: { "x64a.rpf": <bájt>, ... } }.
// Üres / hiányzó lista = az RPF-ellenőrzés kimarad. Rockstar-frissítés után a SZERVEREN kell cserélni a listát.
function baselineFiles(baseline) {
    const f = baseline && baseline.files;
    if (!f || typeof f !== 'object') return null;
    const entries = Object.entries(f).filter(([rel, size]) => Number.isSafeInteger(size) && size >= 0
        // csak a GTA mappán belüli, relatív útvonal: nincs .., nincs abszolút / meghajtó
        && rel && !path.isAbsolute(rel) && !/^[A-Za-z]:/.test(rel) && !rel.split(/[\\/]/).includes('..'));
    return entries.length ? entries : null;
}

// Visszaad: { available, found }. A found elemei rövid, olvasható leírások (útvonal nélkül).
// onProgress(kész, összes) — az állapotsávhoz. available=false → nem tudtuk megnézni (nem blokkolunk emiatt).
async function scanFiles(config, fivemExe, baseline = null, onProgress = () => {}) {
    // fiveMMods: 'allowlist' (alap: ujjlenyomatot küldünk a szervernek, ő dönt) | 'block' (minden tiltva) | 'allow' (nem nézzük)
    const cfg = { enabled: true, fiveMMods: 'allowlist', blockFiveMPlugins: true, blockGtaMods: false, blockGtaAsi: false,
        ...((config && config.integrity && config.integrity.rpf) || {}) };
    if (!cfg.enabled || !fivemExe) return { available: true, found: [] };
    const gta = await gtaPath(fivemExe);
    if (!gta || !(await isDir(gta))) return { available: false, found: [] };
    const fiveApp = path.join(path.dirname(fivemExe), 'FiveM.app');
    const found = [];

    // Amit a FiveM TÉNYLEG betölt: a FiveM.app\mods (fájlcsere) és a FiveM.app\plugins\*.asi.
    let mods = null;
    if (cfg.fiveMMods === 'block') {
        if (await hasFiles(path.join(fiveApp, 'mods'))) found.push('mods mappa (FiveM)');
    } else if (cfg.fiveMMods === 'allowlist') {
        mods = await modsFingerprint(path.join(fiveApp, 'mods'));
        // csaló-eszközre utaló névvel (wallhack.rpf, aimbot…) a szerver szabályzatától függetlenül nem indulunk
        if (mods) for (const n of mods.suspicious) found.push(`${n} (gyanús név, FiveM mods)`);
    }
    if (cfg.blockFiveMPlugins) {
        for (const n of await readdir(path.join(fiveApp, 'plugins'))) {
            if (n.toLowerCase().endsWith('.asi')) found.push(`${n} (FiveM plugins)`);
        }
    }
    // A GTA-mappabeli OpenIV "mods" és az ASI/ScriptHook az EGYJÁTÉKOS módokhoz tartozik, a FiveM nem tölti be őket,
    // ezért alapból NEM blokkolunk rájuk (a legtöbb játékosnál ott van, hamis riasztás lenne).
    if (cfg.blockGtaMods && await hasFiles(path.join(gta, 'mods'))) found.push('mods mappa (GTA V)');
    if (cfg.blockGtaAsi) {
        for (const n of await readdir(gta)) {
            const l = n.toLowerCase();
            if (l.endsWith('.asi') || l === 'dinput8.dll' || l === 'scripthookv.dll') found.push(`${n} (GTA V)`);
        }
    }

    const list = baselineFiles(baseline);
    if (list) {
        for (const [i, [rel, size]] of list.entries()) {
            onProgress(i, list.length);
            let st = null;
            try { st = await fs.promises.stat(path.join(gta, ...rel.split('/'))); } catch { /* hiányzik */ }
            if (!st) found.push(`${rel} (hiányzik)`);
            else if (st.size !== size) found.push(`${rel} (módosított RPF)`);
        }
        onProgress(list.length, list.length);
    }
    // Extra .rpf a GTA-mappában: gyanús névvel mindig jelzi; ha van mérce, az ott nem szereplő RPF is gyanús
    // (ide szokták bedobni a "wallhack.rpf"-et). Az OpenIV "mods" mappa kimarad (a listRpf nem nézi).
    const known = list ? new Set(list.map(([rel]) => rel.toLowerCase())) : null;
    for (const rel of Object.keys(await listRpf(gta))) {
        if (suspiciousName(path.basename(rel))) found.push(`${rel} (gyanús név)`);
        else if (known && cfg.flagExtraRpf !== false && !known.has(rel.toLowerCase())) found.push(`${rel} (ismeretlen RPF)`);
    }
    return { available: true, found: found.slice(0, 20), checked: list ? list.length : 0, mods };
}

// ── Betöltött modulok (DLL-injektálás) ──────────────────────────────────────────────────────────────
// A futó FiveM_GTAProcess*.exe-be betöltött DLL-ek közül jelzi azokat, amelyek NEM a Windows / FiveM / GTA mappából
// jönnek, ÉS nincs érvényes digitális aláírásuk. A hack menük loaderei jellemzően így injektálják magukat.
// Korlátok: a "manual map" injektálás (a DLL nem kerül a modullistára) és a kernel-módú csalók ezt kikerülik;
// az aláíratlan, de ártalmatlan DLL-ek (pl. ReShade) hamis riasztást adnak — ezért a szerver alapból csak naplóz.
const MODULE_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
$pattern = $env:FAY_PROC_PATTERN
$trusted = @($env:FAY_TRUSTED -split '\\|' | Where-Object { $_ })
$procs = @(Get-Process | Where-Object { $_.ProcessName -match $pattern })
if (-not $procs.Count) { '{"running":false,"modules":[]}'; return }
$paths = @{}
foreach ($p in $procs) { foreach ($m in $p.Modules) { if ($m.FileName) { $paths[$m.FileName] = $true } } }
$out = @()
foreach ($f in $paths.Keys) {
  $skip = $false
  foreach ($t in $trusted) { if ($f.StartsWith($t, [StringComparison]::OrdinalIgnoreCase)) { $skip = $true; break } }
  if ($skip) { continue }
  $sig = Get-AuthenticodeSignature -LiteralPath $f
  if ($sig -and $sig.Status -eq 'Valid') { continue }
  $out += [pscustomobject]@{ n = [IO.Path]::GetFileName($f); d = [IO.Path]::GetDirectoryName($f); s = [string]$sig.Status }
}
(@{ running = $true; modules = $out } | ConvertTo-Json -Compress -Depth 3)
`;

// Visszaad: { available, running, found: ["name.dll", ...] }. available=false → nem tudtuk megnézni (nem blokkolunk).
// opts.procPattern: tesztelhetőség (alap: a FiveM játékfolyamatok).
async function loadedModules(fivemExe, opts = {}) {
    const gta = fivemExe ? await gtaPath(fivemExe) : null;
    const trusted = [process.env.WINDIR, fivemExe && path.dirname(fivemExe), gta].filter(Boolean)
        .map((p) => (p.endsWith('\\') ? p : p + '\\'));
    return new Promise((resolve) => {
        const encoded = Buffer.from(MODULE_SCRIPT, 'utf16le').toString('base64');
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
            windowsHide: true, timeout: 20000, maxBuffer: 4 * 1024 * 1024,
            env: { ...process.env, FAY_PROC_PATTERN: opts.procPattern || '^FiveM(_b\\d+)?_GTAProcess$', FAY_TRUSTED: trusted.join('|') },
        }, (err, out) => {
            if (err) return resolve({ available: false, running: false, found: [] });
            try {
                const r = JSON.parse(String(out).trim().split(/\r?\n/).pop());
                const list = Array.isArray(r.modules) ? r.modules : (r.modules ? [r.modules] : []);
                resolve({ available: true, running: r.running === true, found: [...new Set(list.map((m) => String(m.n)))].slice(0, 10), detail: list });
            } catch { resolve({ available: false, running: false, found: [] }); }
        });
    });
}

// ── TPM ─────────────────────────────────────────────────────────────────────────────────────────────
// A TBS (Tbsi_GetDeviceInfo) admin jog nélkül megmondja, van-e TPM és milyen verziójú. A PowerShell Add-Type
// egy kis P/Invoke-ot fordít (~100 ms) — nincs külön natív exe. Visszaad: { present, version } vagy null, ha nem
// tudtuk megállapítani (ilyenkor NEM blokkolunk). version: 2 = TPM 2.0, 1 = TPM 1.2.
const TPM_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class FayTbs {
  [StructLayout(LayoutKind.Sequential)] public struct Info { public uint a, version, c, d; }
  [DllImport("tbs.dll")] public static extern uint Tbsi_GetDeviceInfo(uint size, ref Info info);
}
'@
$i = New-Object FayTbs+Info
$rc = [FayTbs]::Tbsi_GetDeviceInfo(16, [ref]$i)
'{"rc":' + $rc + ',"version":' + $i.version + '}'
`;
let tpmCache = null;
function tpmStatus() {
    if (!tpmCache) {
        tpmCache = new Promise((resolve) => {
            const encoded = Buffer.from(TPM_SCRIPT, 'utf16le').toString('base64');
            execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
                { windowsHide: true, timeout: 10000 }, (err, out) => {
                    if (err) return resolve(null);
                    try {
                        const r = JSON.parse(String(out).trim().split(/\r?\n/).pop());
                        if (r.rc === 0) return resolve({ present: true, version: r.version === 2 ? 2 : 1 });
                        if (r.rc === 0x8028400F) return resolve({ present: false, version: 0 });   // TBS_E_TPM_NOT_FOUND
                        resolve(null);
                    } catch { resolve(null); }
                });
        });
    }
    return tpmCache;
}

module.exports = { scan, scanFiles, tpmStatus, gtaPath, listRpf, modsFingerprint, loadedModules };
