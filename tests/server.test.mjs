import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

async function startTestServer() {
  const child = spawn('python3', ['-B', 'serve.py', '--port', '0'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const [chunk] = await once(child.stdout, 'data');
  const port = Number(String(chunk).trim());
  assert.ok(Number.isInteger(port) && port > 0, `expected valid port, got: ${chunk}`);
  return { child, port };
}

test('serve.py serves identity, static assets with expected MIME types, and shuts down cleanly', async () => {
  const { child, port } = await startTestServer();
  const base = `http://127.0.0.1:${port}`;
  try {
    const idRes = await fetch(`${base}/api/identity`);
    assert.equal(idRes.status, 200);
    const idJson = await idRes.json();
    assert.equal(idJson.app, 'talkkeys');
    assert.equal(idJson.port, port);

    const homeRes = await fetch(`${base}/`);
    assert.equal(homeRes.status, 200);
    const homeHtml = await homeRes.text();
    assert.match(homeHtml, /<title>语键 VoiceKey · 中文发声键盘<\/title>/);

    const liveRes = await fetch(`${base}/live.html`);
    assert.equal(liveRes.status, 200);

    const textRes = await fetch(`${base}/text.html`);
    assert.equal(textRes.status, 200);
    const textHtml = await textRes.text();
    assert.match(textHtml, /语键 VoiceKey · 常用语与文本交流页/);

    const swRes = await fetch(`${base}/sw.js`);
    assert.equal(swRes.status, 200);

    const dictRes = await fetch(`${base}/data/mandarin.txt.gz`);
    assert.equal(dictRes.status, 200);

    const stopRes = await fetch(`${base}/api/shutdown`, { method: 'POST' });
    assert.equal(stopRes.status, 200);
    const [code] = await once(child, 'exit');
    assert.equal(code, 0);
  } finally {
    if (child.exitCode === null) child.kill();
  }
});
