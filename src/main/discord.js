// Discord Rich Presence: a játékos Discord-profilján megjelenik, hogy a fayRPG-t használja
// (logó, szöveg, eltelt idő, játékosszám, gombok). A Discord-klienssel annak helyi IPC-csatornáján
// beszélünk (named pipe) — nincs hozzá külső csomag, és ha a Discord nem fut, csak csendben kivár.
//
// Kell hozzá egy Discord-alkalmazás (discord.com/developers/applications) az Application ID-ért,
// és egy feltöltött logó (Rich Presence → Art Assets) a config.discord.largeImage kulccsal.
const net = require('net');
const crypto = require('crypto');

const OP_HANDSHAKE = 0, OP_FRAME = 1, OP_PING = 3, OP_PONG = 4;

let cfg = null;
let log = null;
let sock = null;
let ready = false;
let buf = Buffer.alloc(0);
let current = null;      // a legutóbb beállítandó activity
let retryMs = 5000;
let stopped = false;

const pipePath = (i) => `\\\\?\\pipe\\discord-ipc-${i}`;

function encode(op, data) {
    const body = Buffer.from(JSON.stringify(data), 'utf8');
    const head = Buffer.alloc(8);
    head.writeInt32LE(op, 0);
    head.writeInt32LE(body.length, 4);
    return Buffer.concat([head, body]);
}

function write(op, data) {
    if (sock && sock.writable) {
        try { sock.write(encode(op, data)); } catch { /* a close majd újracsatlakoztat */ }
    }
}

function pushActivity() {
    if (!ready) return;
    write(OP_FRAME, {
        cmd: 'SET_ACTIVITY',
        args: { pid: process.pid, activity: current || undefined },
        nonce: crypto.randomUUID(),
    });
}

function onData(chunk) {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 8) {
        const op = buf.readInt32LE(0);
        const len = buf.readInt32LE(4);
        if (buf.length < 8 + len) break;
        let payload = null;
        try { payload = JSON.parse(buf.slice(8, 8 + len).toString('utf8')); } catch { /* nem kritikus */ }
        buf = buf.slice(8 + len);
        if (op === OP_PING) { write(OP_PONG, payload); continue; }
        if (op === 2) { if (payload && payload.message) log.warn(`[discord] ${payload.message}`); continue; }   // CLOSE (pl. hibás Client ID)
        if (op === OP_FRAME && payload && payload.evt === 'READY') {
            ready = true;
            retryMs = 5000;
            log.info('[discord] kapcsolódva');
            pushActivity();
        }
    }
}

function cleanup() {
    ready = false;
    buf = Buffer.alloc(0);
    if (sock) { sock.removeAllListeners(); sock.destroy(); sock = null; }
}

function scheduleReconnect() {
    cleanup();
    if (stopped) return;
    setTimeout(connect, retryMs);
    retryMs = Math.min(retryMs * 2, 60000);   // a Discord lehet, hogy nem is fut — ne pörögjünk
}

function tryPipe(i) {
    if (stopped) return;
    if (i > 9) return scheduleReconnect();   // 0..9: egyik Discord-példányt sem értük el
    const s = net.connect(pipePath(i));
    s.once('error', () => { s.destroy(); tryPipe(i + 1); });
    s.once('connect', () => {
        sock = s;
        s.on('data', onData);
        s.once('close', scheduleReconnect);
        s.on('error', () => {});
        write(OP_HANDSHAKE, { v: 1, client_id: cfg.clientId });
    });
}

function connect() {
    if (stopped) return;
    cleanup();
    tryPipe(0);
}

function init(config, logger) {
    cfg = config || {};
    log = logger;
    if (!cfg.enabled || !cfg.clientId) return;   // nincs beállítva → nem csinálunk semmit
    connect();
}

// activity: { details, state, startTimestamp, buttons:[{label,url}], smallImage, smallText } vagy null (törlés)
function setActivity(activity) {
    if (!cfg || !cfg.enabled || !cfg.clientId) return;
    current = activity ? {
        details: activity.details,
        state: activity.state,
        timestamps: activity.startTimestamp ? { start: activity.startTimestamp } : undefined,
        assets: {
            large_image: cfg.largeImage || undefined,
            large_text: activity.largeText || undefined,
            small_image: activity.smallImage || undefined,
            small_text: activity.smallText || undefined,
        },
        buttons: activity.buttons && activity.buttons.length ? activity.buttons.slice(0, 2) : undefined,
    } : null;
    pushActivity();
}

function destroy() {
    stopped = true;
    cleanup();
}

module.exports = { init, setActivity, destroy };
