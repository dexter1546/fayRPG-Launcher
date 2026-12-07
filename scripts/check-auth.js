// Kiadás előtti ellenőrzés: él-e a launcher hitelesítési végpontja?
// A launcher a HMAC-sémát használja a fay_launcher resource-on (a FiveM HTTP-portján):
//   GET http://<host>:<port>/<resource>/status     → elérhető, és launcherRequired === true
//   GET http://<host>:<port>/<resource>/challenge   → az auth-végpont válaszol (ad challenge-t)
const { readLimited } = require('../src/main/release-security');
const config = require('../src/config');

function resourceBase() {
    const { host, port } = config.server;
    return `http://${host}:${port}/${config.resourceName}`;
}

async function checkAuth(base = resourceBase(), fetchImpl = fetch) {
    const root = base.replace(/\/$/, '');

    const statusRes = await fetchImpl(`${root}/status`, { redirect: 'error', signal: AbortSignal.timeout(10000) });
    const status = JSON.parse((await readLimited(statusRes, 1024 * 1024)).toString('utf8'));
    if (status.launcherRequired !== true) {
        throw new Error('A szerveren a launcher nem kötelező (Config.RequireLauncher=false), vagy nem a fay_launcher resource válaszol.');
    }

    const chRes = await fetchImpl(`${root}/challenge`, { redirect: 'error', signal: AbortSignal.timeout(10000) });
    const challenge = JSON.parse((await readLimited(chRes, 1024 * 1024)).toString('utf8'));
    if (typeof challenge.challenge !== 'string' || !challenge.challenge) {
        throw new Error('A /challenge végpont nem adott vissza érvényes kódot.');
    }
    return true;
}

if (require.main === module) {
    checkAuth()
        .then(() => console.log(`Hitelesítési végpont OK: ${resourceBase()}`))
        .catch((error) => { console.error(`Auth check failed: ${error.message}${error.cause?.code ? ` (${error.cause.code})` : ''}`); process.exitCode = 1; });
}
module.exports = { checkAuth };
