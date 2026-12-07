// Játék közbeni képernyőképek + a fay_mobile telefon-kamera fotóinak mentése.
//
//  - Print Screen (amíg a FiveM fut)      → C:\ProgramData\fayRPG\screenshots
//  - fay_mobile telefon-kamera fotói      → C:\ProgramData\fayRPG\screenshots\mobile
//    (fejlesztéskor: a launcher userData mappája alatt)
//
// A telefon fotóját a fay_mobile a launcher helyi (loopback) fogadójára küldi:
//   POST http://127.0.0.1:<localPort>/mobile   törzs: data:image/...;base64,...
// A szerver csak a 127.0.0.1-re figyel, tehát kívülről nem érhető el.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { app, globalShortcut, desktopCapturer, screen } = require('electron');

const KEY = 'PrintScreen';
// a runtime.configure() már lefutott (main.js eleje); ha nem (pl. teszt), a userData alá megy
const runtimePaths = require('./runtime').paths();
const DIR = runtimePaths ? runtimePaths.screenshots : path.join(app.getPath('userData'), 'screenshots');
const MOBILE_DIR = path.join(DIR, 'mobile');
const MAX_UPLOAD = 16 * 1024 * 1024;   // max 16 MB egy fotó

let log = null;
let active = false;
let busy = false;
let server = null;

const pad = (n) => String(n).padStart(2, '0');

function stamp() {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

function uniquePath(dir, base, ext) {
    let name = `${base}.${ext}`;
    for (let i = 2; fs.existsSync(path.join(dir, name)); i++) name = `${base}_${i}.${ext}`;
    return path.join(dir, name);
}

// ── Print Screen → teljes képernyő ───────────────────────────────────────────
async function capture() {
    if (busy) return;
    busy = true;
    try {
        const display = screen.getPrimaryDisplay();
        const size = {
            width: Math.round(display.size.width * display.scaleFactor),
            height: Math.round(display.size.height * display.scaleFactor),
        };
        const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
        const src = sources.find((s) => String(s.display_id) === String(display.id)) || sources[0];
        if (!src || src.thumbnail.isEmpty()) throw new Error('üres kép');
        fs.mkdirSync(DIR, { recursive: true });
        const file = uniquePath(DIR, `fayRPG_${stamp()}`, 'png');
        fs.writeFileSync(file, src.thumbnail.toPNG());
        log.info(`képernyőkép: ${file}`);
    } catch (e) {
        log.warn(`képernyőkép sikertelen: ${e.message}`);
    } finally {
        busy = false;
    }
}

// ── fay_mobile telefon-kamera → screenshots\mobile ──────────────────────────
// data:image/png;base64,... (vagy jpeg) → Buffer + kiterjesztés; érvénytelen → null
function decodeImage(body) {
    const m = /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=]+)$/.exec(body.trim());
    if (!m) return null;
    let buf;
    try { buf = Buffer.from(m[2], 'base64'); } catch { return null; }
    const isPng = buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    const isJpg = buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    if (!isPng && !isJpg) return null;   // a magic byte-oknak egyezniük kell
    return { buf, ext: isPng ? 'png' : 'jpg' };
}

function saveMobile(body) {
    const img = decodeImage(body);
    if (!img) { log.warn('mobil-fotó: érvénytelen képadat'); return false; }
    fs.mkdirSync(MOBILE_DIR, { recursive: true });
    const file = uniquePath(MOBILE_DIR, `fayRPG_mobile_${stamp()}`, img.ext);
    fs.writeFileSync(file, img.buf);
    log.info(`mobil-fotó: ${file}`);
    return true;
}

function startLocalServer(port) {
    if (!port) return;
    server = http.createServer((req, res) => {
        if (req.method !== 'POST' || req.url !== '/mobile') { res.writeHead(404); return res.end(); }
        let size = 0;
        const chunks = [];
        req.on('data', (c) => {
            size += c.length;
            if (size > MAX_UPLOAD) { res.writeHead(413); res.end(); req.destroy(); return; }
            chunks.push(c);
        });
        req.on('end', () => {
            let ok = false;
            try { ok = saveMobile(Buffer.concat(chunks).toString('utf8')); } catch (e) { log.warn(`mobil-fotó: ${e.message}`); }
            res.writeHead(ok ? 200 : 400);
            res.end();
        });
        req.on('error', () => { try { res.writeHead(400); res.end(); } catch {} });
    });
    server.on('error', (e) => log.warn(`helyi fogadó (${port}) nem indult: ${e.message}`));
    server.listen(port, '127.0.0.1', () => log.info(`helyi fogadó: 127.0.0.1:${port}`));
}

function init(logger, { localPort } = {}) {
    log = logger;
    startLocalServer(localPort);
}

// játék indulásakor / leállásakor hívjuk (a Print Screen gomb csak játék közben a miénk)
function setActive(on) {
    if (on === active) return;
    active = on;
    if (on) {
        if (!globalShortcut.register(KEY, capture)) log.warn(`a ${KEY} gomb foglalt, a képernyőkép nem működik`);
    } else {
        globalShortcut.unregister(KEY);
    }
}

module.exports = { DIR, MOBILE_DIR, init, setActive, capture };
