/**
 * Fast offline Pinyin -> Hanzi sentence predictor with tone-aware Viterbi decoding,
 * clickable candidate selection, and user override support.
 */
import { COMMON_CHARS, COMMON_PHRASES, TONED_COMMON_CHARS } from "./zhLexicon.ts";

export interface LexiconEntry {
  text: string;
  tones: number[];
  score: number;
  toneKnown?: boolean;
}

export interface PredictInputItem {
  pinyin: string;
  tone?: number;
  pause?: boolean;
}

export interface PredictedSegment {
  /** Start index in the input `items` array (inclusive) */
  start: number;
  /** Length in `items` (syllable count) */
  len: number;
  /** Predicted Hanzi word or character */
  text: string;
  /** Tones of each syllable (1..5) */
  tones: number[];
  /** Base toneless pinyin per syllable */
  pinyins: string[];
  /** True if user explicitly picked a candidate for this span */
  locked: boolean;
}

export interface CandidateOption {
  start: number;
  len: number;
  text: string;
  tones: number[];
  pinyins: string[];
  score: number;
}

export interface PredictionResult {
  text: string;
  clauses: string[];
  segments: PredictedSegment[];
  candidates: CandidateOption[];
  activeSegmentIndex: number;
}

export type OverrideMap = ReadonlyMap<number, { len: number; text: string }> | Readonly<Record<number, { len: number; text: string }>>;

function parseNumberedPinyin(syllable: string): { base: string; tone: number } {
  const m = /^([a-zü]+?)([1-5])?$/i.exec(syllable.trim());
  if (!m) return { base: syllable.trim().toLowerCase(), tone: 1 };
  const base = m[1].toLowerCase().replaceAll("ü", "v");
  const tone = m[2] ? Number(m[2]) : 1;
  return { base, tone };
}

function getOverride(overrides: OverrideMap | undefined, idx: number): { len: number; text: string } | undefined {
  if (!overrides) return undefined;
  if (overrides instanceof Map) return overrides.get(idx);
  return (overrides as Readonly<Record<number, { len: number; text: string }>>)[idx];
}

const SPOKEN_CONTEXT: Record<string, string> = {
  想: "喝吃睡去买请", 要: "喝吃去买", 请: "稍问帮坐进", 太: "贵快慢热冷",
  在: "哪里家", 能: "听说看", 听: "懂清见", 喝: "水茶", 再: "见说来",
};

export class PinyinPredictor {
  private readonly phrases = new Map<string, LexiconEntry[]>();
  private readonly chars = new Map<string, LexiconEntry[]>();
  private maxLen = 4;
  private mergedExternal = false;
  private personal = new Map<string, number>();
  learning = false;

  setLearning(enabled: boolean) {
    this.learning = enabled;
    try { localStorage.setItem("voicekey.learning", String(enabled)); } catch { /* session only */ }
  }

  clearPersonal() {
    this.personal.clear();
    try { localStorage.removeItem("voicekey.choices"); } catch { /* session only */ }
  }

  learn(items: readonly PredictInputItem[], text: string) {
    if (!this.learning || !items.length || items.some(s => s.pause)) return;
    const key = items.map(s => s.pinyin).join(" ") + "/" + text;
    const count = this.personal.get(key) ?? 0;
    this.personal.delete(key);
    this.personal.set(key, Math.min(12, count + 1));
    if (this.personal.size > 256) this.personal.delete(this.personal.keys().next().value!);
    try { localStorage.setItem("voicekey.choices", JSON.stringify([...this.personal])); } catch { /* session only */ }
  }

  constructor() {
    this.seedDefaults();
    try {
      this.learning = localStorage.getItem("voicekey.learning") === "true";
      const choices = JSON.parse(localStorage.getItem("voicekey.choices") ?? "[]");
      for (const [key, n] of choices.slice(-256)) {
        if (typeof key === "string" && Number.isInteger(n) && n > 0 && n <= 12) this.personal.set(key, n);
      }
    } catch { /* storage unavailable */ }
  }

  private addEntry(map: Map<string, LexiconEntry[]>, key: string, entry: LexiconEntry): void {
    let list = map.get(key);
    if (!list) {
      list = [];
      map.set(key, list);
    }
    const existing = list.find((e) => e.text === entry.text);
    if (existing) {
      if (entry.score > existing.score) {
        existing.score = entry.score;
        existing.tones = entry.tones;
        existing.toneKnown = entry.toneKnown;
      } else if (entry.toneKnown && !existing.toneKnown) {
        existing.tones = entry.tones;
        existing.toneKnown = true;
      }
      return;
    }
    list.push(entry);
  }

  private sortAll(): void {
    for (const list of this.phrases.values()) list.sort((a, b) => b.score - a.score);
    for (const list of this.chars.values()) list.sort((a, b) => b.score - a.score);
  }

  private seedDefaults(): void {
    // Seed single characters from COMMON_CHARS (position-weighted)
    for (const [py, str] of Object.entries(COMMON_CHARS)) {
      const arr = Array.from(str);
      for (let i = 0; i < arr.length; i++) {
        this.addEntry(this.chars, py, {
          text: arr[i],
          tones: [1],
          score: 12 - i * 0.8,
          toneKnown: false,
        });
      }
    }

    // Seed tone-specific common single characters
    for (const [toned, str] of Object.entries(TONED_COMMON_CHARS)) {
      const { base, tone } = parseNumberedPinyin(toned);
      const arr = Array.from(str);
      for (let i = 0; i < arr.length; i++) {
        this.addEntry(this.chars, base, {
          text: arr[i],
          tones: [tone],
          score: 15 - i * 0.7,
          toneKnown: true,
        });
      }
    }

    // Seed curated everyday spoken phrases
    for (const [hanzi, numbered, weight = 24] of COMMON_PHRASES) {
      const parts = numbered.split(/\s+/).filter(Boolean).map(parseNumberedPinyin);
      if (parts.length <= 1) continue;
      this.maxLen = Math.max(this.maxLen, parts.length);
      const key = parts.map((p) => p.base).join(" ");
      this.addEntry(this.phrases, key, {
        text: hanzi,
        tones: parts.map((p) => p.tone),
        score: weight + parts.length * 18,
        toneKnown: true,
      });
    }

    this.sortAll();
  }

  /** Merge Chimera's `mandarin.txt.gz` lexicon lines (`词\tpy1 py2 ...`) once downloaded. */
  mergeMandarinLexicon(text: string): void {
    if (this.mergedExternal) return;
    this.mergedExternal = true;
    for (const line of text.split(/\r?\n/)) {
      const tab = line.indexOf("\t");
      if (tab <= 0) continue;
      const word = line.slice(0, tab);
      const py = line.slice(tab + 1).trim();
      if (!py) continue;
      const parts = py.split(/\s+/).map(parseNumberedPinyin);
      if (parts.length === 1 && Array.from(word).length === 1) {
        const key = parts[0].base;
        const existing = this.chars.get(key);
        const alreadyPresent = existing?.some((e) => e.text === word) ?? false;
        if (alreadyPresent || !existing || existing.length < 12) {
          this.addEntry(this.chars, key, {
            text: word,
            tones: [parts[0].tone],
            score: 4,
            toneKnown: true,
          });
        }
      } else if (parts.length >= 2 && parts.length <= 4 && Array.from(word).length === parts.length) {
        const key = parts.map((p) => p.base).join(" ");
        this.addEntry(this.phrases, key, {
          text: word,
          tones: parts.map((p) => p.tone),
          score: 8 + parts.length * 14,
          toneKnown: true,
        });
      }
    }
    this.sortAll();
  }

  private scoreEntry(entry: LexiconEntry, slice: readonly PredictInputItem[]): number {
    let score = entry.score;
    for (let k = 0; k < slice.length; k++) {
      const reqTone = slice[k].tone;
      if (reqTone) {
        score += entry.tones[k] === reqTone ? 18 : -14;
      }
    }
    return score;
  }

  private lookupSpan(slice: readonly PredictInputItem[]): LexiconEntry[] {
    const key = slice.map((x) => x.pinyin.toLowerCase()).join(" ");
    const raw = slice.length === 1 ? this.chars.get(key) : this.phrases.get(key);
    if (!raw?.length) {
      if (slice.length === 1) {
        return [{ text: slice[0].pinyin, tones: [slice[0].tone ?? 1], score: 0 }];
      }
      return [];
    }
    return raw.map(entry => {
        const n = this.learning ? this.personal.get(key + "/" + entry.text) ?? 0 : 0;
        return { ...entry, score: this.scoreEntry(entry, slice) + 3 * Math.log2(n + 1) };
      })
      .sort((a, b) => b.score - a.score);
  }

  predict(
    items: readonly PredictInputItem[],
    overrides?: OverrideMap,
    focusStartIdx?: number | null,
  ): PredictionResult {
    if (!items.length) {
      return { text: "", clauses: [], segments: [], candidates: [], activeSegmentIndex: -1 };
    }

    // Split items into clause runs separated by `pause` items, retaining original item indices.
    const runs: { start: number; items: PredictInputItem[] }[] = [];
    let curStart = 0;
    let curItems: PredictInputItem[] = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.pause) {
        if (curItems.length) {
          runs.push({ start: curStart, items: curItems });
          curItems = [];
        }
        curStart = i + 1;
      } else {
        if (!curItems.length) curStart = i;
        curItems.push(it);
      }
    }
    if (curItems.length) runs.push({ start: curStart, items: curItems });

    const allSegments: PredictedSegment[] = [];
    const clauses: string[] = [];

    for (const run of runs) {
      const n = run.items.length;
      const dpScore = new Array<number>(n + 1).fill(-Infinity);
      const dpPrev = new Array<number>(n + 1).fill(0);
      const dpSeg = new Array<PredictedSegment | null>(n + 1).fill(null);
      dpScore[0] = 0;

      for (let i = 0; i < n; i++) {
        if (dpScore[i] === -Infinity) continue;
        const globalIdx = run.start + i;
        const ov = getOverride(overrides, globalIdx);
        if (ov && i + ov.len <= n) {
          const slice = run.items.slice(i, i + ov.len);
          const match = this.lookupSpan(slice).find((e) => e.text === ov.text);
          const seg: PredictedSegment = {
            start: globalIdx,
            len: ov.len,
            text: ov.text,
            tones: slice.map((s, k) => s.tone ?? match?.tones[k] ?? 1),
            pinyins: slice.map((s) => s.pinyin),
            locked: true,
          };
          const next = i + ov.len;
          const candScore = dpScore[i] + 1000;
          if (candScore > dpScore[next]) {
            dpScore[next] = candScore;
            dpPrev[next] = i;
            dpSeg[next] = seg;
          }
          continue;
        }

        const maxSpan = Math.min(this.maxLen, n - i);
        for (let len = 1; len <= maxSpan; len++) {
          // Do not cross over an explicit override inside [i+1 .. i+len-1]
          let crossesOverride = false;
          for (let k = 1; k < len; k++) {
            if (getOverride(overrides, run.start + i + k)) {
              crossesOverride = true;
              break;
            }
          }
          if (crossesOverride) continue;

          const slice = run.items.slice(i, i + len);
          const matches = this.lookupSpan(slice);
          if (!matches.length) continue;
          // Resolve a single ambiguous syllable from the preceding spoken phrase.
          // A longer dictionary match can still supersede it when more input arrives.
          if (len === 1 && i > 0 && !slice[0].tone) {
            const prev = dpSeg[i]?.text.at(-1);
            const bonus = prev && SPOKEN_CONTEXT[prev];
            if (bonus) {
              for (const m of matches) if (bonus.includes(m.text)) m.score += 3;
              matches.sort((a, b) => b.score - a.score);
            }
          }
          const best = matches[0];
          const candScore = dpScore[i] + best.score;
          const next = i + len;
          if (candScore > dpScore[next]) {
            dpScore[next] = candScore;
            dpPrev[next] = i;
            dpSeg[next] = {
              start: globalIdx,
              len,
              text: best.text,
              tones: slice.map((s, k) => s.tone ?? best.tones[k] ?? 1),
              pinyins: slice.map((s) => s.pinyin),
              locked: false,
            };
          }
        }
      }

      const runSegs: PredictedSegment[] = [];
      let pos = n;
      while (pos > 0) {
        const seg = dpSeg[pos];
        if (!seg) break;
        runSegs.push(seg);
        pos = dpPrev[pos];
      }
      runSegs.reverse();
      allSegments.push(...runSegs);
      clauses.push(runSegs.map((s) => s.text).join(""));
    }

    let activeSegmentIndex = allSegments.length - 1;
    if (focusStartIdx != null) {
      const idx = allSegments.findIndex((s) => s.start === focusStartIdx);
      if (idx >= 0) activeSegmentIndex = idx;
    }

    const candidates: CandidateOption[] = [];
    if (activeSegmentIndex >= 0) {
      const activeSeg = allSegments[activeSegmentIndex];
      const seen = new Set<string>();
      const pushCand = (start: number, len: number, entry: LexiconEntry) => {
        if (seen.has(entry.text)) return;
        seen.add(entry.text);
        candidates.push({
          start,
          len,
          text: entry.text,
          tones: entry.tones,
          pinyins: items.slice(start, start + len).map((x) => x.pinyin),
          score: entry.score,
        });
      };

      // First include matches for the active segment itself
      const activeSlice = items.slice(activeSeg.start, activeSeg.start + activeSeg.len);
      const ranked = this.lookupSpan(activeSlice);
      if (!activeSeg.locked) {
        const selected = ranked.findIndex(e => e.text === activeSeg.text);
        if (selected > 0) ranked.unshift(...ranked.splice(selected, 1));
      }
      for (const entry of ranked.slice(0, 8)) {
        pushCand(activeSeg.start, activeSeg.len, entry);
      }

      // If the active segment is multi-syllable, also offer the single-char choices at its tail or start
      if (activeSeg.len > 1) {
        const firstSlice = items.slice(activeSeg.start, activeSeg.start + 1);
        for (const entry of this.lookupSpan(firstSlice).slice(0, 4)) {
          pushCand(activeSeg.start, 1, entry);
        }
      } else if (activeSegmentIndex > 0) {
        // Also check 2-char compound ending at this syllable when focused on a single syllable
        const prevSeg = allSegments[activeSegmentIndex - 1];
        if (prevSeg.start + prevSeg.len === activeSeg.start && prevSeg.len === 1) {
          const pairSlice = items.slice(prevSeg.start, prevSeg.start + 2);
          for (const entry of this.lookupSpan(pairSlice).slice(0, 4)) {
            pushCand(prevSeg.start, 2, entry);
          }
        }
      }
    }

    return {
      text: clauses.join("，"),
      clauses,
      segments: allSegments,
      candidates: candidates.slice(0, 10),
      activeSegmentIndex,
    };
  }

  getCharCandidates(
    pinyin: string,
    tone?: number,
    mustIncludeChar?: string,
    limit = 9,
  ): { text: string; tone: number; pinyin: string }[] {
    const py = pinyin.toLowerCase();
    const out: { text: string; tone: number; pinyin: string }[] = [];
    const seen = new Set<string>();

    if (this.chars.has(py)) {
      for (const entry of this.lookupSpan([{ pinyin: py, tone }])) {
        if (seen.has(entry.text)) continue;
        if (Array.from(entry.text).length !== 1) continue;
        seen.add(entry.text);
        out.push({ text: entry.text, tone: entry.tones[0] ?? tone ?? 1, pinyin: py });
        if (out.length >= limit) break;
      }
    }

    if (mustIncludeChar && !seen.has(mustIncludeChar)) {
      const guaranteed = { text: mustIncludeChar, tone: tone ?? 1, pinyin: py };
      if (out.length < limit) {
        out.push(guaranteed);
      } else if (limit > 0) {
        out[limit - 1] = guaranteed;
      }
    }

    return out;
  }
}

export const predictor = new PinyinPredictor();
