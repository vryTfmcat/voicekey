import { useState, useEffect } from "react";
import { tokenizeIpa } from "../../wasm/engine.ts";
import { asKey, rows } from "./lessons.ts";
import { on, rh, reverse, cantonUnit, type Unit } from "./phonetics.ts";
const first = [
  "i",
  "you",
  "like",
  "to",
  "be",
  "we",
  "in",
  "and",
  "for",
  "the",
  "a",
  "it",
  "is",
  "my",
  "me",
  "can",
  "see",
  "do",
  "know",
  "right",
  "night",
  "read",
  "here",
  "there",
  "one",
  "go",
  "yes",
];
const rank = (word: string) => {
  const i = first.indexOf(word);
  return i < 0 ? 99 : i;
};
export function Keys({
  canto,
  vowel,
  shift,
  toggle,
  next = "",
  press,
  wrong,
  listenKeys,
}: {
  canto: boolean;
  vowel: boolean;
  shift: boolean;
  toggle: () => void;
  next?: string;
  press: (key: string, shift: boolean) => void;
  wrong?: string;
  listenKeys?: string;
}) {
  return (
    <div className="lk-board">
      {rows.map((row) => (
        <div className="lk-row" key={row}>
          {[...row].map((k) => {
            const sound = canto
              ? /^[A-Z]$/.test(k)
                ? k.toLowerCase()
                : ["", "高平", "高升", "中平", "低降", "低升", "低平"][Number(k)] || undefined
              : (vowel && !shift ? rh : on)[k];
            if (listenKeys && !listenKeys.includes(k)) return <span className="lk-unused" key={k} />;
            return (
              <button
                key={k}
                data-key={k}
                aria-label={k + " " + (sound || "")}
                className={wrong === k ? "miss" : next.endsWith(k) ? "next" : ""}
                disabled={sound == null}
                onClick={(e) => press(k, e.shiftKey || shift)}
              >
                <small>{k}</small>
                {sound === "" ? (k === "/" ? "收" : "∅") : sound}
              </button>
            );
          })}
        </div>
      ))}
      {!canto && !listenKeys && (
        <div className="lk-shift">
          <button aria-pressed={shift} className={next.startsWith("⇧") ? "next" : ""} onClick={toggle}>
            ⇧ 补辅音
          </button>
          <small>小字是键位　大字是{vowel && !shift ? "韵部" : "起音"}　·　⇧ 只修饰下一键</small>
        </div>
      )}
    </div>
  );
}
export function Composer({
  canto,
  speak,
  stop,
}: {
  canto: boolean;
  speak: (units: Unit[]) => void;
  stop: () => void;
}) {
  const [log, setLog] = useState<string[]>([]),
    [pending, setPending] = useState<string | null>(null),
    [sentence, setSentence] = useState<string[]>([]);
  const [pick, setPick] = useState(0),
    [shift, setShift] = useState(false),
    [msg, setMsg] = useState("");
  const words = [...(reverse.get(log.join("")) ?? [])].sort((a, b) => rank(a) - rank(b));
  function reset() {
    stop();
    setLog([]);
    setPending(null);
    setShift(false);
    setPick(0);
    setMsg("");
  }
  function commit(word: string) {
    if (!word || pending !== null) return;
    setSentence([...sentence, word === "i" ? "I" : word]);
    setPick(0);
    setLog([]);
  }
  function sound(ipa: string) {
    if (ipa) speak([{ ipa, word: "", id: 0, keys: [], segments: tokenizeIpa(ipa) }]);
  }
  function down(k: string, extra: boolean) {
    setPick(0);
    setMsg("");
    setShift(false);
    if (canto) {
      if (/^[A-Z]$/.test(k)) setPending(((pending ?? "") + k.toLowerCase()).slice(0, 9));
      else if (/[1-6]/.test(k))
        try {
          const u = cantonUnit((pending ?? "") + k);
          speak([u]);
          setLog([...log.slice(-12), u.jyut!]);
          setPending(null);
        } catch {
          setMsg("请检查粤拼，例如 nei5");
        }
    } else if (extra) {
      if (!on[k]) return;
      if (pending !== null) setPending(pending + on[k]);
      else if (log.length) {
        setLog([...log.slice(0, -1), log.at(-1) + on[k]]);
        sound(on[k]);
      }
    } else if (pending === null) {
      if (k in on) setPending(on[k]);
    } else if (k in rh) {
      const ipa = pending + rh[k];
      if (!ipa) return;
      setLog([...log, ipa]);
      sound(ipa);
      setPending(null);
    }
  }
  function undo() {
    setMsg("");
    setPick(0);
    if (pending !== null) setPending(canto && pending.length > 1 ? pending.slice(0, -1) : null);
    else if (log.length) setLog(log.slice(0, -1));
    else setSentence(sentence.slice(0, -1));
  }
  useEffect(() => {
    function listen(e: KeyboardEvent) {
      if (e.isComposing || e.metaKey || e.altKey || e.ctrlKey || e.repeat) return;
      const k = asKey(e.code);
      if (k) down(k, e.shiftKey || shift);
      else if (e.code === "Backspace") undo();
      else if (e.code === "Escape") reset();
      else if (["Space", "Enter"].includes(e.code)) {
        if (e.target instanceof HTMLButtonElement) return;
        commit(words[pick]);
      } else if (words.length && ["ArrowLeft", "ArrowRight"].includes(e.code))
        setPick((pick + (e.code === "ArrowRight" ? 1 : words.length - 1)) % words.length);
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  });
  return (
    <>
      <div className="lk-write">
        <h2>
          {log.join(canto ? " " : "")}
          {pending !== null
            ? (pending || "∅") + "…"
            : !log.length
              ? canto
                ? "输入 nei5 hou2"
                : "输入 N I ⇧T"
              : ""}
        </h2>
        {!canto && (
          <>
            <div className="lk-result">{sentence.join(" ") || "按读音写出英文"}</div>
            <div className="lk-line">
              {pending === null && words.length
                ? words.map((w, i) => (
                    <button key={w} aria-pressed={i === pick} onClick={() => commit(w)}>
                      {w === "i" ? "I" : w}
                    </button>
                  ))
                : "连打音节，出现候选后用 ← → 选择，空格确认"}
            </div>
          </>
        )}
        <div className="lk-line">
          <button onClick={undo}>退格</button>
          <button onClick={reset}>取消本词</button>
          {!canto && (
            <>
              <button
                disabled={!sentence.length}
                onClick={() =>
                  void navigator.clipboard
                    .writeText(sentence.join(" "))
                    .then(() => setMsg("已复制"))
                    .catch(() => setMsg("请手动选择文字复制"))
                }
              >
                复制英文
              </button>
              <button
                onClick={() => {
                  reset();
                  setSentence([]);
                }}
              >
                清空句子
              </button>
            </>
          )}
          {msg}
        </div>
      </div>
      <Keys canto={canto} shift={shift} toggle={() => setShift(!shift)} press={down} vowel={pending !== null} />
    </>
  );
}
