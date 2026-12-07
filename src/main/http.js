// Kis fetch-segéd időkorláttal. A főfolyamatban fut (Node fetch), így nincs CORS és nincs HTTP-cache.

async function fetchJson(url, { method = 'GET', body, timeout = 5000, headers = {} } = {}) {
    const res = await fetch(url, {
        method,
        headers: { ...headers, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        redirect: 'error',
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeout),
    });
    if (!res.ok) {
        const err = new Error(`HTTP ${res.status}`);
        err.status = res.status;
        throw err;
    }
    const raw = await require('./release-security').readLimited(res, 1024 * 1024);
    return JSON.parse(raw.toString('utf8'));
}

module.exports = { fetchJson };
