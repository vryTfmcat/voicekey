import { useEffect, useState } from "react";
import { tokenizeIpa } from "../../wasm/engine.ts";
import { Keys } from "./Composer.tsx";
import { asKey } from "./lessons.ts";
import { englishUnits, on, rh, type Unit } from "./phonetics.ts";

const contrasts = [
  ["ship", "sheep"],
  ["lip", "leap"],
  ["pick", "peak"],
];

const groups = [
  { name: "J / S", keys: "JS" },
  { name: "A / E", keys: "AE", words: ["bad", "bed"] },
  { name: "更多元音", keys: "ABEFGHIJOPQRSUVW;" },
  { name: "辅音 + i", keys: "ABCDEFGHJKLMNPQRSTUVWXYZ" },
];

type Props = {
  speak: (units: Unit[], demo?: boolean) => void;
  stop: () => void;
  practice: (words: string) => void;
};

export function SoundKeys({ speak, stop, practice }: Props) {
  const [group, setGroup] = useState(0);
  const [active, setActive] = useState("");
  const [pair, setPair] = useState(0);
  const { keys } = groups[group];
  const words = group === 0 ? contrasts[pair] : groups[group].words;
  const onset = group === 3;
  const sound = (k: string) => onset ? on[k] + "i" : rh[k];
  const word = active && words?.[keys.indexOf(active)];
  function play(k: string) {
    if (!keys.includes(k) || !k) return;
    setActive(k);
    const ipa = sound(k);
    speak([{ ipa, word: "", id: 0, keys: [k], segments: tokenizeIpa(ipa) }], true);
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing || e.repeat ||
          (e.target instanceof HTMLElement && e.target.closest("input,textarea,select,[contenteditable=true]"))) return;
      if (e.code === "Escape") return stop();
      const k = asKey(e.code);
      if (!k || !keys.includes(k)) return;
      e.preventDefault();
      play(k);
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const desk = ["127.0.0.1", "localhost"].includes(location.hostname)
    ? "http://127.0.0.1:18788/" : "https://vrytfmcat.github.io/ipa-learning-desk/";
  return (
    <>
      <section className="lk-card lk-sounds">
        <div className="lk-line">
          {groups.map(({ name }, i) => (
            <button key={name} aria-pressed={group === i} onClick={() => {
              stop(); setGroup(i); setActive("");
            }}>{name}</button>
          ))}
        </div>
        <h1 aria-live="polite">{active ? active + "　/" + sound(active) + "/" : "按键听音"}</h1>
        <p>{onset ? "每个辅音后都加同一个 /i/，听开头的变化。" :
          "按下方亮起的键，跟着读一遍。这里直接按元音键，拼词时先按起音。"}</p>
        {words && <div className="lk-line">
          {words.map((w, i) => <button key={w} aria-pressed={word === w} onClick={() => play(keys[i])}>
            {keys[i]} · /{rh[keys[i]]}/ · {w}
          </button>)}
          {word && <button onClick={() => speak(englishUnits(word), true)}>▶ 听整词 {word}</button>}
        </div>}
        {words && <div className="lk-line">
          <button className="primary" onClick={() => practice(words.join(" "))}>去拼 {words.join(" / ")} →</button>
          {group === 0 && <button onClick={() => {
            stop(); setActive(""); setPair((pair + 1) % contrasts.length);
          }}>换一组词 · {pair + 1}/{contrasts.length}</button>}
          {word && <small>{englishUnits(word)[0].keys.join(" → ")}</small>}
        </div>}
        {group === 0 && <div className="lk-line">
          <a href={desk + "#vowel-listening"} target="_blank" rel="noopener">真人盲听 ship / sheep ↗</a>
          <a href={desk + "#vowel-target"} target="_blank" rel="noopener">跟读打靶 ↗</a>
        </div>}
      </section>
      <Keys canto={false} vowel={!onset} shift={false} toggle={() => {}} next={active}
        press={play} listenKeys={keys} />
    </>
  );
}
