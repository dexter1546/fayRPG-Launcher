// RPF-mérce készítése a szerver-oldali ellenőrzéshez.
//
//   node scripts/rpf-baseline.js [kimenet.json] [GTA-mappa]
//
// Egy TISZTA (módosítatlan, Rockstar/Steam által ellenőrzött) GTA V telepítésből kiolvassa az .rpf fájlok méretét,
// és kiír egy rpf.json-t. Ezt másold a szerver fay_launcher resource mappájába (rpf.json) — a launcher a /rpf
// végponton húzza le, és indításkor összeveti a játékos GTA-mappájával. Eltérés / hiányzó fájl → a játék nem indul.
//
// FIGYELEM:
//   • A mérce a játék VERZIÓJÁHOZ tartozik (Legacy / Enhanced, build). Rockstar-frissítés után új rpf.json kell,
//     különben minden frissített játékos hamis riasztást kap. Ezért a mércét a szerveren tartjuk, nem a launcherben.
//   • Csak tiszta telepítésből készítsd! Ha a saját (modolt) gépedről készíted, a módosított fájlok lesznek a "normális".
//   • Méret-alapú ellenőrzés: az azonos méretű, de átírt fájlt nem veszi észre (a hash gigabájtokat olvasna).
const fs = require('fs');
const path = require('path');
const integrity = require('../src/main/integrity');

(async () => {
    const out = path.resolve(process.argv[2] || 'rpf.json');
    let gta = process.argv[3];
    if (!gta) {
        const exe = path.join(process.env.LOCALAPPDATA || '', 'FiveM', 'FiveM.exe');
        gta = await integrity.gtaPath(exe);
    }
    if (!gta || !fs.existsSync(gta)) { console.error('Nem találom a GTA V mappát. Add meg: node scripts/rpf-baseline.js rpf.json "D:\\Games\\Grand Theft Auto V"'); process.exit(1); }

    const files = await integrity.listRpf(gta);
    const names = Object.keys(files).sort();
    if (!names.length) { console.error(`Nincs .rpf fájl itt: ${gta}`); process.exit(1); }

    const mods = ['mods', 'dinput8.dll', 'ScriptHookV.dll'].filter((n) => fs.existsSync(path.join(gta, n)));
    if (mods.length) console.warn(`Figyelem: a GTA-mappában mod-jelek vannak (${mods.join(', ')}). Biztos, hogy tiszta telepítésből készítesz mércét?`);

    const sorted = Object.fromEntries(names.map((n) => [n, files[n]]));
    fs.writeFileSync(out, JSON.stringify({ generated: new Date().toISOString(), gta: path.basename(gta), files: sorted }, null, 1) + '\n');
    console.log(`${names.length} RPF → ${out}\nMásold a szerver fay_launcher resource mappájába (rpf.json), majd: restart fay_launcher`);
})();
