// Build-időben elhomályosítja a kiadott launcher JS-ét: a `src/`-ből egy `build/` másolatot készít, amiben
// a .js fájlok át vannak alakítva (átnevezett azonosítók, base64-es string-tömb, vezérlésfolyam-szétaprózás).
// A KIADOTT (electron-builder-rel csomagolt) app ebből a `build/`-ból épül, nem a `src/`-ből — így aki
// kibontja az app.asar-t, nem talál közvetlenül olvasható forrást benne (pl. a config.js HMAC-titkát).
//
// FONTOS, amit tudnod kell:
//   - Ez ELHOMÁLYOSÍTÁS, NEM titkosítás. A kódnak a futtatáshoz úgyis sima JS-ként kell lefutnia a gépen,
//     ezért egy elszánt, hozzáértő támadó mindig visszafejtheti (debuggerrel, futásidejű logolással stb.).
//     Ez csak felemeli a lécet a gyors, alkalmi kibontás ellen, nem helyettesíti a szerver-oldali védelmet
//     (HWID-kötés, HMAC-kézfogás, kick stb.) — azok maradnak a valódi védelmi vonal.
//   - Fejlesztéskor (`npm start` / scripts/dev.js) továbbra is a `src/`-ből fut minden, OLVASHATÓAN.
//     Csak a KIADOTT build (electron-builder → dist/win-unpacked) megy át ezen a lépésen.
//   - A seed FIX (lásd lent), hogy ugyanabból a forrásból mindig ugyanaz a kimenet készüljön — enélkül a
//     publish.js "stale packaged source" ellenőrzése minden buildnél hamisan ütne (mert az obfuszkátor
//     véletlen azonosítókat generálna).
const fs = require('fs');
const path = require('path');
const JavaScriptObfuscator = require('javascript-obfuscator');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const OUT = path.join(ROOT, 'build');

const BASE_OPTS = {
    seed: 1337,            // fix seed → determinisztikus kimenet (lásd fent)
    compact: true,
    controlFlowFlattening: true,
    controlFlowFlatteningThreshold: 0.4,
    deadCodeInjection: true,
    deadCodeInjectionThreshold: 0.15,
    stringArray: true,
    stringArrayEncoding: ['base64'],
    stringArrayThreshold: 1,   // MINDEN string a tömbbe kerüljön — 1-nél kisebb érték néhány stringet (pl. a
                                // HMAC-titkot) sima szövegben hagyna a kimenetben, ami pont azt törné el, amiért ez a lépés van
    identifierNamesGenerator: 'hexadecimal',
    renameGlobals: false,       // a require/module/exports és a globálisok NE sérüljenek
    selfDefending: false,       // Function-trükkök nélkül — stabilabb, és nem ütközik a renderer CSP-jével
    debugProtection: false,
    numbersToExpressions: true,
    simplify: true,
    unicodeEscapeSequence: false,
};
// A főfolyamat (main/*, config.js) teljes Node-kontextusban fut.
const NODE_OPTS = { ...BASE_OPTS, target: 'node' };
// A renderer (felület) szigorú CSP-vel (script-src 'self', nincs unsafe-eval) sandboxolt kontextusban fut;
// a preload is sandboxolt. A 'browser-no-eval' cél garantáltan nem használ eval()-t / Function-konstruktort.
const BROWSER_OPTS = { ...BASE_OPTS, target: 'browser-no-eval' };

function optionsFor(relPath) {
    const top = relPath.split(path.sep)[0];
    if (top === 'renderer' || relPath === 'preload.js') return BROWSER_OPTS;
    return NODE_OPTS;
}

function walk(dir, rel = '') {
    const out = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const r = rel ? path.join(rel, e.name) : e.name;
        if (e.isDirectory()) out.push(...walk(path.join(dir, e.name), r));
        else out.push(r);
    }
    return out.sort();
}

// outDir: hova írjon (alap: build/). A publish.js egy ideiglenes mappába is legenerálhatja, hogy a
// csomagolt app.asar tartalmát a FRISS forrásból épült, determinisztikus kimenettel vethesse össze.
function build(outDir = OUT, quiet = false) {
    fs.rmSync(outDir, { recursive: true, force: true });
    let jsCount = 0;
    for (const rel of walk(SRC)) {
        const from = path.join(SRC, rel);
        const to = path.join(outDir, rel);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        if (rel.endsWith('.js')) {
            const code = fs.readFileSync(from, 'utf8');
            const out = JavaScriptObfuscator.obfuscate(code, optionsFor(rel)).getObfuscatedCode();
            fs.writeFileSync(to, out);
            jsCount++;
        } else {
            fs.copyFileSync(from, to);
        }
    }
    if (!quiet) console.log(`Elhomályosítva: ${jsCount} JS fájl → ${path.relative(ROOT, outDir)}`);
    return outDir;
}

if (require.main === module) build();
module.exports = { build, walk, OUT, SRC };
