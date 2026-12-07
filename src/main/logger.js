// Egyszerű fájl-napló: %APPDATA%/fayRPG/logs/launcher.log (1 MB fölött .old-ra forgatva).
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const MAX_SIZE = 1024 * 1024;
let file = null;

function stamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function write(level, msg) {
    const line = `[${stamp()}] [${level}] ${msg}\n`;
    if (!app.isPackaged) process.stdout.write(line);
    if (!file) return;
    try { fs.appendFileSync(file, line); } catch { /* a napló hibája sosem állíthatja meg a launchert */ }
}

function init() {
    const dir = path.join(app.getPath('userData'), 'logs');
    fs.mkdirSync(dir, { recursive: true });
    file = path.join(dir, 'launcher.log');
    try {
        if (fs.statSync(file).size > MAX_SIZE) fs.renameSync(file, file + '.old');
    } catch { /* még nincs napló */ }
    write('INFO', `----- fayRPG ${app.getVersion()} indul -----`);
}

module.exports = {
    init,
    dir: () => (file ? path.dirname(file) : null),
    info: (msg) => write('INFO', msg),
    warn: (msg) => write('WARN', msg),
    error: (msg) => write('ERROR', msg),
};
