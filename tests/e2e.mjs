import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const chimera = resolve(root, process.env.CHIMERA_ROOT || '../Chimera');
const pw = await import(
  pathToFileURL(join(chimera, 'node_modules/playwright-core/index.js')).href
);
const { chromium } = pw.default ?? pw;

const child = spawn('python3', ['-B', 'serve.py', '--port', '0'], {
  cwd: root,
  stdio: ['ignore', 'pipe', 'pipe'],
});

let browser;
try {
  const [chunk] = await once(child.stdout, 'data');
  const port = Number(String(chunk).trim());
  const url = `http://127.0.0.1:${port}/`;

  browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);

  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
  });
  page.on('requestfailed', (r) => errors.push(`requestfailed: ${r.url()}`));
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

  // 1. Primary landing opens mandatory scheme selection & modifier guide modal
  await page.goto(url);
  await page.getByText('离线可用', { exact: true }).waitFor();
  await page.locator('.xh-setup-backdrop').waitFor();
  assert.equal(await page.isDisabled('.xh-setup-confirm'), true);

  // Typing before selecting a scheme should be blocked
  await page.keyboard.type('ni', { delay: 40 });
  assert.equal(await page.locator('.xh-chip-py').count(), 0);

  // Select 小鹤双拼 and start (which activates audio and defaults to 并击调)
  await page.locator('.xh-setup-scheme-card', { hasText: '小鹤双拼' }).click();
  assert.equal(await page.isDisabled('.xh-setup-confirm'), false);
  await page.locator('.xh-setup-confirm').click();
  await page.locator('.xh-setup-backdrop').waitFor({ state: 'hidden' });
  await page.getByText('引擎就绪').waitFor();
  assert.equal(await page.isChecked('.xh-mic-toggle input'), true);

  // 2. Verify 预测调 is active by default, CapsLock & Shift highlight live badges,
  // typing nihc without modifiers produces predicted tones (ni3, hao3), and Digit2 selects candidate #2
  await page.locator('.xh-topbar-primary button.is-active', { hasText: '预测调' }).waitFor();
  await page.locator('.xh-mod-badge[data-mod="caps"]').waitFor();
  await page.keyboard.down('CapsLock');
  await page.locator('.xh-mod-badge[data-mod="caps"].is-held').waitFor();
  await page.keyboard.up('CapsLock');

  await page.locator('.xh-mod-badge[data-mod="shift"]').waitFor();
  await page.keyboard.down('Shift');
  await page.locator('.xh-mod-badge[data-mod="shift"].is-held').waitFor();
  await page.keyboard.up('Shift');

  await page.keyboard.type('nihc', { delay: 110 });
  await page.locator('.xh-word-seg', { hasText: '你好' }).waitFor();
  await page.locator('.xh-chip-py', { hasText: /^ni3$/ }).waitFor();
  await page.locator('.xh-chip-py', { hasText: /^hao3$/ }).waitFor();

  const cand2Text = (await page.locator('.xh-cand-btn').nth(1).locator('span').innerText()).trim();
  await page.keyboard.press('Digit2');
  await page.locator('.xh-word-seg', { hasText: cand2Text }).waitFor();
  await page.waitForTimeout(150);

  await page.keyboard.press('Enter');
  await page.waitForTimeout(250);
  await page.keyboard.press('Escape');

  // 2b. Verify enlarged red clear button works, and switching to 平调 produces a toneless chip
  await page.locator('.xh-clear-btn').waitFor();
  await page.locator('.xh-clear-btn').click();
  assert.equal(await page.locator('.xh-syllable-chip').count(), 0);
  await page.locator('.xh-topbar-primary').getByRole('button', { name: '平调', exact: true }).click();
  await page.keyboard.type('ni', { delay: 90 });
  await page.locator('.xh-chip-py', { hasText: /^ni$/ }).waitFor();
  await page.locator('.xh-topbar-primary').getByRole('button', { name: '预测调', exact: true }).click();

  // 3. Switch to 全拼 from row 1 and type "shuohua" -> predicts "说话"
  await page.locator('.xh-clear-btn').click();
  await page.locator('.xh-topbar-primary').getByRole('button', { name: '全拼' }).click();
  await page.keyboard.type('shuohua', { delay: 60 });
  await page.locator('.xh-word-seg', { hasText: '说话' }).waitFor();

  // 4. Switch to 微软双拼 (27 keys including ';') and type "l;" -> "ling"
  await page.getByRole('button', { name: '清空' }).click();
  await page.locator('.xh-topbar-primary').getByRole('button', { name: '微软双拼' }).click();
  await page.locator('.xh-key-qwerty', { hasText: ';' }).waitFor();
  await page.keyboard.type('l;', { delay: 90 });
  await page.locator('.xh-chip-py', { hasText: 'ling' }).waitFor();

  // 5. Switch to 数字1-5 tone mode, type "ni" + "3" -> tone 3 chip
  await page.getByRole('button', { name: '清空' }).click();
  await page.locator('.xh-topbar-primary').getByRole('button', { name: '小鹤双拼' }).click();
  await page.locator('.xh-topbar-primary').getByRole('button', { name: '数字1-5' }).click();
  await page.keyboard.type('ni3', { delay: 80 });
  await page.locator('.xh-chip-py', { hasText: 'ni3' }).waitFor();

  // 6. Navigate to text.html and test phrase + audio meter
  await page.click('a[href="./text.html"]');
  await page.waitForURL(`${url}text.html`);
  await page.getByText('已就绪', { exact: true }).waitFor();
  assert.equal(await page.isChecked('#mic'), true);
  await page.click('[data-mode=full]');
  await page.fill('#draft', 'e4');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('meter').value > 0.001);
  await page.keyboard.press('Escape');

  // 7. Offline reload on primary keyboard page shows mandatory scheme modal cleanly
  await page.click('a[href="./index.html"]');
  await page.waitForURL(`${url}index.html`);
  await page.context().setOffline(true);
  await page.reload();
  await page.locator('.xh-setup-backdrop').waitFor();

  assert.deepEqual(errors, []);
  console.log('E2E OK');
} finally {
  await browser?.close();
  child.kill();
}
