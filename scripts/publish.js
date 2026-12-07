// Kiadás: a lebuildelt launcherből (dist/win-unpacked) elkészíti a feltöltendő publish/launcher mappát.
//
//   publish/launcher/fayRPG.exe         az indító — ezt töltik le a játékosok
//   publish/launcher/manifest.txt       verzió + fájllista (sha256|méret|tömörített méret|útvonal)
//   publish/launcher/files/<sha>.pack   a fájlok LZMS-tömörítve (a tartalom hash-e a név)
//
// Mivel a fájlnév a tartalom hash-e, kiadáskor csak az új .pack fájlokat kell feltölteni,
// a manifest.txt-t és az indítót pedig felülírni.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const APP_DIR = path.join(ROOT, 'dist', 'win-unpacked');
const BOOTSTRAPPER = path.join(ROOT, 'native', 'bin', 'fayRPG.exe');
const OUT = path.join(ROOT, 'publish', 'launcher', require('../package.json').release.channel);
const FILES = path.join(OUT, 'files');
const { version } = require(path.join(ROOT, 'package.json'));
const { release } = require('../package.json');
const { verifyManifest } = require('../src/main/release-security');
const os = require('os');

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const privateKeyPath = process.env.FAY_MANIFEST_PRIVATE_KEY || path.join(os.homedir(), '.codex', 'keys', 'fay-launcher', 'manifest-private.pem');
const privateKey = crypto.createPrivateKey(fs.readFileSync(privateKeyPath));
const publicKey = fs.readFileSync(path.join(ROOT, 'src/security/update-public.pem'));
require('./release-config');
// A launcher a HMAC-sémát használja a fay_launcher resource-on (FiveM-port) — ellenőrizzük, hogy él és kötelező.
execFileSync(process.execPath, [path.join(__dirname, 'check-auth.js')], { stdio: 'inherit' });

// A bootstrappert NEM fordítjuk újra: az újrafordítás megváltoztatná a fayRPG.exe hash-ét, és elveszne a
// Defender-feloldás. A meglévő native/bin/fayRPG.exe-t adjuk ki. Ha a bootstrapper forrását VAGY a
// kulcsokat/kiadás-metaadatokat módosítottad, külön buildeld (native\bootstrap\build.cmd) és küldd be újra a Defendernek.
console.log('Bootstrapper: a meglévő native/bin/fayRPG.exe (nincs újrafordítás — Defender-feloldás megmarad).');

function walk(dir, rel = '') {
    const out = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) out.push(...walk(path.join(dir, e.name), r));
        else if (e.isFile()) out.push(r);
    }
    return out.sort();
}

// tömörítés az indítóval (ugyanaz a Windows Compression API, mint a kicsomagolásnál)
function pack(src, sha, added) {
    const dest = path.join(FILES, `${sha}.pack`);
    if (!fs.existsSync(dest)) {
        execFileSync(BOOTSTRAPPER, ['--pack', src, dest]);
        added.push(path.basename(dest));
    }
    return fs.statSync(dest).size;
}

if (!fs.existsSync(path.join(APP_DIR, 'fayRPG.exe'))) {
    console.error('Nincs lebuildelt launcher (dist/win-unpacked). Előbb: npx electron-builder --win --x64 --dir');
    process.exit(1);
}
if (!fs.existsSync(BOOTSTRAPPER)) {
    console.error('Nincs lefordított indító (native/bin/fayRPG.exe). Előbb: native\\bootstrap\\build.cmd');
    process.exit(1);
}

// Refuse a stale packaged app, including an old embedded secret or public key. The app is built from an
// obfuscated copy of src/ (build/, see scripts/obfuscate.js) — fix seed → regenerating it from the CURRENT
// source gives byte-identical output, so we diff against a fresh regeneration instead of raw src/.
const asar = require('@electron/asar');
const archive = path.join(APP_DIR, 'resources', 'app.asar');
const { build: buildObfuscated } = require('./obfuscate');
const verifyDir = path.join(os.tmpdir(), 'fayrpg-publish-verify');
buildObfuscated(verifyDir, true);
for (const rel of walk(verifyDir)) {
    if (!asar.extractFile(archive, path.join('build', rel)).equals(fs.readFileSync(path.join(verifyDir, rel)))) throw new Error(`Stale packaged source: ${rel}. Rebuild the Electron app.`);
}
fs.rmSync(verifyDir, { recursive: true, force: true });
const packaged = JSON.parse(asar.extractFile(archive, 'package.json').toString());
if (packaged.main !== 'build/main/main.js') throw new Error('Packaged app.asar main entry point is stale (rebuild).');
if (packaged.version !== version || JSON.stringify(packaged.release) !== JSON.stringify(release)) throw new Error('Packaged release metadata is stale.');

// Kód-aláírás (ha a sign.env be van állítva) — a hash/pack ELŐTT, hogy az aláírt fájlok kerüljenek ki.
// Ha az aláírás be van állítva, de elbukik, a kiadás LEÁLL (ne töltsünk fel véletlenül aláíratlan fájlt).
// Kifejezetten aláírás nélküli kiadás: node scripts/publish.js --no-sign
if (process.argv.includes('--no-sign')) {
    console.log('Aláírás: KIHAGYVA (--no-sign)');
} else {
    const { signFiles } = require('./sign');
    console.log('Aláírás:');
    try {
        const signed = signFiles([
            BOOTSTRAPPER,
            path.join(APP_DIR, 'fayRPG.exe'),
            path.join(APP_DIR, 'resources', 'fayhwid.exe'),
        ]);
        if (!signed) throw new Error('Authenticode signing is mandatory.');
    } catch (e) {
        console.error('\nAz aláírás NEM sikerült, a kiadás leállt (semmi nem változott a publish mappában).');
        console.error('Gyakori okok: lejárt az `az login` (futtasd újra), nincs még certificate profile,');
        console.error('vagy rossz a sign.env. Aláírás nélkül: node scripts/publish.js --no-sign');
        process.exit(1);
    }
}

fs.mkdirSync(FILES, { recursive: true });
const added = [];
const lines = [`version=${version}`, `channel=${release.channel}`, `sequence=${release.sequence}`];

const bootSha = sha256(BOOTSTRAPPER);
const bootSize = fs.statSync(BOOTSTRAPPER).size;
lines.push(`bootstrapper=${bootSha}|${bootSize}|${pack(BOOTSTRAPPER, bootSha, added)}`);

const files = walk(APP_DIR);
let total = 0;
for (const [i, rel] of files.entries()) {
    const src = path.join(APP_DIR, rel);
    const sha = sha256(src);
    const size = fs.statSync(src).size;
    process.stdout.write(`\r[${i + 1}/${files.length}] ${rel.padEnd(60).slice(0, 60)}`);
    const packed = pack(src, sha, added);
    total += packed;
    lines.push(`${sha}|${size}|${packed}|${rel}`);
}
process.stdout.write('\n');

const manifest = Buffer.from(lines.join('\n') + '\n');
const signature = crypto.sign('RSA-SHA256', manifest, { key: privateKey, padding: crypto.constants.RSA_PKCS1_PADDING });
verifyManifest(manifest, signature, release, publicKey);
const previous = path.join(OUT, 'manifest.txt');
if (fs.existsSync(previous)) {
    const old = fs.readFileSync(previous);
    const oldSequence = /^sequence=(\d+)$/m.exec(old.toString());
    if (oldSequence && Number(oldSequence[1]) >= release.sequence && !old.equals(manifest)) throw new Error('Increase release.sequence before publishing changed content.');
}
fs.writeFileSync(path.join(OUT, 'manifest.sig'), signature);
fs.writeFileSync(path.join(OUT, 'manifest.txt'), manifest);
fs.copyFileSync(BOOTSTRAPPER, path.join(OUT, 'fayRPG.exe'));
// A letöltési linkhez a csatorna-mappa fölé (publish/launcher/ → fayrpg.com/launcher/fayRPG.exe) is
// kitesszük ugyanazt az indítót, hogy az első letöltés mindig a friss bootstrappert adja.
fs.copyFileSync(BOOTSTRAPPER, path.join(OUT, '..', 'fayRPG.exe'));

// a már nem hivatkozott régi csomagok törlése a helyi mappából
// Keep old content-addressed packs: clients may still be downloading the previous manifest.

console.log(`\nVerzió: ${version}  ·  ${files.length} fájl  ·  teljes letöltés: ${(total / 1048576).toFixed(1)} MB`);
console.log(`Mappa:  ${OUT}`);
console.log('\nFeltöltendő (a szerveren a launcher/ mappába):');
console.log('  manifest.txt   (felülírni)');
console.log('  manifest.sig   (a manifesttel együtt, atomikusan aktiválni)');
console.log('  fayRPG.exe     (felülírni)');
console.log(added.length ? `  files/         ${added.length} új fájl:\n${added.map((f) => `                 ${f}`).join('\n')}` : '  files/         nincs új fájl');
