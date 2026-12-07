const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const policy = require('../src/main/url-policy');
function fixture() {
    let fetched = 0;
    const items = [
        { title: 'Good', image: 'https://fayrpg.com/image.png', url: 'https://fayrpg.com/news' },
        { title: 'Bad', image: 'http://fayrpg.com/image.png', url: 'https://fayrpg.com.evil.example' },
    ];
    const context = { module: { exports: {} }, __dirname: path.join(__dirname, '../src/main'), URL,
        require: (name) => {
            if (name === 'fs') return { readFileSync: () => JSON.stringify(items), writeFileSync() {} };
            if (name === 'path') return path;
            if (name === 'electron') return { app: { getPath: () => 'C:\\test' } };
            if (name === './http') return { fetchJson: async () => { fetched++; return items; } };
            if (name === './url-policy') return policy;
            throw new Error(name);
        },
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../src/main/news'), 'utf8'), context);
    return { api: context.module.exports, fetched: () => fetched };
}
test('news uses HTTPS and filters external links and images', async () => {
    const f = fixture();
    const config = { newsUrl: 'https://fayrpg.com/news.json', links: { website: 'https://fayrpg.com' }, newsImageOrigins: ['https://fayrpg.com'] };
    const result = await f.api.load(config, { warn() {} });
    assert.equal(result.source, 'remote');
    const bad = result.items.find((item) => item.title === 'Bad');
    assert.equal(bad.image, '');
    assert.equal(bad.url, '');
    assert.equal(f.fetched(), 1);
});
test('HTTP or missing news source falls back locally without insecure request', async () => {
    for (const newsUrl of ['', 'http://fayrpg.com/news']) {
        const f = fixture();
        assert.equal((await f.api.load({ newsUrl, links: {} }, { warn() {} })).source, 'cache');
        assert.equal(f.fetched(), 0);
    }
});
