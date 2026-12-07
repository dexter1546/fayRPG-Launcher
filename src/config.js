// fayRPG — központi beállítások.
// Buildelés előtt ezeket írd át a saját szervered adataira!

// Electron alatt az app.isPackaged dönti el a fejlesztői módot; node alatt (publish/check-auth
// szkriptek) az `electron` modul csak egy útvonal-sztring, ezért ott csendben fejlesztői módra esünk.
let development = true;
try { development = !require('electron').app.isPackaged; } catch { development = true; }
module.exports = {
    server: {
        name: 'fayRPG',
        // A szerver PUBLIKUS IP-je vagy domainje (nem 0.0.0.0!) és a port a server.cfg endpoint_add_* sorából.
        // (A FAY_HOST/FAY_PORT env-változó csak fejlesztéskor írja felül — a kész buildben nincs hatása.)
        host: (development && process.env.FAY_HOST) || '94.156.37.100',
        port: (development && Number(process.env.FAY_PORT)) || 30120,
        // Opcionális cfx.re join kód (pl. 'abc123'). Ha meg van adva, a FiveM ezen keresztül csatlakozik.
        // A státuszt és a híreket ettől függetlenül a host:port címről kérjük le.
        // Ez egyezik a join.fayrpg.com átirányításával (https://cfx.re/join/bdxp6d8).
        joinCode: 'bdxp6d8',
    },

    // A szerveren futó resource neve (http://host:port/fay_launcher/...).
    // Ha nem fut, a státusz a FiveM beépített /dynamic.json végpontjára esik vissza.
    resourceName: 'fay_launcher',

    // HTTPS news endpoint. Empty means verified auth base /news, or bundled/cache fallback.
    newsUrl: '',
    newsImageOrigins: ['https://fayrpg.com'],
    externalOrigins: [],

    // HTTPS resource base implementing the v2 session contract in SECURITY.md.
    // Empty is deliberately fail-closed until the server endpoint is configured.
    auth: {
        enabled: true,
        // Megosztott HMAC-titok — PONTOSAN UGYANAZ, mint a szerver fay_launcher/config.lua → Config.Secret!
        // Ha ezt átírod, a szerveren is át kell, és a launchert újra kell buildelni.
        // (A HMAC-sémában a kliensnek alá kell írnia, ezért a titok a buildben benne van. Aki kibontja,
        //  tud kézfogást hamisítani — ettől ez a séma önmagában gyenge; a HWID-kötés ad mellé védelmet.)
        secret: '90qjm_UiGi1J-yxB84MQKufkOC8c5XxR',
        // Opcionális HTTPS hírforrás (a /news végponthoz). Üres → beépített/gyorsítótárazott hírek.
        apiBaseUrl: require('./security/auth.json').apiBaseUrl,
        graceMs: 120000,
    },

    // Üres link = a gomb nem jelenik meg.
    links: {
        discord: 'https://dc.fayrpg.com',
        website: 'https://fayrpg.com',
        rules: '',      // szabályzat / ÁSZF oldal
        shop: '',       // prémium bolt
    },

    intervals: {
        statusMs: 15 * 1000,
        newsMs: 5 * 60 * 1000,
        // Játék közbeni életjel. Rövidebb = a nem-rendes kilépést (processz kilövése) gyorsabban észleli
        // a szerver. A szerver Config.KickWithoutHeartbeat legyen ennek a ~2-3-szorosa.
        heartbeatMs: 20 * 1000,
    },

    // Integritás-ellenőrzés: ismert HTTP-elemző (Fiddler, Charles, mitmproxy, HTTP Debugger, Wireshark…)
    // és FiveM-dumper eszközök (pl. FXEZ Dumper) észlelése. Ha fut ilyen, a launcher NEM csatlakoztat,
    // és figyelmeztet; játék közben jelzi a szervernek (az dobja ki a játékost).
    // Bővítés: exe-név kisbetűvel, .exe nélkül a 'exact'-ba; a 'contains' a teljes fájlnévben keres.
    // FIGYELEM: a névre szűrés megkerülhető (átnevezés). A lécet emeli, nem feltörhetetlen.
    integrity: {
        enabled: true,
        intervalMs: 20 * 1000,   // játék közben ilyen gyakran néz rá
        exact: [],               // pl. 'gyanus-eszkoz'
        contains: [],            // pl. 'injector'

        // A FiveM-folyamatba betöltött, Windows/FiveM/GTA mappán kívüli ÉS aláíratlan DLL-ek jelzése játék közben.
        // A szerver alapból csak naplóz (Config.ModulePolicy). Aláíratlan, de ártalmatlan DLL (pl. ReShade) is jelezhet.
        // everyTicks: a betöltött-modul vizsgálat ritkábban fusson, mint a sima program-ellenőrzés (lassabb).
        modules: { enabled: true, everyTicks: 3 },

        // TPM-ellenőrzés (admin jog nélkül, a TBS-en át). Az eredmény mindig megy a szervernek a kézfogással.
        // required: true → TPM nélküli gépről nem indul a játék. Ha nem tudjuk megállapítani, NEM blokkolunk.
        tpm: { enabled: true, required: false, minVersion: 2 },

        // Játékfájl- / RPF-ellenőrzés indításkor. Az RPF-mércét (fájlnév → méret) a szerver adja a /rpf végponton
        // (lásd scripts/rpf-baseline.js); ha nincs lista, csak a mod-jeleket nézzük.
        rpf: {
            enabled: true,
            // FiveM.app\mods — a FiveM betölti (fájlcsere, pl. NVE / QuantV grafikai csomag).
            //   'allowlist': a launcher ujjlenyomatot küld, a SZERVER dönt (mods.json engedélyezőlista) — alap
            //   'block'    : bármilyen tartalom tiltva    |    'allow': nem nézzük
            fiveMMods: 'allowlist',
            blockFiveMPlugins: true,   // FiveM.app\plugins\*.asi — a FiveM betölti
            blockGtaMods: false,       // GTA-mappabeli OpenIV mods: egyjátékos mód, a FiveM nem tölti be
            blockGtaAsi: false,        // GTA-mappabeli .asi / ScriptHookV / dinput8: ugyanígy
        },
    },

    // A frissítések helye (manifest.txt + files/). Ugyanaz legyen, mint a native/bootstrap/fayrpg.cpp → kDefaultBaseUrl.
    updateUrl: `https://fayrpg.com/launcher/${require('../package.json').release.channel}/`,

    // Helyi (loopback) fogadó: a fay_mobile telefon-kamera ide küldi a fotót, a launcher a
    // screenshots/mobile mappába menti. UGYANEZ a port legyen a fay_mobile config.lua → Config.LauncherPort-ban!
    localPort: 40120 + ['stable', 'beta', 'dev'].indexOf(require('../package.json').release.channel) + (development ? 10 : 0),

    // Discord Rich Presence (a játékos Discord-profilján: "fayRPG-t játszik" + logó + játékosszám + gombok).
    discord: {
        enabled: true,
        // Discord Application ID — hozd létre: https://discord.com/developers/applications → az "Application ID".
        // Üresen hagyva a Rich Presence egyszerűen nem jelenik meg.
        clientId: '1530568899353903287',
        // A logó kulcsa: a Discord-alkalmazásodban Rich Presence → Art Assets alá tölts fel egy képet
        // (min. 512×512), és az ott megadott nevet (kulcsot) írd ide.
        largeImage: 'logo',
        // Opcionális gombok a státusz alatt (max 2, csak http/https). Üresen a lenti links.discord + links.website.
        buttons: [],   // pl. [ { label: 'Csatlakozás', url: 'https://fayrpg.com' }, { label: 'Discord', url: 'https://discord.gg/...' } ]
    },

    // A FiveM hivatalos telepítője (ha a játékosnál nincs FiveM).
    fivemInstallerUrl: 'https://runtime.fivem.net/client/FiveM.exe',
};
