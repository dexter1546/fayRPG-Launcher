// Launcher-frissítés a fayRPG indítón (bootstrapper) keresztül: ha a szerver manifest.txt-jében újabb
// verzió van, szólunk a felületnek; az "Újraindítás és frissítés" gomb elindítja az indítót és kilép —
// az indító letölti a változott fájlokat, majd újraindítja a launchert.
const { spawn } = require('child_process');
const fs = require('fs');
const { app } = require('electron');
const path = require('path');
const { verifyManifest, compareVersions, readLimited, MAX_MANIFEST } = require('./release-security');
const release = require('../../package.json').release;

let emit = () => {};
let log = null;
let manifestUrl = '';
let bootstrapper = null;
let checking = null;
let ready = false;

function init(logger, onChange, { updateUrl, bootstrapperPath }) {
    log = logger;
    emit = onChange;
    manifestUrl = `${updateUrl.replace(/\/?$/, '/')}manifest.txt`;
    // Ugyanaz a szabály, mint runtime.js → installRoot() és a bootstrapper g_installDir-je.
    const expectedBoot = path.join(process.env.ProgramData || 'C:\\ProgramData', release.channel === 'stable' ? 'fayRPG' : `fayRPG-${release.channel}`, 'fayRPG.exe');
    bootstrapper = bootstrapperPath && path.resolve(bootstrapperPath).toLowerCase() === path.resolve(expectedBoot).toLowerCase()
        && fs.existsSync(expectedBoot) ? expectedBoot : null;
    if (!app.isPackaged) {
        emit({ state: 'dev' });
        return;
    }
    check();
    setInterval(check, 30 * 60 * 1000);
}

async function check() {
    if (!app.isPackaged) return;
    if (checking) return checking;
    checking = checkOnce().finally(() => { checking = null; });
    return checking;
}

async function checkOnce() {
    ready = false;
    emit({ state: 'checking' });
    try {
        if (new URL(manifestUrl).protocol !== 'https:') throw new Error('HTTPS update URL required');
        const stamp = Date.now();
        const raw = await readLimited(await fetch(`${manifestUrl}?t=${stamp}`, { redirect: 'error', signal: AbortSignal.timeout(10000) }), MAX_MANIFEST);
        const sig = await readLimited(await fetch(`${manifestUrl.replace(/manifest\.txt$/, 'manifest.sig')}?t=${stamp}`, { redirect: 'error', signal: AbortSignal.timeout(10000) }), 512);
        const latest = verifyManifest(raw, sig, release);
        const newer = compareVersions(latest.version, app.getVersion());
        if (newer < 0 || (latest.sequence === release.sequence && newer !== 0)) throw new Error('Release rollback rejected');
        if (latest.sequence > release.sequence && bootstrapper) { ready = true; emit({ state: 'ready', version: latest.version }); }
        else if (latest.sequence > release.sequence) throw new Error('Trusted bootstrapper unavailable');
        else emit({ state: 'latest' });
    } catch (e) {
        log.warn(`[update] ${e.message}`);
        emit({ state: 'error' });
    }
}

async function install() {
    if (!bootstrapper || !ready) return { ok: false, message: 'Nincs ellenőrzött, telepíthető frissítés.' };
    return new Promise((resolve) => {
        const child = spawn(bootstrapper, [`--wait-pid=${process.pid}`], { detached: true, stdio: 'ignore' });
        child.once('error', () => resolve({ ok: false, message: 'A frissítő nem indítható.' }));
        child.once('spawn', () => { child.unref(); resolve({ ok: true }); app.quit(); });
    });
}

module.exports = { init, check, install };
