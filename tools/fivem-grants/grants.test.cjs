const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { serverUrl, exportGrants } = require('./grants.cjs');

async function fixture(t, handler) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'grants-test-'));
  const server = http.createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await fs.rm(directory, { recursive: true, force: true });
  });
  return { server: `http://127.0.0.1:${server.address().port}`, token: 'test-session', output: path.join(directory, 'Grants.txt') };
}

test('exports only grants; sends the expected request and preserves existing files', async t => {
  const options = await fixture(t, async (req, res) => {
    assert.equal(req.url, '/client');
    assert.equal(req.method, 'POST');
    assert.equal(req.headers['x-citizenfx-token'], 'test-session');
    let body = '';
    for await (const chunk of req) body += chunk;
    assert.equal(body, 'method=getConfiguration');
    res.end(JSON.stringify({ grants_token: 'test-grants', other: 'must-not-save' }));
  });
  await exportGrants(options);
  assert.equal(await fs.readFile(options.output, 'utf8'), 'test-grants');
  await assert.rejects(exportGrants(options), /már létezik/);
});

test('missing grants and invalid JSON do not create output', async t => {
  let invalid = false;
  const options = await fixture(t, (req, res) => res.end(invalid ? 'invalid' : '{}'));
  await assert.rejects(exportGrants(options), /nem tartalmaz/);
  invalid = true;
  await assert.rejects(exportGrants(options), /nem érvényes JSON/);
  await assert.rejects(fs.access(options.output), { code: 'ENOENT' });
});

test('rejects HTTP failures and redirects without following them', async t => {
  let code = 403;
  let calls = 0;
  const options = await fixture(t, (req, res) => {
    calls++;
    res.writeHead(code, { Location: '/another' });
    res.end('private response');
  });
  await assert.rejects(exportGrants(options), /HTTP 403/);
  code = 302;
  await assert.rejects(exportGrants(options), /átirányított/);
  assert.equal(calls, 2);
  await assert.rejects(fs.access(options.output), { code: 'ENOENT' });
});

test('timeout ends an unresponsive request', async t => {
  const options = await fixture(t, () => {});
  await assert.rejects(exportGrants({ ...options, timeout: 50 }), /időkorlát/);
});

test('validates server addresses and tokens', async () => {
  assert.equal(serverUrl('127.0.0.1:30120').pathname, '/client');
  for (const address of ['file:///tmp/x', 'http://user:pass@localhost', 'http://localhost/path', 'http://localhost/?x=1']) {
    assert.throws(() => serverUrl(address));
  }
  await assert.rejects(exportGrants({ server: 'localhost:30120', token: '' }), /token/);
});
