import { useCallback, useEffect, useRef, useState } from "react";
import { engine } from "../audio/AudioEngine.ts";
import { LanguageSelect } from "./LanguageSelect.tsx";
import { guidance, languages, librarySongs, useVocals, type SingingLanguage } from "./vocals.ts";
import { useXiaoheStore } from "./keyboardAudio.ts";
import { hint, parseNumbers, pitchName, type Layout, type Melody } from "./melody.ts";
import { MAX_MIDI_BYTES, readMidi } from "./midiFile.ts";
import { previewSong } from "./songPreview.ts";

interface Progress { index: number; hits: number; errors: number; wrong?: number }
const start: Progress = { index: 0, hits: 0, errors: 0 };

export function useLesson(ready: boolean) {
  const [library, setLibrary] = useState<Melody[]>(librarySongs);
  const [edits, setEdits] = useState<Record<number, Partial<Record<SingingLanguage, string>>>>({});
  const [track, setTrack] = useState(0);
  const song = library[track];
  const language = song.language ?? "zh";
  const lyrics = edits[track]?.[language] ?? song.lyrics;
  function setLanguage(value: SingingLanguage) {
    setLibrary(items => items.map((s, i) => i === track
      ? { ...s, language: value, lyrics: (librarySongs[i]?.language ?? "zh") === value ? librarySongs[i]?.lyrics ?? "" : "" }
      : s));
  }
  function setLyrics(value: string) {
    setEdits(items => ({ ...items, [track]: { ...items[track], [language]: value } }));
  }
  const [speed, setSpeed] = useState(1);
  const [progress, setProgress] = useState(start);
  // Two hardware events can arrive before React commits the first one.
  const liveProgress = useRef(start);
  const [demo, setDemo] = useState<number | null>(null);
  const [resting, setResting] = useState(false);
  const cancel = useRef<(() => void) | null>(null);
  const generation = useRef(0);
  const { syllables, message } = useVocals(lyrics, language, ready, true);
  const stopDemo = useCallback(() => {
    generation.current++;
    cancel.current?.();
    cancel.current = null;
    setDemo(null);
    setResting(false);
  }, []);
  useEffect(() => () => { generation.current++; cancel.current?.(); }, []);

  async function listen(one = false) {
    if (!syllables.length) return;
    const run = ++generation.current;
    const from = progress.index % song.notes.length;
    setDemo(from);
    await useXiaoheStore.getState().ensureStarted();
    if (run !== generation.current) return;
    if (!engine.running) { setDemo(null); return; }
    const offset = one || from > 0 ? song.notes[from].at : 0;
    const notes = song.notes.slice(from, one ? from + 1 : undefined)
      .map(n => ({ ...n, at: n.at - offset }));
    const line = notes.map((_, i) => syllables[(from + i) % syllables.length]);
    cancel.current = previewSong(notes, line, speed, (i, rest) => {
      setDemo(i === null ? null : i + from);
      setResting(rest);
    });
  }

  function update(p: Progress) {
    liveProgress.current = p;
    setProgress(p);
  }
  function seek(index: number) {
    update({ ...start, index: Math.max(0, Math.min(index, song.notes.length - 1)) });
  }
  function choose(index: number) {
    setTrack(index);
    seek(0);
  }
  function load(parts: Melody[]) {
    setEdits(items => Object.fromEntries(Object.entries(items).filter(([i]) => Number(i) < librarySongs.length)));
    setLibrary([...library.slice(0, librarySongs.length), ...parts]);
    choose(librarySongs.length);
  }
  function hit(midi: number) {
    const { index, hits, errors } = liveProgress.current;
    const expected = song.notes[index];
    if (!expected || !syllables.length) return;
    if (expected.midi === midi) update({ index: index + 1, hits: hits + 1, errors });
    else update({ index, hits, errors: errors + 1, wrong: midi });
    return syllables[index % syllables.length];
  }

  const shown = demo ?? progress.index;
  return { song, library, track, load, language, setLanguage, message, lyrics, setLyrics, speed, setSpeed, progress, demo, resting, stopDemo, listen,
    seek, choose, hit, syllables, shown, target: song.notes[shown]?.midi };
}

type Lesson = ReturnType<typeof useLesson>;

function ImportScore({ apply, close }: { apply: (parts: Melody[]) => void; close: () => void }) {
  const [text, setText] = useState("1 2 3 5 | 3 2 1 1-");
  const [bpm, setBpm] = useState("96");
  const [error, setError] = useState("");
  const serial = useRef(0);
  useEffect(() => () => { serial.current++; }, []);

  async function loadFile(file: File) {
    const token = ++serial.current;
    try {
      if (file.size > MAX_MIDI_BYTES) throw Error("文件过大，请选择 4 MB 以内的 MIDI。");
      const data = await file.arrayBuffer();
      if (serial.current === token) apply(readMidi(new Uint8Array(data), file.name));
    } catch (e) { if (serial.current === token) setError((e as Error).message); }
  }
  return <div className="vk-import">
    <div>
      <label>本地 MIDI 文件
        <input type="file" aria-label="导入 MIDI 文件" accept=".mid,.midi,audio/midi" onChange={e => {
          const file = e.target.files?.[0];
          if (file) void loadFile(file);
          e.target.value = "";
        }}/>
      </label>
      <small>支持 .mid 和 .midi。导入后可选轨，同一时刻取最高音，略过鼓通道。文件仅在本机解析。新导入会替换上次导入的曲目。</small>
    </div>
    <div>
      <div className="vk-row">
        <label>数字简谱 · C 调</label>
        <input type="number" aria-label="简谱速度" value={bpm} min="30" max="240" onChange={e => setBpm(e.target.value)}/> BPM
      </div>
      <textarea aria-label="数字简谱" rows={2} maxLength={12000} value={text} onChange={e => setText(e.target.value)}/>
      <small>1–7 音级，0 休止，- 延长一拍，/ 减半，. 附点，1' 高八度，1, 低八度，#4 升音，b7 降音。</small>
      <div className="vk-row">
        <button className="vk-primary" onClick={() => {
          try { apply([{ title: "我的简谱", notes: parseNumbers(text, Number(bpm)), bpm: Number(bpm), lyrics: "" }]); }
          catch (e) { setError((e as Error).message); }
        }}>载入简谱</button>
        <button onClick={close}>取消</button>
      </div>
    </div>
    {error && <span role="alert">{error}</span>}
  </div>;
}

export function Follow({ lesson, stop, base, layout }: { lesson: Lesson; stop: () => void; base: number; layout: Layout }) {
  const { library, song, progress, demo, shown, syllables, speed, target } = lesson;
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState(false);
  const total = song.notes.length;
  const finished = progress.index === total;
  const mistakes = progress.errors;
  const accuracy = Math.round(100 * progress.hits / Math.max(1, progress.hits + mistakes));
  const position = Math.min(shown, total - 1);
  const from = Math.max(0, Math.min(position - 1, total - 8));
  const wrong = demo === null ? progress.wrong : undefined;
  const restart = (i: number) => { stop(); lesson.seek(i); };

  return <>
    <div className="vk-song-tools vk-row">
      <select aria-label="选择歌曲或音轨" value={lesson.track} onChange={e => {
        stop(); lesson.choose(Number(e.target.value)); e.target.blur();
        setEditing(false); setImporting(false);
      }}>
        {library.map((s, i) => <option value={i} key={i}>{s.title}</option>)}
      </select>
      <button aria-expanded={importing} onClick={() => { stop(); setImporting(!importing); setEditing(false); }}>导入旋律</button>
      <button aria-expanded={editing} onClick={() => { stop(); setEditing(!editing); setImporting(false); }}>配歌词</button>
      <div className="vk-row vk-transport">
        <select value={speed} aria-label="示范速度" onChange={e => {
          stop(); lesson.setSpeed(Number(e.target.value)); e.target.blur();
        }}>
          {[0.5, 0.75, 1, 1.25, 1.5].map(n => <option value={n} key={n}>{n}×</option>)}
        </select>
        <button disabled={!syllables.length} onClick={() => {
          stop(); if (demo === null) void lesson.listen();
        }}>{demo === null ? "播放示范" : "停止示范"}</button>
        <button disabled={demo !== null || finished || !syllables.length} onClick={() => {
          stop(); void lesson.listen(true);
        }}>听当前音</button>
        <button onClick={() => restart(0)}>{finished ? "再练一次" : "从头练"}</button>
      </div>
    </div>
    {importing && <ImportScore close={() => setImporting(false)} apply={parts => {
      stop(); lesson.load(parts); setImporting(false); setEditing(true);
    }}/>}
    {editing && <div className="vk-row">
      <LanguageSelect language={lesson.language} change={language => { stop(); lesson.setLanguage(language); }}/>
      <input aria-label="跟练歌词" placeholder={guidance[lesson.language]} maxLength={2000}
        value={lesson.lyrics} onFocus={stop} onChange={e => lesson.setLyrics(e.target.value)}
        onKeyDown={e => { if (e.code === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur(); }} />
      <small>{lesson.lyrics.trim() ? syllables.length + " 个音节，按顺序循环" : languages[lesson.language] + " · 默认唱啦"}</small>
      <button onClick={() => setEditing(false)}>完成配词</button>
    </div>}
    {lesson.message && <small role="status">{lesson.message}</small>}
    <div className="vk-lesson-head">
      <div className="vk-row" role="status">
        {demo !== null ? <strong>{lesson.resting ? "休止" : "示范中"} · {demo + 1} / {total}</strong> :
          finished ? <strong>跟练完成 · 正确率 {accuracy}%</strong> :
          target !== undefined && <><span>请按</span><kbd>{hint(target, base, layout)}</kbd>
            <strong>{pitchName(target)} · {syllables[shown % syllables.length]?.text}</strong>
            {wrong !== undefined && <span className="vk-miss">刚才是 {pitchName(wrong)}，再试一次</span>}</>}
      </div>
      <small>{progress.index} / {total} 音 · 错音 {mistakes} 次</small>
    </div>
    <progress aria-label="跟练进度" value={progress.index} max={total}/>
    <div className="vk-scoreline" aria-label="旋律按键提示">
      {song.notes.slice(from, from + 8).map((n, i) => {
        const index = i + from;
        const label = syllables[index % syllables.length]?.text;
        return <button key={index} aria-current={index === shown} data-past={index < shown}
          title={pitchName(n.midi) + " · " + (n.duration / speed).toFixed(2) + " 秒"}
          onClick={() => restart(index)}>
          <small>{pitchName(n.midi)}</small><b>{hint(n.midi, base, layout).replace("空格+", "♯")}</b>
          <span>{label}</span>
          <i style={{ width: Math.min(100, 40 * n.duration * song.bpm / 60) + "%" }}/>
        </button>;
      })}
    </div>
    <small>按对才前进，长条表示长音。点击音符从该处重练，示范从当前音开始。超出音域会自动换八度。{layout === "scale" && "♯ 表示按住空格再弹。"}</small>
  </>;
}
