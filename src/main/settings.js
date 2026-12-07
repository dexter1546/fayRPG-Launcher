// A játékos saját beállításai: %APPDATA%/fayRPG/settings.json
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const DEFAULTS = {
    fivemPath: '',            // üres = automatikus felismerés
    afterLaunch: 'tray',      // 'tray' | 'minimize' | 'keep' — mi történjen a launcherrel a játék indítása után
    autostart: false,         // induljon-e a Windows-zal
    termsAcceptedAt: null,    // mikor fogadta el a szabályzatot (ISO dátum)
};

const VALIDATORS = {
    fivemPath: (v) => typeof v === 'string',
    afterLaunch: (v) => ['tray', 'minimize', 'keep'].includes(v),
    autostart: (v) => typeof v === 'boolean',
    termsAcceptedAt: (v) => v === null || typeof v === 'string',
};

let file = null;
let data = { ...DEFAULTS };

function load() {
    file = path.join(app.getPath('userData'), 'settings.json');
    try {
        const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
        for (const key of Object.keys(DEFAULTS)) {
            if (key in raw && VALIDATORS[key](raw[key])) data[key] = raw[key];
        }
    } catch { /* első indítás vagy sérült fájl → alapértékek */ }
    return data;
}

function save() {
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, file);
}

function set(key, value) {
    if (!(key in DEFAULTS)) throw new Error(`Ismeretlen beállítás: ${key}`);
    if (!VALIDATORS[key](value)) throw new Error(`Érvénytelen érték: ${key}`);
    data[key] = value;
    save();
    return data;
}

module.exports = { load, set, get: () => data };
