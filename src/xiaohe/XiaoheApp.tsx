/**
 * Multi-scheme CHIMERA Speaking Keyboard UI with offline Pinyin -> Hanzi prediction,
 * candidate selection, tone modes (predict / flat / modifier / digit 1-5),
 * tone-annotated typing practice, and whole-sentence playback.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BodyName } from "../worklet/protocol.ts";
import {
  ensureMandarinLexicon,
  handleBackspaceDown,
  handleBackspaceUp,
  handleDigitDown,
  handleDigitUp,
  handleLetterDown,
  handleLetterUp,
  handleSpaceDown,
  handleSpaceUp,
  panicSilence,
  playDemoPhrase,
  releaseAllOnBlur,
  replaySyllable,
  speakCandidate,
  speakPredictedSentence,
  useXiaoheStore,
  type EnginePhase,
  type ToneMode,
  type ToneNumber,
} from "./keyboardAudio.ts";
import { KIND_ZH, LEGAL_SYLLABLES } from "./layout.ts";
import { PracticePanel } from "./PracticePanel.tsx";
import { predictor } from "./predictor.ts";
import {
  SCHEME_LIST,
  codeToSchemeKey,
  keyInfoForScheme,
  rowsForScheme,
  schemeKeyToCode,
  validFinalsForScheme,
  validNextLettersQuanpin,
  type InputSchemeId,
  type ShuangpinSchemeId,
} from "./schemes.ts";
import { SetupModal } from "./SetupModal.tsx";
import {
  bindingsUseAlt,
  bindingsUseControl,
  formatBindingLabel,
  isCodeBoundToAnyTone,
  resolveToneFromHeldCodes,
  type BindableTone,
  type ToneKeyBindings,
} from "./toneBindings.ts";
import { ToneKeyModal } from "./ToneKeyModal.tsx";
import { useVoice, midiToHz } from "./voice.ts";
import { presetOf } from "../ui/body.ts";
import { Studio } from "./Studio.tsx";
import { Performance } from "./Performance.tsx";
import "./studio.css";
import { TractCanvas } from "./TractCanvas.tsx";

import { isInstrument, pageFromHash, type Page } from "./pages.ts";

const Learning = lazy(() => import("./learn/Learning.tsx"));

export interface XiaoheAppProps {
  initialPickedScheme?: InputSchemeId | null;
  initialSetupOpen?: boolean;
  autoActivateOnMount?: boolean;
  initialTab?: Page;
}

const BODY_OPTIONS: { id: BodyName; label: string }[] = [
  { id: "male", label: "男" },
  { id: "female", label: "女" },
  { id: "child", label: "童" },
];

function buildToneModes(bindings: ToneKeyBindings): { id: ToneMode; label: string; tip: string }[] {
  const k1 = formatBindingLabel(bindings[1]);
  const k2 = formatBindingLabel(bindings[2]);
  const k3 = formatBindingLabel(bindings[3]);
  const k4 = formatBindingLabel(bindings[4]);
  return [
    {
      id: "predict",
      label: "预测调",
      tip: `无修饰默认读预测汉字声调；按住 ${k1}=1声 · ${k2}=2声 · ${k3}=3声 · ${k4}=4声 可随时改调；数字 1–9 选候选字`,
    },
    {
      id: "flat",
      label: "平调",
      tip: "实时平调（1声）极速连打，由整句预测自动配四声；数字 1–9 选候选字",
    },
    {
      id: "modifier",
      label: "并击调",
      tip: `无修饰默认 1 声；按住 ${k2}=2声 · ${k3}=3声 · ${k4}=4声；数字 1–9 选候选字`,
    },
    {
      id: "digit",
      label: "数字1-5",
      tip: "拼出音节后按数字 1–5 立即带调发声（或按空格/下个音节默认 1 声）",
    },
  ];
}

const TONES: { n: ToneNumber; mark: string }[] = [
  { n: 1, mark: "ˉ" },
  { n: 2, mark: "ˊ" },
  { n: 3, mark: "ˇ" },
  { n: 4, mark: "ˋ" },
  { n: 5, mark: "轻" },
];

const DEMO_PHRASES: {
  label: string;
  items: { pinyin: string; keysByScheme: Record<InputSchemeId, string> }[];
}[] = [
  {
    label: "你好",
    items: [
      { pinyin: "ni", keysByScheme: { xiaohe: "NI", ziranma: "NI", ms: "NI", quanpin: "ni" } },
      { pinyin: "hao", keysByScheme: { xiaohe: "HC", ziranma: "HK", ms: "HK", quanpin: "hao" } },
    ],
  },
  {
    label: "说话",
    items: [
      { pinyin: "shuo", keysByScheme: { xiaohe: "UO", ziranma: "UO", ms: "UO", quanpin: "shuo" } },
      { pinyin: "hua", keysByScheme: { xiaohe: "HX", ziranma: "HW", ms: "HW", quanpin: "hua" } },
    ],
  },
  {
    label: "多少钱",
    items: [
      { pinyin: "duo", keysByScheme: { xiaohe: "DO", ziranma: "DO", ms: "DO", quanpin: "duo" } },
      { pinyin: "shao", keysByScheme: { xiaohe: "UC", ziranma: "UK", ms: "UK", quanpin: "shao" } },
      { pinyin: "qian", keysByScheme: { xiaohe: "QM", ziranma: "QM", ms: "QM", quanpin: "qian" } },
    ],
  },
  {
    label: "我爱你",
    items: [
      { pinyin: "wo", keysByScheme: { xiaohe: "WO", ziranma: "WO", ms: "WO", quanpin: "wo" } },
      { pinyin: "ai", keysByScheme: { xiaohe: "AI", ziranma: "AI", ms: "OL", quanpin: "ai" } },
      { pinyin: "ni", keysByScheme: { xiaohe: "NI", ziranma: "NI", ms: "NI", quanpin: "ni" } },
    ],
  },
];

function phaseMeta(
  phase: EnginePhase,
  pendingKind: string | undefined,
): { badge: string; tone: "idle" | "amber" | "cyan" | "green" } {
  switch (phase) {
    case "initial_sounding":
      return pendingKind === "stop" || pendingKind === "affricate"
        ? { badge: "声母闭塞蓄压", tone: "amber" }
        : { badge: "声母持续发声", tone: "amber" };
    case "initial_ready":
      return { badge: "等待后续按键", tone: "cyan" };
    case "vowel_holding":
      return { badge: "韵母实时发声", tone: "green" };
    case "releasing":
      return { badge: "韵尾收声", tone: "cyan" };
    case "sentence_playing":
      return { badge: "整句播报中", tone: "green" };
    default:
      return { badge: "待机", tone: "idle" };
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  if (el.tagName === "TEXTAREA" || el.tagName === "SELECT") return true;
  if (el.tagName === "INPUT") {
    const type = (el as HTMLInputElement).type;
    return type !== "checkbox" && type !== "range" && type !== "button";
  }
  return el.isContentEditable;
}

export function XiaoheApp({
  initialPickedScheme = null,
  initialSetupOpen = true,
  autoActivateOnMount = false,
  initialTab,
}: XiaoheAppProps) {
  const scheme = useXiaoheStore((s) => s.scheme);
  const mode = useXiaoheStore((s) => s.mode);
  const toneMode = useXiaoheStore((s) => s.toneMode);
  const toneBindings = useXiaoheStore((s) => s.toneBindings);
  const selectedTone = useXiaoheStore((s) => s.selectedTone);
  const { voice, change, body, setBody, connected, setConnected, lastOutput } = useVoice();
  const bodyName = presetOf(body);
  const midi = voice.midi;
  const stopRef = useRef<(() => void) | null>(null);
  const started = useXiaoheStore((s) => s.started);
  const lexiconLoaded = useXiaoheStore((s) => s.lexiconLoaded);
  const sentenceSpeaking = useXiaoheStore((s) => s.sentenceSpeaking);
  const audioError = useXiaoheStore((s) => s.audioError);
  const phase = useXiaoheStore((s) => s.phase);
  const pending = useXiaoheStore((s) => s.pending);
  const awaitingTone = useXiaoheStore((s) => s.awaitingTone);
  const quanpinBuffer = useXiaoheStore((s) => s.quanpinBuffer);
  const activeSyllable = useXiaoheStore((s) => s.activeSyllable);
  const pressedCodes = useXiaoheStore((s) => s.pressedCodes);
  const invalidFlashKey = useXiaoheStore((s) => s.invalidFlashKey);
  const history = useXiaoheStore((s) => s.history);
  const overrides = useXiaoheStore((s) => s.overrides);
  const focusSegmentIdx = useXiaoheStore((s) => s.focusSegmentIdx);

  const setScheme = useXiaoheStore((s) => s.setScheme);
  const setMode = useXiaoheStore((s) => s.setMode);
  const setToneMode = useXiaoheStore((s) => s.setToneMode);
  const setToneBindings = useXiaoheStore((s) => s.setToneBindings);
  const ensureStarted = useXiaoheStore((s) => s.ensureStarted);
  const pickCandidate = useXiaoheStore((s) => s.pickCandidate);
  const setFocusSegment = useXiaoheStore((s) => s.setFocusSegment);
  const clearHistory = useXiaoheStore((s) => s.clearHistory);

  const [activeTab, setActiveTab] = useState<Page>(() => initialTab ?? pageFromHash());
  const typingPage = activeTab === "keyboard" || activeTab === "practice";
  const [largeOpen, setLargeOpen] = useState(false);
  const [largeFlipped, setLargeFlipped] = useState(false);
  const [setupOpen, setSetupOpen] = useState(initialSetupOpen && typingPage);
  const [keybindOpen, setKeybindOpen] = useState(false);
  const [pickedScheme, setPickedScheme] = useState<InputSchemeId | null>(initialPickedScheme);
  const [activeTone, setActiveTone] = useState<BindableTone | undefined>(undefined);
  const [offlineText, setOfflineText] = useState<string>(
    () => window.__voicekeyOfflineStatus ?? "准备离线资源",
  );
  const [practiceTarget, setPracticeTarget] = useState<{
    targetKeys: string | null;
    targetTone: ToneNumber | null;
  }>({ targetKeys: null, targetTone: null });

  const heldCodesRef = useRef<Set<string>>(new Set());
  const spaceUsedAsToneRef = useRef(false);
  const toneBindingsRef = useRef<ToneKeyBindings>(toneBindings);
  toneBindingsRef.current = toneBindings;
  const pointerActiveRef = useRef<Set<string>>(new Set());
  const streamEndRef = useRef<HTMLDivElement>(null);
  const practiceClearErrorRef = useRef<(() => void) | null>(null);
  const practiceCandidatePickRef = useRef<((digit: number) => boolean) | null>(null);

  const syncActiveTone = useCallback(() => {
    setActiveTone(resolveToneFromHeldCodes(heldCodesRef.current, toneBindingsRef.current));
  }, []);

  const registerPracticeClearError = useCallback((fn: (() => void) | null) => {
    practiceClearErrorRef.current = fn;
  }, []);

  const registerPracticeCandidatePick = useCallback((fn: ((digit: number) => boolean) | null) => {
    practiceCandidatePickRef.current = fn;
  }, []);

  const handlePracticeTargetChange = useCallback(
    (info: { targetKeys: string | null; targetTone: ToneNumber | null }) => {
      setPracticeTarget(info);
    },
    [],
  );

  // Load full Mandarin lexicon in background after WASM is ready
  useEffect(() => {
    void ensureMandarinLexicon();
  }, []);

  // Clear held modifier keys whenever bindings or modal state change
  useEffect(() => {
    heldCodesRef.current.clear();
    spaceUsedAsToneRef.current = false;
    syncActiveTone();
  }, [toneBindings, setupOpen, keybindOpen, syncActiveTone]);

  // Auto-activate if user clicked confirm during boot loading
  useEffect(() => {
    if (autoActivateOnMount && initialPickedScheme) {
      setScheme(initialPickedScheme);
      void ensureStarted();
    }
  }, [autoActivateOnMount, initialPickedScheme, setScheme, ensureStarted]);

  // Listen to offline status events
  useEffect(() => {
    const onOffline = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (typeof detail === "string") setOfflineText(detail);
    };
    window.addEventListener("voicekey:offline", onOffline);
    return () => window.removeEventListener("voicekey:offline", onOffline);
  }, []);

  const switchTab = useCallback((next: Page, navigate = true) => {
    if (next === activeTab) return;
    stopRef.current?.();
    panicSilence();
    heldCodesRef.current.clear();
    pointerActiveRef.current.clear();
    syncActiveTone();
    if (next === "practice" || activeTab === "practice") clearHistory();
    setLargeOpen(false);
    setKeybindOpen(false);
    setSetupOpen(false);
    setActiveTab(next);
    if (navigate) window.history.pushState(null, "", next === "keyboard" ? "#" : "#" + next);
  }, [activeTab, clearHistory, syncActiveTone]);

  useEffect(() => {
    const changePage = () => switchTab(pageFromHash(), false);
    window.addEventListener("hashchange", changePage);
    return () => window.removeEventListener("hashchange", changePage);
  }, [switchTab]);

  const rows = useMemo(() => rowsForScheme(scheme), [scheme]);

  const validFinals = useMemo(
    () =>
      scheme !== "quanpin" && pending
        ? validFinalsForScheme(scheme as ShuangpinSchemeId, pending.keyChar)
        : null,
    [scheme, pending],
  );

  const quanpinNext = useMemo(
    () => (scheme === "quanpin" ? validNextLettersQuanpin(quanpinBuffer) : null),
    [scheme, quanpinBuffer],
  );

  const practiceNextKey = useMemo(() => {
    if (activeTab !== "practice" || !practiceTarget.targetKeys) return null;
    const keys = practiceTarget.targetKeys.toLowerCase();
    if (scheme === "quanpin") {
      return keys.startsWith(quanpinBuffer) ? (keys[quanpinBuffer.length] ?? null) : (keys[0] ?? null);
    }
    if (pending) {
      return pending.keyChar === keys[0] ? (keys[1] ?? null) : null;
    }
    return keys[0] ?? null;
  }, [activeTab, practiceTarget.targetKeys, scheme, quanpinBuffer, pending]);

  const predictionItems = useMemo(() => {
    const items = [...history];
    if (awaitingTone) {
      items.push({
        id: -1,
        pinyin: awaitingTone.pinyin,
        ipa: "",
        keys: awaitingTone.keys,
        tone: selectedTone,
      });
    } else if (scheme === "quanpin" && quanpinBuffer && LEGAL_SYLLABLES.has(quanpinBuffer)) {
      items.push({
        id: -2,
        pinyin: quanpinBuffer,
        ipa: "",
        keys: quanpinBuffer.toUpperCase(),
      });
    }
    return items;
  }, [history, awaitingTone, selectedTone, scheme, quanpinBuffer]);

  const prediction = useMemo(
    () => predictor.predict(predictionItems, overrides, focusSegmentIdx),
    [predictionItems, overrides, focusSegmentIdx, lexiconLoaded],
  );
  const predictionRef = useRef(prediction);
  predictionRef.current = prediction;

  const schemeMeta = SCHEME_LIST.find((x) => x.id === scheme)!;
  const toneModes = useMemo(() => buildToneModes(toneBindings), [toneBindings]);
  const toneMeta = toneModes.find((x) => x.id === toneMode)!;

  useEffect(() => {
    if (isInstrument(activeTab) || activeTab.startsWith("learn")) return;
    if (activeTab === "studio") {
      const escape = (e: KeyboardEvent) => { if (e.code === "Escape") panicSilence(); };
      window.addEventListener("keydown", escape);
      return () => window.removeEventListener("keydown", escape);
    }
    const reconcileModifierFlags = (e: KeyboardEvent) => {
      if (!e.shiftKey) {
        heldCodesRef.current.delete("ShiftLeft");
        heldCodesRef.current.delete("ShiftRight");
        heldCodesRef.current.delete("Shift");
      }
      if (!e.ctrlKey) {
        heldCodesRef.current.delete("ControlLeft");
        heldCodesRef.current.delete("ControlRight");
        heldCodesRef.current.delete("Control");
      }
      if (!e.altKey) {
        heldCodesRef.current.delete("AltLeft");
        heldCodesRef.current.delete("AltRight");
        heldCodesRef.current.delete("Alt");
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (setupOpen || keybindOpen || isEditableTarget(e.target)) return;
      const curBindings = toneBindingsRef.current;
      const usesModifiers = toneMode === "predict" || toneMode === "modifier";
      const curScheme = useXiaoheStore.getState().scheme;
      const keyChar = codeToSchemeKey(e.code, curScheme);

      reconcileModifierFlags(e);

      if (e.metaKey) return;
      if (e.altKey && (!usesModifiers || !bindingsUseAlt(curBindings))) return;
      if (e.ctrlKey && (!usesModifiers || !bindingsUseControl(curBindings))) return;

      if (usesModifiers && !keyChar && isCodeBoundToAnyTone(e.code, curBindings)) {
        e.preventDefault();
        if (e.code === "Space" && !e.repeat) {
          spaceUsedAsToneRef.current = false;
        }
        heldCodesRef.current.add(e.code);
        syncActiveTone();
        return;
      }

      if (e.code === "Tab") {
        e.preventDefault();
        return;
      }

      if (e.code === "Escape") {
        e.preventDefault();
        heldCodesRef.current.clear();
        spaceUsedAsToneRef.current = false;
        syncActiveTone();
        if (largeOpen) setLargeOpen(false);
        panicSilence();
        return;
      }
      if (e.code === "Enter") {
        e.preventDefault();
        if (!e.repeat && activeTab === "keyboard") {
          void speakPredictedSentence();
        }
        return;
      }

      const curActiveTone = resolveToneFromHeldCodes(heldCodesRef.current, curBindings);
      if (
        /^Digit[1-9]$/.test(e.code) &&
        curActiveTone === undefined &&
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        const digit = Number(e.code.slice(5));
        if (activeTab === "practice" && !useXiaoheStore.getState().awaitingTone) {
          if (!e.repeat && practiceCandidatePickRef.current?.(digit)) {
            e.preventDefault();
            return;
          }
        }
        if (useXiaoheStore.getState().toneMode === "digit") {
          if (digit <= 5) {
            e.preventDefault();
            if (!e.repeat) void handleDigitDown(digit as ToneNumber);
          }
          return;
        }
        if (activeTab === "keyboard") {
          const cand = predictionRef.current.candidates[digit - 1];
          if (cand) {
            e.preventDefault();
            if (!e.repeat) {
              pickCandidate(cand.start, cand.len, cand.text);
              void speakCandidate(cand.text, cand.pinyins, cand.tones);
            }
          }
        }
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) {
          void handleSpaceDown({ forcedTone: curActiveTone });
        }
        return;
      }
      if (e.code === "Backspace") {
        e.preventDefault();
        if (!e.repeat) {
          if (activeTab === "practice") {
            const st = useXiaoheStore.getState();
            if (st.pending || st.quanpinBuffer || st.awaitingTone) {
              handleBackspaceDown({ deleteHistory: false });
            } else {
              practiceClearErrorRef.current?.();
            }
          } else {
            handleBackspaceDown({ deleteHistory: true });
          }
        }
        return;
      }

      if (keyChar) {
        e.preventDefault();
        if (heldCodesRef.current.has("Space")) {
          spaceUsedAsToneRef.current = true;
        }
        if (!e.repeat) {
          void handleLetterDown(keyChar, e.code, { forcedTone: curActiveTone });
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (setupOpen || keybindOpen || isEditableTarget(e.target)) return;
      const curBindings = toneBindingsRef.current;
      const usesModifiers = toneMode === "predict" || toneMode === "modifier";
      const curScheme = useXiaoheStore.getState().scheme;
      const keyChar = codeToSchemeKey(e.code, curScheme);

      if (e.code === "Space" && usesModifiers && isCodeBoundToAnyTone("Space", curBindings)) {
        e.preventDefault();
        const wasHeld = heldCodesRef.current.delete("Space");
        const usedAsTone = spaceUsedAsToneRef.current;
        spaceUsedAsToneRef.current = false;
        syncActiveTone();
        if (wasHeld && !usedAsTone) {
          const remainingTone = resolveToneFromHeldCodes(heldCodesRef.current, curBindings);
          void handleSpaceDown({ forcedTone: remainingTone });
          handleSpaceUp();
        }
        return;
      }

      const hadCode = heldCodesRef.current.delete(e.code);
      reconcileModifierFlags(e);
      if (hadCode || (!keyChar && isCodeBoundToAnyTone(e.code, curBindings))) {
        syncActiveTone();
      }

      if ((!keyChar && isCodeBoundToAnyTone(e.code, curBindings)) || e.code === "Tab") {
        e.preventDefault();
        return;
      }
      if (/^Digit[1-5]$/.test(e.code) && useXiaoheStore.getState().toneMode === "digit") {
        handleDigitUp(Number(e.code.slice(5)) as ToneNumber);
        return;
      }
      if (e.code === "Space") {
        handleSpaceUp();
        return;
      }
      if (e.code === "Backspace") {
        handleBackspaceUp();
        return;
      }
      if (keyChar) {
        handleLetterUp(keyChar, e.code);
      }
    };

    const onBlur = () => {
      pointerActiveRef.current.clear();
      heldCodesRef.current.clear();
      spaceUsedAsToneRef.current = false;
      syncActiveTone();
      releaseAllOnBlur();
    };

    const onVisibility = () => {
      if (document.hidden) onBlur();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [setupOpen, keybindOpen, largeOpen, toneMode, activeTab, pickCandidate, syncActiveTone]);

  useEffect(() => {
    streamEndRef.current?.scrollIntoView({ behavior: "smooth", inline: "end" });
  }, [history.length]);

  const meta = phaseMeta(phase, pending?.kind);
  const pitchHz = Math.round(midiToHz(midi));
  const quanpinCanCommit = scheme === "quanpin" && LEGAL_SYLLABLES.has(quanpinBuffer);

  return (
    <div className={typingPage ? "xh-shell" : "xh-shell vk-shell"}>
      <header className="xh-header">
        {/* Row 1: Unified Global Navigation & Engine Actions */}
        <div className="xh-navbar">
          <div className="xh-nav-brand">
            <img src="./icon.svg" alt="" className="xh-nav-logo" />
            <h1 className="xh-brand-name">语键 VoiceKey</h1>
            <small id="offline" className="xh-offline-pill">
              {offlineText}
            </small>
          </div>

          <nav className="xh-nav-tabs" aria-label="主导航">
            <button
              type="button"
              className={activeTab === "keyboard" ? "is-active" : ""}
              onClick={(e) => {
                e.currentTarget.blur();
                switchTab("keyboard");
              }}
            >
              实时发声
            </button>
            <button
              type="button"
              className={activeTab === "practice" ? "is-active" : ""}
              onClick={(e) => {
                e.currentTarget.blur();
                switchTab("practice");
              }}
            >
              打字练习
            </button>
            <button type="button" className={activeTab.startsWith("learn") ? "is-active" : ""}
              onClick={e => { e.currentTarget.blur(); switchTab("learn"); }}>声音学习</button>
            <button type="button" className={isInstrument(activeTab) ? "is-active" : ""}
              onClick={e => { e.currentTarget.blur(); switchTab("play"); }}>旋律演奏</button>
            <button type="button" className={activeTab === "studio" ? "is-active" : ""}
              onClick={e => { e.currentTarget.blur(); switchTab("studio"); }}>声音工作台</button>
            <a href="./text.html" className="xh-nav-link">
              常用语 / 文本 ↗
            </a>
            <a
              href="https://vrytfmcat.github.io/ipa-learning-desk/#unicode-sequencer"
              target="_blank"
              rel="noopener noreferrer"
              className="xh-nav-link"
            >
              音素机 ↗
            </a>
          </nav>

          <div className="xh-nav-actions">
            {typingPage && <button
              type="button"
              className="xh-guide-btn"
              onClick={(e) => {
                e.currentTarget.blur();
                panicSilence();
                setPickedScheme(scheme);
                setSetupOpen(true);
              }}
            >
              按键说明
            </button>}

            <button
              type="button"
              className={`xh-audio-btn ${started ? "is-ready" : ""}`}
              onClick={(e) => {
                e.currentTarget.blur();
                void ensureStarted();
              }}
            >
              <span className="xh-dot" data-on={started} />
              {started ? "引擎就绪" : "激活音频"}
            </button>

            <button
              type="button"
              className="xh-silence-btn"
              onClick={(e) => {
                e.currentTarget.blur();
                stopRef.current?.();
                panicSilence();
              }}
            >
              Esc 静音
            </button>
          </div>
        </div>

        {/* Row 2: Unified Keyboard, Tone & Voice Controls */}
        {typingPage && <div className="xh-toolbar">
          <div className="xh-group">
            <span className="xh-group-label">方案</span>
            <div className="xh-seg" role="group" aria-label="输入方案">
              {SCHEME_LIST.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  title={s.description}
                  className={scheme === s.id ? "is-active" : ""}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setScheme(s.id);
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className="xh-group">
            <span className="xh-group-label">声调</span>
            <div className="xh-seg" role="group" aria-label="声调输入模式">
              {toneModes.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  title={t.tip}
                  className={toneMode === t.id ? "is-active" : ""}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setToneMode(t.id);
                  }}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="xh-group">
            <span className="xh-group-label">手感</span>
            <div className="xh-seg" role="group" aria-label="按键发声手感">
              <button
                type="button"
                className={mode === "voder" ? "is-active" : ""}
                onClick={(e) => {
                  e.currentTarget.blur();
                  setMode("voder");
                }}
              >
                Voder 实时
              </button>
              <button
                type="button"
                className={mode === "typing" ? "is-active" : ""}
                onClick={(e) => {
                  e.currentTarget.blur();
                  setMode("typing");
                }}
              >
                流畅打字
              </button>
            </div>
          </div>

          <div className="xh-voice-controls">
            <div className="xh-seg" role="group" aria-label="音色">
              {BODY_OPTIONS.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  className={bodyName === b.id ? "is-active" : ""}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setBody(b.id);
                  }}
                >
                  {b.label}
                </button>
              ))}
            </div>

            <label className="xh-pitch" title="基频音高">
              <span>{pitchHz}Hz</span>
              <input
                type="range"
                min={38}
                max={68}
                step={1}
                value={midi}
                onChange={(e) => change({ midi: Number(e.target.value) })}
              />
            </label>

            <label className="xh-mic-toggle" title="在原始声道与工作台输出效果间切换">
              <input
                type="checkbox"
                checked={voice.output !== "dry"}
                onChange={(e) => {
                  e.currentTarget.blur();
                  change({ output: e.target.checked ? lastOutput : "dry" });
                }}
              />
              <span>外放增强</span>
            </label>
            <label className="vk-connect" title="根据打字节奏保留韵母和收尾，关闭可恢复逐字打断">
              <input type="checkbox" checked={connected}
                onChange={e => { panicSilence(); setConnected(e.target.checked); e.target.blur(); }}/>
              智能连读
            </label>
          </div>
        </div>}
      </header>

      {audioError && <div className="xh-error">音频启动提示：{audioError}</div>}

      {activeTab === "learn" || activeTab === "learn-rules" ?
        <Suspense fallback={<main>正在加载声音学习…</main>}>
          <Learning stopRef={stopRef} rules={activeTab === "learn-rules"}
            openRules={show => switchTab(show ? "learn-rules" : "learn")}/>
        </Suspense> : isInstrument(activeTab) ?
        <Performance stopRef={stopRef} sentence={prediction.text} mode={activeTab} onMode={switchTab}/> :
        activeTab === "studio" ? <Studio sentence={prediction.text}/> : activeTab === "practice" ? (
        <PracticePanel
          scheme={scheme}
          toneMode={toneMode}
          toneBindings={toneBindings}
          activeTone={activeTone}
          lexiconLoaded={lexiconLoaded}
          pending={pending}
          awaitingTone={awaitingTone}
          quanpinBuffer={quanpinBuffer}
          onTargetChange={handlePracticeTargetChange}
          onOpenKeybind={() => setKeybindOpen(true)}
          registerClearError={registerPracticeClearError}
          registerCandidatePick={registerPracticeCandidatePick}
        />
      ) : (
        <main className="xh-stage">
          <section className="xh-tract-pane">
            <div className="xh-pane-head">
              <span>矢状面声道 · 实时气流与共振</span>
              <span className="xh-phase-pill" data-tone={meta.tone}>
                {meta.badge}
              </span>
            </div>
            <TractCanvas />
          </section>

          <section className="xh-right-pane">
            {/* Sentence Prediction + Whole Sentence Playback */}
            <div className="xh-predict-card">
              <div className="xh-card-head">
                <span>智能预测整句（自动补全四声与变调 · 点击词块可改字）</span>
                <span className="xh-mode-caption">{toneMeta.tip}</span>
              </div>

              <div className="xh-sentence-bar">
                <div className="xh-sentence-words" aria-live="polite">
                  {prediction.segments.length === 0 ? (
                    <span className="xh-sentence-placeholder">
                      边敲拼音边出声，预测汉字会实时出现在这里…
                    </span>
                  ) : (
                    prediction.segments.map((seg, idx) => {
                      const isFocused = idx === prediction.activeSegmentIndex;
                      return (
                        <button
                          key={`${seg.start}-${seg.len}`}
                          type="button"
                          className={`xh-word-seg ${isFocused ? "is-focused" : ""} ${seg.locked ? "is-locked" : ""}`}
                          title={`${seg.pinyins.map((p, k) => `${p}${seg.tones[k] ?? 1}`).join(" ")} · 点击查看候选字词`}
                          onClick={(e) => {
                            e.currentTarget.blur();
                            setFocusSegment(seg.start);
                          }}
                        >
                          {seg.text}
                        </button>
                      );
                    })
                  )}
                </div>

                <div className="xh-sentence-actions">
                  <button
                    type="button"
                    className="xh-play-sentence-btn"
                    disabled={prediction.segments.length === 0 && !quanpinCanCommit && !awaitingTone}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      void speakPredictedSentence();
                    }}
                  >
                    {sentenceSpeaking ? "🔊 播报中…" : "▶ 播放整句"} <kbd>Enter</kbd>
                  </button>
                  <button
                    type="button"
                    className="xh-ghost-btn"
                    disabled={!prediction.text}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      setLargeFlipped(false);
                      setLargeOpen(true);
                    }}
                  >
                    大字展示
                  </button>
                </div>
              </div>

              {prediction.candidates.length > 0 && (
                <div className="xh-candidates" aria-label="候选词">
                  <span className="xh-cand-label">
                    {toneMode === "digit"
                      ? "候选（点击选字读出 · 1–5 键定调）："
                      : "候选（按 1–9 或点击选字读出）："}
                  </span>
                  {prediction.candidates.map((cand, idx) => {
                    const activeSeg = prediction.segments[prediction.activeSegmentIndex];
                    const isChosen =
                      activeSeg &&
                      activeSeg.start === cand.start &&
                      activeSeg.len === cand.len &&
                      activeSeg.text === cand.text;
                    return (
                      <button
                        key={`${cand.start}-${cand.len}-${cand.text}`}
                        type="button"
                        className={`xh-cand-btn ${isChosen ? "is-chosen" : ""}`}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          pickCandidate(cand.start, cand.len, cand.text);
                          void speakCandidate(cand.text, cand.pinyins, cand.tones);
                        }}
                      >
                        {toneMode !== "digit" && idx < 9 && <kbd className="xh-cand-num">{idx + 1}</kbd>}
                        <span>{cand.text}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="xh-live-strip">
                <div className="xh-live-status">
                  {awaitingTone ? (
                    <>
                      <span className="xh-tag amber">等声调</span>
                      <strong>{awaitingTone.pinyin}</strong>
                      <span className="xh-hint">按 1–5 定调发声（或按空格/下字默认 1 声）</span>
                    </>
                  ) : scheme === "quanpin" && quanpinBuffer ? (
                    <>
                      <span className="xh-tag cyan">全拼缓冲</span>
                      <strong>{quanpinBuffer}</strong>
                      <span className="xh-hint">
                        {quanpinCanCommit
                          ? toneMode === "digit"
                            ? "已是完整音节（可按 Space / 1-5 上音，或继续输入）"
                            : "已是完整音节（按 Space 上音，或继续输入）"
                          : "继续输入完整韵母"}
                      </span>
                    </>
                  ) : pending ? (
                    <>
                      <kbd className="xh-mini-key amber">{pending.keyChar.toUpperCase()}</kbd>
                      <span className="xh-arrow">+</span>
                      <kbd className="xh-mini-key cyan">?</kbd>
                      <strong>{pending.initial || "零声母"}…</strong>
                      <span className="xh-ipa-tag">/{pending.ipa}/</span>
                      <span className="xh-hint">{KIND_ZH[pending.kind]}</span>
                    </>
                  ) : activeSyllable ? (
                    <>
                      <span className="xh-tag green">{activeSyllable.keys}</span>
                      <strong>
                        {activeSyllable.pinyin}
                        {activeSyllable.tone ?? ""}
                      </strong>
                      <span className="xh-ipa-tag">[{activeSyllable.ipa}]</span>
                    </>
                  ) : (
                    <span className="xh-hint">当前：{schemeMeta.description}</span>
                  )}
                </div>

                {toneMode === "digit" ? (
                  <div className="xh-tone-pills" aria-label="声调按钮">
                    {TONES.map((t) => (
                      <button
                        key={t.n}
                        type="button"
                        className={`xh-tone-pill ${selectedTone === t.n ? "is-selected" : ""} ${pressedCodes[`Digit${t.n}`] ? "is-pressed" : ""}`}
                        title={`声调 ${t.n} (${t.mark})`}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          void handleDigitDown(t.n);
                          setTimeout(() => handleDigitUp(t.n), 120);
                        }}
                      >
                        {t.n}
                        <small>{t.mark}</small>
                      </button>
                    ))}
                  </div>
                ) : toneMode === "predict" ? (
                  <div className="xh-mod-legend" aria-label="并击声调修饰键提示">
                    <span
                      className={`xh-mod-badge ${activeTone === undefined ? "is-held" : ""}`}
                      data-mod="none"
                    >
                      <kbd>无修饰</kbd> 预测声调
                    </span>
                    <span
                      className={`xh-mod-badge ${activeTone === 1 ? "is-held" : ""}`}
                      data-tone-key="1"
                    >
                      <kbd>{formatBindingLabel(toneBindings[1])}</kbd> 1声 ˉ
                    </span>
                    <span
                      className={`xh-mod-badge ${activeTone === 2 ? "is-held" : ""}`}
                      data-tone-key="2"
                    >
                      <kbd>{formatBindingLabel(toneBindings[2])}</kbd> 2声 ˊ
                    </span>
                    <span
                      className={`xh-mod-badge ${activeTone === 3 ? "is-held" : ""}`}
                      data-tone-key="3"
                    >
                      <kbd>{formatBindingLabel(toneBindings[3])}</kbd> 3声 ˇ
                    </span>
                    <span
                      className={`xh-mod-badge ${activeTone === 4 ? "is-held" : ""}`}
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
                        setKeybindOpen(true);
                      }}
                    >
                      ⚙ 声调键位
                    </button>
                  </div>
                ) : toneMode === "modifier" ? (
                  <div className="xh-mod-legend" aria-label="并击声调修饰键提示">
                    <span
                      className={`xh-mod-badge ${activeTone === undefined ? "is-held" : ""}`}
                      data-mod="none"
                    >
                      <kbd>直接按</kbd> 1声 ˉ
                    </span>
                    <span
                      className={`xh-mod-badge ${activeTone === 2 ? "is-held" : ""}`}
                      data-tone-key="2"
                    >
                      <kbd>{formatBindingLabel(toneBindings[2])}</kbd> 2声 ˊ
                    </span>
                    <span
                      className={`xh-mod-badge ${activeTone === 3 ? "is-held" : ""}`}
                      data-tone-key="3"
                    >
                      <kbd>{formatBindingLabel(toneBindings[3])}</kbd> 3声 ˇ
                    </span>
                    <span
                      className={`xh-mod-badge ${activeTone === 4 ? "is-held" : ""}`}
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
                        setKeybindOpen(true);
                      }}
                    >
                      ⚙ 声调键位
                    </button>
                  </div>
                ) : (
                  <div className="xh-flat-hint">
                    数字 <kbd>1–9</kbd> 选候选字并读出 · <kbd>Enter</kbd> 播整句
                  </div>
                )}
              </div>
            </div>

            {/* Spoken Syllable Stream + Quick Demos */}
            <div className="xh-stream-card">
              <div className="xh-card-head">
                <span>已说音节流（点击单音重放）</span>
                <button
                  type="button"
                  className="xh-clear-btn"
                  disabled={history.length === 0 && !quanpinBuffer && !awaitingTone}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    clearHistory();
                  }}
                >
                  清空
                </button>
              </div>

              <div className="xh-stream-list">
                {history.length === 0 ? (
                  <span className="xh-stream-empty">
                    敲完词语后按 <code>Enter</code> 可用标准四声与变调朗读整句；敲 <code>Space</code> 可插逗号停顿
                  </span>
                ) : (
                  history.map((item) =>
                    item.pause ? (
                      <span key={item.id} className="xh-pause-dot" title="逗号停顿">
                        ，
                      </span>
                    ) : (
                      <button
                        key={item.id}
                        type="button"
                        className="xh-syllable-chip"
                        title={`键位 ${item.keys} · IPA [${item.ipa}] · 点击重放`}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          void replaySyllable(item.pinyin, item.keys, item.tone ?? item.spokenTone);
                        }}
                      >
                        <span className="xh-chip-py">
                          {item.pinyin}
                          {(item.tone ?? item.spokenTone) ? <sup>{item.tone ?? item.spokenTone}</sup> : null}
                        </span>
                        <span className="xh-chip-keys">{item.keys}</span>
                      </button>
                    ),
                  )
                )}
                <div ref={streamEndRef} />
              </div>

              <div className="xh-demos">
                <span className="xh-demo-label">快速试听：</span>
                {DEMO_PHRASES.map((d) => (
                  <button
                    key={d.label}
                    type="button"
                    className="xh-demo-btn"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      void playDemoPhrase(
                        d.items.map((it) => ({
                          pinyin: it.pinyin,
                          keys: it.keysByScheme[scheme],
                        })),
                      );
                    }}
                  >
                    <span>{d.label}</span>
                    <small>{d.items.map((it) => it.keysByScheme[scheme]).join("·")}</small>
                  </button>
                ))}
              </div>
            </div>
          </section>
        </main>
      )}

      {typingPage && <section className="xh-keyboard-wrap" aria-label="多方案发声键盘">
        <div className="xh-kb-header">
          {scheme === "quanpin" ? (
            quanpinBuffer ? (
              <span>
                全拼拼读中：<strong>{quanpinBuffer}</strong>
                {quanpinCanCommit ? "（已可按 Space 上音，或继续输入）" : "（青色为合法后续字母）"}
              </span>
            ) : (
              <span>全拼模式：逐键拼出音节（尾音自动触发，或按 Space 切分音节）</span>
            )
          ) : pending ? (
            <span>
              第 2 步 · 为 <strong>{pending.initial || `${pending.keyChar}(零声母)`}</strong> 选择高亮的合法韵母键
            </span>
          ) : (
            <span>
              {schemeMeta.label} · 第 1 步按声母键（{scheme === "ms" ? "青色 sh/ch/zh · 金色零声母 o · 含 ;=ing" : "青色 sh/ch/zh · 金色零声母 a/e/o"}）
            </span>
          )}
          <span className="xh-kb-legend">
            <i className="dot amber" /> 声母预备
            <i className="dot green" /> 韵母/合法全拼
            <i className="dot cyan" /> 候选延续键
          </span>
        </div>

        <div className="xh-keyboard">
          {rows.map((row, rowIdx) => (
            <div
              key={rowIdx}
              className={`xh-row xh-row-${rowIdx} ${scheme === "ms" && rowIdx === 1 ? "is-ms-mid" : ""}`}
            >
              {row.map((keyChar) => {
                const info = keyInfoForScheme(scheme, keyChar);
                const code = schemeKeyToCode(keyChar);
                const isPressed = Boolean(pressedCodes[code]);
                const isPendingKey = scheme !== "quanpin" && pending?.keyChar === keyChar;
                const shuangpinMatch = validFinals?.get(keyChar);
                const qpMatch = quanpinNext?.get(keyChar);

                const isDimmed =
                  (validFinals && !shuangpinMatch) ||
                  (quanpinNext && quanpinBuffer.length > 0 && !qpMatch);
                const isInvalidFlash = invalidFlashKey === keyChar;
                const isActiveSound =
                  activeSyllable?.keyCode === code && phase === "vowel_holding";
                const isPracticeNext = practiceNextKey === keyChar;

                const classes = [
                  "xh-key",
                  info.isDigraph ? "is-digraph" : "",
                  info.isZeroStarter ? "is-zero" : "",
                  info.isFinalOnly ? "is-final-only" : "",
                  isPressed ? "is-pressed" : "",
                  isPendingKey ? "is-pending-key" : "",
                  isActiveSound ? "is-active-sound" : "",
                  shuangpinMatch || (quanpinBuffer.length > 0 && qpMatch) ? "is-valid-target" : "",
                  shuangpinMatch?.isAlias ? "is-alias-target" : "",
                  isDimmed ? "is-dimmed" : "",
                  isInvalidFlash ? "is-invalid-flash" : "",
                  isPracticeNext ? "is-practice-next" : "",
                ]
                  .filter(Boolean)
                  .join(" ");

                return (
                  <button
                    key={keyChar}
                    type="button"
                    className={classes}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      pointerActiveRef.current.add(code);
                      void handleLetterDown(keyChar, code, {
                        forcedTone: resolveToneFromHeldCodes(
                          heldCodesRef.current,
                          toneBindingsRef.current,
                        ),
                      });
                    }}
                    onPointerUp={() => {
                      if (pointerActiveRef.current.delete(code)) {
                        handleLetterUp(keyChar, code);
                      }
                    }}
                    onPointerCancel={() => {
                      if (pointerActiveRef.current.delete(code)) {
                        handleLetterUp(keyChar, code);
                      }
                    }}
                    onPointerLeave={() => {
                      if (pointerActiveRef.current.delete(code)) {
                        handleLetterUp(keyChar, code);
                      }
                    }}
                  >
                    <div className="xh-key-top">
                      <span className="xh-key-qwerty">{info.upper}</span>
                      {info.initialLabel && (
                        <span className="xh-key-initial">{info.initialLabel}</span>
                      )}
                    </div>
                    <div className="xh-key-bottom">
                      {shuangpinMatch ? (
                        <span className="xh-key-target">
                          <b>{shuangpinMatch.finalDisplay}</b>
                          <small>{shuangpinMatch.pinyin}</small>
                        </span>
                      ) : quanpinBuffer && qpMatch ? (
                        <span className="xh-key-target">
                          <b>{qpMatch.nextBuffer}</b>
                          {qpMatch.legal && <small>{qpMatch.maximal ? "直出" : "可定"}</small>}
                        </span>
                      ) : (
                        <span className="xh-key-final">{info.finalLabel}</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          ))}

          <div className="xh-util-row">
            <button
              type="button"
              className="xh-util-btn"
              onClick={(e) => {
                e.currentTarget.blur();
                stopRef.current?.();
                panicSilence();
              }}
            >
              Esc 静音
            </button>
            <button
              type="button"
              className={`xh-util-btn xh-space-btn ${pressedCodes.Space ? "is-pressed" : ""} ${quanpinCanCommit || awaitingTone ? "is-commit-ready" : ""}`}
              onPointerDown={(e) => {
                e.preventDefault();
                pointerActiveRef.current.add("Space");
                void handleSpaceDown({
                  forcedTone: resolveToneFromHeldCodes(
                    heldCodesRef.current,
                    toneBindingsRef.current,
                  ),
                });
              }}
              onPointerUp={() => {
                if (pointerActiveRef.current.delete("Space")) handleSpaceUp();
              }}
              onPointerLeave={() => {
                if (pointerActiveRef.current.delete("Space")) handleSpaceUp();
              }}
            >
              {quanpinCanCommit
                ? `Space 发声「${quanpinBuffer}」`
                : awaitingTone
                  ? `Space 默认 1 声「${awaitingTone.pinyin}」`
                  : "Space 停顿 / 逗号"}
            </button>
            <button
              type="button"
              className={`xh-util-btn ${pressedCodes.Backspace ? "is-pressed" : ""}`}
              onPointerDown={(e) => {
                e.preventDefault();
                pointerActiveRef.current.add("Backspace");
                if (activeTab === "practice") {
                  const st = useXiaoheStore.getState();
                  if (st.pending || st.quanpinBuffer || st.awaitingTone) {
                    handleBackspaceDown({ deleteHistory: false });
                  } else {
                    practiceClearErrorRef.current?.();
                  }
                } else {
                  handleBackspaceDown({ deleteHistory: true });
                }
              }}
              onPointerUp={() => {
                if (pointerActiveRef.current.delete("Backspace")) handleBackspaceUp();
              }}
              onPointerLeave={() => {
                if (pointerActiveRef.current.delete("Backspace")) handleBackspaceUp();
              }}
            >
              Backspace 退格
            </button>
            <button
              type="button"
              className="xh-util-btn is-enter"
              disabled={
                activeTab === "practice" ||
                (prediction.segments.length === 0 && !quanpinCanCommit && !awaitingTone)
              }
              onClick={(e) => {
                e.currentTarget.blur();
                void speakPredictedSentence();
              }}
            >
              Enter 播放整句
            </button>
          </div>
        </div>
      </section>}

      {setupOpen && (
        <SetupModal
          scheme={scheme}
          pickedScheme={pickedScheme}
          onPickScheme={setPickedScheme}
          toneBindings={toneBindings}
          onOpenKeybind={() => {
            setSetupOpen(false);
            setKeybindOpen(true);
          }}
          onConfirm={() => {
            if (!pickedScheme) return;
            setScheme(pickedScheme);
            void ensureStarted();
            setSetupOpen(false);
          }}
        />
      )}

      {keybindOpen && (
        <ToneKeyModal
          bindings={toneBindings}
          scheme={scheme}
          onChange={setToneBindings}
          onClose={() => setKeybindOpen(false)}
        />
      )}

      {largeOpen && (
        <div className="xh-dialog-backdrop" role="dialog" aria-modal="true" aria-label="大字展示">
          <div className={`xh-dialog-text ${largeFlipped ? "is-flipped" : ""}`}>
            {prediction.text}
          </div>
          <div className="xh-dialog-actions">
            <button type="button" onClick={() => setLargeFlipped((f) => !f)}>
              旋转 180°
            </button>
            <button
              type="button"
              className="is-primary"
              onClick={() => void speakPredictedSentence()}
            >
              ▶ 朗读整句
            </button>
            <button type="button" onClick={panicSilence}>
              停止
            </button>
            <button type="button" onClick={() => setLargeOpen(false)}>
              返回
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
