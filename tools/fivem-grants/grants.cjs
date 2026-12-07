const fs = require('node:fs/promises');
const path = require('node:path');
const { createInterface } = require('node:readline/promises');
const { Writable } = require('node:stream');

function serverUrl(value) {
  const url = new URL(value.includes('://') ? value : `http://${value}`);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.search || url.hash || !['', '/'].includes(url.pathname)) {
    throw new Error('A szerver gyökércímét add meg: IP:PORT vagy https://szerver.');
  }
  url.pathname = '/client';
  return url;
}

async function exportGrants({ server, token, output, timeout = 15000 }) {
  const url = serverUrl(server);
  if (typeof token !== 'string' || !token.trim() || /[\r\n]/.test(token)) {
    throw new Error('Érvényes kapcsolati token szükséges.');
  }
  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(timeout),
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-CitizenFX-Token': token.trim(),
      },
      body: new URLSearchParams({ method: 'getConfiguration' }),
    });
  } catch {
    throw new Error('A szerver nem érhető el, átirányított, vagy lejárt az időkorlát.');
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`A szerver elutasította a kérést (HTTP ${response.status}).`);
  }
  let data;
  try {
    const chunks = [];
    let length = 0;
    for await (const chunk of response.body) {
      length += chunk.length;
      if (length > 8 * 1024 * 1024) throw new Error('size');
      chunks.push(chunk);
    }
    data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new Error('A szerver válasza nem érvényes JSON, túl nagy, vagy megszakadt.');
  }
  if (typeof data?.grants_token !== 'string' || !data.grants_token.trim()) {
    throw new Error('A válasz nem tartalmaz grants_token értéket. Nem készült mentés.');
  }
  const target = path.resolve(output);
  await fs.mkdir(path.dirname(target), { recursive: true });
  try {
    await fs.writeFile(target, data.grants_token, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('A célfájl már létezik. Válassz másik nevet.');
    throw new Error('Nem sikerült a helyi fájl mentése.');
  }
  return target;
}

async function prompt(question, hidden = false) {
  let muted = false;
  const output = new Writable({
    write(chunk, encoding, callback) {
      if (!muted) process.stdout.write(chunk, encoding);
      callback();
    },
  });
  const input = createInterface({ input: process.stdin, output, terminal: !!process.stdin.isTTY });
  try {
    process.stdout.write(question);
    muted = hidden;
    return await input.question('');
  } finally {
    input.close();
    if (hidden) process.stdout.write('\n');
  }
}

async function main() {
  if (process.argv.includes('--help')) {
    console.log('Indítás: node grants.cjs [IP:PORT] [célfájl]\nA token rejtett bekéréssel vagy FIVEM_CLIENT_TOKEN környezeti változóból olvasható.');
    return;
  }
  const server = process.argv[2] || await prompt('Saját szerver címe (IP:PORT): ');
  serverUrl(server);
  const token = process.env.FIVEM_CLIENT_TOKEN || await prompt('Kapcsolati token (rejtett): ', true);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const output = process.argv[3] || path.join(__dirname, 'exports', stamp, 'Grants.txt');
  const target = await exportGrants({ server, token, output });
  console.log(`Mentve: ${target}`);
}

module.exports = { serverUrl, exportGrants };
if (require.main === module) main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
