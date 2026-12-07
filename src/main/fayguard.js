const { EventEmitter } = require('events');
const { spawn } = require('child_process');

// The kernel project exposes an audit port. These observations are not a ban
// decision or proof that the original SeeRPG protocol has been restored.
class FayGuardMonitor extends EventEmitter {
    constructor(executable, options = {}) {
        super();
        this.executable = executable;
        this.spawn = options.spawn || spawn;
        this.retryMs = options.retryMs || 5000;
        this.generation = 0;
        this.child = null;
        this.timer = null;
        this.running = false;
        this.state = { state: 'idle', auditOnly: true };
    }

    status(state, extra = {}) {
        this.state = { state, auditOnly: true, ...extra };
        this.emit('status', this.state);
    }

    start() {
        if (this.running) return;
        this.running = true;
        const generation = ++this.generation;
        this.open(generation);
    }

    open(generation) {
        if (!this.running || generation !== this.generation) return;
        this.status('connecting');
        let child;
        try {
            child = this.spawn(this.executable, ['watch-game'], {
                windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
            });
        } catch (error) {
            this.status('unavailable', { code: error.code || 'CLIENT_START_FAILED' });
            this.schedule(generation);
            return;
        }
        this.child = child;
        child.stdout.setEncoding('utf8');
        let buffer = '';
        let failed = false;
        let lastSequence = 0;
        let session = null;
        let targetPid = null;
        const current = () => this.running && generation === this.generation && child === this.child;
        const reject = (code) => {
            if (!current() || failed) return;
            failed = true;
            this.status('unavailable', { code });
            child.stdin.end();
            child.kill();
        };
        child.stdin.on('error', () => {});
        child.stdout.on('data', (chunk) => {
            if (!current() || failed) return;
            buffer += chunk.toString('utf8');
            if (Buffer.byteLength(buffer, 'utf8') > 128 * 1024) return reject('INVALID_CLIENT_OUTPUT');
            let newline;
            while ((newline = buffer.indexOf('\n')) !== -1) {
                const line = buffer.slice(0, newline).trim();
                buffer = buffer.slice(newline + 1);
                if (!line) continue;
                let message;
                try { message = JSON.parse(line); } catch { return reject('INVALID_CLIENT_OUTPUT'); }
                if (!message || typeof message !== 'object') return reject('INVALID_CLIENT_OUTPUT');
                if (message.type === 'error') {
                    failed = true;
                    this.status(message.code === 'GAME_NOT_FOUND' ? 'waiting-game' : 'unavailable', {
                        code: message.code === 'GAME_NOT_FOUND' ? message.code : 'DRIVER_CONNECT_FAILED',
                        ...(typeof message.hresult === 'string' ? { hresult: message.hresult } : {}),
                    });
                    return;
                } else if (message.type === 'state') {
                    const smbiosUuidRaw = typeof message.smbiosUuidRaw === 'string' ? message.smbiosUuidRaw : null;
                    if (session !== null || !Number.isSafeInteger(message.session) || message.session < 1
                        || !Number.isInteger(message.pid) || message.pid < 1 || message.pid > 0xffffffff
                        || message.auditOnly !== true || !Number.isInteger(message.capabilities)
                        || (smbiosUuidRaw !== null && !/^[0-9a-f]{32}$/i.test(smbiosUuidRaw))) return reject('INVALID_CLIENT_STATE');
                    session = message.session;
                    targetPid = message.pid;
                    this.status('monitoring', { pid: message.pid, session, capabilities: message.capabilities, smbiosUuidRaw });
                } else if (message.type === 'event') {
                    if (session === null || !Number.isSafeInteger(message.sequence) || message.sequence <= lastSequence
                        || ![1, 2, 3, 4].includes(message.kind) || !Number.isInteger(message.pid)
                        || (message.path !== null && typeof message.path !== 'string')) return reject('INVALID_CLIENT_EVENT');
                    lastSequence = message.sequence;
                    this.emit('observation', message);
                } else if (message.type === 'signature') {
                    if (session === null || !Number.isSafeInteger(message.sequence) || message.sequence < 1 || message.sequence > lastSequence
                        || message.pid !== targetPid || typeof message.path !== 'string' || message.path.length > 32768
                        || !['trusted', 'unsigned', 'invalid', 'revoked', 'expired', 'untrusted', 'unverified', 'unavailable', 'skipped'].includes(message.result)
                        || !['embedded', 'catalog', 'none'].includes(message.source) || !/^0x[0-9a-f]{8}$/i.test(message.status)
                        || message.offline !== true) return reject('INVALID_SIGNATURE_RESULT');
                    this.emit('signature', message);
                } else if (message.type === 'gap' && session !== null && Number.isSafeInteger(message.lost) && message.lost > 0) {
                    this.emit('gap', { lost: message.lost });
                } else return reject('INVALID_CLIENT_OUTPUT');
            }
        });
        child.stderr.on('data', () => {});
        child.once('error', (error) => {
            if (!current()) return;
            failed = true;
            this.status('unavailable', { code: error.code || 'CLIENT_START_FAILED' });
        });
        child.once('close', () => {
            if (!current()) return;
            this.child = null;
            if (!failed) this.status('waiting-game');
            this.schedule(generation);
        });
    }

    schedule(generation) {
        if (!this.running || generation !== this.generation) return;
        this.timer = setTimeout(() => { this.timer = null; this.open(generation); }, this.retryMs);
        this.timer.unref?.();
    }

    stop() {
        this.running = false;
        ++this.generation;
        clearTimeout(this.timer);
        this.timer = null;
        const child = this.child;
        this.child = null;
        if (child) {
            child.stdin.end();
            const timeout = setTimeout(() => child.kill(), 2000);
            timeout.unref?.();
            child.once('close', () => clearTimeout(timeout));
        }
        this.status('idle');
    }
}

// One-shot driver identity query (no game needed): spawn the client in `query`
// mode, read the state line, resolve { smbiosUuidRaw, capabilities } or null.
function queryIdentity(executable, options = {}) {
    const spawnFn = options.spawn || spawn;
    return new Promise((resolve) => {
        let child;
        try { child = spawnFn(executable, ['query'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); }
        catch { return resolve(null); }
        let out = '';
        const timer = setTimeout(() => { try { child.kill(); } catch { /* már kilépett */ } }, options.timeoutMs || 8000);
        timer.unref?.();
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (chunk) => { out += chunk; if (out.length > 64 * 1024) { try { child.kill(); } catch { /* */ } } });
        child.once('error', () => { clearTimeout(timer); resolve(null); });
        child.once('close', () => {
            clearTimeout(timer);
            for (const raw of out.split('\n')) {
                const line = raw.trim();
                if (!line) continue;
                let message;
                try { message = JSON.parse(line); } catch { continue; }
                if (message && message.type === 'state' && message.auditOnly === true) {
                    const uuid = typeof message.smbiosUuidRaw === 'string' && /^[0-9a-f]{32}$/i.test(message.smbiosUuidRaw)
                        ? message.smbiosUuidRaw : null;
                    return resolve({ smbiosUuidRaw: uuid, capabilities: Number.isInteger(message.capabilities) ? message.capabilities : 0 });
                }
                if (message && message.type === 'error') return resolve({ error: message.code || 'DRIVER_CONNECT_FAILED' });
            }
            resolve(null);
        });
    });
}

module.exports = { FayGuardMonitor, queryIdentity };
