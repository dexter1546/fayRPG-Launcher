// Szerver-státusz lekérdezése + launcher-azonosítás a fay_launcher resource felé.
//
// HTTPS session protocol v2. No shared client secret; see SECURITY.md for server requirements.
const { EventEmitter } = require('events');
const crypto = require('crypto');
const { app } = require('electron');
const { fetchJson } = require('./http');
const hwid = require('./hwid');

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

class ServerLink extends EventEmitter {
    constructor(config, log) {
        super();
        this.config = config;
        this.log = log;
        this.base = `http://${config.server.host}:${config.server.port}`;
        this.resourceBase = `${this.base}/${config.resourceName}`;
        this.machineId = null;         // a gép hardver-azonosítója (init() tölti fel)
        this.strongHwid = false;       // true, ha valódi hardveradatból (nem gép+user fallback)
        this.status = { online: null };        // null = még nem tudjuk
        this.skipResourceUntil = 0;
        this.polling = null;
        this.session = null;
        this.authEpoch = 0;
        this.integrity = null;     // játék közben észlelt tiltott eszközök (a main tölti fel)
        this.tpm = null;           // { present, version } — az indítás előtti TPM-ellenőrzés eredménye
        this.modules = null;       // a FiveM-folyamatba betöltött ismeretlen (aláíratlan) DLL-ek nevei
        this.mods = null;          // { hash, count } — a FiveM.app\mods ujjlenyomata (null = nincs mods)
        this.kernelHwid = null;    // a kernel által olvasott SMBIOS UUID-ból képzett, nem user-mode-ból hamisítható azonosító
        this.hwidAttest = null;    // { verdict, reason? } — kernel vs user-mode HWID kereszt-ellenőrzés eredménye
    }

    // A HWID lekérdezése (WMI) lassabb, ezért külön, async. Memoizált: többszöri hívás egyszer számol.
    init() {
        if (!this.ready) {
            this.ready = hwid.compute().then(({ serial, strong, source, identityScheme, componentSchema, components }) => {
                this.machineId = serial;
                this.strongHwid = strong;
                this.hwidSource = source;
                this.hwidEvidence = { algorithm: 1, source, strong, identityScheme: identityScheme || `${source}-v1`, componentSchema: componentSchema || 2, components: components || {} };
                this.log.info(`HWID elkészült (${strong ? 'hardver' : 'fallback'}; ${source})`);
                return serial;
            });
        }
        return this.ready;
    }

    start() {
        this.poll();
        setInterval(() => this.poll(), this.config.intervals.statusMs);
    }

    poll() {
        if (!this.polling) {
            this.polling = this.fetchStatus()
                .then((status) => {
                    this.status = status;
                    this.emit('status', status);
                    return status;
                })
                .finally(() => { this.polling = null; });
        }
        return this.polling;
    }

    async fetchStatus() {
        const checkedAt = Date.now();

        // 1) fay_launcher resource: játékosszám + várólista
        if (checkedAt >= this.skipResourceUntil) {
            const t0 = performance.now();
            try {
                const d = await fetchJson(`${this.resourceBase}/status`, { timeout: 4000 });
                return {
                    online: true,
                    players: num(d.players),
                    maxPlayers: num(d.maxPlayers),
                    queue: d.queue == null ? null : num(d.queue),
                    ping: Math.round(performance.now() - t0),
                    checkedAt,
                };
            } catch (e) {
                // nincs HTTP-válasz → a szerver nem elérhető, a második kérés is csak időt húzna
                if (!e.status) return { online: false, checkedAt };
                // a resource nem fut (404) → 5 percig a beépített végpontot használjuk
                this.skipResourceUntil = checkedAt + 5 * 60 * 1000;
            }
        }

        // 2) FiveM beépített végpont
        const t0 = performance.now();
        try {
            const d = await fetchJson(`${this.base}/dynamic.json`, { timeout: 4000 });
            return {
                online: true,
                players: num(d.clients),
                maxPlayers: num(d.sv_maxclients),
                queue: null,
                ping: Math.round(performance.now() - t0),
                checkedAt,
            };
        } catch {
            return { online: false, checkedAt };
        }
    }

    // Launcher-azonosítás a fay_launcher resource felé (challenge + HMAC-SHA256 a megosztott titokkal).
    // kind: 'handshake' (Játék gomb) vagy 'heartbeat' (játék közben percenként).
    // Az aláírás: HMAC(Config.Secret, "<kind>|<challenge>|<verzió>|<gépazonosító>") — a titok sosem megy át a hálózaton.
    async identify(kind) {
        if (!['handshake', 'heartbeat'].includes(kind)) return { ok: false, code: 'UNSUPPORTED', message: 'Nem támogatott művelet.' };
        const secret = this.config.auth.secret;
        if (!secret) throw new Error('Hiányzik a megosztott titok (config.js → auth.secret).');
        if (kind === 'handshake') { this.session = null; this.authEpoch++; }
        const epoch = this.authEpoch;
        await this.init();
        if (kind === 'heartbeat' && (!this.session || this.session.expiresAt <= Date.now())) {
            this.session = null;
            return { ok: false, code: 'SESSION_EXPIRED', message: 'A munkamenet lejárt.' };
        }

        // 1) egyszer használható challenge a resource-tól
        let challenge;
        try {
            const c = await fetchJson(`${this.resourceBase}/challenge`, { timeout: 5000 });
            challenge = c && c.challenge;
            if (typeof challenge !== 'string' || !challenge) throw new Error('Nincs challenge a válaszban.');
        } catch (error) {
            if (epoch !== this.authEpoch) return { ok: true, stale: true };
            throw error;
        }

        // 2) aláírás + (ha van) integritás-lelet
        const v = app.getVersion();
        const mid = this.machineId;
        const sig = crypto.createHmac('sha256', secret).update([kind, challenge, v, mid].join('|')).digest('hex');
        const body = { challenge, v, mid, sig };
        if (Array.isArray(this.integrity) && this.integrity.length) body.integrity = this.integrity.slice(0, 20);
        if (Array.isArray(this.modules) && this.modules.length) body.modules = this.modules.slice(0, 10);
        if (this.mods) body.mods = { hash: this.mods.hash, count: this.mods.count };
        if (this.tpm) body.tpm = { present: this.tpm.present === true, version: Number(this.tpm.version) || 0 };
        if (this.kernelHwid) body.kernelHwid = this.kernelHwid;
        if (this.hwidAttest) body.hwidAttest = this.hwidAttest;

        // 3) kézfogás / életjel
        let response;
        try {
            response = await fetchJson(`${this.resourceBase}/${kind}`, { method: 'POST', body, timeout: 5000 });
        } catch (error) {
            if (epoch !== this.authEpoch) return { ok: true, stale: true };
            if (error.status === 401 || error.status === 403) {
                this.session = null;
                return { ok: false, code: 'AUTH_REJECTED', message: 'A szerver visszavonta a hitelesítést.' };
            }
            throw error;
        }
        if (epoch !== this.authEpoch) return { ok: true, stale: true };
        if (!response || typeof response.ok !== 'boolean') throw new Error('Érvénytelen hitelesítési válasz.');
        if (!response.ok) { this.session = null; return response; }

        const ttlMs = (Number(response.ttl) > 0 ? Number(response.ttl) : 600) * 1000;
        this.session = { serial: response.serial || mid, expiresAt: Date.now() + ttlMs };
        return { ok: true, serial: response.serial || mid, requireLauncher: response.requireLauncher === true };
    }

    // Az RPF-mérce a szerverről: { files: { "x64a.rpf": <bájt>, ... } }. Hiba / nincs végpont → null (az ellenőrzés kimarad).
    async fetchRpfBaseline() {
        try { return await fetchJson(`${this.resourceBase}/rpf`, { timeout: 4000 }); } catch { return null; }
    }

    // Bezárás-jel kilépéskor: a szerver erre AZONNAL kirúgja a bent lévő játékost (nincs időtúllépés-várás).
    // "Best effort": rövid időkorlát, és ha bármi hibázik, csendben elnyeljük (a kilépést nem blokkolhatja).
    async close() {
        const secret = this.config.auth.secret;
        if (!secret || !this.machineId || !this.session) return;
        try {
            const c = await fetchJson(`${this.resourceBase}/challenge`, { timeout: 2000 });
            const challenge = c && c.challenge;
            if (typeof challenge !== 'string' || !challenge) return;
            const v = app.getVersion();
            const mid = this.machineId;
            const sig = crypto.createHmac('sha256', secret).update(['close', challenge, v, mid].join('|')).digest('hex');
            await fetchJson(`${this.resourceBase}/close`, { method: 'POST', body: { challenge, v, mid, sig }, timeout: 2000 });
        } catch { /* a kilépést nem blokkolhatja */ }
    }
}

module.exports = { ServerLink };
