import './offline.js';
import { initChimera } from '@chimera/wasm/chimera.ts';
import { buildMandarinPhrases, parse } from './input.js';

const el = (id) => document.getElementById(id);
const draft = el('draft');
const dialog = document.querySelector('dialog');
const micToggle = el('mic');

const samples = {
  han: '你好，请问这个多少钱？',
  full: 'ni3 hao3',
  double: 'NI3 HC3',
  ipa: 'ni / hau',
  symbol: '◉',
};
const tips = {
  han: '输入汉字，按回车朗读',
  full: 'ni3 hao3 或 nǐ hǎo',
  double: 'NI3 HC3',
  ipa: '输入 IPA，用 / 分段',
  symbol: '输入已设置读音的符号',
};
const builtins = [
  '你好！',
  '请稍等，我正在打字。',
  '麻烦再说一遍。',
  '这个多少钱？',
  '可以微信支付吗？',
  '谢谢！',
];

let mode = 'han';
let latest;
let serial = 0;
let frame;
let api;
let undo = [];
let composing = false;
const drafts = new Map();

function store(name, value) {
  try {
    localStorage.setItem('talkkeys.' + name, JSON.stringify(value));
    return true;
  } catch {
    message('浏览器无法保存，请检查存储权限。');
    return false;
  }
}

function load(name, fallback = []) {
  try {
    const raw = localStorage.getItem('talkkeys.' + name);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function saveSession() {
  try {
    drafts.set(mode, { value: draft.value, undo });
    sessionStorage.setItem(
      'talkkeys.session',
      JSON.stringify({ mode, drafts: [...drafts.entries()] }),
    );
  } catch {
    // ignore sessionStorage failure
  }
}

function restoreSession() {
  try {
    const raw = sessionStorage.getItem('talkkeys.session');
    if (!raw) return;
    const savedSession = JSON.parse(raw);
    if (Array.isArray(savedSession?.drafts)) {
      for (const [m, d] of savedSession.drafts) {
        if (typeof m === 'string' && d && typeof d.value === 'string') {
          drafts.set(m, { value: d.value, undo: Array.isArray(d.undo) ? d.undo : [] });
        }
      }
    }
    if (typeof savedSession?.mode === 'string' && tips[savedSession.mode]) {
      mode = savedSession.mode;
    }
  } catch {
    // ignore malformed session state
  }
}

let saved = load('phrases', []);
let mapping = new Map(load('mapping', []));
el('mapping').value = [...mapping].map((pair) => pair.join(' ')).join('\n');
micToggle.checked = load('mic', true) !== false;

function message(value) {
  el('message').textContent = value;
}

function preview() {
  el('tones').hidden = !['full', 'double'].includes(mode);
  el('undo').disabled = !undo.length;
  el('preview').className = '';
  saveSession();
  try {
    if (!draft.value.trim()) {
      el('preview').textContent = ['full', 'double'].includes(mode)
        ? '数字 1–4 标四声，5 标轻声。空格分音节。'
        : 'Enter 朗读 · Shift + Enter 换行 · Esc 停止';
      return;
    }
    const item = parse(draft.value, mode, mapping);
    el('preview').textContent =
      mode === 'han'
        ? '普通话自动配调 · Shift + Enter 换行'
        : mode === 'ipa'
          ? 'IPA 合成 · / 分段'
          : item.text + (item.defaults ? '　未标调音节暂按一声' : '');
  } catch (e) {
    el('preview').className = 'bad';
    el('preview').textContent = e.message;
  }
}

function snapshot() {
  if (undo.at(-1) !== draft.value) undo.push(draft.value);
  if (undo.length > 50) undo.shift();
}

function select(next, saveCurrent = true) {
  if (saveCurrent) drafts.set(mode, { value: draft.value, undo });
  mode = next;
  undo = drafts.get(mode)?.undo || [];
  draft.value = drafts.get(mode)?.value || '';
  draft.placeholder = tips[mode];
  for (const b of document.querySelectorAll('[data-mode]')) {
    b.setAttribute('aria-pressed', String(mode === b.dataset.mode));
  }
  preview();
}

function fill(text) {
  snapshot();
  draft.value = text;
  preview();
  draft.focus();
}

function current() {
  return parse(draft.value, mode, mapping);
}

function stop() {
  serial++;
  cancelAnimationFrame(frame);
  api?.stopSpeaking();
  document.querySelector('meter').value = 0;
  message('已停止');
}

async function say(item) {
  if (!api) {
    message('引擎还在加载，请稍后重试。');
    return;
  }
  stop();
  const ticket = serial;
  try {
    message('准备发声…');
    const { engine, zh, g2p, mandarinPhrases, ipaToPhrases, speakPhrases, PRESETS } = api;
    await engine.start();
    if (ticket !== serial) return;
    if (!engine.running) throw Error(engine.error || '请再次点击朗读以启用音频');
    const voice = el('voice').value;
    const body = PRESETS[voice];
    const f0 = ({ male: 139, female: 220, child: 294 })[voice] * 2 ** (Number(el('pitch').value) / 12);
    engine.setBody(body);
    engine.setVolume(Number(el('volume').value) / 100);
    engine.setMic(micToggle.checked);
    if (!item.ipa) {
      await Promise.all([zh.load('./data/mandarin.txt.gz'), g2p.load('./data/cmudict.txt.gz')]);
    }
    if (ticket !== serial) return;
    const phrases = item.ipa
      ? ipaToPhrases(item.text)
      : buildMandarinPhrases(item.text, mandarinPhrases);
    if (!phrases.some((p) => p.segments.length)) throw Error('没有可合成的音节，请检查输入。');
    const result = speakPhrases(phrases, {
      body,
      f0,
      rate: Number(el('rate').value),
      englishSpeech: !!item.ipa,
    });
    latest = item;
    el('again').disabled = false;
    const deadline = performance.now() + result.plan.end * 1000 + 2000;
    message('正在说 · ' + item.display);
    function tick() {
      if (ticket !== serial) return;
      document.querySelector('meter').value = engine.level();
      if (api.speakingNow() && performance.now() < deadline) {
        frame = requestAnimationFrame(tick);
      } else {
        message('已说完 · ' + item.display);
        document.querySelector('meter').value = 0;
      }
    }
    frame = requestAnimationFrame(tick);
  } catch (e) {
    if (ticket === serial) message('发声失败 · ' + e.message);
  }
}

function act(fn) {
  try {
    fn(current());
  } catch (e) {
    message(e.message);
  }
}

function renderPhrases() {
  const list = el('phrases');
  list.replaceChildren();
  for (const [i, p] of [...saved, ...builtins.map((raw) => ({ mode: 'han', raw }))].entries()) {
    const row = document.createElement('div');
    row.className = 'phrase';
    function button(text, fn) {
      const b = document.createElement('button');
      b.textContent = text;
      b.onclick = fn;
      row.append(b);
      return b;
    }
    const sayButton = button(p.raw, () => {
      try {
        say(parse(p.raw, p.mode, mapping));
      } catch (e) {
        message(e.message);
      }
    });
    if (i < 8) {
      const key = document.createElement('kbd');
      key.textContent = 'F' + (i + 1);
      sayButton.prepend(key);
    }
    button('编辑', () => {
      select(p.mode);
      fill(p.raw);
    });
    if (i < saved.length) {
      button('×', () => {
        const next = saved.filter((_, k) => k !== i);
        if (store('phrases', next)) {
          saved = next;
          renderPhrases();
        }
      }).setAttribute('aria-label', '取消收藏 ' + p.raw);
    }
    list.append(row);
  }
}

for (const b of document.querySelectorAll('[data-mode]')) {
  b.onclick = () => {
    select(b.dataset.mode);
    draft.focus();
  };
}

for (const b of document.querySelectorAll('[data-tone]')) {
  b.onclick = () => {
    const pos = draft.selectionStart;
    const before = draft.value.slice(0, pos).trimEnd();
    if (!/[a-zü1-5āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]$/i.test(before)) {
      message('先输入一个音节。');
      return;
    }
    snapshot();
    const updated = before.replace(/[1-5]$/, '') + b.dataset.tone;
    draft.value = updated + draft.value.slice(before.length);
    draft.focus();
    draft.setSelectionRange(updated.length, updated.length);
    preview();
  };
}

draft.onbeforeinput = snapshot;
draft.oninput = preview;
draft.oncompositionstart = () => (composing = true);
draft.oncompositionend = () => (composing = false);
draft.onkeydown = (e) => {
  if (!e.defaultPrevented && e.key === 'Enter' && !e.shiftKey && !e.isComposing && !composing && e.keyCode !== 229) {
    e.preventDefault();
    if (!e.repeat) act(say);
  }
};

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !e.isComposing) stop();
});
window.addEventListener('pagehide', () => {
  saveSession();
  stop();
});

el('example').onclick = () => fill(samples[mode]);
el('undo').onclick = () => {
  if (undo.length) {
    draft.value = undo.pop();
    preview();
  }
};
el('clear').onclick = () => fill('');
el('say').onclick = () => act(say);
el('again').onclick = () => say(latest);
el('stop').onclick = el('mute').onclick = stop;
el('volume').oninput = () => api?.engine.setVolume(Number(el('volume').value) / 100);
micToggle.onchange = () => {
  store('mic', micToggle.checked);
  api?.engine.setMic(micToggle.checked);
};

el('save').onclick = () =>
  act(() => {
    const raw = draft.value.trim();
    const next = [{ mode, raw }, ...saved.filter((p) => p.raw !== raw || p.mode !== mode)];
    if (store('phrases', next)) {
      saved = next;
      renderPhrases();
      message('已收藏');
    }
  });

el('saveMap').onclick = () => {
  const next = new Map();
  for (const line of el('mapping').value.split('\n')) {
    if (!line.trim()) continue;
    const match = line.trim().match(/^(\S+)\s+(.+)$/u);
    if (!match || next.has(match[1])) {
      message('请每行写一个不同的符号和读音。');
      return;
    }
    next.set(match[1], match[2]);
  }
  if (store('mapping', [...next])) {
    mapping = next;
    message('已保存符号读音');
    preview();
  }
};

el('show').onclick = () => {
  const text = draft.value.trim() || latest?.display;
  if (!text) {
    message('先输入或说一句话。');
    return;
  }
  el('large').textContent = text;
  el('large').style.transform = '';
  dialog.showModal();
};
el('flip').onclick = () => {
  const style = el('large').style;
  style.transform = style.transform ? '' : 'rotate(180deg)';
};
el('close').onclick = () => dialog.close();
el('read').onclick = () => (draft.value.trim() ? act(say) : say(latest));

document.addEventListener(
  'keydown',
  (event) => {
    if (event.isComposing || composing || event.metaKey || event.altKey || event.shiftKey || dialog.open || event.target === el('mapping')) {
      return;
    }
    if (event.ctrlKey && event.code === 'Enter') {
      event.preventDefault();
      if (!event.repeat && latest) say(latest);
      return;
    }
    if (event.ctrlKey) return;
    const match = /^F([1-8])$/.exec(event.code);
    if (!match) return;
    const button = el('phrases').children[Number(match[1]) - 1]?.firstElementChild;
    if (button) {
      event.preventDefault();
      if (!event.repeat) button.click();
    }
  },
  true,
);

restoreSession();
select(mode, false);
renderPhrases();

try {
  await initChimera();
  const [speech, audio, phonetics, body] = await Promise.all([
    import('@chimera/ui/speech.ts'),
    import('@chimera/audio/AudioEngine.ts'),
    import('@chimera/wasm/engine.ts'),
    import('@chimera/ui/body.ts'),
  ]);
  api = { ...speech, ...audio, ...phonetics, ...body };
  api.engine.setMic(micToggle.checked);
  message('已就绪');
} catch (e) {
  message('引擎加载失败，请刷新 · ' + e.message);
}
