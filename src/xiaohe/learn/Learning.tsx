import { Activity, useState, useEffect, useMemo, useRef, type RefObject } from "react";
import { TractCanvas } from "../TractCanvas.tsx";
import { asKey, lessons, cantoLessons, recordResult, type RecordEntry } from "./lessons.ts";
import { on, rh, loadWords, englishUnits, cantonUnits, type Unit } from "./phonetics.ts";
import { useSpeaker } from "./speaker.ts";
import { Keys, Composer } from "./Composer.tsx";
import { SoundKeys } from "./SoundKeys.tsx";
import { Rules } from "./Rules.tsx";
import "./learning.css";

type Mode = "sounds" | "cards" | "custom" | "write";
type Book = { stats: Record<string, RecordEntry>; saved: string[] };
const storage = "voicekey.learn.v1";
function readBook(): Book {
  try {
    const data = JSON.parse(localStorage.getItem(storage) ?? "null");
    if (data?.stats && Array.isArray(data.saved)) return data;
  } catch {}
  return { stats: {}, saved: [] };
}
const lang = (yue: boolean) => (yue ? "yue/" : "en/");
const display = (s: Unit) => (s.stress === 1 ? "ˈ" : s.stress === 2 ? "ˌ" : "") + s.ipa;
function parse(text: string, canto: boolean) {
  try {
    const units = canto ? cantonUnits(text) : englishUnits(text);
    if (units.length) return { units, error: "" };
    return { units: [], error: "请输入词语或短句" };
  } catch (e) {
    return { units: [], error: e instanceof Error ? e.message : "无法解析" };
  }
}
export default function Learning({
  stopRef,
  rules,
  openRules,
}: {
  stopRef: RefObject<(() => void) | null>;
  rules: boolean;
  openRules: (open: boolean) => void;
}) {
  const { speak, stop } = useSpeaker(stopRef);
  const [book, setBook] = useState(readBook),
    [storageError, setStorageError] = useState(false);
  const [state, setState] = useState("loading"),
    [canto, setCanto] = useState(false),
    [mode, setMode] = useState<Mode>(() => location.hash === "#learn-ipa" ? "sounds" : "cards");
  const [level, setLevel] = useState(0),
    [review, setReview] = useState<string[][] | null>(null),
    [index, setIndex] = useState(0),
    [summary, setSummary] = useState(false);
  const [score, setScore] = useState(0),
    [blind, setBlind] = useState(false),
    [round, setRound] = useState(0);
  const [draft, setDraft] = useState("communication"),
    [custom, setCustom] = useState("communication");
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState("");
  function init() {
    setState("loading");
    void loadWords()
      .then(() => setState("ready"))
      .catch(() => setState("error"));
  }
  useEffect(() => {
    init();
  }, []);
  function save(next: Book) {
    setBook(next);
    try {
      localStorage.setItem(storage, JSON.stringify(next));
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }
  const courses = canto ? cantoLessons : lessons;
  const lesson = courses[level] ?? courses[0];
  const deck = review ?? lesson.words;
  const [text, meaning] = mode === "custom" ? [custom, ""] : (deck[index] ?? ["", ""]);
  const key = lang(canto) + text;
  const favorite = book.saved.includes(key);
  const pool = book.saved.filter((w) => w.startsWith(lang(canto))).map((w) => w.slice(lang(canto).length));
  const due = courses
    .flatMap((l) => l.words)
    .filter(([word]) => (book.stats[lang(canto) + word]?.due ?? Infinity) <= Date.now());
  const { units, error } = useMemo(() => parse(text, canto), [text, canto, state]);
  function restart() {
    stop();
    setIndex(0);
    setSummary(false);
    setScore(0);
    setRound((n) => n + 1);
    setMessage("");
  }
  function start(n: number) {
    restart();
    setLevel(n);
    setReview(null);
  }
  function tab(next: Mode) {
    restart();
    setMode(next);
    if (!rules) history.replaceState(null, "", next === "sounds" ? "#learn-ipa" : "#learn");
    setReview(null);
  }
  useEffect(() => {
    function route() {
      if (location.hash === "#learn-ipa") {
        changeLang(false);
        tab("sounds");
      } else if (location.hash === "#learn" && mode === "sounds") tab("cards");
    }
    window.addEventListener("hashchange", route);
    return () => window.removeEventListener("hashchange", route);
  }, [mode, canto, rules]);
  useEffect(() => {
    if (!rules && mode === "sounds" && location.hash === "#learn") history.replaceState(null, "", "#learn-ipa");
  }, [rules, mode]);
  function changeLang(y: boolean) {
    if (y === canto) return;
    start(0);
    setCanto(y);
    setMode("cards");
    history.replaceState(null, "", "#learn");
    setBlind(false);
    const first = y ? "我想學廣東話" : "communication";
    setDraft(first);
    setCustom(first);
  }
  function nextCard(clean: boolean) {
    if (mode === "cards") {
      save({ ...book, stats: { ...book.stats, [key]: recordResult(book.stats[key], clean, Date.now()) } });
      if (clean) setScore((v) => v + 1);
    }
  }
  function advance() {
    if (mode === "custom") {
      restart();
      return;
    }
    if (index + 1 === deck.length) {
      setSummary(true);
      return;
    }
    setIndex(index + 1);
  }
  function generate(value: string) {
    const result = parse(value, canto);
    if (result.error) {
      setMessage(result.error);
      return;
    }
    restart();
    setCustom(value);
    setDraft(value);
  }
  const ready = canto || state === "ready";
  return (
    <main
      className="lk"
      onClick={(e) => {
        if (e.target instanceof HTMLElement) e.target.closest("button")?.blur();
      }}
    >
      <div className="lk-bar">
        <div className="lk-line">
          <strong>声音学习</strong>
          <button aria-pressed={!canto} onClick={() => changeLang(false)}>
            英语
          </button>
          <button aria-pressed={canto} onClick={() => changeLang(true)}>
            粤语
          </button>
        </div>
        {!rules && (
          <div className="lk-line">
            {!canto && <button aria-pressed={mode === "sounds"} onClick={() => tab("sounds")}>
              音标键盘
            </button>}
            <button aria-pressed={mode === "cards"} onClick={() => tab("cards")}>
              入门卡片
            </button>
            <button aria-pressed={mode === "custom"} onClick={() => tab("custom")}>
              自选词句
            </button>
            <button aria-pressed={mode === "write"} onClick={() => tab("write")}>
              {canto ? "自由粤拼" : "按音写词"}
            </button>
          </div>
        )}
        <button onClick={() => openRules(!rules)}>{rules ? "返回学习" : "规则说明"}</button>
      </div>
      {rules && <Rules back={() => openRules(false)} />}
      <Activity mode={rules ? "hidden" : "visible"}>
        {!ready ? (
          <div className="lk-write">
            {state === "loading" ? (
              "正在准备本地英语词典…"
            ) : (
              <button onClick={init}>词典加载失败，点击重试</button>
            )}
          </div>
        ) : (
          <>
            {mode === "cards" && (
              <div className="lk-line lk-tools">
                <select
                  aria-label="选择课程"
                  value={review ? "review" : level}
                  onChange={(e) => {
                    start(Number(e.target.value));
                    e.target.blur();
                  }}
                >
                  {review && (
                    <option value="review" disabled>
                      错题与到期复习
                    </option>
                  )}
                  {courses.map((l, i) => (
                    <option key={l.name} value={i}>
                      {l.name}
                    </option>
                  ))}
                </select>
                <span>{review ? "先复习上次出错或已到期的词。" : lesson.tip}</span>
                <button
                  disabled={!due.length}
                  onClick={() => {
                    restart();
                    setReview(due);
                  }}
                >
                  待复习 · {due.length}
                </button>
              </div>
            )}
            {mode === "custom" && (
              <form
                className="lk-line lk-tools"
                onSubmit={(e) => {
                  e.preventDefault();
                  generate(draft.trim());
                  (document.activeElement as HTMLElement)?.blur();
                }}
              >
                <input
                  aria-label="练习词句"
                  type="text"
                  className={blind && !editing ? "masked" : ""}
                  autoComplete="off"
                  maxLength={320}
                  value={draft}
                  onFocus={() => {
                    stop();
                    setEditing(true);
                  }}
                  onBlur={() => setEditing(false)}
                  onChange={(e) => {
                    setMessage("");
                    setDraft(e.target.value);
                  }}
                  placeholder={canto ? "汉字或带调粤拼" : "英文单词或短句"}
                />
                <button className="primary">生成提示</button>
                <button
                  type="button"
                  onClick={() =>
                    save({
                      ...book,
                      saved: favorite ? book.saved.filter((s) => s !== key) : [key, ...book.saved],
                    })
                  }
                  disabled={draft !== custom}
                >
                  {favorite ? "★ 已收藏" : "☆ 收藏"}
                </button>
                <select
                  value=""
                  aria-label="练习本"
                  onChange={(e) => {
                    generate(e.target.value);
                    e.target.blur();
                  }}
                >
                  <option value="" disabled>
                    练习本 · {pool.length}
                  </option>
                  {pool.map((item, i) => (
                    <option key={item} value={item}>
                      {blind ? "练习 " + (i + 1) : item}
                    </option>
                  ))}
                </select>
              </form>
            )}
            {storageError && <p role="alert">本机储存不可用，进度只在本次页面中保留。</p>}
            {(message || error) && <p role="alert">{message || error}</p>}
            {summary ? (
              <div className="lk-summary">
                <small>本轮完成　{deck.length} 张卡片</small>
                <h2>
                  {score} / {deck.length} 一次答对
                </h2>
                <p>
                  {due.length
                    ? "有 " + due.length + " 张卡片可以复习，先听一次再试。"
                    : "本轮全部完成，明天再来巩固。"}
                </p>
                <div className="lk-line">
                  <button onClick={restart}>再练一轮</button>
                  {!review && level + 1 < courses.length && (
                    <button className="primary" onClick={() => start(level + 1)}>
                      下一课
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="lk-stage">
                <aside>
                  <a
                    href="https://github.com/jamesondh/chimera-vocal-synth"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    CHIMERA ↗　实时声道
                  </a>
                  <TractCanvas focused getMouthWord={() => null} />
                </aside>
                {mode === "sounds" ? (
                  <SoundKeys disabled={rules} speak={speak} stop={stop} practice={(words) => {
                    tab("custom");
                    setBlind(false);
                    setDraft(words);
                    setCustom(words);
                  }} />
                ) : mode === "write" ? (
                  <Composer key={lang(canto)} canto={canto} speak={speak} stop={stop} />
                ) : (
                  !!units.length && (
                    <Exercise
                      key={[round, index, mode, canto].join("/")}
                      {...{ units, blind, setBlind, canto, text, meaning, advance, nextCard, speak, stop }}
                      progress={mode === "cards" ? index + 1 + " / " + deck.length : "自选词句"}
                    />
                  )
                )}
              </div>
            )}
          </>
        )}
      </Activity>
    </main>
  );
}

type Props = {
  units: Unit[];
  blind: boolean;
  setBlind: (b: boolean) => void;
  canto: boolean;
  text: string;
  meaning: string;
  progress: string;
  advance: () => void;
  nextCard: (clean: boolean) => void;
  speak: (units: Unit[], demo?: boolean) => void;
  stop: () => void;
};
function Exercise({
  units,
  blind,
  setBlind,
  canto,
  text,
  meaning,
  progress,
  advance,
  nextCard,
  speak,
  stop,
}: Props) {
  const [cursor, setCursor] = useState(0),
    [pos, setPos] = useState(0),
    [shift, setShift] = useState(false);
  const [wrong, setWrong] = useState(""),
    [reveal, setReveal] = useState(false),
    [missed, setMissed] = useState(false);
  const u = units[cursor],
    done = !u,
    hide = blind && !reveal && !done;
  const target = u?.keys[pos],
    vowel = !canto && pos === u?.split;
  const sequence = useRef<HTMLDivElement>(null),
    demo = useRef(false);
  useEffect(() => {
    if (blind) {
      demo.current = true;
      speak(units, true);
    }
    return () => {
      demo.current = false;
    };
  }, [blind, units, speak]);
  useEffect(() => {
    const block = sequence.current;
    const active = block?.querySelector<HTMLElement>("[aria-current=true]");
    if (block && active) block.scrollLeft = Math.max(0, active.offsetLeft - 18);
  }, [cursor, hide]);
  function listen() {
    demo.current = true;
    speak(units, true);
  }
  function reset() {
    stop();
    setCursor(0);
    setPos(0);
    setShift(false);
    setWrong("");
    setReveal(false);
  }
  function down(k: string, extra: boolean) {
    if (done) return;
    if (demo.current) {
      stop();
      demo.current = false;
    }
    const value = (!canto && extra ? "⇧" : "") + k;
    setShift(false);
    if (value !== target) {
      setWrong(value);
      setMissed(true);
      return;
    }
    setWrong("");
    if (pos + 1 < u.keys.length) {
      setPos(pos + 1);
      return;
    }
    speak([u]);
    setCursor((c) => c + 1);
    setPos(0);
    if (cursor === units.length - 1) nextCard(!missed && !reveal);
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.isComposing ||
        (e.target instanceof HTMLElement && e.target.closest("input,textarea,select,[contenteditable=true]"))
      )
        return;
      if (e.target instanceof HTMLButtonElement && ["Enter", "Space"].includes(e.code)) return;
      const k = asKey(e.code);
      if (!k && !["Space", "Enter", "Escape", "Backspace"].includes(e.code)) return;
      e.preventDefault();
      if (e.repeat) return;
      if (e.code === "Escape") {
        if (!done) reset();
        else stop();
      } else if (e.code === "Space") listen();
      else if (e.code === "Enter" && done) advance();
      else if (e.code === "Backspace" && !done) {
        setWrong("");
        setPos((p) => Math.max(0, p - 1));
      } else if (k) down(k, e.shiftKey || shift);
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const feedback = done
    ? missed || reveal
      ? "已完成 · 再练一次会更熟"
      : "✓ 一次答对"
    : wrong
      ? "按下了 " + wrong + (hide ? "，请再听一次" : "，试试 " + target)
      : hide
        ? "听读音，用音键拼出这个词"
        : canto
          ? "下一键 " + target + (Number(target) ? "　声调" : "　粤拼")
          : pos === 0
            ? "第一键 " + target + "　" + (on[target] ? "起音 /" + on[target] + "/" : "零起音")
            : vowel
              ? "下一键 " + target + "　" + (rh[target] ? "韵部 /" + rh[target] + "/" : "收音")
              : "下一键 " + target + (pos < u.split! ? "　补起音" : "　补尾音");
  return (
    <>
      <section className="lk-card">
        <div className="lk-line">
          <small>{progress}</small>
          <button onClick={listen}>▶ 听发音</button>
          <label>
            <input
              type="checkbox"
              checked={blind}
              onChange={(e) => {
                if (!done) {
                  reset();
                  if (blind) setMissed(true);
                }
                setBlind(e.target.checked);
                e.target.blur();
              }}
            />{" "}
            隐藏提示
          </label>
          {hide && (
            <button
              onClick={() => {
                setReveal(true);
                setMissed(true);
              }}
            >
              看答案
            </button>
          )}
        </div>
        <h1>{hide ? "听音默打" : text}</h1>
        <div className="lk-sense">
          {meaning}
          {!hide && units.length === 1 ? "　/" + units[0].ipa + "/" : ""}
          {units.some((s) => s.weak) && "　词典外估读"}
        </div>
        {!hide && (
          <div ref={sequence} className="lk-seq">
            {units.map((s, i) => (
              <div key={i} aria-current={cursor === i}>
                {units.length > 1 && (
                  <button
                    className="piece"
                    aria-label={"试听 " + (s.jyut || display(s))}
                    onClick={() => {
                      demo.current = true;
                      speak([s], true);
                    }}
                  >
                    {s.jyut || display(s)}
                  </button>
                )}
                <div>
                  {s.keys.map((k, j) => (
                    <kbd
                      key={j}
                      className={
                        i < cursor || (i === cursor && j < pos)
                          ? "hit"
                          : cursor === i && pos === j
                            ? "target"
                            : ""
                      }
                    >
                      {k}
                      {!canto && <small>{(j === s.split ? rh[k] : on[k.at(-1)!]) || "∅"}</small>}
                    </kbd>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="lk-line lk-feedback" aria-live="polite">
          <span className={wrong ? "bad" : done ? "good" : ""}>{feedback}</span>
          {done && (
            <button className="primary" onClick={advance}>
              {meaning ? "下一张" : "再练一次"} ↵
            </button>
          )}
        </div>
      </section>
      <Keys
        canto={canto}
        press={down}
        vowel={vowel}
        next={hide ? "" : target}
        wrong={wrong.at(-1)}
        shift={shift}
        toggle={() => setShift(!shift)}
      />
      <small className="lk-help">空格重听　·　退格退一步　·　Esc 停止　·　完成后按 Enter 继续</small>
    </>
  );
}
