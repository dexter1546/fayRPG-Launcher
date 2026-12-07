// Hírek: távoli JSON (alapból a fay_launcher resource news.json-ja), helyi gyorsítótárral.
// Ha a szerver nem elérhető, az utoljára letöltött híreket mutatjuk, végső esetben a beépítettet.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { fetchJson } = require('./http');
const { httpsUrl, allowedUrl, externalOrigins } = require('./url-policy');

const BUNDLED = path.join(__dirname, '..', 'news-fallback.json');

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// Csak http(s) linket engedünk; a relatív képútvonalat a hírforrás címéhez igazítjuk.
function normalize(data, base, config) {
    const imageOrigins = [...(config.newsImageOrigins || []), ...(base ? [new URL(base).origin] : [])];
    const list = Array.isArray(data) ? data : (data && Array.isArray(data.news) ? data.news : []);
    return list
        .slice(0, 50)
        .filter((n) => n && typeof n === 'object')
        .map((n) => {
            const title = str(n.title, 160);
            const date = str(n.date, 32);
            return {
                // id nélkül a dátum+cím azonosít (az "új hír" jelzéshez stabilnak kell lennie)
                id: str(n.id, 64) || `${date}|${title}`.slice(0, 64),
                title,
                tag: str(n.tag, 32),
                date,
                summary: str(n.summary, 400),
                body: str(n.body, 20000),
                image: allowedUrl(n.image, imageOrigins, base),
                url: allowedUrl(n.url, externalOrigins(config), base),
                featured: n.featured === true,
            };
        })
        .filter((n) => n.title)
        .sort((a, b) => (b.featured - a.featured) || b.date.localeCompare(a.date));
}

const cacheFile = () => path.join(app.getPath('userData'), 'news-cache.json');

function readJson(file) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function sourceUrl(config) {
    const base = httpsUrl(config.auth?.apiBaseUrl);
    const candidate = config.newsUrl || (base && !base.search && !base.hash ? `${base.href.replace(/\/$/, '')}/news` : '');
    return httpsUrl(candidate)?.href || '';
}

async function load(config, log) {
    const url = sourceUrl(config);
    try {
        if (!url) throw new Error('Nincs beállított HTTPS hírforrás.');
        const items = normalize(await fetchJson(url, { timeout: 6000 }), url, config);
        try { fs.writeFileSync(cacheFile(), JSON.stringify(items)); } catch { /* nem kritikus */ }
        return { items, source: 'remote' };
    } catch (e) {
        log.warn('hírek letöltése sikertelen; helyi tartalom használata');
        const cached = readJson(cacheFile());
        if (Array.isArray(cached)) return { items: normalize(cached, url || null, config), source: 'cache' };
        return { items: normalize(readJson(BUNDLED), null, config), source: 'bundled' };
    }
}

module.exports = { load };
