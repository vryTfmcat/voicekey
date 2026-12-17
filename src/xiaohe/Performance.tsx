import { Suspense, lazy, useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { engine } from "../audio/AudioEngine.ts";
import type { MouthWord } from "../ui/mouthWords.ts";
import type { Syllable } from "../wasm/engine.ts";
import { useXiaoheStore } from "./keyboardAudio.ts";
import { resolveMandarinSyllable } from "./mandarinSyllable.ts";
import { codeToSchemeKey, resolveShuangpin, SCHEME_LIST, type ShuangpinSchemeId } from "./schemes.ts";
import { Singer } from "./singing.ts";
import { Fader } from "./Studio.tsx";
import { TractCanvas } from "./TractCanvas.tsx";
import { midiToHz } from "./voice.ts";
import { examples, guidance, phones, useVocals, type SingingLanguage } from "./vocals.ts";
import { LanguageSelect } from "./LanguageSelect.tsx";
import { Follow, useLesson } from "./Follow.tsx";
import { beatKeys, useTractInstrument } from "./tractInstrument.ts";
import { AnimalStage, AnimalControls, BeatControls, HumControls, SpeciesSelect } from "./Airways.tsx";
import type { InstrumentMode } from "./pages.ts";
import { MidiInput } from "./MidiInput.tsx";
import { BLACK_KEYS as blacks, DEFAULT_LYRICS, keyboardBase, PIANO_KEYS as keys, pitchName, WHITE_KEYS as white } from "./melody.ts";

const TractCanvas3D = lazy(() => import("./TractCanvas3D.tsx").then(m => ({ default: m.TractCanvas3D })));

const storageKey = (lang: SingingLanguage) => lang === "zh" ? "voicekey.lyrics" : "voicekey.lyrics." + lang;
const positions = [1, 2, 4, 5, 6];

interface Props {
  stopRef: RefObject<(() => void) | null>;
  sentence: string;
  mode: InstrumentMode;
  onMode: (mode: InstrumentMode) => void;
}

export function Performance({ stopRef, sentence, mode, onMode }: Props) {
  const following = mode === "follow";
  const model = useTractInstrument(mode);
  const { effect, creature, stop: stopModel } = model;
  const ready = useXiaoheStore(s => s.lexiconLoaded);
  const mainScheme = useXiaoheStore(s => s.scheme);
  const [scheme, setScheme] = useState<ShuangpinSchemeId>(mainScheme === "quanpin" ? "xiaohe" : mainScheme);
  const [isLive, setLive] = useState(false);
  const live = mode === "play" && isLive;
  const lesson = useLesson(ready);
  const { stopDemo } = lesson;
  const [language, setLanguage] = useState<SingingLanguage>("zh");
  const [drafts, setDrafts] = useState(() => {
    const saved = { ...examples, zh: sentence || DEFAULT_LYRICS };
    for (const code of Object.keys(saved) as SingingLanguage[]) {
      try { saved[code] = sessionStorage.getItem(storageKey(code)) ?? saved[code]; }
      catch { /* private browsing */ }
    }
    return saved;
  });
  const lyrics = drafts[language];
  const { syllables, message } = useVocals(lyrics, language, ready);
  const [cursor, setCursor] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const [note, setNote] = useState(60);
  const [octave, setOctave] = useState(4);
  const [hold, setHold] = useState(false);
  const [legato, setLegato] = useState(true);
  const [initial, setInitial] = useState("");
  const [error, setError] = useState("");
  const [sung, setSung] = useState("");
  const [head3d, setHead3d] = useState(true);
  const [webglLost, setWebglLost] = useState(false);
  const [resetCount, setResetCount] = useState(0);
  const [player] = useState(() => new Singer());
  const playing = useRef<{ key: string; syl: Syllable; released: boolean } | null>(null);
  const wordSeq = useRef(0);
  const sungWordRef = useRef<MouthWord | null>(null);
  const demoWordRef = useRef<MouthWord | null>(null);
  const next = useRef(0);
  const last = useRef(-1);
  const display = useRef<HTMLDivElement>(null);
  const [register, setRegister] = useState(3);
  const range = mode === "beatbox" ? register : octave;
  const preferred = following || creature ? 60 : (range + 1) * 12;
  const target = following ? lesson.target : undefined;
  const demo = following && lesson.demo !== null;
  demoWordRef.current = demo && !lesson.resting && lesson.syllables.length
    ? { key: "demo:" + lesson.shown, text: lesson.syllables[lesson.shown % lesson.syllables.length].text }
    : null;
  const base = following ? keyboardBase(target ?? note, preferred) : preferred;
  const lit = effect ? model.active : demo ? (lesson.resting ? null : target) : active;
  const shown = lit ?? target ?? (effect ? preferred : note);
  const getMouthWord = useCallback(() => demoWordRef.current ?? sungWordRef.current, []);
  const handleWebGLUnavailable = useCallback(() => {
    setWebglLost(true);
    setHead3d(false);
  }, []);
  const stop = useCallback(() => {
    stopDemo();
    stopModel();
    playing.current = null;
    sungWordRef.current = null;
    player.stop();
    setActive(null);
    setCursor(next.current);
    setInitial("");
    setSung("");
    setError("");
  }, [player, stopDemo, stopModel]);

  useEffect(() => {
    stopRef.current = stop;
    const hidden = () => { if (document.hidden) stop(); };
    const off = engine.onRebuilt(stop);
    window.addEventListener("blur", stop);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      off();
      stopRef.current = null;
      playing.current = null;
      player.stop();
      window.removeEventListener("blur", stop);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [stopRef, stop, player]);

  useEffect(() => {
    const el = display.current?.querySelector<HTMLElement>('[aria-current="true"]');
    if (el && display.current) display.current.scrollLeft = el.offsetLeft - display.current.clientWidth / 2 + el.clientWidth / 2;
  }, [cursor, active]);

  function seek(index: number) {
    stop();
    last.current = -1;
    next.current = index;
    setCursor(index);
  }

  function sing(key: string, pitch: number, syl: Syllable, extend: boolean, velocity = 96) {
    const request = { key, syl, released: false };
    playing.current = request;
    const fire = () => {
      if (playing.current !== request || !engine.running) return;
      player.play(key, pitch, syl, legato, extend || !!syl.melisma, velocity);
      sungWordRef.current = { key: "sing:" + (++wordSeq.current), text: syl.text };
      setActive(pitch);
      setNote(pitch);
      setSung(syl.text);
      setError("");
      if (request.released) up(key);
    };
    if (engine.running) fire();
    else void useXiaoheStore.getState().ensureStarted().then(fire);
  }

  function down(key: string, pitch: number, shift: boolean, velocity = 96) {
    if (effect) { model.down(key, pitch, velocity); return; }
    if (following) {
      if (demo) stop();
      const syl = lesson.hit(pitch);
      if (syl) sing(key, pitch, syl, false, velocity);
      return;
    }
    if (live) {
      setNote(pitch);
      const n = playing.current;
      if (n) sing(n.key, pitch, n.syl, true, velocity);
      return;
    }
    if (!syllables.length) return;
    const extend = (hold || shift) && last.current >= 0;
    const index = extend ? last.current : next.current % syllables.length;
    last.current = index;
    next.current = (index + 1) % syllables.length;
    setCursor(index);
    sing(key, pitch, syllables[index], extend && playing.current !== null, velocity);
  }

  function up(key: string) {
    if (effect) { model.up(key); return; }
    if (playing.current?.key !== key) return;
    if (!engine.running) { playing.current.released = true; return; }
    playing.current = null;
    sungWordRef.current = null;
    player.release(key);
    setActive(null);
    if (!live && !following) setCursor(next.current);
  }

  useEffect(() => {
    function press(e: KeyboardEvent) {
      if (e.code === "Escape") {
        stop();
        (e.target as HTMLElement)?.blur?.();
        return;
      }
      if (e.isComposing || e.ctrlKey || e.altKey || e.metaKey ||
        (e.target as HTMLElement)?.matches?.("input:not([type=range]),textarea,select,[contenteditable]")) return;
      if (mode === "beatbox" && (/^Digit[0-9]$/.test(e.code) || e.code === "Space")) {
        e.preventDefault();
        if (e.repeat) return;
        if (e.code === "Space") model.toggle();
        else model.strike(beatKeys.indexOf(e.code.slice(5)));
        return;
      }
      const pitch = /^Digit[1-8]$/.test(e.code) ? white[Number(e.code.slice(5)) - 1]
        : !live && /^Key[A-Z]$/.test(e.code) ? keys.indexOf(e.code.slice(3)) : -1;
      const letter = live && codeToSchemeKey(e.code, scheme);
      if (effect && pitch < 0) return;
      if (pitch < 0 && !letter && !["Home", "Backspace"].includes(e.code)) return;
      e.preventDefault();
      if (e.repeat) return;
      if (pitch >= 0) down(e.code, base + pitch, e.shiftKey);
      else if (following) {
        stop();
        lesson.seek(e.code === "Home" ? 0 : lesson.progress.index - 1);
      } else if (letter) {
        if (!initial) { setInitial(letter); setError(""); return; }
        const result = resolveShuangpin(scheme, initial, letter);
        const syl = result?.legal && resolveMandarinSyllable(result.pinyin);
        if (!syl) { setError("韵母不匹配，重选或按退格"); return; }
        setInitial("");
        sing(e.code, note, { ...syl, text: result.pinyin }, false);
      } else if (e.code === "Home") seek(0);
      else if (live) { setInitial(""); setError(""); }
      else seek(Math.max(0, next.current - 1));
    }
    const release = (e: KeyboardEvent) => up(e.code);
    window.addEventListener("keydown", press);
    window.addEventListener("keyup", release);
    return () => {
      window.removeEventListener("keydown", press);
      window.removeEventListener("keyup", release);
    };
  });

  function pianoKey(i: number, black: boolean) {
    const number = white.indexOf(i);
    return <button key={i} aria-label={pitchName(base + i)}
      data-target={!demo && target === base + i}
      className={black ? "vk-black" : "vk-white"} aria-pressed={lit === base + i || (live && note === base + i)}
      style={black ? { left: (positions[blacks.indexOf(i)] * 12.5) + "%" } : undefined}
      onPointerDown={e => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        down("p" + e.pointerId, base + i, e.shiftKey);
      }}
      onLostPointerCapture={e => up("p" + e.pointerId)}
      onPointerUp={e => up("p" + e.pointerId)}
      onPointerCancel={e => up("p" + e.pointerId)}
      onClick={e => {
        if (e.detail === 0) {
          const id = "tap" + performance.now();
          down(id, base + i, e.shiftKey);
          setTimeout(() => up(id), 240);
        }
      }}>
      <span>{pitchName(base + i)}</span><b>{live ? (black ? "" : number + 1) : keys[i]}</b>
    </button>;
  }

  function shiftOctave(delta: number) {
    stop();
    if (mode === "beatbox") { setRegister(register + delta); return; }
    setOctave(octave + delta);
    setNote(preferred + delta * 12 + (note === preferred + 12 ? 12 : note % 12));
  }

  const show3d = head3d && !webglLost;
  const mouth = mode === "beatbox" ? model.mouth : getMouthWord;

  return <main className="vk-page vk-play" data-follow={following} data-mode={mode}>
    <section className="vk-panel vk-head">
      <div className="vk-title">
        {creature ? <div className="vk-row"><h2>动物声道</h2><SpeciesSelect model={model}/></div> : <h2>声道人头</h2>}
        {creature ? <small lang="la">{model.def.latin}</small> : <div className="vk-row">
          <button
            aria-pressed={show3d}
            disabled={webglLost}
            onClick={e => { setHead3d(true); e.currentTarget.blur(); }}
          >3D</button>
          <button
            aria-pressed={!show3d}
            onClick={e => { setHead3d(false); e.currentTarget.blur(); }}
          >2D</button>
          {show3d && <button onClick={e => { setResetCount(n => n + 1); e.currentTarget.blur(); }}>复位视角</button>}
        </div>}
      </div>
      <a className="vk-model-credit" href="https://github.com/jamesondh/chimera-vocal-synth"
        target="_blank" rel="noopener noreferrer"
        aria-label="CHIMERA 声道模型与合成引擎，前往 GitHub 项目（新标签页）">
        <strong>CHIMERA</strong>
        <span>声道模型与合成引擎</span>
        <span>GitHub <span aria-hidden="true">↗</span></span>
      </a>
      {creature ? <AnimalStage model={model}/> : <>
        <div className="vk-head-stage" data-mode={show3d ? "3d" : "2d"}>
          {show3d ? (
            <Suspense fallback={<TractCanvas getMouthWord={mouth}/>}>
              <TractCanvas3D
                getMouthWord={mouth}
                resetSignal={resetCount}
                onWebGLUnavailable={handleWebGLUnavailable}
              />
            </Suspense>
          ) : (
            <TractCanvas getMouthWord={mouth}/>
          )}
        </div>
        <small>
          {webglLost
            ? "当前浏览器未开启 WebGL，已自动切换为 2D 实时声道剖面。"
            : show3d
              ? "拖动旋转 · 滚轮缩放 · 右键平移 · 双击复位 · 摸头有彩蛋"
              : "2D 实时声道剖面 · 切换 3D 可自由旋转视角"}
        </small>
      </>}
    </section>
    <div className="vk-play-main">
      <section className="vk-panel vk-score">
      <div className="vk-title">
        <div className="vk-row">
          <button aria-pressed={mode === "play" && !live} onClick={() => { seek(0); setLive(false); onMode("play"); }}>歌词演奏</button>
          <button aria-pressed={live} onClick={() => { seek(0); setLive(true); onMode("play"); }}>实时双拼</button>
          <button aria-pressed={following} onClick={() => onMode("follow")}>歌曲跟练</button>
          <button aria-pressed={mode === "beatbox"} onClick={() => onMode("beatbox")}>口技</button>
          <button aria-pressed={creature} onClick={() => onMode("creature")}>动物声道</button>
        </div>
        {mode === "play" && <strong>{live ? "按韵母起音" : syllables.length ? (cursor + 1) + " / " + syllables.length : "等待歌词"}</strong>}
        <MidiInput down={down} up={up} stop={stop}/>
      </div>
      {creature ? <AnimalControls model={model}/> :
        mode === "beatbox" ? <BeatControls model={model}/> :
        following ? <Follow lesson={lesson} stop={stop} base={preferred}/> : <>
        {live ? <div className="vk-row">
          <select aria-label="演奏双拼方案" value={scheme} onChange={e => {
            stop(); setScheme(e.target.value as ShuangpinSchemeId); e.target.blur();
          }}>{SCHEME_LIST.filter(s => s.id !== "quanpin").map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
          <small>数字 1–8 或琴键选音高，输入双拼，按住韵母延长，期间可换音高。</small>
        </div> : <div className="vk-row">
          <LanguageSelect language={language} change={lang => { seek(0); setLanguage(lang); }}/>
          <input aria-label="歌词" placeholder={guidance[language]} maxLength={240} value={lyrics}
            onFocus={stop} onChange={e => {
              seek(0);
              setDrafts({ ...drafts, [language]: e.target.value });
              try { sessionStorage.setItem(storageKey(language), e.target.value); } catch { /* private browsing */ }
            }} onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur(); }}/>
          <button onClick={e => { seek(0); e.currentTarget.blur(); }}>从头开始</button>
        </div>}
        <div className="vk-lyrics" ref={display}>
          {live ? <strong>{error || (initial ? initial.toUpperCase() + " · 等待韵母" : sung || "等待双拼")}</strong> :
            syllables.length ? syllables.map((s, i) =>
              <button key={i} aria-current={cursor === i} aria-pressed={cursor === i && active !== null}
                onClick={e => { seek(i); e.currentTarget.blur(); }}>{s.text}
                  {language !== "zh" && <span className="vk-phones">{phones(s)}</span>}</button>) :
              <small role="status">{message}</small>}
        </div>
        <small>{live ? "示例  NI → 你，MA → 妈。退格取消声母。" : message || guidance[language] + " · Enter 确认，点击歌词定位，Shift 换音不换字，唱完循环。"}</small>
      </>}
    </section>
    <section className="vk-panel vk-instrument">
      <div className="vk-title">
        <div className="vk-readout" data-playing={lit != null}>
          <strong>{pitchName(shown)}</strong>
          <span>{creature ? "输入音高" : midiToHz(shown).toFixed(1) + " Hz"}</span>
        </div>
        <div className="vk-row">
          {!following && !creature && <button disabled={range <= 2} onClick={() => shiftOctave(-1)}>− 八度</button>}
          {!following && !creature && <button disabled={range >= 5} onClick={() => shiftOctave(1)}>＋ 八度</button>}
          {!effect && <button aria-pressed={legato} onClick={() => setLegato(!legato)}>连奏</button>}
          {!live && mode === "play" && <button aria-pressed={hold} onClick={() => setHold(!hold)}>一字多音</button>}
        </div>
      </div>
      <div className="vk-piano">
        {white.map(n => pianoKey(n, false))}
        {blacks.map(n => pianoKey(n, true))}
      </div>
      {mode === "beatbox" ? <HumControls model={model}/> :
        !creature && <div className="vk-grid"><Fader name="vibrato"/><Fader name="glide"/></div>}
      <small>单声部 · {mode === "beatbox" ? "按住 A–K 或 MIDI 叠加哼唱，调节唇隙和软腭" :
        creature ? "A–K 或 MIDI 控音高，松开新键回到仍按住的音" : following ? "按提示弹奏，退格回上一个音，Home 从头练" : live ? "数字 1–8 选音" : "A–K 弹白键，W E T Y U 弹黑键，叠按触发连奏"} · Esc 静音</small>
    </section>
    </div>
  </main>;
}
