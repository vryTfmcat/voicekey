import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
import { chromium } from 'playwright-core';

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

  // Observe real audio-thread output without adding an app debug API.
  await page.addInitScript(() => {
    const NativeNode = window.AudioWorkletNode;
    window.AudioWorkletNode = class extends NativeNode {
      constructor(...args) {
        super(...args);
        this.port.addEventListener("message", ({ data }) => {
          if (data.type === "telemetry") {
            window.animal = null;
            window.beatStep = data.beatStep;
            window.voiceLevel = data.t.outRms;
            window.voiceF0 = data.t.f0;
          } else if (data.type === "ctelemetry") {
            window.animal = data.t;
          }
        });
      }
    };
  });
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
  });
  page.on('requestfailed', (r) => errors.push(`requestfailed: ${r.url()}`));
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

  // 1. Primary landing opens mandatory scheme selection & modifier guide modal
  await page.goto(url);
  await page.locator('.xh-setup-backdrop').waitFor();
  assert.equal(await page.isDisabled('.xh-setup-confirm'), true);
  await page.locator('.xh-setup-mod-item[data-mod="tone1"]').waitFor();

  // Typing before selecting a scheme should be blocked
  await page.keyboard.type('ni', { delay: 40 });
  assert.equal(await page.locator('.xh-chip-py').count(), 0);

  // Select 小鹤双拼 and start (activates audio and defaults to 预测调 + 双手主区 Space/ShiftLeft/Semicolon/Quote)
  await page.locator('.xh-setup-scheme-card', { hasText: '小鹤双拼' }).click();
  assert.equal(await page.isDisabled('.xh-setup-confirm'), false);
  await page.locator('.xh-setup-confirm').click();
  await page.locator('.xh-setup-backdrop').waitFor({ state: 'hidden' });
  await page.getByText('引擎就绪').waitFor();
  await page.getByText('离线可用', { exact: true }).waitFor();
  assert.equal(await page.isChecked('.xh-mic-toggle input'), true);

  // Verify Phoneme Sequencer external button is present in navbar
  const ipaLink = page.locator(
    '.xh-nav-tabs a[href="https://vrytfmcat.github.io/ipa-learning-desk/#unicode-sequencer"]',
  );
  await ipaLink.waitFor();
  assert.equal(await ipaLink.getAttribute('target'), '_blank');

  // 2. Verify new default bindings (Space=1, ShiftLeft=2, Semicolon=3, Quote=4),
  //    Space hold emits tone 1 WITHOUT inserting comma, and Space tap alone inserts comma
  await page.locator('.xh-toolbar button.is-active', { hasText: '预测调' }).waitFor();
  await page.locator('.xh-toolbar button.is-active', { hasText: 'Voder 实时' }).waitFor();

  await page.keyboard.down('Space');
  await page.locator('.xh-mod-badge[data-tone-key="1"].is-held').waitFor();
  await page.keyboard.type('ma', { delay: 70 });
  await page.keyboard.up('Space');
  await page.locator('.xh-chip-py', { hasText: /^ma1$/ }).waitFor();
  assert.equal(await page.locator('.xh-pause-dot').count(), 0);

  // Tap Space alone -> inserts comma pause
  await page.keyboard.press('Space');
  await page.locator('.xh-pause-dot').waitFor();

  await page.keyboard.down('ShiftLeft');
  await page.locator('.xh-mod-badge[data-tone-key="2"].is-held').waitFor();
  await page.keyboard.type('ma', { delay: 70 });
  await page.keyboard.up('ShiftLeft');
  await page.locator('.xh-chip-py', { hasText: /^ma2$/ }).waitFor();

  await page.keyboard.down('Semicolon');
  await page.locator('.xh-mod-badge[data-tone-key="3"].is-held').waitFor();
  await page.keyboard.type('ni', { delay: 70 });
  await page.keyboard.up('Semicolon');
  await page.locator('.xh-chip-py', { hasText: /^ni3$/ }).waitFor();

  await page.keyboard.down('Quote');
  await page.locator('.xh-mod-badge[data-tone-key="4"].is-held').waitFor();
  await page.keyboard.type('ma', { delay: 70 });
  await page.keyboard.up('Quote');
  await page.locator('.xh-chip-py', { hasText: /^ma4$/ }).waitFor();

  // 2b. Verify Main Keyboard Backspace guard:
  //     Pressing 'j' (pending) then rapidly pressing Backspace twice cancels 'j' WITHOUT deleting last chip
  const chipCountBefore = await page.locator('.xh-syllable-chip').count();
  await page.keyboard.press('j');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  assert.equal(await page.locator('.xh-syllable-chip').count(), chipCountBefore);

  // 2c. Inline ⚙ 声调键位 button next to .xh-mod-legend:
  //     Verify CapsLock is rejected in custom recorder, 左手控调 (Tab/空格/Shift/Ctrl) works,
  //     custom key Slash works, and 恢复默认 restores Space/ShiftLeft/Semicolon/Quote
  await page.locator('.xh-clear-btn').click();
  assert.equal(await page.locator('.xh-syllable-chip').count(), 0);

  await page.locator('.xh-mod-legend .xh-keybind-inline-btn').click();
  await page.locator('.xh-keybind-backdrop').waitFor();

  await page.locator('.xh-kb-record-btn[data-tone-bind="2"]').click();
  await page.keyboard.press('CapsLock');
  await page.locator('.xh-kb-error').waitFor();
  await page.keyboard.press('Escape');

  await page.locator('.xh-kb-preset-card', { hasText: '左手控调' }).click();
  await page.locator('.xh-keybind-card').getByRole('button', { name: '完成' }).click();
  await page.locator('.xh-keybind-backdrop').waitFor({ state: 'hidden' });

  await page.keyboard.down('Space');
  await page.locator('.xh-mod-badge[data-tone-key="2"].is-held').waitFor();
  await page.keyboard.type('ma', { delay: 70 });
  await page.keyboard.up('Space');
  await page.locator('.xh-chip-py', { hasText: /^ma2$/ }).waitFor();

  // Record Slash -> 4声, verify, then restore default
  await page.locator('.xh-clear-btn').click();
  await page.locator('.xh-mod-legend .xh-keybind-inline-btn').click();
  await page.locator('.xh-kb-record-btn[data-tone-bind="4"]').click();
  await page.keyboard.press('Slash');
  await page.locator('.xh-kb-record-btn[data-tone-bind="4"]', { hasText: '/' }).waitFor();
  await page.locator('.xh-keybind-card').getByRole('button', { name: '完成' }).click();
  await page.locator('.xh-mod-badge[data-tone-key="4"] kbd', { hasText: '/' }).waitFor();
  await page.keyboard.down('Slash');
  await page.keyboard.type('ma', { delay: 70 });
  await page.keyboard.up('Slash');
  await page.locator('.xh-chip-py', { hasText: /^ma4$/ }).waitFor();

  await page.locator('.xh-mod-legend .xh-keybind-inline-btn').click();
  await page.locator('.xh-keybind-card').getByRole('button', { name: /恢复默认/ }).click();
  await page.locator('.xh-keybind-card').getByRole('button', { name: '完成' }).click();

  // Test candidate selection + sentence playback
  await page.locator('.xh-clear-btn').click();
  await page.keyboard.type('nihc', { delay: 110 });
  await page.locator('.xh-word-seg', { hasText: '你好' }).waitFor();
  const cand2Text = (await page.locator('.xh-cand-btn').nth(1).locator('span').innerText()).trim();
  await page.keyboard.press('Digit2');
  await page.locator('.xh-word-seg', { hasText: cand2Text }).waitFor();
  await page.waitForTimeout(150);

  await page.keyboard.press('Enter');
  await page.waitForTimeout(250);
  await page.keyboard.press('Escape');

  // 2d. Verify switching to 平调 produces a toneless chip
  await page.locator('.xh-clear-btn').click();
  assert.equal(await page.locator('.xh-syllable-chip').count(), 0);
  await page.locator('.xh-toolbar').getByRole('button', { name: '平调', exact: true }).click();
  await page.keyboard.type('ni', { delay: 90 });
  await page.locator('.xh-chip-py', { hasText: /^ni$/ }).waitFor();
  await page.locator('.xh-toolbar').getByRole('button', { name: '预测调', exact: true }).click();

  // 3. Switch to 全拼 from row 2 toolbar and type "shuohua" -> predicts "说话"
  await page.locator('.xh-clear-btn').click();
  await page.locator('.xh-toolbar').getByRole('button', { name: '全拼' }).click();
  await page.keyboard.type('shuohua', { delay: 60 });
  await page.locator('.xh-word-seg', { hasText: '说话' }).waitFor();

  // 4. Switch to 微软双拼 (27 keys including ';') and type "l;" -> "ling" (even while ';' is bound to tone 3!)
  await page.locator('.xh-clear-btn').click();
  await page.locator('.xh-toolbar').getByRole('button', { name: '微软双拼' }).click();
  await page.locator('.xh-key-qwerty', { hasText: ';' }).waitFor();
  await page.keyboard.type('l;', { delay: 90 });
  await page.locator('.xh-chip-py', { hasText: 'ling' }).waitFor();

  // 5. Switch to 数字1-5 tone mode, type "ni" + "3" -> tone 3 chip
  await page.locator('.xh-clear-btn').click();
  await page.locator('.xh-toolbar').getByRole('button', { name: '小鹤双拼' }).click();
  await page.locator('.xh-toolbar').getByRole('button', { name: '数字1-5' }).click();
  await page.keyboard.type('ni3', { delay: 80 });
  await page.locator('.xh-chip-py', { hasText: 'ni3' }).waitFor();

  // 6. Practice Page (打字练习): test 标调练习 (with default Semicolon=3声), 纯拼音, and 选字练习
  await page.locator('.xh-toolbar').getByRole('button', { name: '预测调', exact: true }).click();
  await page.locator('.xh-nav-tabs').getByRole('button', { name: '打字练习' }).click();
  await page.locator('.xh-practice-stage').waitFor();
  await page.locator('.xh-prac-tile.is-current', { hasText: '妈' }).waitFor();
  await page.locator('.xh-mod-legend .xh-keybind-inline-btn').waitFor();

  await page.locator('.xh-prac-paste-btn').click();
  await page.locator('.xh-prac-paste textarea').fill('你好吗');
  await page.locator('.xh-prac-apply-btn').click();
  await page.locator('.xh-prac-tile.is-current', { hasText: '你' }).waitFor();
  await page.locator('.xh-prac-tile.is-current .xh-prac-py', { hasText: 'nǐ' }).waitFor();

  // 6a. 标调练习: strict tone check + Backspace non-undo (using default Semicolon for 3声)
  await page.keyboard.type('ni', { delay: 70 });
  await page.locator('.xh-prac-feedback.is-tone_wrong').waitFor();
  await page.locator('.xh-prac-tile.is-current', { hasText: '你' }).waitFor();

  await page.keyboard.down('Semicolon');
  await page.keyboard.type('ni', { delay: 70 });
  await page.keyboard.up('Semicolon');
  await page.locator('.xh-prac-tile.is-current', { hasText: '好' }).waitFor();

  await page.keyboard.type('ni', { delay: 70 });
  await page.locator('.xh-prac-feedback.is-pinyin_wrong').waitFor();
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.locator('.xh-prac-tile.is-current', { hasText: '好' }).waitFor();

  await page.keyboard.down('Semicolon');
  await page.keyboard.type('hc', { delay: 70 });
  await page.keyboard.up('Semicolon');
  await page.locator('.xh-prac-tile.is-current', { hasText: '吗' }).waitFor();

  await page.keyboard.type('ma', { delay: 70 });
  await page.locator('.xh-prac-complete').waitFor();

  // 6b. 纯拼音 (toneless practice): no tone keys required
  await page.locator('.xh-prac-mode-seg').getByRole('button', { name: '纯拼音' }).click();
  await page.locator('.xh-prac-tile.is-current .xh-prac-py.is-toneless', { hasText: /^ni$/ }).waitFor();
  await page.keyboard.type('nihcma', { delay: 70 });
  await page.locator('.xh-prac-complete').waitFor();

  // 6c. 选字练习 (candidate selection practice): type pinyin -> press DigitN for matching character
  await page.locator('.xh-prac-mode-seg').getByRole('button', { name: '选字练习' }).click();
  await page.locator('.xh-prac-paste-btn').click();
  await page.locator('.xh-prac-paste textarea').fill('你好');
  await page.locator('.xh-prac-apply-btn').click();
  await page.locator('.xh-prac-tile.is-current', { hasText: '你' }).waitFor();

  await page.keyboard.type('ni', { delay: 70 });
  await page.locator('.xh-prac-cand-bar').waitFor();
  const niBtnNum = await page
    .locator('.xh-prac-cand-bar .xh-cand-btn', { hasText: '你' })
    .locator('.xh-cand-num')
    .innerText();
  await page.keyboard.press(`Digit${niBtnNum.trim()}`);
  await page.locator('.xh-prac-tile.is-current', { hasText: '好' }).waitFor();

  await page.keyboard.type('hc', { delay: 70 });
  await page.locator('.xh-prac-cand-bar').waitFor();
  const haoBtnNum = await page
    .locator('.xh-prac-cand-bar .xh-cand-btn', { hasText: '好' })
    .locator('.xh-cand-num')
    .innerText();
  await page.keyboard.press(`Digit${haoBtnNum.trim()}`);
  await page.locator('.xh-prac-complete').waitFor();

  // Switch back to 实时发声 tab
  await page.locator('.xh-nav-tabs').getByRole('button', { name: '实时发声' }).click();
  await page.locator('.xh-stage').waitFor();

  // Studio & instrument must never consume typing shortcuts or clear speech history.
  await page.locator('.vk-connect input').uncheck();
  await page.locator('.vk-connect input').check();
  await page.keyboard.type('vsgo', { delay: 65 });
  await page.locator('.xh-word-seg', { hasText: '中' }).first().waitFor();
  assert.equal(await page.locator('.xh-syllable-chip').count(), 2);
  const go = name => page.locator('.xh-nav-tabs').getByRole('button', { name }).click();
  await go('声音工作台');
  await page.getByRole('button', { name: '清晰播报' }).click();
  await page.locator('.vk-studio summary').click();
  await page.getByRole('slider', { name: '气声' }).press('ArrowRight');
  await page.getByRole('button', { name: '保存音色' }).click();
  await page.getByText('已保存在本机').waitFor();
  await page.getByRole('button', { name: '恢复默认', exact: true }).click();
  await page.getByRole('button', { name: '载入我的音色' }).click();
  assert.equal(await page.getByLabel('输出效果').inputValue(), 'clear');
  for (const name of ['A · 经典近麦', 'B · 当前效果']) {
    await page.getByRole('button', { name }).click();
    await page.waitForFunction(() => window.voiceLevel > 0.002);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.voiceLevel < 0.001);
  }
  await go('旋律演奏');
  const credit = page.locator('.vk-head').getByRole('link', { name: /CHIMERA 声道模型与合成引擎/ });
  await credit.waitFor();
  assert.match(await credit.innerText(), /CHIMERA/);
  assert.equal(await credit.getAttribute('href'), 'https://github.com/jamesondh/chimera-vocal-synth');
  assert.equal(await credit.getAttribute('target'), '_blank');
  assert.match(await credit.getAttribute('rel'), /noopener/);
  // Wait for the lazy 3D module to settle before testing the canvas. A 2D
  // canvas is also mounted temporarily as the Suspense fallback.
  const headCanvas = page.locator('.vk-head-stage canvas.tract-canvas-3d, .vk-head-stage[data-mode="2d"] canvas');
  await headCanvas.waitFor();
  const headBox = await headCanvas.boundingBox();
  assert.ok(headBox && headBox.width > 150 && headBox.height > 150, 'head canvas should have non-trivial size');
  await page.mouse.move(headBox.x + headBox.width * 0.5, headBox.y + headBox.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(headBox.x + headBox.width * 0.72, headBox.y + headBox.height * 0.42, { steps: 6 });
  await page.mouse.up();
  const btn3d = page.locator('.vk-head').getByRole('button', { name: '3D', exact: true });
  const btn2d = page.locator('.vk-head').getByRole('button', { name: '2D', exact: true });
  if (!(await btn3d.isDisabled())) {
    await page.locator('.vk-head').getByRole('button', { name: '复位视角', exact: true }).click();
    await btn2d.click();
    await page.locator('.vk-head-stage[data-mode="2d"] canvas').waitFor();
    assert.ok(await credit.isVisible());
    await btn3d.click();
    await page.locator('.vk-head-stage[data-mode="3d"] canvas.tract-canvas-3d').waitFor();
    assert.ok(await credit.isVisible());
  }
  const lyrics = page.getByRole('textbox', { name: '歌词' });
  await lyrics.fill('晚风轻轻吹过山谷');
  await lyrics.press('Enter');
  await page.locator('.vk-lyrics button').nth(4).waitFor();
  await page.keyboard.down('a');
  await page.waitForFunction(() => window.voiceLevel > 0.001 && Math.abs(window.voiceF0 - 262) < 10);
  await page.keyboard.down('Shift');
  await page.keyboard.down('d');
  await page.waitForFunction(() => Math.abs(window.voiceF0 - 330) < 10);
  assert.equal(await page.locator('.vk-lyrics [aria-current=true]').innerText(), '晚');
  await page.keyboard.up('a');
  await page.keyboard.up('Shift');
  await page.keyboard.down('f');
  await page.keyboard.up('d');
  assert.equal(await page.locator('.vk-lyrics [aria-current=true]').innerText(), '风');
  await page.keyboard.up('f');
  await page.waitForFunction(() => window.voiceLevel < 0.001);
  // Both extended layouts use real pitch, preserve the lyric cursor and release on switch.
  const chooseLayout = name => page.getByRole('group', {name:'演奏键位'}).getByRole('button', {name}).click();
  const assertPitch = async (key, hz) => {
    await page.keyboard.down(key);
    await page.waitForFunction(expected => window.voiceLevel > 0.001 && Math.abs(window.voiceF0 / expected - 1) < 0.05, hz);
    await page.keyboard.up(key);
    await page.waitForFunction(() => window.voiceLevel < 0.001);
  };
  await chooseLayout('双排钢琴');
  assert.equal(await page.locator('.vk-piano').count(), 2);
  await assertPitch('z', 131);
  await assertPitch('Digit2', 277);
  await assertPitch(',', 262);
  await page.keyboard.down('i');
  await page.waitForFunction(() => window.voiceLevel > 0.001 && Math.abs(window.voiceF0 - 523) < 23);
  await chooseLayout('三排音阶');
  await page.keyboard.up('i');
  await page.waitForFunction(() => window.voiceLevel < 0.001);
  assert.equal(await page.locator('.vk-piano').count(), 3);
  const currentLyric = () => page.locator('.vk-lyrics [aria-current=true]').innerText();
  const lyricBeforeShift = await currentLyric();
  await page.keyboard.down('Space');
  await assertPitch('a', 277);
  await page.keyboard.up('Space');
  assert.notEqual(await currentLyric(), lyricBeforeShift);
  const afterSharp = await currentLyric();
  await page.keyboard.down('Shift');
  await assertPitch('q', 523);
  await page.keyboard.up('Shift');
  assert.equal(await currentLyric(), afterSharp);
  await assertPitch('i', 1047);
  await page.getByRole('button', { name:'实时双拼' }).click();
  assert.equal(await page.locator('.vk-piano').count(), 1);
  await page.getByRole('button', { name:'歌词演奏' }).click();
  assert.equal(await page.locator('.vk-piano').count(), 3);
  await chooseLayout('经典单排');

  const language = page.getByLabel('演唱语言');
  for (const [code, first] of [['en', 'Hel'], ['ko', '안'], ['ja', 'あ']]) {
    await language.selectOption(code);
    await page.locator('.vk-lyrics button', { hasText: first }).first().waitFor();
    await page.keyboard.down('a');
    await page.waitForFunction(() => window.voiceLevel > 0.001 && Math.abs(window.voiceF0 - 262) < 14);
    await page.keyboard.up('a');
    await page.waitForFunction(() => window.voiceLevel < 0.001);
  }
  await lyrics.fill('桜');
  await page.getByText(/请将汉字换为假名/).first().waitFor();
  await lyrics.fill('sakura');
  await lyrics.press('Enter');
  assert.equal(await page.locator('.vk-lyrics button').count(), 3);
  await language.selectOption('zh');
  assert.equal(await lyrics.inputValue(), '晚风轻轻吹过山谷');
  await page.getByRole('button', { name: '实时双拼' }).click();
  await page.keyboard.press('Digit3');
  await page.keyboard.press('n');
  await page.keyboard.down('i');
  await page.locator('.vk-lyrics strong', { hasText: 'ni' }).waitFor();
  await page.waitForFunction(() => window.voiceLevel > 0.001 && Math.abs(window.voiceF0 - 330) < 10);
  await page.keyboard.press('Digit5');
  await page.waitForFunction(() => Math.abs(window.voiceF0 - 392) < 10);
  await page.keyboard.press('Escape');
  await page.keyboard.up('i');
  await page.waitForFunction(() => window.voiceLevel < 0.001);

  // Guided playing uses exact pitches. Wrong notes sound without advancing.
  const clickTool = name => page.getByRole('button', { name, exact: true }).click();
  await clickTool('歌曲跟练');
  await page.waitForURL(url + '#follow');
  const progress = page.getByLabel('跟练进度');
  const position = () => progress.evaluate(el => el.value);
  const target = () => page.locator('.vk-piano [data-target=true]').getAttribute('aria-label');
  const song = page.getByLabel('选择歌曲或音轨');
  assert.equal(await target(), 'C4');
  await page.keyboard.press('s');
  assert.equal(await position(), 0);
  await page.getByText('刚才是 D4，再试一次').waitFor();
  await page.locator('.vk-piano [data-target=true]').click();
  assert.equal(await position(), 1);
  assert.equal(await target(), 'D4');
  await page.keyboard.type('sdgdsaa', { delay: 45 });
  await page.getByText('跟练完成 · 正确率 89%').waitFor();
  await clickTool('再练一次');
  assert.equal(await position(), 0);
  for (const [label, first, length] of [['Twinkle, twinkle · 英语', 'Twin', 14], ['아리랑 · 韩语', '아', 43], ['さくら さくら · 日语', 'さ', 50]]) {
    await song.selectOption({ label });
    await page.locator('.vk-scoreline [aria-current=true] span', { hasText: first }).waitFor();
    assert.equal(await progress.getAttribute('max'), String(length));
  }
  await clickTool('配歌词');
  await language.selectOption('ko');
  await page.getByLabel('跟练歌词').fill('노래');
  await language.selectOption('ja');
  assert.match(await page.getByLabel('跟练歌词').inputValue(), /さくら/);
  await language.selectOption('ko');
  assert.equal(await page.getByLabel('跟练歌词').inputValue(), '노래');
  await song.selectOption({ label: '小星星' });
  assert.equal(await progress.getAttribute('max'), '42');
  await page.getByLabel('示范速度').selectOption('1.25');
  await clickTool('播放示范');
  await page.waitForFunction(() => window.voiceLevel > 0.001 && Math.abs(window.voiceF0 - 392) < 14);
  await clickTool('停止示范');
  await page.waitForFunction(() => window.voiceLevel < 0.001);
  assert.equal(await position(), 0);
  await page.locator('.vk-scoreline button').nth(3).click();
  assert.equal(await position(), 3);
  await page.keyboard.press('Backspace');
  assert.equal(await position(), 2);
  await clickTool('听当前音');
  await page.waitForFunction(() => window.voiceLevel > 0.001 && Math.abs(window.voiceF0 - 392) < 14);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.voiceLevel < 0.001);
  assert.equal(await position(), 2);

  await clickTool('导入旋律');
  const upload = bytes => page.getByLabel('导入 MIDI 文件').setInputFiles({
    name: '练习.mid', mimeType: 'audio/midi', buffer: Buffer.from(bytes),
  });
  await upload([0, 1, 2]);
  await page.locator('.vk-import [role=alert]').waitFor();
  await upload([
    77,84,104,100, 0,0,0,6, 0,0, 0,1, 0,96,
    77,84,114,107, 0,0,0,28, 0,144,60,88, 0,145,73,80,
    96,128,60,0, 0,129,73,0, 0,145,55,80, 96,129,55,0, 0,255,47,0,
  ]);
  await page.getByLabel('跟练歌词').waitFor();
  await song.selectOption({ label: '练习 · 音轨 1 · CH 2' });
  await clickTool('配歌词');
  await page.getByLabel('跟练歌词').fill('远山');
  await clickTool('完成配词');
  await song.selectOption({ label: '练习 · 音轨 1 · CH 1' });
  await song.selectOption({ label: '练习 · 音轨 1 · CH 2' });
  assert.equal(await page.locator('.vk-scoreline [aria-current=true] span').innerText(), '远');
  assert.equal(await target(), 'C♯5');
  await page.keyboard.press('w');
  assert.equal(await target(), 'G3');
  await page.keyboard.press('g');
  await page.getByText('跟练完成 · 正确率 100%').waitFor();
  // C-sharp 5 and G3 are the two notes in the imported second channel.
  await clickTool('再练一次');
  await chooseLayout('双排钢琴');
  const playHint = () => page.locator('.vk-lesson-head kbd').innerText();
  assert.equal(await playHint(), '2');
  assert.equal(await target(), 'C♯5');
  await page.keyboard.press('Digit2');
  assert.equal(await position(), 1);
  assert.equal(await playHint(), 'B');
  await chooseLayout('三排音阶');
  assert.equal(await position(), 1);
  await page.keyboard.press('b');
  await page.getByText('跟练完成 · 正确率 100%').waitFor();
  await clickTool('再练一次');
  assert.equal(await playHint(), '空格+Q');
  await page.keyboard.press('q');
  assert.equal(await position(), 0);
  await page.keyboard.down('Space');
  assert.equal(await target(), 'C♯5');
  await page.keyboard.press('q');
  await page.keyboard.up('Space');
  assert.equal(await position(), 1);
  await page.keyboard.press('Home');
  await clickTool('♯ 升半音');
  await page.locator('.vk-keybed [data-target=true]').click();
  assert.equal(await target(), 'G3');
  await page.locator('.vk-keybed [data-target=true]').click();
  await page.getByText('跟练完成 · 正确率 100%').waitFor();
  await chooseLayout('经典单排');

  await clickTool('导入旋律');
  await page.getByLabel('数字简谱').fill("1 2 0 5-");
  await clickTool('载入简谱');
  await page.getByLabel('跟练歌词').fill('风吹过');
  await clickTool('完成配词');
  assert.equal(await page.locator('.vk-scoreline [aria-current=true] span').innerText(), '风');

  // Use a virtual input for MIDI events and real AudioWorklet telemetry for their sound.
  await page.evaluate(() => {
    const port = Object.assign(new EventTarget(), {
      state: 'connected', name: 'Virtual keyboard', id: 'test', open: async () => port, close: async () => port,
    });
    const access = Object.assign(new EventTarget(), { inputs: new Map([['test', port]]) });
    Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => access });
    window.sendMidi = (...data) => port.dispatchEvent(Object.assign(new Event('midimessage'), { data: Uint8Array.from(data) }));
    window.unplug = () => { port.state = 'disconnected'; access.dispatchEvent(new Event('statechange')); };
  });
  await clickTool('连接 MIDI');
  await page.getByLabel('MIDI 输入设备').waitFor();
  await page.evaluate(() => { window.sendMidi(144, 60, 112); window.sendMidi(176, 64, 127); window.sendMidi(144, 60, 0); });
  await page.waitForTimeout(340);
  await page.waitForFunction(() => window.voiceLevel > 0.001 && Math.abs(window.voiceF0 - 262) < 12);
  assert.equal(await position(), 1);
  await page.evaluate(() => window.sendMidi(176, 64, 0));
  await page.waitForFunction(() => window.voiceLevel < 0.001);
  await page.evaluate(() => { window.sendMidi(144, 62, 90); window.sendMidi(128, 62, 0); window.sendMidi(144, 67, 90); });
  await page.getByText('跟练完成 · 正确率 100%').waitFor();
  await page.waitForFunction(() => window.voiceLevel > 0.001 && Math.abs(window.voiceF0 - 392) < 14);
  await clickTool('歌词演奏');
  await page.evaluate(() => window.sendMidi(144, 65, 80));
  await page.waitForFunction(() => window.voiceLevel > 0.001 && Math.abs(window.voiceF0 - 349) < 14);
  assert.equal(await page.locator('.vk-lyrics [aria-current=true]').innerText(), '晚');

  // The same connected MIDI port and shared audio context follow the active airway.
  await clickTool('动物声道');
  await page.waitForURL(url + '#creature');
  await page.locator('.creature-canvas').waitFor();
  await page.evaluate(() => window.sendMidi(144, 60, 96));
  await page.waitForFunction(() => window.animal?.id === 'songbird' &&
    window.animal.outRms > 0.001 && Math.abs(window.animal.params.pitch - 2093) < 5);
  await page.evaluate(() => window.sendMidi(128, 60, 0));
  await page.waitForFunction(() => window.animal.gate < 0.01);
  await page.keyboard.down('a');
  await page.keyboard.down('d');
  await page.waitForFunction(() => window.animal.params.pitch > 2600 && window.animal.gate > 0.5);
  await page.keyboard.up('d');
  await page.waitForFunction(() => Math.abs(window.animal.params.pitch - 2093) < 5 && window.animal.gate > 0.5);
  await page.keyboard.up('a');
  const stage = page.locator('.vk-animal-stage');
  const rect = await stage.boundingBox();
  assert.ok(rect.width > 150 && rect.height > 150);
  await page.mouse.move(rect.x + rect.width * 0.35, rect.y + rect.height * 0.65);
  await page.mouse.down();
  await page.waitForFunction(() => window.animal.params.pitch < 1400 && window.animal.params.pressure < 0.85 && window.animal.gate > 0.9);
  await page.mouse.move(rect.x + rect.width * 0.68, rect.y + rect.height * 0.3, { steps: 5 });
  await page.waitForFunction(() => window.animal.params.pitch > 3000 && window.animal.params.pressure > 1.3);
  await page.mouse.up();
  await page.waitForFunction(() => window.animal.gate < 0.01);
  const species = page.getByLabel('动物声道模型');
  for (const id of ['seal', 'alligator', 'elephant']) {
    await species.selectOption(id);
    await page.keyboard.down('g');
    await page.waitForFunction(id => window.animal?.id === id && window.animal.outRms > 0.001, id);
    await page.keyboard.up('g');
    await page.waitForFunction(() => window.animal.gate < 0.01);
  }
  await page.getByLabel('发声动作').selectOption('trumpet');
  await page.keyboard.press('a');
  await page.waitForFunction(() => window.animal?.call === 'trumpet' && window.animal.outRms > 0.001);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.animal && window.voiceLevel < 0.001);
  await clickTool('口技');
  await page.waitForURL(url + '#beatbox');
  await headCanvas.waitFor();
  await page.keyboard.press('Digit4');
  assert.equal(await page.getByLabel('口技动作').inputValue(), '3');
  await page.locator('.vk-timeline button').nth(1).click();
  assert.equal(await page.locator('.vk-timeline b').nth(1).innerText(), 'Pf');
  await page.getByLabel('节奏预设').selectOption('2');
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.beatStep > 0 && window.voiceLevel > 0.001);
  await page.locator('.vk-timeline [aria-current=true]').waitFor();
  await page.keyboard.down('a');
  await page.waitForFunction(() => window.voiceLevel > 0.001 && Math.abs(window.voiceF0 - 131) < 12);
  await page.getByRole('slider', { name: '哼唱唇隙' }).press('ArrowRight');
  await page.keyboard.up('a');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.beatStep === -1 && window.voiceLevel < 0.001);
  await clickTool('开始循环');
  await page.waitForFunction(() => window.beatStep >= 0);
  await clickTool('动物声道');
  await page.keyboard.down('a');
  await page.waitForFunction(() => window.animal?.id === 'elephant');
  await clickTool('歌词演奏');
  await page.keyboard.up('a');
  await page.waitForFunction(() => !window.animal && window.beatStep === -1 && window.voiceLevel < 0.001);
  await page.keyboard.down('a');
  await page.waitForFunction(() => window.voiceLevel > 0.001 && Math.abs(window.voiceF0 - 262) < 12);
  await page.keyboard.up('a');

  await page.evaluate(() => window.unplug());
  await page.getByText('等待 MIDI 设备').waitFor();
  await page.waitForFunction(() => window.voiceLevel < 0.001);
  await clickTool('断开 MIDI');

  await go('实时发声');
  assert.equal(await page.locator('.xh-syllable-chip').count(), 2);

  // 7. Navigate to text.html and test phrase + audio meter + phoneme sequencer link
  await page.click('a[href="./text.html"]');
  await page.waitForURL(`${url}text.html`);
  await page.getByText('已就绪', { exact: true }).waitFor();
  await page
    .locator('a[href="https://vrytfmcat.github.io/ipa-learning-desk/#unicode-sequencer"]')
    .waitFor();
  assert.equal(await page.isChecked('#mic'), true);
  await page.click('[data-mode=full]');
  await page.fill('#draft', 'e4');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('meter').value > 0.001);
  await page.keyboard.press('Escape');

  // 8. Offline reload on primary keyboard page shows mandatory scheme modal cleanly
  await page.click('a[href="./index.html"]');
  await page.waitForURL(`${url}index.html`);
  await page.context().setOffline(true);
  await page.reload();
  await page.locator('.xh-setup-backdrop').waitFor();

  // Both new pages and WASM are available without a network connection.
  await page.goto(url + 'index.html#play');
  await page.reload();
  await credit.waitFor();
  for (const file of ['CHIMERA-LICENSE.txt', 'THREE-LICENSE.txt', 'WANAKANA-LICENSE.txt']) {
    const notice = await page.evaluate(path => fetch(path).then(r => r.text()), './credits/' + file);
    assert.match(notice, /Permission is hereby granted/);
  }
  await headCanvas.waitFor();
  const offlineHeadBox = await page.locator('.vk-head-stage canvas').boundingBox();
  assert.ok(offlineHeadBox && offlineHeadBox.width > 150 && offlineHeadBox.height > 150);
  await page.locator('.vk-piano').waitFor();
  await chooseLayout('双排钢琴');
  await page.reload();
  await page.locator('.vk-keybed[data-layout=piano]').waitFor();
  await chooseLayout('经典单排');
  await page.locator('.vk-lyrics button').first().waitFor();
  await page.keyboard.down('a');
  await page.waitForFunction(() => window.voiceLevel > 0.001);
  await go('声音工作台');
  await page.keyboard.up('a');
  await page.waitForFunction(() => window.voiceLevel < 0.001);
  assert.equal(await page.getByLabel('输出效果').inputValue(), 'clear');
  await page.goto(url + 'index.html#follow');
  await page.reload();
  await credit.waitFor();
  await headCanvas.waitFor();
  await page.locator('.vk-scoreline span', { hasText: '晚' }).first().waitFor();
  await page.keyboard.press('a');
  await page.waitForFunction(() => window.voiceLevel > 0.001);
  assert.equal(await position(), 1);
  await clickTool('播放示范');
  await page.waitForFunction(() => window.voiceLevel > 0.001 && Math.abs(window.voiceF0 - 294) < 12);
  await go('声音工作台');
  await page.waitForFunction(() => window.voiceLevel < 0.001);
  await go('旋律演奏');
  await language.selectOption('en');
  await page.locator('.vk-lyrics button', { hasText: 'Hel' }).first().waitFor();
  await page.keyboard.down('d');
  await page.waitForFunction(() => window.voiceLevel > 0.001);
  await page.keyboard.up('d');
  await page.goto(url + 'index.html#creature');
  await page.reload();
  await page.locator('.creature-canvas').waitFor();
  await page.keyboard.down('a');
  await page.waitForFunction(() => window.animal?.id === 'songbird' && window.animal.outRms > 0.001);
  await page.keyboard.up('a');
  await clickTool('口技');
  await page.reload();
  await headCanvas.waitFor();
  await clickTool('开始循环');
  await page.waitForFunction(() => window.beatStep >= 0 && window.voiceLevel > 0.001);
  await go('实时发声');
  await page.waitForFunction(() => !window.animal && window.beatStep === -1 && window.voiceLevel < 0.001);
  // Learn on a cold, offline reload, including errors, review, free composition and rules.
  await page.goto(url + 'index.html#learn');
  await page.reload();
  const learn = page.locator('.lk');
  const learnButton = name => learn.getByRole('button', { name, exact: true });
  const lessonWord = learn.locator('h1');
  await learn.locator('[data-key="M"].next').waitFor();
  assert.equal(await lessonWord.innerText(), 'me');
  await page.keyboard.press('m');
  await learn.locator('[data-key="S"].next').waitFor();
  await learnButton('规则说明').click();
  await learn.locator('.lk-rules').waitFor();
  await page.keyboard.press('s');
  await learnButton('回到练习').click();
  await learn.locator('[data-key="S"].next').waitFor();
  await page.keyboard.press('a');
  await learn.locator('.bad').waitFor();
  await page.keyboard.press('s');
  await page.waitForFunction(() => window.voiceLevel > 0.001);
  await page.keyboard.press('Enter');
  assert.equal(await lessonWord.innerText(), 'he');
  await page.keyboard.press('h');
  await learn.locator('[data-key="S"]').click();
  await learn.locator('.good').waitFor();
  await page.keyboard.press('Enter');
  await page.reload();
  await learnButton('待复习 · 1').click();
  assert.equal(await lessonWord.innerText(), 'me');
  await learn.getByLabel('隐藏提示').check();
  assert.equal(await lessonWord.innerText(), '听音默打');
  assert.equal(await learn.locator('kbd').count(), 0);
  await page.keyboard.type('ms');
  await learn.locator('.good').waitFor();
  await page.keyboard.press('Enter');
  await learn.locator('.lk-summary').waitFor();
  await learnButton('规则说明').click();
  await learn.locator('.lk-rules').waitFor();
  await learnButton('回到练习').click();
  await learnButton('自选词句').click();
  await learn.getByLabel('隐藏提示').uncheck();
  const learnText = learn.getByLabel('练习词句');
  await learnText.fill('communication');
  await learnText.press('Enter');
  assert.equal(await learn.locator('.lk-seq > div').count(), 5);
  await page.keyboard.type('kfm');
  await page.keyboard.press('Shift+y');
  await page.keyboard.type('unfkhxy');
  await learn.locator('.good').waitFor();
  await learnButton('按音写词').click();
  await page.keyboard.type('ni');
  await page.keyboard.press('Shift+t');
  await learnButton('night').waitFor();
  await learnButton('knight').click();
  assert.equal(await learn.locator('.lk-result').innerText(), 'knight');
  await learnButton('音标键盘').click();
  await learn.locator('.lk-vchart').waitFor();
  assert.equal(await learn.locator('.lk-board button').count(), 17);
  await page.keyboard.press('j');
  await learn.locator('[data-vkey="J"][data-active="true"]').waitFor();
  await learn.locator('.lk-board [data-key="J"].next').waitFor();
  await learnButton('▶ 听整词 ship').waitFor();
  await page.waitForFunction(() => window.voiceLevel > 0.001);
  await page.keyboard.press('i');
  await learn.locator('[data-vkey="I"][data-active="true"]').waitFor();
  await learn.locator('.lk-vchart-glide[data-key="I"][data-active="true"]').waitFor();
  await learn.locator('[data-vkey="S"]').click();
  await learn.locator('.lk-board [data-key="S"].next').waitFor();
  await learnButton('▶ 听整词 sheep').click();
  await learnButton('辅音 + i').click();
  await learn.locator('.lk-cchart').waitFor();
  await page.keyboard.press('x');
  await learn.locator('[data-ckey="X"][data-active="true"]').waitFor();
  await learnButton('听音找键').click();
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.voiceLevel > 0.001);
  await learnButton('自由探索').click();
  await learnButton('易混对照').click();
  await learn.locator('.lk-vchart').waitFor();
  for (const [i, pair] of ['lip / leap', 'pick / peak', 'ship / sheep'].entries()) {
    await learnButton('换一组词 · ' + (i + 1) + '/3').click();
    await learnButton('去拼 ' + pair + ' →').waitFor();
  }
  await learnButton('去拼 ship / sheep →').click();
  assert.equal(await learnText.inputValue(), 'ship sheep');
  for (const vowel of ['j', 's']) {
    await page.keyboard.type('x' + vowel);
    await page.keyboard.press('Shift+p');
  }
  await learn.locator('.good').waitFor();
  await learnButton('粤语').click();
  await learnButton('自选词句').click();
  await learnText.fill('你好');
  await learnText.press('Enter');
  assert.deepEqual(await learn.locator('.lk-seq .piece').allTextContents(), ['nei5', 'hou2']);
  await page.keyboard.type('nei5hou2');
  await learn.locator('.good').waitFor();
  await page.waitForFunction(() => window.voiceLevel > 0.001);
  await go('实时发声');
  await page.waitForFunction(() => window.voiceLevel < 0.001);
  assert.equal(await page.locator('.xh-chip-py').count(), 0);

  assert.deepEqual(errors, []);
  console.log('E2E OK');
} finally {
  await browser?.close();
  child.kill();
}
