import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  annotatePracticeText,
  PRACTICE_PRESETS,
  syllableToSchemeKeys,
  toneKeyLabel,
  type PracticeToken,
} from "./hanziAnnotator.ts";
import {
  speakCandidate,
  speakReferenceText,
  subscribeSyllableCommit,
  type AwaitingTone,
  type CommittedSyllableEvent,
  type PendingInitial,
  type ToneMode,
  type ToneNumber,
} from "./keyboardAudio.ts";
import { predictor } from "./predictor.ts";
import type { InputSchemeId } from "./schemes.ts";
import {
  formatBindingLabel,
  type BindableTone,
  type ToneKeyBindings,
} from "./toneBindings.ts";

export type PracticeMode = "tone" | "pinyin" | "candidate";

export interface PracticePanelProps {
  scheme: InputSchemeId;
  toneMode: ToneMode;
  toneBindings: ToneKeyBindings;
  activeTone: BindableTone | undefined;
  lexiconLoaded: boolean;
  pending: PendingInitial | null;
  awaitingTone: AwaitingTone | null;
  quanpinBuffer: string;
  onTargetChange: (info: { targetKeys: string | null; targetTone: ToneNumber | null }) => void;
  onOpenKeybind: () => void;
  registerClearError: (fn: (() => void) | null) => void;
  registerCandidatePick: (fn: ((digit: number) => boolean) | null) => void;
}

interface FeedbackState {
  kind: "ok" | "tone_wrong" | "pinyin_wrong";
  message: string;
}

interface AwaitingCandidatesState {
  targetChar: string;
  pinyin: string;
  candidates: { text: string; tone: number; pinyin: string }[];
}

const TONE_NAMES: Record<ToneNumber, string> = {
  1: "1声 平声",
  2: "2声 阳平",
  3: "3声 上声",
  4: "4声 去声",
  5: "轻声",
};

const PRACTICE_MODES: { id: PracticeMode; label: string; tip: string }[] = [
  { id: "tone", label: "标调练习", tip: "按注音与四声修饰键练习声调并击" },
  { id: "pinyin", label: "纯拼音", tip: "不带声调，专注双拼/全拼键位连打" },
  { id: "candidate", label: "选字练习", tip: "先敲拼音再按数字 1–9 选出目标汉字" },
];

function findNextPracticeIndex(tokens: readonly PracticeToken[], fromIdx: number): number {
  for (let i = Math.max(0, fromIdx); i < tokens.length; i++) {
    if (tokens[i].isPracticeable) return i;
  }
  return tokens.length;
}

export function PracticePanel({
  scheme,
  toneMode,
  toneBindings,
  activeTone,
  lexiconLoaded,
  pending,
  awaitingTone,
  quanpinBuffer,
  onTargetChange,
  onOpenKeybind,
  registerClearError,
  registerCandidatePick,
}: PracticePanelProps) {
  const [practiceMode, setPracticeMode] = useState<PracticeMode>("tone");
  const [presetId, setPresetId] = useState<string>(PRACTICE_PRESETS[0].id);
  const [customText, setCustomText] = useState<string>("");
  const [isCustom, setIsCustom] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [draftPaste, setDraftPaste] = useState("");
  const [showKeys, setShowKeys] = useState(true);
  const [strictTone, setStrictTone] = useState(true);

  const activeText = useMemo(() => {
    if (isCustom && customText.trim()) return customText;
    return PRACTICE_PRESETS.find((p) => p.id === presetId)?.text ?? PRACTICE_PRESETS[0].text;
  }, [isCustom, customText, presetId]);

  const tokens = useMemo(
    () => annotatePracticeText(activeText),
    [activeText, lexiconLoaded],
  );

  const [cursorIdx, setCursorIdx] = useState<number>(() => findNextPracticeIndex(tokens, 0));
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [finishedAt, setFinishedAt] = useState<number | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => performance.now());
  const [attempts, setAttempts] = useState(0);
  const [correctHits, setCorrectHits] = useState(0);
  const [pinyinErrors, setPinyinErrors] = useState(0);
  const [toneErrors, setToneErrors] = useState(0);
  const [selectErrors, setSelectErrors] = useState(0);
  const [toneMissByTone, setToneMissByTone] = useState<Record<1 | 2 | 3 | 4, number>>({
    1: 0,
    2: 0,
    3: 0,
    4: 0,
  });
  const [awaitingCandidates, setAwaitingCandidates] = useState<AwaitingCandidatesState | null>(null);
  const [lastFeedback, setLastFeedback] = useState<FeedbackState | null>(null);
  const [errorTick, setErrorTick] = useState(0);

  const activeTileRef = useRef<HTMLButtonElement | null>(null);
  const pasteInputRef = useRef<HTMLTextAreaElement | null>(null);

  const resetSession = useCallback((nextTokens: readonly PracticeToken[]) => {
    setCursorIdx(findNextPracticeIndex(nextTokens, 0));
    setStartedAt(null);
    setFinishedAt(null);
    setAttempts(0);
    setCorrectHits(0);
    setPinyinErrors(0);
    setToneErrors(0);
    setSelectErrors(0);
    setToneMissByTone({ 1: 0, 2: 0, 3: 0, 4: 0 });
    setAwaitingCandidates(null);
    setLastFeedback(null);
    setErrorTick(0);
  }, []);

  // Reset when activeText changes
  const prevTextRef = useRef(activeText);
  useEffect(() => {
    if (prevTextRef.current !== activeText) {
      prevTextRef.current = activeText;
      resetSession(tokens);
    }
  }, [activeText, tokens, resetSession]);

  // Keep live elapsed clock ticking while practicing
  useEffect(() => {
    if (!startedAt || finishedAt) return;
    const id = setInterval(() => setNowTick(performance.now()), 1000);
    return () => clearInterval(id);
  }, [startedAt, finishedAt]);

  const target = cursorIdx < tokens.length ? tokens[cursorIdx] : null;
  const totalCount = useMemo(() => tokens.filter((t) => t.isPracticeable).length, [tokens]);
  const doneCount = useMemo(
    () => tokens.slice(0, cursorIdx).filter((t) => t.isPracticeable).length,
    [tokens, cursorIdx],
  );
  const isComplete = totalCount > 0 && cursorIdx >= tokens.length;

  // Report target keys & tone up to XiaoheApp for virtual keyboard hint
  useEffect(() => {
    if (pasteOpen || !target || !target.isPracticeable || awaitingCandidates) {
      onTargetChange({ targetKeys: null, targetTone: null });
      return;
    }
    const keys = syllableToSchemeKeys(target.pinyin, scheme);
    onTargetChange({
      targetKeys: keys,
      targetTone: practiceMode === "tone" ? target.tone : null,
    });
  }, [target, scheme, pasteOpen, awaitingCandidates, practiceMode, onTargetChange]);

  useEffect(() => {
    return () => {
      onTargetChange({ targetKeys: null, targetTone: null });
    };
  }, [onTargetChange]);

  // Register Backspace clear-error handler (never steps back to undo previous completed char)
  useEffect(() => {
    registerClearError(() => {
      setAwaitingCandidates(null);
      setLastFeedback((prev) => (prev && prev.kind !== "ok" ? null : prev));
    });
    return () => registerClearError(null);
  }, [registerClearError]);

  // Auto-scroll active tile into view
  useEffect(() => {
    activeTileRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [cursorIdx]);

  // Focus paste textarea when opened
  useEffect(() => {
    if (pasteOpen) {
      pasteInputRef.current?.focus();
    }
  }, [pasteOpen]);

  // Keep latest state in a ref for syllable commit & candidate selection grading
  const stateRef = useRef({
    practiceMode,
    tokens,
    cursorIdx,
    pasteOpen,
    strictTone,
    scheme,
    toneBindings,
    startedAt,
    awaitingCandidates,
  });
  stateRef.current = {
    practiceMode,
    tokens,
    cursorIdx,
    pasteOpen,
    strictTone,
    scheme,
    toneBindings,
    startedAt,
    awaitingCandidates,
  };

  const handlePickCandidate = useCallback((digit: number): boolean => {
    const cur = stateRef.current;
    if (cur.practiceMode !== "candidate" || !cur.awaitingCandidates || cur.pasteOpen) {
      return false;
    }
    const chosen = cur.awaitingCandidates.candidates[digit - 1];
    if (!chosen) return false;

    void speakCandidate(chosen.text, [chosen.pinyin], [chosen.tone]);

    if (chosen.text === cur.awaitingCandidates.targetChar) {
      const now = performance.now();
      setCorrectHits((c) => c + 1);
      setAwaitingCandidates(null);
      const nextIdx = findNextPracticeIndex(cur.tokens, cur.cursorIdx + 1);
      if (nextIdx >= cur.tokens.length) {
        setFinishedAt(now);
      }
      setCursorIdx(nextIdx);
      setLastFeedback({ kind: "ok", message: `✓ 已选「${chosen.text}」` });
    } else {
      setAttempts((a) => a + 1);
      setSelectErrors((n) => n + 1);
      setErrorTick((n) => n + 1);
      setLastFeedback({
        kind: "tone_wrong",
        message: `选字偏差：你选了「${chosen.text}」，请选出「${cur.awaitingCandidates.targetChar}」`,
      });
    }
    return true;
  }, []);

  useEffect(() => {
    registerCandidatePick(handlePickCandidate);
    return () => registerCandidatePick(null);
  }, [registerCandidatePick, handlePickCandidate]);

  useEffect(() => {
    return subscribeSyllableCommit((ev: CommittedSyllableEvent) => {
      const cur = stateRef.current;
      if (cur.pasteOpen || cur.cursorIdx >= cur.tokens.length) return;
      const tok = cur.tokens[cur.cursorIdx];
      if (!tok || !tok.isPracticeable) return;

      const now = performance.now();
      if (cur.startedAt === null) {
        setStartedAt(now);
        setNowTick(now);
      }
      setAttempts((a) => a + 1);

      const pinyinOk = ev.pinyin === tok.pinyin;

      if (cur.practiceMode === "candidate") {
        if (!pinyinOk) {
          setErrorTick((n) => n + 1);
          setPinyinErrors((n) => n + 1);
          setAwaitingCandidates(null);
          const expectedKeys = syllableToSchemeKeys(tok.pinyin, cur.scheme).toUpperCase();
          setLastFeedback({
            kind: "pinyin_wrong",
            message: `拼音偏差：目标「${tok.char}」应敲 ${expectedKeys}（${tok.pinyin}），刚才输入 ${ev.pinyin}`,
          });
          return;
        }
        const candidates = predictor.getCharCandidates(tok.pinyin, ev.explicitTone, tok.char, 9);
        setAwaitingCandidates({ targetChar: tok.char, pinyin: tok.pinyin, candidates });
        setLastFeedback({
          kind: "ok",
          message: `拼音正确！请按数字 1–${candidates.length} 或点击选出「${tok.char}」`,
        });
        return;
      }

      if (cur.practiceMode === "pinyin") {
        if (pinyinOk) {
          setCorrectHits((c) => c + 1);
          const nextIdx = findNextPracticeIndex(cur.tokens, cur.cursorIdx + 1);
          if (nextIdx >= cur.tokens.length) {
            setFinishedAt(now);
          }
          setCursorIdx(nextIdx);
          setLastFeedback({ kind: "ok", message: `✓ ${tok.char}（${tok.pinyin}）` });
          return;
        }
        setErrorTick((n) => n + 1);
        setPinyinErrors((n) => n + 1);
        const expectedKeys = syllableToSchemeKeys(tok.pinyin, cur.scheme).toUpperCase();
        setLastFeedback({
          kind: "pinyin_wrong",
          message: `拼音偏差：目标「${tok.char}」应敲 ${expectedKeys}（${tok.pinyin}），刚才输入 ${ev.pinyin}`,
        });
        return;
      }

      // practiceMode === "tone"
      let toneOk = true;
      if (tok.tone === 5) {
        toneOk = ev.toneMode === "digit" ? ev.spokenTone === 5 || ev.spokenTone === 1 : true;
      } else if (ev.toneMode === "flat") {
        toneOk = true;
      } else if (ev.toneMode === "predict" && cur.strictTone) {
        toneOk = ev.explicitTone === tok.tone;
      } else {
        toneOk = ev.spokenTone === tok.tone;
      }

      if (pinyinOk && toneOk) {
        setCorrectHits((c) => c + 1);
        const nextIdx = findNextPracticeIndex(cur.tokens, cur.cursorIdx + 1);
        if (nextIdx >= cur.tokens.length) {
          setFinishedAt(now);
        }
        setCursorIdx(nextIdx);
        setLastFeedback({ kind: "ok", message: `✓ ${tok.char}（${tok.markedPinyin}）` });
        return;
      }

      setErrorTick((n) => n + 1);
      if (!pinyinOk) {
        setPinyinErrors((n) => n + 1);
        const expectedKeys = syllableToSchemeKeys(tok.pinyin, cur.scheme).toUpperCase();
        setLastFeedback({
          kind: "pinyin_wrong",
          message: `拼音偏差：目标「${tok.char}」应敲 ${expectedKeys}（${tok.pinyin}），刚才输入 ${ev.pinyin}`,
        });
        return;
      }

      setToneErrors((n) => n + 1);
      if (tok.tone >= 1 && tok.tone <= 4) {
        const t = tok.tone as 1 | 2 | 3 | 4;
        setToneMissByTone((prev) => ({ ...prev, [t]: prev[t] + 1 }));
      }
      const needKey = toneKeyLabel(tok.tone, ev.toneMode, cur.toneBindings);
      if (ev.toneMode === "predict" && cur.strictTone && !ev.explicitTone) {
        setLastFeedback({
          kind: "tone_wrong",
          message: `需手标 ${tok.tone}声（按住 ${needKey}），刚才未按修饰键`,
        });
      } else {
        setLastFeedback({
          kind: "tone_wrong",
          message: `声调偏差：目标 ${tok.tone}声（${needKey}），刚才发了 ${ev.spokenTone}声`,
        });
      }
    });
  }, []);

  const overallAcc = attempts > 0 ? Math.round((correctHits / attempts) * 100) : 100;
  const toneAcc = attempts > 0 ? Math.round(((attempts - toneErrors) / attempts) * 100) : 100;
  const elapsedMs = startedAt ? Math.max(0, (finishedAt ?? nowTick) - startedAt) : 0;
  const cpm =
    startedAt && elapsedMs >= 1500 && correctHits >= 2
      ? Math.round(correctHits / (elapsedMs / 60000))
      : 0;

  const targetKeys = target ? syllableToSchemeKeys(target.pinyin, scheme).toUpperCase() : "";
  const targetToneKey = target ? toneKeyLabel(target.tone, toneMode, toneBindings) : "";

  const activeBufferHint = awaitingTone
    ? `等定调 ${awaitingTone.pinyin}`
    : scheme === "quanpin" && quanpinBuffer
      ? `全拼 ${quanpinBuffer}`
      : pending
        ? `声母 ${pending.initial || pending.keyChar.toUpperCase()} + ?`
        : null;

  const handleApplyPaste = () => {
    const trimmed = draftPaste.trim();
    if (!trimmed) return;
    setCustomText(trimmed);
    setIsCustom(true);
    setPasteOpen(false);
  };

  const handleNextPreset = () => {
    const idx = PRACTICE_PRESETS.findIndex((p) => p.id === presetId);
    const next = PRACTICE_PRESETS[(idx + 1) % PRACTICE_PRESETS.length];
    setIsCustom(false);
    setPresetId(next.id);
  };

  const handleSelectPracticeMode = (nextMode: PracticeMode) => {
    if (nextMode === practiceMode) return;
    setPracticeMode(nextMode);
    resetSession(tokens);
  };

  return (
    <main className="xh-practice-stage" aria-label="打字与标调练习">
      <section className="xh-prac-card">
        <div className="xh-prac-header">
          <div className="xh-prac-left-group">
            <div className="xh-seg xh-prac-mode-seg" role="group" aria-label="练习模式">
              {PRACTICE_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  title={m.tip}
                  className={practiceMode === m.id ? "is-active" : ""}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    handleSelectPracticeMode(m.id);
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="xh-prac-presets" role="group" aria-label="练习文本预设">
              {PRACTICE_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  title={p.description}
                  className={!isCustom && presetId === p.id ? "is-active" : ""}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setIsCustom(false);
                    setPresetId(p.id);
                    setPasteOpen(false);
                  }}
                >
                  {p.label}
                </button>
              ))}
              <button
                type="button"
                className={`xh-prac-paste-btn ${isCustom ? "is-active" : ""}`}
                onClick={(e) => {
                  e.currentTarget.blur();
                  setDraftPaste(isCustom ? customText : activeText);
                  setPasteOpen((v) => !v);
                }}
              >
                📋 粘贴文本
              </button>
            </div>
          </div>

          <div className="xh-prac-tools">
            <label className="xh-prac-check" title="在每个汉字下方显示当前输入方案的按键提示">
              <input
                type="checkbox"
                checked={showKeys}
                onChange={(e) => {
                  e.currentTarget.blur();
                  setShowKeys(e.target.checked);
                }}
              />
              <span>显示键位</span>
            </label>

            {practiceMode === "tone" && toneMode === "predict" && (
              <label
                className="xh-prac-check"
                title={`开启后在预测调模式下必须主动按 ${formatBindingLabel(toneBindings[1])} / ${formatBindingLabel(toneBindings[2])} / ${formatBindingLabel(toneBindings[3])} / ${formatBindingLabel(toneBindings[4])} 标出声调（轻声除外）`}
              >
                <input
                  type="checkbox"
                  checked={strictTone}
                  onChange={(e) => {
                    e.currentTarget.blur();
                    setStrictTone(e.target.checked);
                  }}
                />
                <span>严格手标</span>
              </label>
            )}

            <button
              type="button"
              className="xh-prac-tool-btn is-speak"
              onClick={(e) => {
                e.currentTarget.blur();
                void speakReferenceText(activeText);
              }}
            >
              🔊 范读
            </button>

            <button
              type="button"
              className="xh-prac-tool-btn"
              onClick={(e) => {
                e.currentTarget.blur();
                resetSession(tokens);
              }}
            >
              ↺ 重练
            </button>
          </div>
        </div>

        {pasteOpen && (
          <div className="xh-prac-paste">
            <textarea
              ref={pasteInputRef}
              rows={3}
              value={draftPaste}
              placeholder="在此粘贴或输入任意中文段落，系统将自动标注拼音与声调…"
              onChange={(e) => setDraftPaste(e.target.value)}
            />
            <div className="xh-prac-paste-actions">
              <span className="xh-hint">
                离线词典会自动分词标注多音字与声调（如「你好吗」「今天天气真好」）
              </span>
              <div className="xh-prac-paste-btns">
                <button
                  type="button"
                  className="xh-ghost-btn"
                  onClick={() => setPasteOpen(false)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="xh-prac-apply-btn"
                  disabled={!draftPaste.trim()}
                  onClick={handleApplyPaste}
                >
                  生成练习
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="xh-prac-status">
          <div className="xh-prac-spotlight">
            {isComplete ? (
              <span className="xh-tag green">练习完成 · {totalCount} 字</span>
            ) : target ? (
              <>
                <span className="xh-prac-target-char">{target.char}</span>
                {practiceMode === "tone" ? (
                  <span className="xh-prac-target-py" data-tone={target.tone}>
                    {target.markedPinyin}
                  </span>
                ) : (
                  <span className="xh-prac-target-py is-toneless">{target.pinyin}</span>
                )}

                {practiceMode === "tone" ? (
                  <span className="xh-prac-target-hint">
                    按键 <b>{targetKeys}</b>
                    {toneMode !== "flat" && targetToneKey && (
                      <>
                        {" + "}
                        <kbd>{targetToneKey}</kbd>
                      </>
                    )}
                    <small>（{TONE_NAMES[target.tone]}）</small>
                  </span>
                ) : practiceMode === "pinyin" ? (
                  <span className="xh-prac-target-hint">
                    按键 <b>{targetKeys}</b>
                    <small>（纯拼音盲打 · 不限声调）</small>
                  </span>
                ) : awaitingCandidates ? (
                  <span className="xh-prac-target-hint">
                    第 2 步：按数字 <kbd>1–{awaitingCandidates.candidates.length}</kbd> 选出「{target.char}」
                  </span>
                ) : (
                  <span className="xh-prac-target-hint">
                    第 1 步：敲键 <b>{targetKeys}</b>
                    <small>（出字后按 1–9 选字）</small>
                  </span>
                )}

                {activeBufferHint && <span className="xh-tag cyan">{activeBufferHint}</span>}
              </>
            ) : (
              <span className="xh-hint">暂无可练习汉字，请点击上方「粘贴文本」输入中文</span>
            )}
          </div>

          <div className="xh-prac-metrics">
            <span>
              进度 <b>{doneCount}</b>/{totalCount}
            </span>
            <span>
              正确率 <b>{overallAcc}%</b>
            </span>
            {practiceMode === "tone" && (
              <span>
                声调 <b>{toneAcc}%</b>
              </span>
            )}
            {practiceMode === "candidate" && (
              <span>
                选字错 <b>{selectErrors}</b>
              </span>
            )}
            <span>
              速度 <b>{cpm > 0 ? `${cpm} 字/分` : "--"}</b>
            </span>
          </div>
        </div>

        <div className="xh-prac-feedback-row">
          <div
            key={lastFeedback?.kind !== "ok" ? errorTick : "ok"}
            className={`xh-prac-feedback ${lastFeedback ? `is-${lastFeedback.kind}` : ""}`}
          >
            {lastFeedback
              ? lastFeedback.message
              : practiceMode === "pinyin"
                ? "纯拼音模式：不检查声调，直接连续输入拼音/双拼即可"
                : practiceMode === "candidate"
                  ? "选字练习：先敲出拼音，再按数字 1–9（或点击下方候选字）选出目标汉字"
                  : toneMode === "predict"
                    ? strictTone
                      ? `严格手标：按住 ${formatBindingLabel(toneBindings[1])}(1声) / ${formatBindingLabel(toneBindings[2])}(2声) / ${formatBindingLabel(toneBindings[3])}(3声) / ${formatBindingLabel(toneBindings[4])}(4声) 再敲拼音键（轻声直接按）`
                      : "自由预测：按修饰键标调，或直接按拼音键由预测自动配调"
                    : toneMode === "modifier"
                      ? `并击调：直接按=1声，按住 ${formatBindingLabel(toneBindings[2])}=2声 / ${formatBindingLabel(toneBindings[3])}=3声 / ${formatBindingLabel(toneBindings[4])}=4声`
                      : toneMode === "digit"
                        ? "数字标调：拼出音节后按 1–5 标调"
                        : "平调练习：专注拼音键位连打"}
          </div>

          {practiceMode === "tone" && (toneMode === "predict" || toneMode === "modifier") && (
            <div className="xh-mod-legend" aria-label="声调修饰键提示">
              {toneMode === "predict" ? (
                <span
                  className={`xh-mod-badge ${activeTone === 1 ? "is-held" : ""} ${target?.tone === 1 ? "is-target-hint" : ""}`}
                  data-tone-key="1"
                >
                  <kbd>{formatBindingLabel(toneBindings[1])}</kbd> 1声 ˉ
                </span>
              ) : (
                <span
                  className={`xh-mod-badge ${activeTone === undefined ? "is-held" : ""} ${target?.tone === 1 ? "is-target-hint" : ""}`}
                  data-mod="none"
                >
                  <kbd>直按</kbd> 1声 ˉ
                </span>
              )}
              <span
                className={`xh-mod-badge ${activeTone === 2 ? "is-held" : ""} ${target?.tone === 2 ? "is-target-hint" : ""}`}
                data-tone-key="2"
              >
                <kbd>{formatBindingLabel(toneBindings[2])}</kbd> 2声 ˊ
              </span>
              <span
                className={`xh-mod-badge ${activeTone === 3 ? "is-held" : ""} ${target?.tone === 3 ? "is-target-hint" : ""}`}
                data-tone-key="3"
              >
                <kbd>{formatBindingLabel(toneBindings[3])}</kbd> 3声 ˇ
              </span>
              <span
                className={`xh-mod-badge ${activeTone === 4 ? "is-held" : ""} ${target?.tone === 4 ? "is-target-hint" : ""}`}
                data-tone-key="4"
              >
                <kbd>{formatBindingLabel(toneBindings[4])}</kbd> 4声 ˋ
              </span>
              <button
                type="button"
                className="xh-keybind-inline-btn"
                title="自定义声调按键或切换双手预设"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onOpenKeybind();
                }}
              >
                ⚙ 声调键位
              </button>
            </div>
          )}
        </div>

        {practiceMode === "candidate" && awaitingCandidates && (
          <div className="xh-prac-cand-bar" aria-label="选字候选">
            <span className="xh-cand-label">
              选出「<strong>{awaitingCandidates.targetChar}</strong>」（按 1–{awaitingCandidates.candidates.length} 或点击）：
            </span>
            {awaitingCandidates.candidates.map((cand, idx) => (
              <button
                key={`${cand.text}-${idx}`}
                type="button"
                className="xh-cand-btn"
                onClick={(e) => {
                  e.currentTarget.blur();
                  handlePickCandidate(idx + 1);
                }}
              >
                <kbd className="xh-cand-num">{idx + 1}</kbd>
                <span>{cand.text}</span>
              </button>
            ))}
          </div>
        )}

        <div className="xh-prac-board" aria-live="polite">
          {tokens.map((tok, idx) => {
            if (tok.isNewline) {
              return <span key={tok.id} className="xh-prac-break" />;
            }
            if (!tok.isPracticeable) {
              return (
                <span key={tok.id} className="xh-prac-punct">
                  {tok.char}
                </span>
              );
            }
            const isCurrent = idx === cursorIdx;
            const isDone = idx < cursorIdx;
            const isErr = isCurrent && lastFeedback && lastFeedback.kind !== "ok";
            const keys = showKeys ? syllableToSchemeKeys(tok.pinyin, scheme).toUpperCase() : "";
            const tKey =
              showKeys && practiceMode === "tone"
                ? toneKeyLabel(tok.tone, toneMode, toneBindings)
                : "";

            return (
              <button
                key={tok.id}
                ref={isCurrent ? activeTileRef : undefined}
                type="button"
                className={[
                  "xh-prac-tile",
                  isCurrent ? "is-current" : "",
                  isDone ? "is-done" : "",
                  isErr ? "is-error" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                onClick={(e) => {
                  e.currentTarget.blur();
                  setCursorIdx(idx);
                  setFinishedAt(null);
                  setAwaitingCandidates(null);
                  setLastFeedback(null);
                }}
              >
                {practiceMode === "tone" ? (
                  <span className="xh-prac-py" data-tone={tok.tone}>
                    {tok.markedPinyin}
                  </span>
                ) : (
                  <span className="xh-prac-py is-toneless">{tok.pinyin}</span>
                )}
                <span className="xh-prac-hanzi">{tok.char}</span>
                {showKeys && (
                  <span className="xh-prac-keys">
                    <b>{keys}</b>
                    {tKey && <small data-tone={tok.tone}>{tKey}</small>}
                    {practiceMode === "candidate" && <small className="is-cand-tag">1-9</small>}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {isComplete && (
          <div className="xh-prac-complete">
            <div className="xh-prac-complete-summary">
              <strong>🎉 本段练习完成！</strong>
              <span>
                共 {totalCount} 字 · 综合正确率 {overallAcc}%
                {practiceMode === "tone" ? ` · 声调正确率 ${toneAcc}%` : ""}
                {cpm > 0 ? ` · 速度 ${cpm} 字/分` : ""}
                {pinyinErrors > 0 ? ` · 拼音失误 ${pinyinErrors}` : ""}
                {practiceMode === "candidate" && selectErrors > 0 ? ` · 选字失误 ${selectErrors}` : ""}
                {practiceMode === "tone" && toneErrors > 0
                  ? ` · 声调失误（1声:${toneMissByTone[1]} 2声:${toneMissByTone[2]} 3声:${toneMissByTone[3]} 4声:${toneMissByTone[4]}）`
                  : ""}
              </span>
            </div>
            <div className="xh-prac-complete-actions">
              <button
                type="button"
                className="xh-prac-apply-btn"
                onClick={(e) => {
                  e.currentTarget.blur();
                  resetSession(tokens);
                }}
              >
                再来一遍
              </button>
              <button
                type="button"
                className="xh-prac-tool-btn"
                onClick={(e) => {
                  e.currentTarget.blur();
                  handleNextPreset();
                }}
              >
                下一篇练习
              </button>
              <button
                type="button"
                className="xh-prac-tool-btn"
                onClick={(e) => {
                  e.currentTarget.blur();
                  setDraftPaste(activeText);
                  setPasteOpen(true);
                }}
              >
                粘贴新文本
              </button>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
