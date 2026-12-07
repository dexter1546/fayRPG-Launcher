// Kód-aláírás Azure Trusted Signinggel (signtool + Azure.CodeSigning dlib + metadata.json).
//
// Hitelesítés a dlib DefaultAzureCredential-jével — két mód, a sign.env alapján:
//   • SAJÁT FIÓK:      nincs AZURE_CLIENT_SECRET → Azure CLI (`az login`) credentialt használ.
//   • SERVICE PRINCIPAL: AZURE_TENANT_ID + AZURE_CLIENT_ID + AZURE_CLIENT_SECRET megadva.
// A konfiguráció a projekt-gyökér sign.env fájljából jön (git-ignorált) — SOHA nem a kódból.
//
// Ha a sign.env nincs kitöltve, az aláírás CSENDBEN kimarad (a build attól még lefut, csak aláíratlan lesz).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const DLIB = path.join(__dirname, '..', 'tools', 'trusted-signing', 'Azure.CodeSigning.Dlib.dll');

function loadEnv() {
    const env = { ...process.env };
    const file = path.join(__dirname, '..', 'sign.env');
    if (fs.existsSync(file)) {
        for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
            if (/^\s*#/.test(line)) continue;
            const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
            if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
        }
    }
    return env;
}

function signtoolPath() {
    const base = path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Windows Kits', '10', 'bin');
    try {
        const ver = fs.readdirSync(base).filter((d) => d.startsWith('10.')).sort().reverse();
        for (const v of ver) {
            const p = path.join(base, v, 'x64', 'signtool.exe');
            if (fs.existsSync(p)) return p;
        }
    } catch { /* nincs SDK */ }
    return 'signtool.exe';
}

// Aláírja a megadott exe-ket. Visszaad: true = aláírva, false = kihagyva (nincs beállítva).
function signFiles(files) {
    const env = loadEnv();
    const need = ['TS_ENDPOINT', 'TS_ACCOUNT', 'TS_CERT_PROFILE'];
    const missing = need.filter((k) => !env[k]);
    if (missing.length) {
        console.log(`  aláírás KIHAGYVA (hiányzik: ${missing.join(', ')}) — lásd sign.env.example`);
        return false;
    }
    if (!fs.existsSync(DLIB)) {
        console.log('  aláírás KIHAGYVA: hiányzik a Trusted Signing dlib (tools/trusted-signing)');
        return false;
    }
    if (files.some((f) => !fs.existsSync(f))) throw new Error('A required signing input is missing.');
    const existing = files;

    // a dlib ebből tudja, melyik accountba/profilba írjon alá. Csak a környezeti (service principal) és az
    // Azure CLI hitelesítést engedjük: így soha nem dob fel böngészős bejelentkező ablakot (rossz tenanttal).
    const meta = {
        Endpoint: env.TS_ENDPOINT,
        CodeSigningAccountName: env.TS_ACCOUNT,
        CertificateProfileName: env.TS_CERT_PROFILE,
        ExcludeCredentials: [
            'ManagedIdentityCredential', 'WorkloadIdentityCredential', 'SharedTokenCacheCredential',
            'VisualStudioCredential', 'VisualStudioCodeCredential', 'AzurePowerShellCredential',
            'AzureDeveloperCliCredential', 'InteractiveBrowserCredential',
        ],
    };
    const metaPath = path.join(os.tmpdir(), 'fayrpg-ts-metadata.json');
    fs.writeFileSync(metaPath, JSON.stringify(meta));

    // A dlib DefaultAzureCredential-je ezeket olvassa: ha mindhárom AZURE_* megvan → service principal,
    // különben Azure CLI (`az login`). A tenantot mindig megadjuk, hogy a CLI-token is a jó tenantból jöjjön.
    const childEnv = { ...process.env };
    const tenant = env.AZURE_TENANT_ID || env.TS_TENANT_ID;
    if (tenant) childEnv.AZURE_TENANT_ID = tenant;
    if (env.AZURE_CLIENT_ID) childEnv.AZURE_CLIENT_ID = env.AZURE_CLIENT_ID;
    if (env.AZURE_CLIENT_SECRET) childEnv.AZURE_CLIENT_SECRET = env.AZURE_CLIENT_SECRET;
    // ha a terminál az Azure CLI telepítése előtt nyílt, az `az` még nincs a PATH-on → hozzáadjuk
    for (const dir of [
        path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft SDKs', 'Azure', 'CLI2', 'wbin'),
        path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft SDKs', 'Azure', 'CLI2', 'wbin'),
    ]) {
        if (fs.existsSync(dir) && !(childEnv.PATH || childEnv.Path || '').includes(dir)) {
            childEnv.PATH = `${childEnv.PATH || childEnv.Path || ''};${dir}`;
        }
    }

    const args = [
        'sign', '/v',
        '/fd', 'SHA256',
        '/tr', env.SIGN_TIMESTAMP_URL || 'http://timestamp.acs.microsoft.com',
        '/td', 'SHA256',
        '/dlib', DLIB,
        '/dmdf', metaPath,
        ...existing,
    ];
    console.log(`  aláírás (${existing.length} fájl, Trusted Signing)...`);
    try {
        execFileSync(signtoolPath(), args, { stdio: 'inherit', env: childEnv });
        for (const file of existing) execFileSync(signtoolPath(), ['verify', '/pa', '/all', file], { stdio: 'inherit' });
        return true;
    } finally {
        try { fs.unlinkSync(metaPath); } catch { /* nem kritikus */ }
    }
}

module.exports = { signFiles };
