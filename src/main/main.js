// fayRPG — főfolyamat: ablak, tálca, játékindítás, játékfigyelés, IPC.
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, ipcMain, shell, dialog, Tray, Menu, nativeImage } = require('electron');
const runtime = require('./runtime').configure(app);

const config = require('../config');
const log = require('./logger');
const settings = require('./settings');
const fivem = require('./fivem');
const news = require('./news');
const updater = require('./updater');
const discord = require('./discord');
const screenshots = require('./screenshots');
const integrity = require('./integrity');
const { ServerLink } = require('./server');
const { FayGuardMonitor, queryIdentity } = require('./fayguard');
const { attest } = require('./hwid-attest');
const { pathToFileURL } = require('url');
const { allowedUrl, externalOrigins } = require('./url-policy');

const ICON = path.join(__dirname, '..', 'assets', 'icon.ico');
const INDEX = path.join(__dirname, '..', 'renderer', 'index.html');

const arg = (name) => {
    const found = process.argv.find((a) => a.startsWith(`--${name}=`));
    return found ? found.slice(name.length + 3) : null;
};
const START_HIDDEN = process.argv.includes('--hidden');   // Windows-zal indulva: csak a tálcán
const LAUNCHER_START = Date.now();   // a Discord-státusz eltelt idejéhez (launcherben töltött idő)
const bootArgument = arg('bootstrapper');
const BOOTSTRAPPER = bootArgument && path.resolve(bootArgument).toLowerCase() === path.resolve(runtime.bootstrapper).toLowerCase()
    && fs.existsSync(runtime.bootstrapper) ? runtime.bootstrapper : null;
const SHOT_FILE = app.isPackaged ? null : arg('shot');   // fejlesztés: képernyőkép, majd kilépés
const START_PAGE = app.isPackaged ? null : arg('page');

let win = null;
let tray = null;
let server = null;
let quitting = false;
let shuttingDown = false;
const fayguardClient = app.isPackaged
    ? path.join(process.resourcesPath, 'fayguard-client.exe')
    : path.join(__dirname, '..', '..', 'native', 'bin', 'fayguard-client.exe');
const guard = new FayGuardMonitor(fayguardClient);

const state = {
    fivem: { path: null, custom: false, checking: true },
    game: { state: 'idle', since: null },   // idle | launching | running
    launch: { state: 'idle', code: null, since: Date.now() },
    auth: { state: 'none' },
    news: { items: [], source: null },
    update: { state: 'none' },
    install: null,                          // FiveM-telepítő állapota
    serial: null,                           // a gép azonosítója (a szerver ezt köti a license-hez)
    identity: null,
    guard: { state: 'idle', auditOnly: true },
};
let attestedSession = null;
guard.on('status', (value) => {
    state.guard = value; send('guard', value);
    // Kernel vs user-mode SMBIOS UUID kereszt-ellenőrzés, megfigyelési sessiononként
    // egyszer; eltérés = valószínű user-mode HWID-spoofer.
    if (value.state === 'monitoring' && value.smbiosUuidRaw && value.session !== attestedSession) {
        attestedSession = value.session;
        attest(value.smbiosUuidRaw).then((result) => {
            state.guard = { ...state.guard, attest: result };
            if (result.verdict === 'mismatch') log.warn('FayGuard: HWID eltérés (kernel vs user-mode SMBIOS UUID) — lehetséges spoofing');
            send('guard', state.guard);
        }).catch((e) => log.error(`FayGuard attest: ${e.message}`));
    }
});
guard.on('gap', (value) => log.warn(`FayGuard: ${value.lost} korábbi megfigyelés nem érhető el`));
guard.on('signature', (value) => {
    state.guard = {
        ...state.guard,
        signatureChecks: (state.guard.signatureChecks || 0) + 1,
        signaturesTrusted: (state.guard.signaturesTrusted || 0) + (value.result === 'trusted' ? 1 : 0),
        signaturesUnresolved: (state.guard.signaturesUnresolved || 0) + (value.result === 'trusted' ? 0 : 1),
    };
    send('guard', state.guard);
});
guard.on('observation', () => {
    state.guard = { ...state.guard, observations: (state.guard.observations || 0) + 1 };
    send('guard', state.guard);
});

// ── Segédek ──────────────────────────────────────────────────────────────────
function send(channel, payload) {
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function showWindow() {
    if (!win) return createWindow(true);
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
}

async function openExternal(url) {
    const approved = allowedUrl(url, externalOrigins(config));
    if (!approved) return { ok: false, code: 'URL_DENIED' };
    try {
        await shell.openExternal(approved);
        return { ok: true };
    } catch { return { ok: false, code: 'OPEN_FAILED' }; }
}

function connectTarget() {
    const { host, port, joinCode } = config.server;
    return joinCode ? `cfx.re/join/${joinCode}` : `${host}:${port}`;
}

// ── Ablak és tálca ───────────────────────────────────────────────────────────
function createWindow(show = !START_HIDDEN) {
    win = new BrowserWindow({
        width: 1200,
        height: 720,
        minWidth: 1024,
        minHeight: 640,
        frame: false,
        show: false,
        backgroundColor: '#080b14',
        title: `fayRPG · ${runtime.channel}`,
        icon: ICON,
        webPreferences: {
            preload: path.join(__dirname, '..', 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            spellcheck: false,
            devTools: !app.isPackaged,
        },
    });
    win.removeMenu();
    win.loadFile(INDEX);
    win.once('ready-to-show', () => { if (show || SHOT_FILE) win.show(); });

    // Amíg a játék fut, a bezárás csak a tálcára tesz: a launcher küldi az életjelet a szervernek.
    win.on('close', (e) => {
        if (!quitting && state.game.state !== 'idle') {
            e.preventDefault();
            win.hide();
        }
    });
    win.on('closed', () => { win = null; });
    win.on('maximize', () => send('window', { maximized: true }));
    win.on('unmaximize', () => send('window', { maximized: false }));

    const wc = win.webContents;
    wc.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
    wc.on('will-navigate', (e) => e.preventDefault());
    if (SHOT_FILE) wc.once('did-finish-load', () => setTimeout(captureShot, 3000));
    if (!app.isPackaged) {
        // fejlesztés: a felület konzolüzenetei (és hibái) a naplóba
        wc.on('console-message', (e, level, message, line, source) => {
            const d = e && e.message !== undefined ? e : { level, message, lineNumber: line, sourceId: source };
            log.info(`[felület] ${d.message} (${path.basename(String(d.sourceId || ''))}:${d.lineNumber})`);
        });
    }
}

async function captureShot() {
    const image = await win.webContents.capturePage();
    fs.writeFileSync(path.resolve(SHOT_FILE), image.toPNG());
    log.info(`képernyőkép mentve: ${path.resolve(SHOT_FILE)}`);
    quitting = true;
    app.quit();
}

function createTray() {
    tray = new Tray(nativeImage.createFromPath(ICON));
    tray.setToolTip('fayRPG');
    tray.on('click', showWindow);
    updateTray();
}

function updateTray() {
    if (!tray) return;
    const playing = state.game.state !== 'idle';
    tray.setToolTip(playing ? 'fayRPG — FiveM elindítva' : `fayRPG · ${runtime.channel}`);
    tray.setContextMenu(Menu.buildFromTemplate([
        { label: 'fayRPG megnyitása', click: showWindow },
        { label: playing ? 'Újracsatlakozás' : 'Játék indítása', enabled: state.game.state !== 'launching', click: () => play() },
        { type: 'separator' },
        { label: 'Kilépés', click: () => { quitting = true; app.quit(); } },
    ]));
}

// ── FiveM és játék ───────────────────────────────────────────────────────────
async function refreshFiveM() {
    const custom = settings.get().fivemPath;
    const found = await fivem.find(custom);
    state.fivem = { path: found, custom: !!custom && found === custom, checking: false };
    send('fivem', state.fivem);
    return state.fivem;
}

function setGame(next) {
    state.game = { state: next, since: next === 'idle' ? null : Date.now() };
    send('game', state.game);
    updateTray();
    updatePresence();
    screenshots.setActive(next === 'running');
}

function setLaunch(next, code = null) {
    if (state.launch.state === next && state.launch.code === code) return;
    state.launch = { state: next, code, since: Date.now() };
    send('launch', state.launch);
}

function setAuth(next, code = null) {
    state.auth = { state: next, code };
    send('auth', state.auth);
}

function authFailed(code, wasRunning) {
    server.session = null;
    setAuth('rejected', code);
    if (wasRunning) watchGame(true, false);
    else setGame('idle');
    setLaunch('error', code);
}

// Discord Rich Presence frissítése a játék állapotából és a szerver-státuszból.
function updatePresence() {
    const d = config.discord;
    if (!d || !d.enabled || !d.clientId) return;
    const st = state.status || {};
    const playing = state.game.state !== 'idle';
    const count = st.online === true ? `${st.players}/${st.maxPlayers} játékos` : null;
    const buttons = (d.buttons && d.buttons.length ? d.buttons : [
        config.links.discord && { label: 'Csatlakozás', url: config.links.discord },
        config.links.website && { label: 'Weboldal', url: config.links.website },
    ]).filter((b) => b && /^https?:\/\//.test(b.url || '')).slice(0, 2);

    discord.setActivity({
        details: playing ? 'A FiveM elindítva' : 'A launcherben',
        state: count || undefined,   // pl. "34/48 játékos" — ha van státusz
        startTimestamp: playing ? (state.game.since || LAUNCHER_START) : LAUNCHER_START,
        largeText: config.server.name,
        buttons: buttons.length ? buttons : undefined,
    });
}

// Játék / újracsatlakozás. Ha a FiveM már fut, a connect-címet a futó példány kapja meg.
let playPending = false;
async function play() {
    if (playPending || state.game.state === 'launching') return { ok: false, code: 'BUSY' };
    playPending = true;
    try { return await playOnce(); }
    catch {
        setLaunch('error', 'LAUNCH_FAILED');
        if (state.game.state === 'launching') setGame('idle');
        return { ok: false, code: 'LAUNCH_FAILED', message: 'Az indítás nem sikerült. Próbáld újra.' };
    }
    finally { playPending = false; }
}

// Állapotsáv (lábléc): { text, percent } — percent null = határozatlan; null = eltűnik.
function checkStep(text, percent = null) { send('check', { text, percent }); }

// Visszaad: null = minden rendben, különben { reason, items, message } (a játék nem indul).
// Ha egy ellenőrzést nem sikerült lefuttatni (nincs TPM-adat, nincs GTA-mappa), az NEM blokkol.
async function runIntegrityChecks(exe) {
    const cfg = config.integrity;
    try {
        checkStep('Futó programok ellenőrzése…');
        const procs = await integrity.scan(config);
        if (procs.available && procs.found.length) {
            return { reason: 'tools', items: procs.found,
                message: `Futó program(ok) miatt nem indítható: ${procs.found.join(', ')}. Zárd be, majd próbáld újra.` };
        }

        if (cfg.tpm && cfg.tpm.enabled) {
            checkStep('TPM ellenőrzése…');
            const tpm = await integrity.tpmStatus();
            server.tpm = tpm;   // a kézfogással megy a szervernek
            if (cfg.tpm.required && tpm && (!tpm.present || tpm.version < (cfg.tpm.minVersion || 2))) {
                return { reason: 'tpm', items: [tpm.present ? `TPM ${tpm.version === 2 ? '2.0' : '1.2'}` : 'nincs TPM'],
                    message: 'A szerverhez TPM 2.0 szükséges, a gépeden nincs bekapcsolva vagy nem elérhető. Kapcsold be a BIOS-ban (fTPM / PTT), majd próbáld újra.' };
            }
        }

        if (cfg.rpf && cfg.rpf.enabled) {
            checkStep('RPF fájlok ellenőrzése…', 0);
            const baseline = await server.fetchRpfBaseline();
            let lastPct = -1;
            const files = await integrity.scanFiles(config, exe, baseline, (done, total) => {
                const pct = total ? Math.floor((done / total) * 100) : 0;
                if (pct !== lastPct) { lastPct = pct; checkStep(`RPF fájlok ellenőrzése · ${done}/${total}`, pct); }
            });
            server.mods = files.mods || null;   // ujjlenyomat a kézfogáshoz: a szerver engedélyezőlistával dönt
            if (files.available && files.found.length) {
                return { reason: 'files', items: files.found,
                    message: `Módosított vagy nem engedélyezett játékfájl(ok): ${files.found.slice(0, 5).join(', ')}${files.found.length > 5 ? '…' : ''}. Állítsd vissza az eredeti GTA V fájlokat (Rockstar/Steam → fájlok ellenőrzése), majd próbáld újra.` };
            }
        }
        return null;
    } finally {
        send('check', null);
    }
}

async function playOnce() {
    let pairingRequired = false;
    setLaunch('checking');
    const { path: exe } = await refreshFiveM();
    if (!exe) { setLaunch('error', 'NO_FIVEM'); return { ok: false, code: 'NO_FIVEM' }; }

    // Indítás előtti ellenőrzések: tiltott programok, TPM, RPF/játékfájlok. Közben állapotsáv a láblécben.
    if (config.integrity && config.integrity.enabled) {
        const blocked = await runIntegrityChecks(exe);
        if (blocked) {
            log.warn(`indítás blokkolva (${blocked.reason}): ${blocked.items.join(', ')}`);
            setLaunch('error', 'INTEGRITY');
            return { ok: false, code: 'INTEGRITY', tools: blocked.items, message: blocked.message };
        }
    }

    const wasRunning = state.game.state === 'running';
    if (!wasRunning) setGame('launching');

    if (config.auth.enabled) {
        setLaunch('authenticating');
        setAuth('authenticating');
        try {
            const res = await server.identify('handshake');
            pairingRequired = res.pairingRequired === true;
            if (!res.ok) {
                log.warn('a szerver elutasította a kézfogást');
                if (res.code === 'OUTDATED') updater.check();
                authFailed(res.code || 'AUTH', wasRunning);
                return {
                    ok: false,
                    code: res.code || 'AUTH',
                    message: res.message || 'A szerver elutasította a launchert.',
                    reason: res.reason,
                    expire: res.expire,
                    admin: res.admin,
                };
            }
        } catch (e) {
            log.warn('launcher-azonosítás sikertelen');
            authFailed('AUTH_UNAVAILABLE', wasRunning);
            return { ok: false, code: 'AUTH_UNAVAILABLE', message: 'A hitelesítés nem sikerült. Ellenőrizd a kapcsolatot és a HTTPS hitelesítési végpont beállítását.' };
        }
    }

    setAuth(config.auth.enabled ? (pairingRequired ? 'pairing-required' : 'authenticated') : 'disabled');

    try {
        setLaunch('starting');
        await fivem.launch(exe, connectTarget());
    } catch (e) {
        log.error(`FiveM indítása sikertelen: ${e.message}`);
        if (!wasRunning) setGame('idle');
        setLaunch('error', e.code || 'LAUNCH_FAILED');
        return { ok: false, code: e.code || 'LAUNCH_FAILED', message: e.message };
    }
    log.info(`FiveM ${wasRunning ? 'újracsatlakozás' : 'indítás'} → ${connectTarget()}`);

    setLaunch(wasRunning ? 'process-detected' : 'waiting-process');
    watchGame(wasRunning);
    if (!wasRunning && !pairingRequired) {
        setTimeout(applyAfterLaunch, 1500);
    }
    if (pairingRequired) showWindow();
    return { ok: true, pairingRequired };
}

async function pairLauncher(code) {
    if (state.auth.state !== 'pairing-required' || typeof code !== 'string' || !/^(?:[0-9a-f]{16}|[0-9a-f]{4}(?:-[0-9a-f]{4}){3})$/i.test(code)) {
        return { ok: false, message: 'Add meg a FiveM képernyőjén látható párosítási kódot.' };
    }
    try {
        const result = await server.identify('pair', code);
        if (!result.ok) {
            if (!server.session) rejectSession(result.code || 'AUTH_REJECTED');
            return { ok: false, message: result.message || 'A párosítás nem sikerült.' };
        }
        setAuth('authenticated');
        applyAfterLaunch();
        return { ok: true };
    } catch { return { ok: false, message: 'A párosítás nem érhető el. Ellenőrizd a kapcsolatot.' }; }
}

function applyAfterLaunch() {
    if (!win || state.game.state === 'idle') return;
    const mode = settings.get().afterLaunch;
    if (mode === 'tray') win.hide();
    else if (mode === 'minimize') win.minimize();
}

// Folyamatfigyelés: mikor indult el ténylegesen a FiveM és mikor zárták be; közben életjel a szervernek.
let watchToken = 0;
let heartbeatTimer = null;
let integrityTimer = null;
let lastIntegrityWarn = 0;

// Játék közben tiltott eszközt észleltünk: figyelmeztetünk és jelezzük a szervernek (az dob ki).
function onIntegrityInGame(tools) {
    server.integrity = tools;
    const now = Date.now();
    if (now - lastIntegrityWarn > 15000) {
        lastIntegrityWarn = now;
        log.warn(`tiltott eszköz fut játék közben: ${tools.join(', ')}`);
        send('integrity', { phase: 'in-game', tools });
        showWindow();
    }
    // soron kívüli életjel, hogy a szerver ne a következő ciklusig várjon a kickkel
    if (config.auth.enabled && server.session) server.identify('heartbeat').catch(() => {});
}

function watchGame(alreadyRunning, authenticated = true) {
    guard.start();
    const token = ++watchToken;
    const startedAt = Date.now();
    let seen = alreadyRunning;
    let misses = 0;

    const tick = async () => {
        const running = await fivem.isRunning();
        if (token !== watchToken) return;
        if (running === true) {
            misses = 0;
            setLaunch('process-detected');
            if (!seen) { seen = true; setGame('running'); }
        } else {
            const startTimedOut = !seen && Date.now() - startedAt > 90 * 1000;
            // a FiveM önfrissítéskor újraindul → pár egymás utáni hiány után tekintjük bezártnak
            if (startTimedOut || (seen && running === false && ++misses >= 3)) {
                stopWatch();
                setGame('idle');
                server.session = null;
                setAuth('none');
                setLaunch(seen ? 'idle' : 'error', seen ? null : 'START_TIMEOUT');
                log.info(seen ? 'a FiveM bezárult' : 'a FiveM nem indult el 90 mp alatt');
                showWindow();
                return;
            }
        }
        if (seen && running === null) setLaunch('process-unknown', 'PROCESS_QUERY_FAILED');
        setTimeout(tick, 3000);
    };
    setTimeout(tick, 3000);

    clearInterval(integrityTimer);
    integrityTimer = null;
    if (config.integrity && config.integrity.enabled) {
        let tick = 0;
        integrityTimer = setInterval(async () => {
            if (token !== watchToken) return;
            const scan = await integrity.scan(config);
            if (token !== watchToken || !scan.available) return;
            if (scan.found.length) onIntegrityInGame(scan.found);
            else server.integrity = null;

            // Betöltött modulok (injektált DLL-ek): ritkábban, mert lassabb. A szerver szabályzata dönt (log / kick).
            const mcfg = config.integrity.modules;
            if (mcfg && mcfg.enabled && ++tick % (mcfg.everyTicks || 3) === 0 && state.fivem.path) {
                const mods = await integrity.loadedModules(state.fivem.path);
                if (token !== watchToken) return;
                if (mods.available && mods.running) {
                    server.modules = mods.found.length ? mods.found : null;
                    if (mods.found.length) log.warn(`gyanús betöltött modul(ok): ${mods.found.join(', ')}`);
                }
            }
        }, config.integrity.intervalMs || 20000);
    }

    clearInterval(heartbeatTimer);
    if (config.auth.enabled && authenticated) {
        let lastAccepted = Date.now();
        let pending = false;
        heartbeatTimer = setInterval(async () => {
            if (pending || token !== watchToken) return;
            pending = true;
            try {
                const result = await server.identify('heartbeat');
                if (token !== watchToken) return;
                if (result.stale) return;
                if (result.ok === true) lastAccepted = Date.now();
                else rejectSession(result.code || 'AUTH_REJECTED');
            } catch {
                if (token !== watchToken) return;
                log.warn('életjel nem érhető el');
                if (Date.now() - lastAccepted >= config.auth.graceMs) rejectSession('AUTH_TIMEOUT');
            } finally { pending = false; }
        }, config.intervals.heartbeatMs);
    }
}

function rejectSession(code) {
    stopWatch();
    server.session = null;
    setAuth('rejected', code);
    log.warn('a védett munkamenet megszűnt');
    // Process monitoring continues, but no heartbeat is sent for a revoked session.
    watchGame(state.game.state === 'running', false);
    showWindow();
}

function stopWatch() {
    guard.stop();
    watchToken++;
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
    clearInterval(integrityTimer);
    integrityTimer = null;
    server.integrity = null;
    server.modules = null;
}

// ── FiveM telepítése ─────────────────────────────────────────────────────────
function setInstall(next) {
    state.install = next;
    send('install', next);
}

async function installFiveM() {
    if (state.install && ['downloading', 'verifying', 'running'].includes(state.install.state)) {
        return { ok: false, code: 'BUSY' };
    }
    try {
        setInstall({ state: 'downloading', percent: 0 });
        const file = await fivem.downloadInstaller(config.fivemInstallerUrl, (got, total) => {
            setInstall({ state: 'downloading', percent: total ? Math.floor((got / total) * 100) : null });
        });
        setInstall({ state: 'verifying' });
        if (!(await fivem.verifySignature(file))) {
            fs.rmSync(file, { force: true });
            throw new Error('A letöltött telepítő digitális aláírása érvénytelen.');
        }
        await fivem.runDetached(file);
        setInstall({ state: 'running' });
        log.info('FiveM telepítő elindítva');
        waitForInstall();
        return { ok: true };
    } catch (e) {
        log.error(`FiveM telepítés: ${e.message}`);
        setInstall({ state: 'error', message: e.message });
        return { ok: false, message: e.message };
    }
}

// A telepítő végéig (max. 15 perc) figyeljük, megjelent-e a FiveM.exe.
function waitForInstall() {
    const until = Date.now() + 15 * 60 * 1000;
    const timer = setInterval(async () => {
        const { path: found } = await refreshFiveM();
        if (found || Date.now() > until) {
            clearInterval(timer);
            setInstall(null);
        }
    }, 3000);
}

// ── Egyéb műveletek ──────────────────────────────────────────────────────────
async function browseFiveM() {
    const res = await dialog.showOpenDialog(win, {
        title: 'FiveM.exe kiválasztása',
        defaultPath: path.dirname(fivem.DEFAULT_EXE),
        filters: [{ name: 'FiveM', extensions: ['exe'] }],
        properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths[0]) return { ok: false };
    const picked = res.filePaths[0];
    if (path.basename(picked).toLowerCase() !== 'fivem.exe') {
        return { ok: false, message: 'A FiveM.exe fájlt válaszd ki!' };
    }
    settings.set('fivemPath', picked);
    return { ok: true, fivem: await refreshFiveM() };
}

async function clearCache() {
    const exe = state.fivem.path;
    if (!exe) return { ok: false, message: 'A FiveM nem található.' };
    if (await fivem.isRunning() !== false) return { ok: false, message: 'A törléshez a FiveM igazoltan zárt állapota szükséges. Zárd be, majd próbáld újra.' };
    const res = await fivem.clearCache(exe);
    log.info(`FiveM cache törölve: ${res.freed} bájt${res.failed.length ? `, sikertelen: ${res.failed.join(', ')}` : ''}`);
    return { ok: res.failed.length === 0, freed: res.freed, failed: res.failed };
}

function openFolder(which) {
    if (typeof which !== 'string' || !['fivem', 'fivemLogs', 'launcherLogs', 'screenshots'].includes(which)) return { ok: false, code: 'INVALID_FOLDER' };
    const exe = state.fivem.path;
    const folders = {
        fivem: exe && path.dirname(exe),
        fivemLogs: exe && path.join(path.dirname(exe), 'FiveM.app', 'logs'),
        launcherLogs: log.dir(),
        screenshots: screenshots.DIR,
    };
    const target = folders[which];
    if (which === 'screenshots') fs.mkdirSync(target, { recursive: true });
    if (target) shell.openPath(target);
}

function applyAutostart() {
    if (!app.isPackaged) return;
    // az indítót regisztráljuk, hogy Windows-indításkor is frissítsen
    app.setLoginItemSettings({ name: runtime.name, openAtLogin: settings.get().autostart, path: BOOTSTRAPPER || process.execPath, args: ['--hidden'] });
}

async function refreshNews() {
    state.news = await news.load(config, log);
    send('news', state.news);
    return state.news;
}

// ── IPC ──────────────────────────────────────────────────────────────────────
// Csak a saját felületünk fő keretéből fogadunk hívást. Más oldalra navigálni nem lehet
// (will-navigate / window.open tiltva), így a file:// fő keret csak az index.html lehet.
function fromOurPage(e) {
    const frame = e.senderFrame;
    return !!(win && !win.isDestroyed() && e.sender.id === win.webContents.id
        && frame && !frame.parent && frame.url === pathToFileURL(INDEX).href);
}

function handle(channel, fn) {
    ipcMain.handle(channel, (e, ...args) => {
        if (!fromOurPage(e)) {
            log.warn(`elutasított IPC-hívás: ${channel} (${e.senderFrame ? e.senderFrame.url : 'nincs keret'})`);
            throw new Error('tiltott hívó');
        }
        return fn(...args);
    });
}

function registerIpc() {
    handle('app:init', () => ({
        version: app.getVersion(),
        channel: runtime.channel,
        packaged: app.isPackaged,
        page: START_PAGE,
        server: { name: config.server.name, address: connectTarget() },
        links: config.links,
        settings: settings.get(),
        fivem: state.fivem,
        game: state.game,
        launch: state.launch,
        status: server.status,
        news: state.news,
        update: state.update,
        install: state.install,
        serial: state.serial,
        identity: state.identity,
        guard: state.guard,
        auth: state.auth || { state: 'none' },
        maximized: !!(win && win.isMaximized()),
    }));
    handle('game:play', play);
    handle('auth:pair', pairLauncher);
    handle('fivem:install', installFiveM);
    handle('fivem:browse', browseFiveM);
    handle('fivem:reset', () => { settings.set('fivemPath', ''); return refreshFiveM(); });
    handle('fivem:cacheSize', () => (state.fivem.path ? fivem.cacheSize(state.fivem.path) : 0));
    handle('fivem:clearCache', clearCache);
    handle('app:openFolder', (which) => openFolder(which));
    handle('app:openExternal', (url) => openExternal(url));
    handle('settings:set', (key, value) => {
        if (!['afterLaunch', 'autostart'].includes(key)) throw new Error('nem módosítható beállítás');
        settings.set(key, value);
        if (key === 'autostart') applyAutostart();
        return settings.get();
    });
    handle('terms:accept', () => settings.set('termsAcceptedAt', new Date().toISOString()));
    handle('status:refresh', () => server.poll());
    handle('news:refresh', refreshNews);
    handle('update:check', () => updater.check());
    handle('update:install', () => updater.install());

    const onWin = (channel, fn) => ipcMain.on(channel, (e) => { if (fromOurPage(e)) fn(); });
    onWin('win:minimize', () => win.minimize());
    onWin('win:maximize', () => (win.isMaximized() ? win.unmaximize() : win.maximize()));
    onWin('win:close', () => win.close());
}

// ── Indulás ──────────────────────────────────────────────────────────────────
async function start() {
    app.setAppUserModelId(runtime.appId);
    log.init();
    settings.load();
    applyAutostart();

    server = new ServerLink(config, log);
    server.on('status', (s) => { state.status = s; send('status', s); updatePresence(); });

    registerIpc();
    createWindow();     // a window azonnal jelenjen meg — ne várjon a HWID-re
    createTray();

    // a HWID (WMI) lekérdezése a háttérben; ha kész, elküldjük a felületnek
    server.init().then(() => {
        state.serial = server.machineId;
        state.identity = { source: server.hwidSource, strong: server.strongHwid };
        send('serial', state.serial);
        send('identity', state.identity);
    }).catch((e) => log.error(`HWID: ${e.message}`));

    // kernel-hitelesített HWID a driverből (egyszeri query) + kereszt-ellenőrzés;
    // a handshake bizonyítékába kerül (serial-via-driver + HWID-spoof detektálás).
    queryIdentity(fayguardClient).then((identity) => {
        if (!identity || !identity.smbiosUuidRaw) return undefined;
        return attest(identity.smbiosUuidRaw).then((result) => {
            server.kernelHwid = result.kernelHwid || null;
            server.hwidAttest = { verdict: result.verdict, ...(result.reason ? { reason: result.reason } : {}) };
            state.guard = { ...state.guard, attest: server.hwidAttest };
            if (result.verdict === 'mismatch') log.warn('FayGuard: HWID eltérés (kernel vs user-mode) indításkor — lehetséges spoofing');
            send('guard', state.guard);
        });
    }).catch((e) => log.error(`FayGuard identity: ${e.message}`));

    server.start();
    refreshNews();
    setInterval(refreshNews, config.intervals.newsMs);
    updater.init(log, (u) => { state.update = { ...state.update, ...u }; send('update', state.update); },
        { updateUrl: config.updateUrl, bootstrapperPath: BOOTSTRAPPER });

    discord.init(config.discord, log);
    screenshots.init(log, { localPort: config.localPort });
    updatePresence();

    await refreshFiveM();
    // A running process does not restore an authenticated session after launcher restart.
    if (await fivem.isRunning()) {
        setGame('running');
        setLaunch('process-detected');
        setAuth(config.auth.enabled ? 'reauth-required' : 'disabled');
        watchGame(true, false);
    }
}

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.on('second-instance', showWindow);
    app.on('before-quit', (e) => {
        quitting = true;
        guard.stop();
        if (shuttingDown) return;   // a kilépés már folyamatban (app.exit lentebb)
        // Játék közben: előbb jelezzük a szervernek (azonnali kirúgás), aztán lépünk ki.
        // A jelzést max. ~2,5 mp-re korlátozzuk, hogy a kilépést ne húzza el.
        if (config.auth.enabled && server && server.session && state.game.state !== 'idle') {
            e.preventDefault();
            shuttingDown = true;
            Promise.race([
                server.close().catch(() => {}),
                new Promise((r) => setTimeout(r, 2500)),
            ]).then(() => { discord.destroy(); app.exit(0); });
            return;
        }
        discord.destroy();
    });
    app.on('window-all-closed', () => app.quit());
    app.whenReady().then(start);
}
