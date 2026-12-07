function httpsUrl(value, base) {
    if (typeof value !== 'string' || value.length > 2048 || /[\u0000-\u0020\u007f\\]/.test(value)) return null;
    try {
        const url = base ? new URL(value, base) : new URL(value);
        if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
        return url;
    } catch { return null; }
}
function allowedUrl(value, origins, base) {
    const url = httpsUrl(value, base);
    if (!url || !Array.isArray(origins)) return '';
    return origins.some((origin) => { const parsed = httpsUrl(origin); return parsed && parsed.origin === url.origin; }) ? url.href : '';
}
function externalOrigins(config) {
    return [...Object.values(config.links || {}), ...(config.externalOrigins || [])]
        .map((value) => httpsUrl(value)?.origin).filter(Boolean);
}
module.exports = { httpsUrl, allowedUrl, externalOrigins };
