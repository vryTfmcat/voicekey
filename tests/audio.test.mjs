// Node 22.15+, run via npm run test:audio. Drive the real worklet in 128-frame quanta.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { initChimera, chimeraModule } from "../src/wasm/chimera.ts";

await initChimera(readFileSync(new URL("../src/wasm/chimera.wasm", import.meta.url)));
globalThis.sampleRate = 48000;
let Processor, creatureFrame;
const frames = [];
let time = 0;
globalThis.AudioWorkletProcessor = class {
  port = { postMessage(message) {
    if (message.type === "error") throw Error(message.message);
    if (message.type === "ctelemetry") creatureFrame = message.t;
    if (message.type === "telemetry") frames.push({ at: time, ...message.t });
  } };
};
globalThis.registerProcessor = (_, ctor) => { Processor = ctor; };
await import("../src/worklet/processor.ts");
registerHooks({ resolve(id, context, next) {
  if (id.endsWith("?worker&url")) return { url: "data:text/javascript,export default ''", shortCircuit: true };
  return next(id, context);
} });
globalThis.fetch = async url => {
  assert.equal(url, "./data/mandarin.txt.gz");
  return new Response(readFileSync(new URL("../public/data/mandarin.txt.gz", import.meta.url)));
};
const { engine } = await import("../src/audio/AudioEngine.ts");
const { useVoice, midiToHz } = await import("../src/xiaohe/voice.ts");
const { handleLetterDown, handleLetterUp, ensureMandarinLexicon, panicSilence, useXiaoheStore } =
  await import("../src/xiaohe/keyboardAudio.ts");
const { predictor, PinyinPredictor } = await import("../src/xiaohe/predictor.ts");
const { Singer } = await import("../src/xiaohe/singing.ts");
const { mandarinPhrases, lyricsToSyllables } = await import("../src/wasm/engine.ts");
const { LEGAL_SYLLABLES } = await import("../src/xiaohe/layout.ts");
const { spokenPhrases, resolveMandarinSyllable } = await import("../src/xiaohe/mandarinSyllable.ts");
const { MandarinStream, sentencePlan } = await import("../src/xiaohe/prosody.ts");
await ensureMandarinLexicon();
assert.equal(useXiaoheStore.getState().lexiconLoaded, true);
const worklet = new Processor({ processorOptions: { module: chimeraModule() } });
engine.ctx = { state: "running", get currentTime() { return time / 48000; } };
engine.node = { port: { postMessage(data) { worklet.port.onmessage({ data }); } } };
Object.defineProperty(performance, "now", { value: () => time / 48 });
const buffer = new Float32Array(128);
function render(ms) {
  const end = time + Math.round(ms * 48 / 128) * 128;
  let peak = 0;
  for (; time < end; time += 128) {
    worklet.process([], [[buffer]]);
    for (const value of buffer) peak = Math.max(peak, Math.abs(value));
  }
  assert.ok(Number.isFinite(peak));
  return peak;
}
async function press(key, duration) {
  const code = "Key" + key.toUpperCase();
  await handleLetterDown(key, code);
  render(48);
  handleLetterUp(key, code);
  render(duration - 48);
}

test("200 ms after zhong: next initial must not delete the velar nasal", async () => {
  for (const connected of [false, true]) {
    useXiaoheStore.getState().clearHistory();
    useVoice.getState().setConnected(connected);
    frames.length = 0;
    await press("v", 96);
    await press("s", 200);
    await press("g", 96);
    await press("o", 450);
    assert.equal(frames.some(f => f.active.includes("ŋ") && f.velumPort > 0.05), connected);
    assert.ok(frames.some(f => f.active.includes("ɔ") && f.voicing > 0.3));
    assert.deepEqual(useXiaoheStore.getState().history.map(h => h.pinyin), ["zhong", "guo"]);
  }
});

test("phrase context changes future predictions, no retrospective syllable commits", async () => {
  useXiaoheStore.getState().clearHistory();
  for (const key of "woxlheuv") await press(key, 104);
  const { history } = useXiaoheStore.getState();
  assert.equal(predictor.predict(history).text, "我想喝水");
  assert.deepEqual(history.map(s => s.spokenTone), [3, 3, 1, 3]);
  const pred = keys => predictor.predict(keys.split(" ").map(pinyin => ({ pinyin }))).text;
  assert.equal(pred("wo xiang he ni"), "我想和你");
  assert.equal(pred("qing shao deng yi xia"), "请稍等一下");
  panicSilence();
  render(200);
  assert.ok(render(400) < 0.005, "Esc must silence queued notes");
});

test("personal choices are optional, resettable, and subordinate to explicit tones", () => {
  const model = new PinyinPredictor();
  const items = [{ pinyin: "ni" }];
  model.learn(items, "泥");
  assert.equal(model.predict(items).text, "你");
  model.setLearning(true);
  for (let i = 0; i < 10; i++) model.learn(items, "泥");
  assert.equal(model.predict(items).text, "泥");
  assert.equal(model.predict([{ pinyin: "ni", tone: 3 }]).text, "你");
  model.clearPersonal();
  assert.equal(model.predict(items).text, "你");
});

test("every mapped syllable has playable gestures, including standalone m/n and single vowels", () => {
  for (const py of LEGAL_SYLLABLES) {
    const stream = new MandarinStream();
    const { plan } = stream.next(spokenPhrases(py, 1), useVoice.getState().voice, 0, null);
    assert.ok(resolveMandarinSyllable(py), py);
    assert.ok(plan.segments.length && plan.segments.every(s => s.t1 > s.t0 && s.kind !== "?"), py);
    assert.ok(plan.gestures.some(g => g.targets.breath > 0), py);
  }
});

test("sentence plan keeps third-tone sandhi and shortens aligned neutral tones", () => {
  const voice = useVoice.getState().voice;
  const hello = mandarinPhrases("你好");
  assert.deepEqual(hello.flatMap(p => p.segments.map(s => s.tone).filter(Boolean)), [2, 3]);
  const thanks = mandarinPhrases("谢谢");
  const normal = sentencePlan(thanks, voice, "谢谢");
  const light = sentencePlan(thanks, voice, "谢谢", [4, 5]);
  assert.ok(light.end < normal.end);
});

test("rapid bursts stay bounded and preserve n/ng and lexical pitch targets", () => {
  const line = new MandarinStream();
  for (let i = 0; i < 40; i++) {
    const { plan, duration } = line.next(mandarinPhrases(i % 2 ? "min2" : "ming2"),
      useVoice.getState().voice, i * 0.075, null);
    assert.ok(duration < 0.85);
    assert.equal(plan.segments.at(-1).ipa, i % 2 ? "n" : "ŋ");
    assert.ok(plan.gestures.filter(g => g.targets.f0).length >= 2);
  }
});

test("note on, melisma, legato, note off and silence use the real voice engine", () => {
  const singer = new Singer();
  const [one, two] = lyricsToSyllables("中国", "zh");
  singer.play("A", 60, one, true, false);
  assert.ok(render(480) > 0.01);
  assert.ok(Math.abs(frames.at(-1).f0 - midiToHz(60)) < 12);
  singer.play("S", 64, one, true, true);
  singer.release("A");
  assert.ok(render(340) > 0.01);
  assert.ok(Math.abs(frames.at(-1).f0 - midiToHz(64)) < 16);
  singer.play("D", 62, two, true, false);
  render(380);
  assert.ok(Math.abs(frames.at(-1).f0 - midiToHz(62)) < 16);
  singer.release("D");
  render(420);
  assert.ok(render(180) < 0.005);
  singer.stop();
});

test("all practice lyrics map to one singable syllable per note", async () => {
  const { SONGS } = await import("../src/xiaohe/melody.ts");
  for (const song of SONGS) {
    const syllables = lyricsToSyllables(song.lyrics, "zh");
    assert.equal(syllables.length, song.notes.length, song.title);
    assert.deepEqual(syllables.map(s => s.text), [...song.lyrics]);
  }
});

test("demo renders two pitches with a rest at the requested speed, then goes quiet", async () => {
  const { previewSong } = await import("../src/xiaohe/songPreview.ts");
  const { parseNumbers } = await import("../src/xiaohe/melody.ts");
  const moves = [];
  let tick;
  globalThis.requestAnimationFrame = fn => { tick = fn; return 1; };
  try {
    previewSong(parseNumbers("1 0 5", 120), lyricsToSyllables("啦啦", "zh"), 0.75, (i, rest) => moves.push(rest ? "rest" : i));
    const results = [];
    for (let i = 0; i < 30; i++) {
      const peak = render(100);
      const step = tick;
      tick = undefined;
      step?.();
      results.push({ peak, f0: frames.at(-1).f0 });
    }
    assert.ok(results[5].peak > 0.005 && Math.abs(results[5].f0 - midiToHz(60)) < 12);
    assert.ok(results[12].peak < 0.005);
    assert.ok(results[18].peak > 0.005 && Math.abs(results[18].f0 - midiToHz(67)) < 16);
    assert.ok(results[29].peak < 0.005);
    assert.deepEqual(moves, [0, "rest", 1, null]);
  } finally {
    delete globalThis.requestAnimationFrame;
  }
});

test("English dictionary, Hangul and kana drive the same physical singer and align with scores", async () => {
  const { gunzipSync } = await import("node:zlib");
  const { EnglishG2P } = await import("../src/wasm/engine.ts");
  const dict = new EnglishG2P();
  dict.setDictionaryText(gunzipSync(readFileSync(new URL("../public/data/cmudict.txt.gz", import.meta.url))).toString());
  const { parseVocals, librarySongs } = await import("../src/xiaohe/vocals.ts");
  const roman = parseVocals("arigatou", "ja").syllables;
  assert.deepEqual(roman.map(s => s.text), [..."ありがとう"]);
  assert.equal(roman.at(-1).melisma, true);
  assert.equal(parseVocals("桜", "ja").syllables.length, 0);
  assert.equal(parseVocals("먹어", "ko").syllables[1].onset[0].ipa, "g");
  assert.deepEqual(parseVocals("Hello", "en").syllables.map(s => s.text), ["Hel", "lo"]);
  for (const score of librarySongs.filter(s => s.language)) {
    const line = parseVocals(score.lyrics, score.language).syllables;
    assert.equal(line.length, score.notes.length, score.title);
    const singer = new Singer();
    singer.play("A", 60, line[0], false, false);
    assert.ok(render(510) > 0.01, score.title);
    assert.ok(Math.abs(frames.at(-1).f0 - midiToHz(60)) < 16);
    singer.stop();
    render(330);
  }
});

test("four sustained physical airways report pressure, all calls render and return to silence", async () => {
  const { CREATURES } = await import("../src/wasm/engine.ts");
  const { creatureHz, atFraction } = await import("../src/xiaohe/tractInstrument.ts");
  let calls = 0;
  for (const def of CREATURES) {
    const pitch = def.params.find(p => p.role === "pitch");
    for (let midi = 0; midi <= 127; midi++) {
      const hz = creatureHz(midi, pitch);
      assert.ok(hz >= pitch.min && hz <= pitch.max);
    }
    engine.setCreature(def.id, { pitch: creatureHz(60, pitch) });
    engine.gate(1);
    assert.ok(render(700) > 0.001, def.id);
    assert.equal(creatureFrame.id, def.id);
    assert.ok(Object.values(creatureFrame.tubes).some(tube => tube.rms.some(x => x > 0)));
    assert.ok(Math.abs(creatureFrame.params.pitch - creatureHz(60, pitch)) < 1);
    engine.gate(0);
    render(400);
    assert.ok(atFraction(pitch, 0.75) > atFraction(pitch, 0.25));
    for (const call of def.calls) {
      engine.playCall(call.id);
      assert.ok(render(550) > 0.0001, def.id + "." + call.id);
      engine.stopCall();
      render(200);
      calls++;
    }
    engine.setCreature("human");
    render(450);
    assert.ok(render(100) < 0.005);
  }
  assert.equal(calls, 15);
});

test("beatbox gestures and a live sequence use the worklet, including stop during a loop", async () => {
  const { BEAT_SOUNDS, BEAT_PRESETS, beatReady, parseBeat, NEUTRAL } = await import("../src/wasm/engine.ts");
  worklet.port.onmessage({ data: { type: "artic", values: beatReady(useVoice.getState().body) } });
  for (const s of BEAT_SOUNDS) {
    engine.beatHit(s.id);
    assert.ok(render(380) > 0.0005, s.id);
    render(150);
  }
  for (const p of BEAT_PRESETS) {
    const steps = parseBeat(p.text);
    assert.equal(steps.length, 16);
    engine.setBeat({ steps, bpm: p.bpm, swing: p.swing, playing: true });
    assert.ok(render(550) > 0.001, p.name);
    engine.setBeat({ playing: false });
    render(300);
    assert.ok(render(120) < 0.005);
  }
  worklet.port.onmessage({ data: { type: "artic", values: NEUTRAL } });
});
