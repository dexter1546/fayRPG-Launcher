const crypto = require('crypto');
const PLACEHOLDER = /^(|0+|f+|none|default string|to be filled by o\.e\.m\.|system serial number|not specified|n\/a|unknown|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/i;
const COMPONENTS = ['smbios', 'board', 'system', 'cpu', 'systemDisk'];
function componentsFromValues(values) {
    const result = {};
    for (const name of COMPONENTS) {
        if (typeof values[name] !== 'string') continue;
        const value = values[name].trim().replace(/\s+/g, ' ').toUpperCase();
        if (PLACEHOLDER.test(value)) continue;
        result[name] = crypto.createHash('sha256').update(`fay-hwid-component-v2|${name}|${value}`).digest('hex');
    }
    return result;
}
function parseNativeOutput(stdout) {
    if (typeof stdout !== 'string' || Buffer.byteLength(stdout) > 64 * 1024) return null;
    try {
        const data = JSON.parse(stdout.trim());
        const payload = data?.payload;
        if (data?.message !== 'ready' || !payload || typeof payload.serial !== 'string' || !/^[0-9A-F]{32}$/.test(payload.serial)
            || typeof payload.strong !== 'boolean' || (payload.algorithm !== undefined && payload.algorithm !== 1)) return null;
        const components = {};
        if (payload.componentSchema !== undefined) {
            if (payload.algorithm !== 1 || payload.componentSchema !== 2 || !payload.components || typeof payload.components !== 'object' || Array.isArray(payload.components)) return null;
            for (const [name, value] of Object.entries(payload.components)) {
                if (!COMPONENTS.includes(name) || typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) return null;
                components[name] = value;
            }
        }
        return { serial: payload.serial, strong: payload.strong, source: 'native', identityScheme: 'native-v1', componentSchema: 2, components };
    } catch { return null; }
}
module.exports = { PLACEHOLDER, componentsFromValues, parseNativeOutput };
