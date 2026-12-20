import { useEffect, useState } from "react";
import { tokenizeIpa } from "../../wasm/engine.ts";
import { Keys } from "./Composer.tsx";
import { IpaReferenceChart } from "./IpaReferenceChart.tsx";
import {
  ALL_VOWEL_KEYS,
  CONSONANT_BY_KEY,
  CONSONANT_KEYS,
  CONTRAST_SETS,
  DIPHTHONG_KEYS,
  MONOPHTHONG_KEYS,
  VOWEL_BY_KEY,
} from "./ipaChartData.ts";
import { asKey } from "./lessons.ts";
import { englishUnits, on, rh, type Unit } from "./phonetics.ts";

const GROUPS = [
  { id: "all", name: "全部元音", keys: ALL_VOWEL_KEYS },
  { id: "mono", name: "单元音", keys: MONOPHTHONG_KEYS },
  { id: "diph", name: "双元音", keys: DIPHTHONG_KEYS },
  { id: "contrast", name: "易混对照", keys: "" },
  { id: "consonant", name: "辅音 + i", keys: CONSONANT_KEYS },
] as const;

type Props = {
  speak: (units: Unit[], demo?: boolean) => void;
  stop: () => void;
  practice: (words: string) => void;
  disabled?: boolean;
};

type DrillState = {
  target: string;
  solved: boolean;
  missed: boolean;
  hits: number;
  total: number;
  feedback: string;
};

const pickNextTarget = (keys: string, previous: string) => {
  const pool = [...keys];
  if (pool.length <= 2) return pool[Math.floor(Math.random() * pool.length)];
  const candidates = pool.filter((k) => k !== previous);
  return candidates[Math.floor(Math.random() * candidates.length)];
};

export function SoundKeys({ speak, stop, practice, disabled = false }: Props) {
  const [groupIdx, setGroupIdx] = useState(0);
  const [contrastIdx, setContrastIdx] = useState(0);
  const [pairIdx, setPairIdx] = useState(0);
  const [active, setActive] = useState("");
  const [wrong, setWrong] = useState("");
  const [drillMode, setDrillMode] = useState(false);
  const [hideKeyHints, setHideKeyHints] = useState(false);
  const [drill, setDrill] = useState<DrillState>({
    target: "",
    solved: false,
    missed: false,
    hits: 0,
    total: 0,
    feedback: "",
  });

  const group = GROUPS[groupIdx];
  const isConsonant = group.id === "consonant";
  const isContrast = group.id === "contrast";
  const contrastSet = CONTRAST_SETS[contrastIdx];
  const keys = isContrast ? contrastSet.keys : group.keys;
  const pairWords = isContrast ? contrastSet.pairs[pairIdx % contrastSet.pairs.length] : undefined;

  const sound = (k: string) => (isConsonant ? on[k] + "i" : rh[k]);

  function speakKey(k: string) {
    if (!k || !keys.includes(k)) return;
    const ipa = sound(k);
    speak([{ ipa, word: "", id: 0, keys: [k], segments: tokenizeIpa(ipa) }], true);
  }

  function startDrill(nextKeys = keys, prevTarget = "") {
    const target = pickNextTarget(nextKeys, prevTarget);
    setActive("");
    setWrong("");
    setDrill((prev) => ({
      target,
      solved: false,
      missed: false,
      hits: prevTarget ? prev.hits : 0,
      total: prevTarget ? prev.total : 0,
      feedback: "听发音，按对应键或在音标图里点选。",
    }));
    const ipa = isConsonant ? on[target] + "i" : rh[target];
    speak([{ ipa, word: "", id: 0, keys: [target], segments: tokenizeIpa(ipa) }], true);
  }

  function play(k: string) {
    if (!k || !keys.includes(k)) return;
    if (drillMode) {
      if (drill.solved) return;
      if (k === drill.target) {
        const firstTry = !drill.missed;
        const word = pairWords ? pairWords[keys.indexOf(k)] : (
          isConsonant ? CONSONANT_BY_KEY.get(k)?.words[0] : VOWEL_BY_KEY.get(k)?.words[0]
        );
        setActive(k);
        setWrong("");
        setDrill((prev) => ({
          ...prev,
          solved: true,
          hits: prev.hits + (firstTry ? 1 : 0),
          total: prev.total + 1,
          feedback: `✓ 答对了！${k} /${sound(k)}/${word ? " · " + word : ""}`,
        }));
        speakKey(k);
      } else {
        setWrong(k);
        setActive("");
        setDrill((prev) => ({
          ...prev,
          missed: true,
          feedback: `刚按了 ${k} /${sound(k)}/，按空格重听再试。`,
        }));
        speakKey(k);
      }
      return;
    }
    setWrong("");
    setActive(k);
    speakKey(k);
  }

  function switchGroup(nextIdx: number) {
    stop();
    setGroupIdx(nextIdx);
    setActive("");
    setWrong("");
    if (drillMode) {
      const nextGroup = GROUPS[nextIdx];
      const nextKeys = nextGroup.id === "contrast" ? contrastSet.keys : nextGroup.keys;
      const target = pickNextTarget(nextKeys, "");
      setDrill({
        target,
        solved: false,
        missed: false,
        hits: 0,
        total: 0,
        feedback: "听发音，按对应键或在音标图里点选。",
      });
      const ipa = nextGroup.id === "consonant" ? on[target] + "i" : rh[target];
      speak([{ ipa, word: "", id: 0, keys: [target], segments: tokenizeIpa(ipa) }], true);
    }
  }

  function switchContrast(nextContrastIdx: number) {
    stop();
    setContrastIdx(nextContrastIdx);
    setPairIdx(0);
    setActive("");
    setWrong("");
    if (drillMode) {
      const nextKeys = CONTRAST_SETS[nextContrastIdx].keys;
      const target = pickNextTarget(nextKeys, "");
      setDrill({
        target,
        solved: false,
        missed: false,
        hits: 0,
        total: 0,
        feedback: "听发音，按对应键或在音标图里点选。",
      });
      speak([{ ipa: rh[target], word: "", id: 0, keys: [target], segments: tokenizeIpa(rh[target]) }], true);
    }
  }

  function toggleDrill(next: boolean) {
    stop();
    setDrillMode(next);
    setActive("");
    setWrong("");
    if (next) startDrill(keys, "");
  }

  useEffect(() => {
    if (disabled) return;
    function key(e: KeyboardEvent) {
      if (
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.isComposing ||
        e.repeat ||
        (e.target instanceof HTMLElement && e.target.closest("input,textarea,select,[contenteditable=true]"))
      )
        return;
      if (e.code === "Escape") {
        stop();
        return;
      }
      if (drillMode && e.code === "Space") {
        e.preventDefault();
        if (drill.target) speakKey(drill.target);
        return;
      }
      if (drillMode && drill.solved && e.code === "Enter") {
        e.preventDefault();
        startDrill(keys, drill.target);
        return;
      }
      const k = asKey(e.code);
      if (!k || !keys.includes(k)) return;
      e.preventDefault();
      play(k);
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const info = active
    ? isConsonant
      ? CONSONANT_BY_KEY.get(active)
      : VOWEL_BY_KEY.get(active)
    : undefined;
  const compareKey = !isConsonant && info && "compare" in info ? info.compare : undefined;
  const desk = ["127.0.0.1", "localhost"].includes(location.hostname)
    ? "http://127.0.0.1:18788/"
    : "https://vrytfmcat.github.io/ipa-learning-desk/";

  const exampleWords = pairWords && active && keys.includes(active)
    ? [pairWords[keys.indexOf(active)], ...(info?.words.filter((w) => w !== pairWords[keys.indexOf(active)]) ?? [])].slice(0, 3)
    : info?.words ?? [];

  const featureText = info
    ? "features" in info
      ? info.features
      : `${info.place} · ${info.voiced ? "浊" : "清"}${info.manner}`
    : "";

  const keyboardHighlight = drillMode ? (drill.solved ? drill.target : "") : active;

  return (
    <>
      <section className="lk-card lk-sounds">
        <div className="lk-line lk-sounds-top">
          <div className="lk-line">
            {GROUPS.map(({ id, name }, i) => (
              <button
                key={id}
                type="button"
                aria-pressed={groupIdx === i}
                onClick={() => switchGroup(i)}
              >
                {name}
              </button>
            ))}
          </div>
          <div className="lk-line">
            <button type="button" aria-pressed={!drillMode} onClick={() => toggleDrill(false)}>
              自由探索
            </button>
            <button type="button" aria-pressed={drillMode} onClick={() => toggleDrill(true)}>
              听音找键
            </button>
          </div>
        </div>

        {isContrast && (
          <div className="lk-line lk-contrast-bar">
            {CONTRAST_SETS.map((set, i) => (
              <button
                key={set.id}
                type="button"
                aria-pressed={contrastIdx === i}
                onClick={() => switchContrast(i)}
              >
                {set.label}
              </button>
            ))}
          </div>
        )}

        <div className="lk-sounds-body">
          <IpaReferenceChart
            mode={isConsonant ? "consonant" : "vowel"}
            enabledKeys={keys}
            active={keyboardHighlight}
            wrong={wrong}
            hideKeyHints={drillMode && hideKeyHints && !drill.solved}
            showAllGlides={group.id === "diph"}
            onSelect={play}
          />

          <div className="lk-sound-info">
            {drillMode ? (
              <>
                <div className="lk-line">
                  <button type="button" className="primary" onClick={() => speakKey(drill.target)}>
                    ▶ 重听
                  </button>
                  <label>
                    <input
                      type="checkbox"
                      checked={hideKeyHints}
                      onChange={(e) => setHideKeyHints(e.target.checked)}
                    />{" "}
                    隐藏键位提示
                  </label>
                  <small>
                    一次答对 {drill.hits} / {drill.total}
                  </small>
                </div>
                <h1 aria-live="polite">
                  {drill.solved ? `${drill.target}　/${sound(drill.target)}/` : "听音找键"}
                </h1>
                <p className={wrong && !drill.solved ? "bad" : drill.solved ? "good" : ""}>
                  {drill.feedback}
                </p>
                {drill.solved && info && (
                  <>
                    <div className="lk-sound-meta">
                      <span className="lk-feature-chip">{featureText}</span>
                    </div>
                    <p>{info.tip}</p>
                    <div className="lk-line">
                      <button
                        type="button"
                        className="primary"
                        onClick={() => startDrill(keys, drill.target)}
                      >
                        下一题 ↵
                      </button>
                    </div>
                  </>
                )}
              </>
            ) : (
              <>
                <h1 aria-live="polite">
                  {active ? `${active}　/${sound(active)}/` : "按键或点音标听音"}
                </h1>
                {info ? (
                  <>
                    <div className="lk-sound-meta">
                      <span className="lk-feature-chip">{featureText}</span>
                    </div>
                    <p>{info.tip}</p>
                    <div className="lk-line lk-word-chips">
                      {exampleWords.map((w) => {
                        const unitKeys = englishUnits(w)
                          .map((u) => u.keys.join(" "))
                          .join(" · ");
                        return (
                          <button
                            key={w}
                            type="button"
                            onClick={() => speak(englishUnits(w), true)}
                            title={`按键：${unitKeys}`}
                          >
                            ▶ 听整词 {w}
                          </button>
                        );
                      })}
                      {compareKey && keys.includes(compareKey) && (
                        <button type="button" onClick={() => play(compareKey)}>
                          对照 {compareKey} /{rh[compareKey]}/
                        </button>
                      )}
                    </div>
                    {pairWords && (
                      <small className="lk-pair-keys">
                        拼词：{pairWords[keys.indexOf(active)] ?? pairWords[0]} →{" "}
                        {englishUnits(pairWords[keys.indexOf(active)] ?? pairWords[0])[0].keys.join(" → ")}
                      </small>
                    )}
                  </>
                ) : (
                  <p>
                    {isConsonant
                      ? "按键盘任意辅音键，或在左侧辅音表里点选，听「辅音 + /i/」。"
                      : isContrast
                        ? contrastSet.note
                        : "按键盘上的亮键或点击左侧舌位图，对应的音标和按键会同时亮起。"}
                  </p>
                )}

                {pairWords && (
                  <div className="lk-line lk-contrast-actions">
                    <button
                      type="button"
                      className="primary"
                      onClick={() => practice(pairWords.join(" "))}
                    >
                      去拼 {pairWords.join(" / ")} →
                    </button>
                    {contrastSet.pairs.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          stop();
                          setActive("");
                          setPairIdx((pairIdx + 1) % contrastSet.pairs.length);
                        }}
                      >
                        换一组词 · {pairIdx + 1}/{contrastSet.pairs.length}
                      </button>
                    )}
                    <div className="lk-line">
                      {pairWords.map((w, i) => (
                        <button
                          key={w}
                          type="button"
                          aria-pressed={active === keys[i]}
                          onClick={() => play(keys[i])}
                        >
                          {keys[i]} · /{rh[keys[i]]}/ · {w}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="lk-line">
                  <a href={desk + "#vowel-listening"} target="_blank" rel="noopener">
                    音素机盲听 ↗
                  </a>
                  <a href={desk + "#vowel-target"} target="_blank" rel="noopener">
                    跟读打靶 ↗
                  </a>
                </div>
              </>
            )}
          </div>
        </div>
      </section>
      <Keys
        canto={false}
        vowel={!isConsonant}
        shift={false}
        toggle={() => {}}
        next={keyboardHighlight}
        wrong={wrong}
        press={play}
        listenKeys={keys}
      />
    </>
  );
}
