/**
 * Real-time keyboard-to-sound state machine for the CHIMERA Speaking Keyboard.
 * Supports:
 *  - 4 input schemes: Xiaohe, Ziranma, Microsoft Shuangpin, and incremental Quanpin
 *  - 2 tactile feels: "voder" (live consonant/pressure) vs "typing" (silent pre-shape)
 *  - 4 tone modes: predict, modifier with configurable chords, flat, and digit (1-5)
 *  - Offline Pinyin -> Hanzi sentence prediction & full-sentence Mandarin playback
 */
import { create } from "zustand";
import { engine } from "../audio/AudioEngine.ts";
import { MandarinStream, sentencePlan } from "./prosody.ts";
import { midiToHz, syncVoice, useVoice } from "./voice.ts";
import { call } from "../wasm/chimera.ts";
import {
  EXHALE_LABEL,
  mandarinPhrases,
  planNoteOff,
  planNoteOn,
  planPhrases,
  planUtterance,
  type BodyMix,
  type Gesture,
  type Syllable,
} from "../wasm/engine.ts";
import { annotatePracticeText, mergeAnnotatorLexicon } from "./hanziAnnotator.ts";
import { LEGAL_SYLLABLES, type InitialKind, type InitialSpec } from "./layout.ts";
import { resolveMandarinSyllable, spokenPhrases } from "./mandarinSyllable.ts";
import { predictor } from "./predictor.ts";
import {
  QUANPIN_MAXIMAL,
  QUANPIN_PREFIXES,
  initialSpecForScheme,
  quanpinPreviewInitial,
  resolveShuangpin,
  schemeKeyToCode,
  type InputSchemeId,
  type ShuangpinSchemeId,
} from "./schemes.ts";
import { loadToneBindings, saveToneBindings, type ToneKeyBindings } from "./toneBindings.ts";

export type PlayFeel = "voder" | "typing";
export type ToneMode = "predict" | "modifier" | "flat" | "digit";
export type ToneNumber = 1 | 2 | 3 | 4 | 5;

export interface ToneModifiers {
  forcedTone?: 1 | 2 | 3 | 4;
  tab?: boolean;
  caps?: boolean;
  shift?: boolean;
  ctrl?: boolean;
}

export interface CommittedSyllableEvent {
  pinyin: string;
  keys: string;
  explicitTone?: ToneNumber;
  spokenTone: ToneNumber;
  toneMode: ToneMode;
}

const commitListeners = new Set<(ev: CommittedSyllableEvent) => void>();

export function subscribeSyllableCommit(fn: (ev: CommittedSyllableEvent) => void): () => void {
  commitListeners.add(fn);
  return () => {
    commitListeners.delete(fn);
  };
}

function emitSyllableCommit(ev: CommittedSyllableEvent): void {
  for (const fn of commitListeners) fn(ev);
}

export type EnginePhase =
  | "idle"
  | "initial_sounding"
  | "initial_ready"
  | "vowel_holding"
  | "releasing"
  | "sentence_playing";

export interface PendingInitial {
  keyChar: string;
  keyCode: string;
  initial: string;
  kind: InitialKind;
  ipa: string;
  previewTag: number;
  startedAt: number;
  held: boolean;
  sounding: boolean;
}

export interface AwaitingTone {
  pinyin: string;
  keys: string;
  keyCode: string;
}

export interface ActiveSyllable {
  pinyin: string;
  ipa: string;
  keys: string;
  keyCode: string;
  tone?: ToneNumber;
  startedAt: number;
}

export interface SpokenItem {
  id: number;
  pinyin: string;
  ipa: string;
  keys: string;
  /** Explicitly specified tone (locked for predictor scoring) */
  tone?: ToneNumber;
  /** Auto-predicted tone actually spoken (used for display/replay without locking future phrase prediction) */
  spokenTone?: ToneNumber;
  pause?: boolean;
}

const stream = new MandarinStream();
const audioTime = () => engine.ctx?.currentTime ?? performance.now() / 1000;
let previewTimer: ReturnType<typeof setTimeout> | null = null;
let comparing = false;
function stopSpeech(keepCadence = false) {
  if (!keepCadence) stream.reset();
  previewTimer = clearTimer(previewTimer);
  engine.stopSpeech();
  if (comparing) {
    comparing = false;
    syncVoice();
  }
}

const MIN_SYLLABLE_MS = 115;
const CONTINUANT_GRACE_MS = 130;
const PENDING_STALE_MS = 3500;
const BACKSPACE_GUARD_MS = 380;
const MAX_HISTORY = 64;

interface SoundingNote {
  midi: number;
  syl: Syllable;
  tag: number;
  startedAt: number;
  keyCode: string;
}

let nextTag = 2;
let nextHistoryId = 1;
let sounding: SoundingNote | null = null;
const tails: number[] = [];
let exhalesLive = false;

let minHoldTimer: ReturnType<typeof setTimeout> | null = null;
let graceTimer: ReturnType<typeof setTimeout> | null = null;
let staleTimer: ReturnType<typeof setTimeout> | null = null;
let invalidFlashTimer: ReturnType<typeof setTimeout> | null = null;
let releasePhaseTimer: ReturnType<typeof setTimeout> | null = null;
let sentenceTimer: ReturnType<typeof setTimeout> | null = null;
let demoRunId = 0;
let inputEpoch = 0;
let lastPendingCancelAt = 0;

let lexiconPromise: Promise<void> | null = null;
let lexiconDone = false;

function readPref<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

function writePref(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage failures
  }
}

function clearTimer(timer: ReturnType<typeof setTimeout> | null): null {
  if (timer !== null) clearTimeout(timer);
  return null;
}

export function formatSyllableIpa(syl: Syllable): string {
  const segText = (s: { ipa: string; aspirated?: boolean }) =>
    `${s.ipa}${s.aspirated ? "ʰ" : ""}`;
  return [...syl.onset.map(segText), syl.nucleus.ipa, ...syl.coda.map(segText)].join("");
}

function dropLiveExhales(): void {
  if (exhalesLive) {
    for (const t of tails) engine.release(t + 1);
    exhalesLive = false;
  }
}

function allocTagPair(): number {
  const tag = nextTag;
  nextTag += 2;
  return tag;
}

async function fetchGzText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).text();
  }
  return new TextDecoder().decode(bytes);
}

export function ensureMandarinLexicon(): Promise<void> {
  if (lexiconDone) return Promise.resolve();
  if (lexiconPromise) return lexiconPromise;
  lexiconPromise = fetchGzText("./data/mandarin.txt.gz")
    .then((text) => {
      call("zhLoad", { text });
      predictor.mergeMandarinLexicon(text);
      mergeAnnotatorLexicon(text);
      lexiconDone = true;
      useXiaoheStore.setState({ lexiconLoaded: true });
    })
    .catch(() => {
      lexiconPromise = null;
    });
  return lexiconPromise;
}

function buildPreviewFromSpec(
  spec: InitialSpec,
  feel: PlayFeel,
  body: BodyMix,
  midi: number,
  tag: number,
): { gestures: Gesture[]; sounding: boolean } {
  const hz = midiToHz(midi);
  const raw = planUtterance(
    [{ ipa: spec.ipa, dur: 30, aspirated: spec.aspirated, f0: hz }],
    { body, t0: -0.045, f0: hz, intonation: "flat", openEnd: true },
  ).gestures;

  if (feel === "typing" || spec.kind === "zero") {
    const silent = raw
      .filter(
        (g) =>
          g.t0 <= 1.0 &&
          g.label !== "aspiration" &&
          g.targets.breath === undefined,
      )
      .map((g) => ({ ...g, tag, targets: { ...g.targets } }));
    return { gestures: silent, sounding: false };
  }

  if (spec.kind === "fricative" || spec.kind === "sonorant") {
    const breathScale = spec.kind === "fricative" ? 0.9 : 0.85;
    const active = raw
      .filter((g) => g.t0 <= 1.0)
      .map((g) => ({
        ...g,
        tag,
        targets:
          g.targets.breath !== undefined
            ? { ...g.targets, breath: g.targets.breath * breathScale }
            : { ...g.targets },
      }));
    return { gestures: active, sounding: true };
  }

  const closure = raw
    .filter((g) => g.t0 <= 1.0 && g.label !== "aspiration")
    .map((g) => ({
      ...g,
      tag,
      targets:
        g.targets.breath !== undefined
          ? { ...g.targets, breath: g.targets.breath * 0.32 }
          : { ...g.targets },
    }));
  closure.push({
    t0: -0.045,
    t1: 30,
    rampIn: 0.018,
    rampOut: 0.025,
    strength: 6,
    targets: { abduction: 0.3 },
    label: "hold-abduct",
    tag,
  });
  return { gestures: closure, sounding: true };
}

function scheduleCodaAndRelease(note: SoundingNote, body: BodyMix): void {
  engine.release(note.tag);
  engine.release(note.tag + 1);
  if (sounding?.tag === note.tag) sounding = null;

  const gs = planNoteOff(note.syl, note.midi, body);
  if (gs.length) {
    if (useVoice.getState().connected) {
      const end = Math.max(0, ...gs.filter(g => g.label !== EXHALE_LABEL).map(g => g.t1));
      stream.protect(audioTime() + end);
    }
    const tailTag = allocTagPair();
    engine.scheduleGestures(
      gs.map((g) => ({
        ...g,
        tag: g.label === EXHALE_LABEL ? tailTag + 1 : tailTag,
      })),
    );
    tails.push(tailTag);
    if (tails.length > 8) tails.shift();
    exhalesLive = true;
  }

  useXiaoheStore.setState((s) => ({
    phase: s.pending ? s.phase : s.sentenceSpeaking ? "sentence_playing" : "releasing",
    activeSyllable: null,
  }));
  releasePhaseTimer = clearTimer(releasePhaseTimer);
  releasePhaseTimer = setTimeout(() => {
    useXiaoheStore.setState((s) =>
      s.phase === "releasing" && !s.pending && !s.activeSyllable && !s.sentenceSpeaking
        ? { phase: "idle" }
        : s,
    );
  }, 180);
}

function finishSoundingNow(): void {
  minHoldTimer = clearTimer(minHoldTimer);
  const s = sounding;
  if (!s) return;
  const body = useVoice.getState().body;
  scheduleCodaAndRelease(s, body);
}

function releasePendingPreview(pending: PendingInitial | null): void {
  previewTimer = clearTimer(previewTimer);
  graceTimer = clearTimer(graceTimer);
  if (!pending) return;
  engine.release(pending.previewTag);
}

function appendHistory(item: Omit<SpokenItem, "id">): void {
  useXiaoheStore.setState((s) => ({
    history: [...s.history.slice(-(MAX_HISTORY - 1)), { ...item, id: nextHistoryId++ }],
    focusSegmentIdx: null,
  }));
}

function speakTonedSyllable(
  pinyin: string,
  tone: ToneNumber,
  keysDisplay: string,
  triggerKeyCode: string,
  pending: PendingInitial | null,
  recordHistory = true,
  lockToneInHistory = true,
  flat = false,
): void {
  minHoldTimer = clearTimer(minHoldTimer);
  graceTimer = clearTimer(graceTimer);
  staleTimer = clearTimer(staleTimer);
  releasePhaseTimer = clearTimer(releasePhaseTimer);
  sentenceTimer = clearTimer(sentenceTimer);

  releasePendingPreview(pending);
  if (sounding) {
    engine.release(sounding.tag);
    engine.release(sounding.tag + 1);
    sounding = null;
  }
  dropLiveExhales();
  const { voice, connected, body } = useVoice.getState();
  const link = connected && recordHistory;
  if (!link || !stream.remaining(audioTime())) stopSpeech(link);

  const st = useXiaoheStore.getState();
  const syl = resolveMandarinSyllable(pinyin);
  const ipa = syl ? formatSyllableIpa(syl) : pinyin;

  const phrases = spokenPhrases(pinyin, tone);

  if (phrases.some((p) => p.segments.length)) {
    let duration: number;
    if (link) {
      const next = stream.next(phrases, voice, audioTime(), pending, flat);
      engine.schedule(next.plan, next.replace, next.lead);
      duration = next.duration;
    } else {
      const plan = planPhrases(phrases, {
        body, t0: -0.04, f0: midiToHz(voice.midi), rate: voice.rate, intonation: "flat",
      });
      engine.schedule(plan);
      duration = plan.end;
    }
    releasePhaseTimer = setTimeout(() => {
      useXiaoheStore.setState((s) =>
        s.phase === "vowel_holding" && !s.sentenceSpeaking
          ? { phase: "idle", activeSyllable: null }
          : s,
      );
    }, Math.max(160, duration * 1000 + 80));
  }

  useXiaoheStore.setState({
    pending: null,
    awaitingTone: null,
    quanpinBuffer: "",
    sentenceSpeaking: false,
    phase: "vowel_holding",
    activeSyllable: {
      pinyin,
      ipa,
      keys: keysDisplay,
      keyCode: triggerKeyCode,
      tone: flat ? undefined : tone,
      startedAt: performance.now(),
    },
  });

  if (recordHistory) {
    appendHistory({
      pinyin,
      ipa,
      keys: keysDisplay,
      tone: lockToneInHistory ? tone : undefined,
      spokenTone: flat ? undefined : tone,
    });
    emitSyllableCommit({
      pinyin,
      keys: keysDisplay,
      explicitTone: lockToneInHistory ? tone : undefined,
      spokenTone: tone,
      toneMode: st.toneMode,
    });
  }
}

function launchSustainedSyllable(
  pinyin: string,
  keysDisplay: string,
  triggerKeyCode: string,
  pending: PendingInitial | null,
  tone: ToneNumber | undefined,
  recordHistory = true,
): void {
  minHoldTimer = clearTimer(minHoldTimer);
  graceTimer = clearTimer(graceTimer);
  staleTimer = clearTimer(staleTimer);
  releasePhaseTimer = clearTimer(releasePhaseTimer);
  sentenceTimer = clearTimer(sentenceTimer);

  const st = useXiaoheStore.getState();
  const body = useVoice.getState().body;
  const syl = resolveMandarinSyllable(pinyin);
  if (!syl) return;

  if (pending && st.mode === "voder" && pending.sounding) {
    const heldMs = performance.now() - pending.startedAt;
    if (heldMs >= 55 && syl.onset.length > 0) {
      if (pending.kind === "fricative" || pending.kind === "sonorant") {
        syl.onset[0].dur = 0.028;
      } else if (pending.kind === "stop" || pending.kind === "affricate") {
        syl.onset[0].dur = 0.038;
      }
    }
  }

  releasePendingPreview(pending);
  dropLiveExhales();

  const from = sounding;
  if (from) {
    engine.release(from.tag);
    engine.release(from.tag + 1);
  }

  const tag = allocTagPair();
  const { midi } = useVoice.getState().voice;
  const gs = planNoteOn(syl, midi, {
    body,
    vibrato: 0,
    tag,
    legatoFrom: from ? { syl: from.syl, midi: from.midi } : undefined,
  });
  const wait = useVoice.getState().connected ? stream.remaining(audioTime()) : 0;
  engine.scheduleGestures(gs, 0.006 + wait);

  const ipa = formatSyllableIpa(syl);
  const startedAt = performance.now() + wait * 1000;
  sounding = { midi, syl, tag, startedAt, keyCode: triggerKeyCode };

  useXiaoheStore.setState({
    pending: null,
    awaitingTone: null,
    quanpinBuffer: "",
    sentenceSpeaking: false,
    phase: "vowel_holding",
    activeSyllable: {
      pinyin,
      ipa,
      keys: keysDisplay,
      keyCode: triggerKeyCode,
      tone,
      startedAt,
    },
  });

  if (recordHistory) {
    appendHistory({ pinyin, ipa, keys: keysDisplay, tone });
    emitSyllableCommit({
      pinyin,
      keys: keysDisplay,
      explicitTone: tone,
      spokenTone: tone ?? 1,
      toneMode: st.toneMode,
    });
  }
}

function predictToneForNewSyllable(
  history: readonly SpokenItem[],
  overrides: Record<number, { len: number; text: string }>,
  pinyin: string,
): ToneNumber {
  const pred = predictor.predict([...history, { pinyin }], overrides);
  const lastSeg = pred.segments[pred.segments.length - 1];
  const raw = lastSeg?.tones[lastSeg.tones.length - 1];
  if (raw === 1 || raw === 2 || raw === 3 || raw === 4 || raw === 5) return raw;
  return 1;
}

function commitSyllableByToneMode(
  pinyin: string,
  keysDisplay: string,
  keyCode: string,
  pending: PendingInitial | null,
  mods: ToneModifiers,
): void {
  const st = useXiaoheStore.getState();

  if (st.toneMode === "digit") {
    if (pending) releasePendingPreview(pending);
    if (sounding) finishSoundingNow();
    const syl = resolveMandarinSyllable(pinyin);
    const ipa = syl ? formatSyllableIpa(syl) : pinyin;
    useXiaoheStore.setState({
      pending: null,
      quanpinBuffer: "",
      awaitingTone: { pinyin, keys: keysDisplay, keyCode },
      activeSyllable: { pinyin, ipa, keys: keysDisplay, keyCode, startedAt: performance.now() },
      phase: "initial_ready",
    });
    return;
  }

  if (st.toneMode === "predict" || st.toneMode === "modifier") {
    const modTone: ToneNumber | undefined =
      mods.forcedTone ??
      (mods.ctrl ? 4 : mods.shift ? 3 : mods.caps ? 2 : mods.tab ? 1 : undefined);
    if (modTone) {
      speakTonedSyllable(pinyin, modTone, `${keysDisplay}${modTone}`, keyCode, pending, true, true);
      return;
    }
    if (st.toneMode === "predict") {
      const predictedTone = predictToneForNewSyllable(st.history, st.overrides, pinyin);
      speakTonedSyllable(pinyin, predictedTone, keysDisplay, keyCode, pending, true, false);
      return;
    }
    const fallbackTone = st.selectedTone !== 1 ? st.selectedTone : undefined;
    if (fallbackTone) {
      speakTonedSyllable(pinyin, fallbackTone, `${keysDisplay}${fallbackTone}`, keyCode, pending, true, true);
      return;
    }
  }

  if (st.mode === "typing" && useVoice.getState().connected) {
    speakTonedSyllable(pinyin, 1, keysDisplay, keyCode, pending, true, false, true);
  } else {
    launchSustainedSyllable(pinyin, keysDisplay, keyCode, pending, undefined, true);
  }
}

function flushAwaitingToneAsDefault(play = false): void {
  const aw = useXiaoheStore.getState().awaitingTone;
  if (!aw) return;
  const tone = useXiaoheStore.getState().selectedTone || 1;
  if (play) return speakTonedSyllable(aw.pinyin, tone, aw.keys, aw.keyCode, null);
  const syl = resolveMandarinSyllable(aw.pinyin);
  const ipa = syl ? formatSyllableIpa(syl) : aw.pinyin;
  appendHistory({ pinyin: aw.pinyin, ipa, keys: aw.keys, tone });
  useXiaoheStore.setState({ awaitingTone: null });
}

export interface XiaoheState {
  scheme: InputSchemeId;
  mode: PlayFeel;
  toneMode: ToneMode;
  toneBindings: ToneKeyBindings;
  selectedTone: ToneNumber;
  started: boolean;
  lexiconLoaded: boolean;
  sentenceSpeaking: boolean;
  audioError: string | null;
  phase: EnginePhase;
  pending: PendingInitial | null;
  awaitingTone: AwaitingTone | null;
  quanpinBuffer: string;
  activeSyllable: ActiveSyllable | null;
  pressedCodes: Record<string, true>;
  invalidFlashKey: string | null;
  history: SpokenItem[];
  overrides: Record<number, { len: number; text: string }>;
  focusSegmentIdx: number | null;
  setScheme: (scheme: InputSchemeId) => void;
  setMode: (mode: PlayFeel) => void;
  toggleMode: () => void;
  setToneMode: (toneMode: ToneMode) => void;
  setToneBindings: (bindings: ToneKeyBindings) => void;
  setSelectedTone: (tone: ToneNumber) => void;
  ensureStarted: () => Promise<void>;
  pickCandidate: (start: number, len: number, text: string) => void;
  setFocusSegment: (startIdx: number | null) => void;
  clearHistory: () => void;
}

export const useXiaoheStore = create<XiaoheState>((set, get) => ({
  scheme: readPref<InputSchemeId>("chimera.talkkeys.scheme", "xiaohe"),
  mode: "voder",
  toneMode: readPref<ToneMode>("chimera.talkkeys.toneMode.v3", "predict"),
  toneBindings: loadToneBindings(),
  selectedTone: 1,
  started: false,
  lexiconLoaded: lexiconDone,
  sentenceSpeaking: false,
  audioError: null,
  phase: "idle",
  pending: null,
  awaitingTone: null,
  quanpinBuffer: "",
  activeSyllable: null,
  pressedCodes: {},
  invalidFlashKey: null,
  history: [],
  overrides: {},
  focusSegmentIdx: null,

  setScheme: (scheme) => {
    const p = get().pending;
    if (p) releasePendingPreview(p);
    staleTimer = clearTimer(staleTimer);
    writePref("chimera.talkkeys.scheme", scheme);
    set({
      scheme,
      pending: null,
      awaitingTone: null,
      quanpinBuffer: "",
      phase: sounding ? "vowel_holding" : "idle",
    });
  },

  setMode: (mode) => {
    const p = get().pending;
    if (p) releasePendingPreview(p);
    staleTimer = clearTimer(staleTimer);
    set({
      mode,
      pending: null,
      phase: sounding ? "vowel_holding" : "idle",
    });
  },

  toggleMode: () => {
    get().setMode(get().mode === "voder" ? "typing" : "voder");
  },

  setToneMode: (toneMode) => {
    flushAwaitingToneAsDefault();
    writePref("chimera.talkkeys.toneMode.v3", toneMode);
    set({ toneMode, awaitingTone: null });
  },

  setToneBindings: (toneBindings) => {
    saveToneBindings(toneBindings);
    set({ toneBindings });
  },

  setSelectedTone: (selectedTone) => {
    set({ selectedTone });
  },

  ensureStarted: async () => {
    void ensureMandarinLexicon();
    if (engine.running) {
      if (!get().started) set({ started: true, audioError: null });
      return;
    }
    try {
      await engine.start();
      syncVoice();
      set({ started: true, audioError: engine.error });
    } catch (err) {
      set({ audioError: err instanceof Error ? err.message : String(err) });
    }
  },

  pickCandidate: (start, len, text) => {
    const cur = get();
    if (start + len > cur.history.length) {
      if (cur.awaitingTone) {
        flushAwaitingToneAsDefault();
      } else if (cur.scheme === "quanpin" && cur.quanpinBuffer && LEGAL_SYLLABLES.has(cur.quanpinBuffer)) {
        const syl = resolveMandarinSyllable(cur.quanpinBuffer);
        appendHistory({
          pinyin: cur.quanpinBuffer,
          ipa: syl ? formatSyllableIpa(syl) : cur.quanpinBuffer,
          keys: cur.quanpinBuffer.toUpperCase(),
        });
        set({ quanpinBuffer: "", pending: null });
      }
    }
    predictor.learn(get().history.slice(start, start + len), text);
    set((s) => {
      const next: Record<number, { len: number; text: string }> = {};
      for (const [kStr, ov] of Object.entries(s.overrides)) {
        const k = Number(kStr);
        const kEnd = k + ov.len;
        const newEnd = start + len;
        if (kEnd <= start || k >= newEnd) {
          next[k] = ov;
        }
      }
      next[start] = { len, text };
      return { overrides: next, focusSegmentIdx: start };
    });
  },

  setFocusSegment: (startIdx) => set({ focusSegmentIdx: startIdx }),

  clearHistory: () => {
    panicSilence();
    set({
      history: [],
      overrides: {},
      focusSegmentIdx: null,
      awaitingTone: null,
      quanpinBuffer: "",
    });
  },
}));

engine.onRebuilt(() => panicSilence());

function setCodePressed(code: string, down: boolean): void {
  useXiaoheStore.setState((s) => {
    if (down) {
      if (s.pressedCodes[code]) return s;
      return { pressedCodes: { ...s.pressedCodes, [code]: true } };
    }
    if (!s.pressedCodes[code]) return s;
    const next = { ...s.pressedCodes };
    delete next[code];
    return { pressedCodes: next };
  });
}

function flashInvalid(keyChar: string): void {
  invalidFlashTimer = clearTimer(invalidFlashTimer);
  useXiaoheStore.setState({ invalidFlashKey: keyChar });
  invalidFlashTimer = setTimeout(() => {
    useXiaoheStore.setState({ invalidFlashKey: null });
  }, 280);
}

function armStalePendingTimer(): void {
  staleTimer = clearTimer(staleTimer);
  staleTimer = setTimeout(() => {
    const p = useXiaoheStore.getState().pending;
    if (p && !p.held) {
      releasePendingPreview(p);
      useXiaoheStore.setState((s) => ({
        pending: null,
        phase: sounding
          ? "vowel_holding"
          : s.phase === "initial_sounding" || s.phase === "initial_ready"
            ? "idle"
            : s.phase,
      }));
    }
  }, PENDING_STALE_MS);
}

function startInitialPreview(
  keyChar: string,
  keyCode: string,
  spec: InitialSpec,
): void {
  const st = useXiaoheStore.getState();
  previewTimer = clearTimer(previewTimer);
  const previewTag = allocTagPair();
  const body = useVoice.getState().body;
  const { gestures, sounding: isSounding } = buildPreviewFromSpec(
    spec,
    st.mode,
    body,
    useVoice.getState().voice.midi,
    previewTag,
  );
  const wait = stream.remaining(audioTime());
  const delayed = wait > 0 && useVoice.getState().connected;
  if (!delayed && gestures.length) engine.scheduleGestures(gestures);
  if (delayed && isSounding) {
    // Keep a held consonant playable, but never layer its 30-second hold over a coda.
    previewTimer = setTimeout(() => {
      const p = useXiaoheStore.getState().pending;
      if (p?.previewTag !== previewTag || !p.held) return;
      engine.scheduleGestures(gestures);
      useXiaoheStore.setState({
        pending: { ...p, startedAt: performance.now(), sounding: true }, phase: "initial_sounding",
      });
    }, wait * 1000);
  }
  const pending: PendingInitial = {
    keyChar,
    keyCode,
    initial: spec.initial,
    kind: spec.kind,
    ipa: spec.ipa,
    previewTag,
    startedAt: performance.now(),
    held: true,
    sounding: isSounding && !delayed,
  };
  useXiaoheStore.setState({
    pending,
    activeSyllable: null,
    phase: pending.sounding ? "initial_sounding" : "initial_ready",
  });
}

function handleQuanpinDown(
  letter: string,
  keyCode: string,
  mods: ToneModifiers,
): void {
  const st = useXiaoheStore.getState();
  if (st.awaitingTone) {
    flushAwaitingToneAsDefault(true);
  }

  let buf = useXiaoheStore.getState().quanpinBuffer;
  const candidate = `${buf}${letter}`;

  if (QUANPIN_MAXIMAL.has(candidate)) {
    const p = useXiaoheStore.getState().pending;
    commitSyllableByToneMode(candidate, candidate.toUpperCase(), keyCode, p, mods);
    return;
  }

  if (QUANPIN_PREFIXES.has(candidate)) {
    if (!buf && sounding) finishSoundingNow();
    dropLiveExhales();
    useXiaoheStore.setState({ quanpinBuffer: candidate });
    const spec = quanpinPreviewInitial(candidate);
    if (spec) {
      if (useXiaoheStore.getState().pending) releasePendingPreview(useXiaoheStore.getState().pending);
      startInitialPreview(candidate, keyCode, spec);
    } else {
      const p = useXiaoheStore.getState().pending;
      if (p) releasePendingPreview(p);
      useXiaoheStore.setState({ pending: null, phase: "initial_ready" });
    }
    return;
  }

  // Auto-boundary commit if existing buffer is already a legal Mandarin syllable!
  if (buf && LEGAL_SYLLABLES.has(buf)) {
    const p = useXiaoheStore.getState().pending;
    commitSyllableByToneMode(buf, buf.toUpperCase(), keyCode, p, mods);
    if (useXiaoheStore.getState().awaitingTone) {
      flushAwaitingToneAsDefault(true);
    }
    buf = "";
    if (QUANPIN_PREFIXES.has(letter)) {
      if (QUANPIN_MAXIMAL.has(letter)) {
        commitSyllableByToneMode(letter, letter.toUpperCase(), keyCode, null, mods);
      } else {
        useXiaoheStore.setState({ quanpinBuffer: letter });
        const spec = quanpinPreviewInitial(letter);
        if (spec) startInitialPreview(letter, keyCode, spec);
      }
      return;
    }
  }

  flashInvalid(letter);
}

export async function handleLetterDown(
  letter: string,
  keyCode: string,
  mods: ToneModifiers = {},
): Promise<void> {
  demoRunId++;
  const epoch = inputEpoch;
  setCodePressed(keyCode, true);
  await useXiaoheStore.getState().ensureStarted();
  if (epoch !== inputEpoch) return;

  const st = useXiaoheStore.getState();

  if (st.sentenceSpeaking || st.activeSyllable?.keyCode === "__candidate__") {
    stopSpeech();
    useXiaoheStore.setState({ sentenceSpeaking: false, activeSyllable: null });
  }
  if (st.scheme === "quanpin") {
    handleQuanpinDown(letter, keyCode, mods);
    return;
  }

  if (st.awaitingTone) {
    flushAwaitingToneAsDefault(true);
  }

  const cur = useXiaoheStore.getState();
  if (cur.pending) {
    const resolved = resolveShuangpin(cur.scheme as ShuangpinSchemeId, cur.pending.keyChar, letter);
    if (resolved?.legal) {
      const keysDisplay = `${cur.pending.keyChar.toUpperCase()}${letter.toUpperCase()}`;
      commitSyllableByToneMode(resolved.pinyin, keysDisplay, keyCode, cur.pending, mods);
      return;
    }
    flashInvalid(letter);
    armStalePendingTimer();
    return;
  }

  const spec = initialSpecForScheme(cur.scheme, letter);
  if (!spec || spec.isFinalOnly) {
    flashInvalid(letter);
    return;
  }

  minHoldTimer = clearTimer(minHoldTimer);
  graceTimer = clearTimer(graceTimer);
  staleTimer = clearTimer(staleTimer);
  releasePhaseTimer = clearTimer(releasePhaseTimer);
  sentenceTimer = clearTimer(sentenceTimer);

  if (sounding) finishSoundingNow();
  dropLiveExhales();
  if (!useVoice.getState().connected || !stream.remaining(audioTime())) stopSpeech(useVoice.getState().connected);

  startInitialPreview(letter, keyCode, spec);
}

export function handleLetterUp(letter: string, keyCode: string): void {
  setCodePressed(keyCode, false);
  const st = useXiaoheStore.getState();

  if (st.pending && st.pending.keyCode === keyCode) {
    const p = { ...st.pending, held: false };
    useXiaoheStore.setState({ pending: p });
    armStalePendingTimer();

    if (p.sounding) {
      graceTimer = clearTimer(graceTimer);
      graceTimer = setTimeout(() => {
        const cur = useXiaoheStore.getState().pending;
        if (cur && cur.previewTag === p.previewTag && !cur.held) {
          engine.release(cur.previewTag);
          useXiaoheStore.setState((s) =>
            s.pending?.previewTag === p.previewTag
              ? {
                  pending: { ...s.pending, sounding: false },
                  phase: "initial_ready",
                }
              : s,
          );
        }
      }, CONTINUANT_GRACE_MS);
    }
    return;
  }

  if (sounding && sounding.keyCode === keyCode) {
    const note = sounding;
    const elapsed = performance.now() - note.startedAt;
    const remaining = Math.max(0, MIN_SYLLABLE_MS - elapsed);
    const body = useVoice.getState().body;

    minHoldTimer = clearTimer(minHoldTimer);
    if (remaining === 0) {
      scheduleCodaAndRelease(note, body);
    } else {
      minHoldTimer = setTimeout(() => {
        if (sounding?.tag === note.tag) {
          scheduleCodaAndRelease(note, useVoice.getState().body);
        }
      }, remaining);
    }
  }

  void letter;
}

export async function handleDigitDown(digit: ToneNumber): Promise<void> {
  demoRunId++;
  const code = `Digit${digit}`;
  const epoch = inputEpoch;
  setCodePressed(code, true);
  await useXiaoheStore.getState().ensureStarted();
  if (epoch !== inputEpoch) return;
  useXiaoheStore.getState().setSelectedTone(digit);

  const st = useXiaoheStore.getState();

  if (st.awaitingTone) {
    speakTonedSyllable(
      st.awaitingTone.pinyin,
      digit,
      `${st.awaitingTone.keys}${digit}`,
      code,
      st.pending,
      true,
    );
    return;
  }

  if (st.scheme === "quanpin" && st.quanpinBuffer && LEGAL_SYLLABLES.has(st.quanpinBuffer)) {
    speakTonedSyllable(
      st.quanpinBuffer,
      digit,
      `${st.quanpinBuffer.toUpperCase()}${digit}`,
      code,
      st.pending,
      true,
    );
    return;
  }

  // Retroactively apply tone to the last non-pause syllable and play it immediately.
  for (let i = st.history.length - 1; i >= 0; i--) {
    if (!st.history[i].pause) {
      const target = st.history[i];
      const nextHistory = st.history.slice();
      nextHistory[i] = { ...target, tone: digit };
      useXiaoheStore.setState({ history: nextHistory });
      speakTonedSyllable(target.pinyin, digit, target.keys, code, st.pending, false);
      return;
    }
  }
}

export function handleDigitUp(digit: ToneNumber): void {
  setCodePressed(`Digit${digit}`, false);
}

export async function handleSpaceDown(
  mods: ToneModifiers = {},
): Promise<void> {
  demoRunId++;
  const epoch = inputEpoch;
  setCodePressed("Space", true);
  await useXiaoheStore.getState().ensureStarted();
  if (epoch !== inputEpoch) return;
  const st = useXiaoheStore.getState();

  if (st.awaitingTone) {
    const tone = st.selectedTone || 1;
    speakTonedSyllable(
      st.awaitingTone.pinyin,
      tone,
      `${st.awaitingTone.keys}${tone}`,
      "Space",
      st.pending,
      true,
    );
    return;
  }

  if (st.scheme === "quanpin" && st.quanpinBuffer && LEGAL_SYLLABLES.has(st.quanpinBuffer)) {
    commitSyllableByToneMode(
      st.quanpinBuffer,
      st.quanpinBuffer.toUpperCase(),
      "Space",
      st.pending,
      mods,
    );
    return;
  }

  if (st.pending) {
    releasePendingPreview(st.pending);
  }
  staleTimer = clearTimer(staleTimer);
  finishSoundingNow();
  if (useVoice.getState().connected && st.history.length && !st.history.at(-1)?.pause) stream.pause(audioTime());

  useXiaoheStore.setState((s) => ({
    pending: null,
    quanpinBuffer: "",
    phase: "idle",
    activeSyllable: null,
    history:
      s.history.length > 0 && !s.history[s.history.length - 1].pause
        ? [
            ...s.history.slice(-(MAX_HISTORY - 1)),
            { id: nextHistoryId++, pinyin: "，", ipa: "", keys: "SPACE", pause: true },
          ]
        : s.history,
  }));
}

export function handleSpaceUp(): void {
  setCodePressed("Space", false);
}

export function handleBackspaceDown(options: { deleteHistory?: boolean } = {}): void {
  demoRunId++;
  setCodePressed("Backspace", true);
  const st = useXiaoheStore.getState();

  if (st.awaitingTone) {
    lastPendingCancelAt = performance.now();
    useXiaoheStore.setState({ awaitingTone: null, activeSyllable: null, phase: "idle" });
    return;
  }

  if (st.scheme === "quanpin" && st.quanpinBuffer) {
    const nextBuf = st.quanpinBuffer.slice(0, -1);
    if (!nextBuf) lastPendingCancelAt = performance.now();
    if (st.pending) releasePendingPreview(st.pending);
    useXiaoheStore.setState({
      quanpinBuffer: nextBuf,
      pending: null,
      phase: nextBuf ? "initial_ready" : sounding ? "vowel_holding" : "idle",
    });
    if (nextBuf) {
      const spec = quanpinPreviewInitial(nextBuf);
      if (spec) startInitialPreview(nextBuf, schemeKeyToCode(nextBuf.at(-1)!), spec);
    }
    return;
  }

  if (st.pending) {
    lastPendingCancelAt = performance.now();
    releasePendingPreview(st.pending);
    staleTimer = clearTimer(staleTimer);
    useXiaoheStore.setState({
      pending: null,
      phase: sounding ? "vowel_holding" : "idle",
    });
    return;
  }

  if (options.deleteHistory === false) return;
  if (performance.now() - lastPendingCancelAt < BACKSPACE_GUARD_MS) return;

  const nextHistory = st.history.slice(0, -1);
  const nextLen = nextHistory.length;
  const nextOverrides: Record<number, { len: number; text: string }> = {};
  for (const [kStr, ov] of Object.entries(st.overrides)) {
    const k = Number(kStr);
    if (k + ov.len <= nextLen) nextOverrides[k] = ov;
  }
  useXiaoheStore.setState({
    history: nextHistory,
    overrides: nextOverrides,
    focusSegmentIdx: null,
  });
}

export function handleBackspaceUp(): void {
  setCodePressed("Backspace", false);
}

export function panicSilence(): void {
  inputEpoch++;
  demoRunId++;
  minHoldTimer = clearTimer(minHoldTimer);
  graceTimer = clearTimer(graceTimer);
  staleTimer = clearTimer(staleTimer);
  releasePhaseTimer = clearTimer(releasePhaseTimer);
  sentenceTimer = clearTimer(sentenceTimer);

  const st = useXiaoheStore.getState();
  if (st.pending) engine.release(st.pending.previewTag);
  if (sounding) {
    engine.release(sounding.tag);
    engine.release(sounding.tag + 1);
    sounding = null;
  }
  dropLiveExhales();
  stopSpeech();
  useXiaoheStore.setState({
    pressedCodes: {},
    pending: null,
    awaitingTone: null,
    quanpinBuffer: "",
    activeSyllable: null,
    sentenceSpeaking: false,
    phase: "idle",
  });
}

export function releaseAllOnBlur(): void {
  inputEpoch++;
  const st = useXiaoheStore.getState();
  if (st.pending) releasePendingPreview(st.pending);
  finishSoundingNow();
  if (!st.sentenceSpeaking) stopSpeech();
  useXiaoheStore.setState({
    pending: null,
    pressedCodes: {},
    phase: st.sentenceSpeaking ? "sentence_playing" : "idle",
    activeSyllable: null,
  });
}

export async function replaySyllable(
  pinyin: string,
  keysDisplay = "",
  tone?: ToneNumber,
): Promise<void> {
  const request = ++demoRunId;
  await useXiaoheStore.getState().ensureStarted();
  if (request !== demoRunId) return;
  stopSpeech();
  const st = useXiaoheStore.getState();
  if (st.pending) releasePendingPreview(st.pending);

  if (tone) {
    speakTonedSyllable(pinyin, tone, keysDisplay || `${pinyin.toUpperCase()}${tone}`, "__replay__", null, false);
    return;
  }

  launchSustainedSyllable(pinyin, keysDisplay || pinyin.toUpperCase(), "__replay__", null, undefined, false);
  const capturedTag = sounding?.tag;
  minHoldTimer = clearTimer(minHoldTimer);
  minHoldTimer = setTimeout(() => {
    if (sounding && sounding.tag === capturedTag) {
      scheduleCodaAndRelease(sounding, useVoice.getState().body);
    }
  }, 240);
}

export async function speakCandidate(
  text: string,
  pinyins: string[] = [],
  tones: number[] = [],
): Promise<void> {
  const request = ++demoRunId;
  await useXiaoheStore.getState().ensureStarted();
  await ensureMandarinLexicon();
  if (request !== demoRunId) return;

  const st = useXiaoheStore.getState();
  if (st.pending) releasePendingPreview(st.pending);
  if (sounding) {
    engine.release(sounding.tag);
    engine.release(sounding.tag + 1);
    sounding = null;
  }
  dropLiveExhales();
  stopSpeech();
  minHoldTimer = clearTimer(minHoldTimer);
  graceTimer = clearTimer(graceTimer);
  staleTimer = clearTimer(staleTimer);
  releasePhaseTimer = clearTimer(releasePhaseTimer);
  sentenceTimer = clearTimer(sentenceTimer);

  const body = useVoice.getState().body;

  let phrases = mandarinPhrases(text);
  if (!phrases.some((p) => p.segments.length) && pinyins.length) {
    if (pinyins.length === 1) {
      phrases = spokenPhrases(pinyins[0], tones[0] ?? 1);
    } else {
      const fallback = pinyins.map((p, idx) => `${p}${tones[idx] ?? 1}`).join("");
      phrases = mandarinPhrases(fallback);
    }
  }
  if (!phrases.some((p) => p.segments.length)) return;

  const plan = planPhrases(phrases, {
    body,
    t0: -0.04,
    f0: midiToHz(useVoice.getState().voice.midi),
    rate: useVoice.getState().voice.rate,
    intonation: "flat",
  });
  engine.schedule(plan);

  const firstPy = pinyins[0] ?? text;
  const syl = pinyins[0] ? resolveMandarinSyllable(pinyins[0]) : null;
  const ipa = syl ? formatSyllableIpa(syl) : text;

  useXiaoheStore.setState({
    pending: null,
    sentenceSpeaking: false,
    phase: "vowel_holding",
    activeSyllable: {
      pinyin: text,
      ipa,
      keys: firstPy.toUpperCase(),
      keyCode: "__candidate__",
      tone: (tones[0] as ToneNumber | undefined),
      startedAt: performance.now(),
    },
  });

  releasePhaseTimer = setTimeout(() => {
    useXiaoheStore.setState((s) =>
      s.activeSyllable?.keyCode === "__candidate__" && !s.sentenceSpeaking
        ? { phase: "idle", activeSyllable: null }
        : s,
    );
  }, Math.max(240, plan.end * 1000 + 100));
}

export async function speakPredictedSentence(): Promise<string> {
  const request = ++demoRunId;
  await useXiaoheStore.getState().ensureStarted();
  await ensureMandarinLexicon();
  if (request !== demoRunId) return "";

  // Auto-commit any pending single syllable before speaking the full sentence
  const before = useXiaoheStore.getState();
  if (before.awaitingTone) {
    flushAwaitingToneAsDefault();
  } else if (before.scheme === "quanpin" && before.quanpinBuffer && LEGAL_SYLLABLES.has(before.quanpinBuffer)) {
    const syl = resolveMandarinSyllable(before.quanpinBuffer);
    appendHistory({
      pinyin: before.quanpinBuffer,
      ipa: syl ? formatSyllableIpa(syl) : before.quanpinBuffer,
      keys: before.quanpinBuffer.toUpperCase(),
      tone: before.toneMode === "flat" || before.toneMode === "predict" ? undefined : before.selectedTone,
    });
  }

  const st = useXiaoheStore.getState();
  if (st.pending) releasePendingPreview(st.pending);
  if (sounding) {
    engine.release(sounding.tag);
    engine.release(sounding.tag + 1);
    sounding = null;
  }
  dropLiveExhales();
  stopSpeech();
  minHoldTimer = clearTimer(minHoldTimer);
  graceTimer = clearTimer(graceTimer);
  staleTimer = clearTimer(staleTimer);
  releasePhaseTimer = clearTimer(releasePhaseTimer);
  sentenceTimer = clearTimer(sentenceTimer);

  const pred = predictor.predict(st.history, st.overrides, st.focusSegmentIdx);
  if (!pred.text) return "";

  let phrases = mandarinPhrases(pred.text);
  if (!phrases.some((p) => p.segments.length)) {
    const fallbackPinyin = pred.segments
      .map((seg) =>
        seg.pinyins.map((p, idx) => `${p}${seg.tones[idx] ?? 1}`).join(""),
      )
      .join(" ");
    phrases = mandarinPhrases(fallbackPinyin);
  }
  if (!phrases.some((p) => p.segments.length)) return pred.text;

  const plan = sentencePlan(phrases, useVoice.getState().voice, pred.text, pred.segments.flatMap(s => s.tones));
  engine.schedule(plan);

  useXiaoheStore.setState({
    pending: null,
    awaitingTone: null,
    quanpinBuffer: "",
    activeSyllable: null,
    sentenceSpeaking: true,
    phase: "sentence_playing",
  });

  sentenceTimer = setTimeout(() => {
    useXiaoheStore.setState((s) =>
      s.sentenceSpeaking ? { sentenceSpeaking: false, phase: "idle" } : s,
    );
  }, Math.max(300, plan.end * 1000 + 200));

  return pred.text;
}

export async function speakReferenceText(text: string, original = false): Promise<void> {
  const clean = text.trim();
  if (!clean) return;
  const request = ++demoRunId;
  await useXiaoheStore.getState().ensureStarted();
  await ensureMandarinLexicon();
  if (request !== demoRunId) return;

  const st = useXiaoheStore.getState();
  if (st.pending) releasePendingPreview(st.pending);
  if (sounding) {
    engine.release(sounding.tag);
    engine.release(sounding.tag + 1);
    sounding = null;
  }
  dropLiveExhales();
  stopSpeech();
  minHoldTimer = clearTimer(minHoldTimer);
  graceTimer = clearTimer(graceTimer);
  staleTimer = clearTimer(staleTimer);
  releasePhaseTimer = clearTimer(releasePhaseTimer);
  sentenceTimer = clearTimer(sentenceTimer);

  const body = useVoice.getState().body;

  const phrases = mandarinPhrases(clean);
  if (!phrases.some((p) => p.segments.length)) return;

  const { voice } = useVoice.getState();
  if (original) {
    comparing = true;
    engine.setOutput("classic");
  }
  const plan = original
    ? planPhrases(phrases, { body, t0: 0, f0: midiToHz(voice.midi), rate: voice.rate })
    : sentencePlan(phrases, voice, clean, annotatePracticeText(clean).filter(t => t.isPracticeable).map(t => t.tone));
  engine.schedule(plan);

  useXiaoheStore.setState({
    pending: null,
    awaitingTone: null,
    quanpinBuffer: "",
    activeSyllable: null,
    sentenceSpeaking: true,
    phase: "sentence_playing",
  });

  sentenceTimer = setTimeout(() => {
    if (comparing) { comparing = false; syncVoice(); }
    useXiaoheStore.setState((s) =>
      s.sentenceSpeaking ? { sentenceSpeaking: false, phase: "idle" } : s,
    );
  }, Math.max(300, plan.end * 1000 + 200));
}

export async function playDemoPhrase(items: { pinyin: string; keys: string; tone?: ToneNumber }[]): Promise<void> {
  panicSilence();
  const runId = ++demoRunId;
  await useXiaoheStore.getState().ensureStarted();
  const st = useXiaoheStore.getState();
  if (st.pending) releasePendingPreview(st.pending);

  for (let i = 0; i < items.length; i++) {
    if (runId !== demoRunId) return;
    const item = items[i];
    launchSustainedSyllable(item.pinyin, item.keys, `__demo_${i}__`, null, item.tone, true);
    await new Promise((r) => setTimeout(r, 230));
  }
  if (runId !== demoRunId) return;
  finishSoundingNow();
}
