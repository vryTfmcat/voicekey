import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { engine } from "../audio/AudioEngine.ts";
import { lyricsToSyllables, type Syllable } from "../wasm/engine.ts";
import { useXiaoheStore } from "./keyboardAudio.ts";
import { resolveMandarinSyllable } from "./mandarinSyllable.ts";
import { codeToSchemeKey, resolveShuangpin, SCHEME_LIST, type ShuangpinSchemeId } from "./schemes.ts";
import { Singer } from "./singing.ts";
import { Fader } from "./Studio.tsx";
import { midiToHz } from "./voice.ts";

const keys = "AWSEDFTGYHUJK";
const notes = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B", "C"];
const white = [0, 2, 4, 5, 7, 9, 11, 12];
const blacks = [1, 3, 6, 8, 10];
const positions = [1, 2, 4, 5, 6];

export function Performance({ stopRef, sentence }: { stopRef: RefObject<(() => void) | null>; sentence: string }) {
  const ready = useXiaoheStore(s => s.lexiconLoaded);
  const mainScheme = useXiaoheStore(s => s.scheme);
  const [scheme, setScheme] = useState<ShuangpinSchemeId>(mainScheme === "quanpin" ? "xiaohe" : mainScheme);
  const [live, setLive] = useState(false);
  const [lyrics, setLyrics] = useState(() => {
    try { return sessionStorage.getItem("voicekey.lyrics") ?? (sentence || "我爱你中国"); }
    catch { return sentence || "我爱你中国"; }
  });
  const syllables = useMemo(() => ready ? lyricsToSyllables(lyrics.trim(), "zh") : [], [lyrics, ready]);
  const [cursor, setCursor] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const [note, setNote] = useState(0);
  const [octave, setOctave] = useState(4);
  const [hold, setHold] = useState(false);
  const [legato, setLegato] = useState(true);
  const [initial, setInitial] = useState("");
  const [error, setError] = useState("");
  const [sung, setSung] = useState("");
  const [player] = useState(() => new Singer());
  const playing = useRef<{ key: string; syl: Syllable; released: boolean } | null>(null);
  const next = useRef(0);
  const last = useRef(-1);
  const display = useRef<HTMLDivElement>(null);
  const base = (octave + 1) * 12;
  const stop = useCallback(() => {
    playing.current = null;
    player.stop();
    setActive(null);
    setCursor(next.current);
    setInitial("");
    setSung("");
    setError("");
  }, [player]);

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

  function sing(key: string, pitch: number, syl: Syllable, extend: boolean) {
    const request = { key, syl, released: false };
    playing.current = request;
    const fire = () => {
      if (playing.current !== request || !engine.running) return;
      player.play(key, base + pitch, syl, legato, extend);
      setActive(pitch);
      setNote(pitch);
      setSung(syl.text);
      setError("");
      if (request.released) up(key);
    };
    if (engine.running) fire();
    else void useXiaoheStore.getState().ensureStarted().then(fire);
  }

  function down(key: string, pitch: number, shift: boolean) {
    if (live) {
      setNote(pitch);
      const n = playing.current;
      if (n) sing(n.key, pitch, n.syl, true);
      return;
    }
    if (!syllables.length) return;
    const extend = (hold || shift) && last.current >= 0;
    const index = extend ? last.current : next.current % syllables.length;
    last.current = index;
    next.current = (index + 1) % syllables.length;
    setCursor(index);
    sing(key, pitch, syllables[index], extend && playing.current !== null);
  }

  function up(key: string) {
    if (playing.current?.key !== key) return;
    if (!engine.running) { playing.current.released = true; return; }
    playing.current = null;
    player.release(key);
    setActive(null);
    if (!live) setCursor(next.current);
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
      const pitch = /^Digit[1-8]$/.test(e.code) ? white[Number(e.code.slice(5)) - 1]
        : !live && /^Key[A-Z]$/.test(e.code) ? keys.indexOf(e.code.slice(3)) : -1;
      const letter = live && codeToSchemeKey(e.code, scheme);
      if (pitch < 0 && !letter && !["Home", "Backspace"].includes(e.code)) return;
      e.preventDefault();
      if (e.repeat) return;
      if (pitch >= 0) down(e.code, pitch, e.shiftKey);
      else if (letter) {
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
    return <button key={i} aria-label={notes[i] + (i === 12 ? octave + 1 : octave)}
      className={black ? "vk-black" : "vk-white"} aria-pressed={active === i || (live && note === i)}
      style={black ? { left: (positions[blacks.indexOf(i)] * 12.5) + "%" } : undefined}
      onPointerDown={e => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        down("p" + e.pointerId, i, e.shiftKey);
      }}
      onLostPointerCapture={e => up("p" + e.pointerId)}
      onPointerUp={e => up("p" + e.pointerId)}
      onPointerCancel={e => up("p" + e.pointerId)}
      onClick={e => {
        if (e.detail === 0) {
          const id = "tap" + performance.now();
          down(id, i, e.shiftKey);
          setTimeout(() => up(id), 240);
        }
      }}>
      <span>{notes[i]}</span><b>{live ? (black ? "" : number + 1) : keys[i]}</b>
    </button>;
  }

  return <main className="vk-page vk-play">
    <section className="vk-panel vk-score">
      <div className="vk-title">
        <div className="vk-row">
          <button aria-pressed={!live} onClick={() => { seek(0); setLive(false); }}>歌词演奏</button>
          <button aria-pressed={live} onClick={() => { seek(0); setLive(true); }}>实时双拼</button>
        </div>
        <strong>{live ? "按韵母起音" : syllables.length ? (cursor + 1) + " / " + syllables.length : "等待歌词"}</strong>
      </div>
      {live ? <div className="vk-row">
        <select aria-label="演奏双拼方案" value={scheme} onChange={e => {
          stop(); setScheme(e.target.value as ShuangpinSchemeId); e.target.blur();
        }}>{SCHEME_LIST.filter(s => s.id !== "quanpin").map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
        <small>数字 1–8 或琴键选音高，输入双拼，按住韵母延长，期间可换音高。</small>
      </div> : <div className="vk-row">
        <input aria-label="歌词" placeholder="输入中文歌词或带调拼音" maxLength={240} value={lyrics}
          onFocus={stop} onChange={e => {
            seek(0);
            setLyrics(e.target.value);
            try { sessionStorage.setItem("voicekey.lyrics", e.target.value); } catch { /* private browsing */ }
          }} onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur(); }}/>
        <button onClick={e => { seek(0); e.currentTarget.blur(); }}>从头开始</button>
      </div>}
      <div className="vk-lyrics" ref={display}>
        {live ? <strong>{error || (initial ? initial.toUpperCase() + " · 等待韵母" : sung || "等待双拼")}</strong> :
          syllables.length ? syllables.map((s, i) =>
            <button key={i} aria-current={cursor === i} aria-pressed={cursor === i && active !== null}
              onClick={e => { seek(i); e.currentTarget.blur(); }}>{s.text}</button>) :
            <small>{ready ? "请输入可识别的歌词" : "正在加载本地词典"}</small>}
      </div>
      <small>{live ? "示例  NI → 你，MA → 妈。退格取消声母。" : "编辑后按 Enter，按琴键逐字唱。按住 Shift 换音不换字，点击歌词定位，唱完自动循环。"}</small>
    </section>
    <section className="vk-panel vk-instrument">
      <div className="vk-title">
        <div className="vk-readout" data-playing={active !== null}>
          <strong>{notes[note]}{note === 12 ? octave + 1 : octave}</strong>
          <span>{midiToHz(base + note).toFixed(1)} Hz</span>
        </div>
        <div className="vk-row">
          <button disabled={octave <= 2} onClick={() => { stop(); setOctave(octave - 1); }}>− 八度</button>
          <button disabled={octave >= 5} onClick={() => { stop(); setOctave(octave + 1); }}>＋ 八度</button>
          <button aria-pressed={legato} onClick={() => setLegato(!legato)}>连奏</button>
          {!live && <button aria-pressed={hold} onClick={() => setHold(!hold)}>一字多音</button>}
        </div>
      </div>
      <div className="vk-piano">
        {white.map(n => pianoKey(n, false))}
        {blacks.map(n => pianoKey(n, true))}
      </div>
      <div className="vk-grid"><Fader name="vibrato"/><Fader name="glide"/></div>
      <small>单声部 · {live ? "数字 1–8 选音" : "A–K 弹白键，W E T Y U 弹黑键，叠按触发连奏"} · Esc 静音</small>
    </section>
  </main>;
}
