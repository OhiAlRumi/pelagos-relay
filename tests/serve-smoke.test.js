import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const child = spawn(process.execPath, ['serve.mjs'], {
  env: { ...process.env, PORT: '0' },
  stdio: ['ignore', 'pipe', 'pipe']
});
let startupOutput = '';
child.stdout.setEncoding('utf8');
child.stdout.on('data', chunk => { startupOutput += chunk; });

try {
  let match;
  for (let attempt = 0; attempt < 50 && !match; attempt++) {
    match = startupOutput.match(/localhost:(\d+)/);
    if (!match) {
      if (child.exitCode !== null) throw new Error('Static server exited before listening.');
      await delay(100);
    }
  }
  assert.ok(match, 'static server should report its allocated port');
  const baseUrl = `http://127.0.0.1:${match[1]}`;
  const home = await fetch(`${baseUrl}/`);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /PELAGOS RELAY/);

  const moduleResponse = await fetch(`${baseUrl}/relay-protocol.js`);
  assert.equal(moduleResponse.status, 200);
  assert.match(moduleResponse.headers.get('content-type') || '', /javascript/);

  const traversal = await fetch(`${baseUrl}/%2e%2e%2fpackage.json`);
  assert.equal(traversal.status, 403, 'static server must reject paths outside project root');
  console.log('Static server tests passed: homepage, ES module MIME type, and path traversal guard.');
} finally {
  child.kill('SIGTERM');
  await Promise.race([new Promise(resolve => child.once('exit', resolve)), delay(1500)]);
}
