/**
 * Offline Hanzi -> Pinyin + Tone annotator and practice preset library for VoiceKey.
 * Seeds immediately from curated `zhLexicon.ts` tables and automatically enriches
 * with the full `mandarin.txt.gz` lexicon once loaded.
 */
import type { ToneMode, ToneNumber } from "./keyboardAudio.ts";
import { LEGAL_SYLLABLES } from "./layout.ts";
import {
  resolveShuangpin,
  rowsForScheme,
  type InputSchemeId,
  type ShuangpinSchemeId,
} from "./schemes.ts";
import {
  DEFAULT_TONE_BINDINGS,
  formatBindingLabel,
  type ToneKeyBindings,
} from "./toneBindings.ts";
import { COMMON_CHARS, COMMON_PHRASES, TONED_COMMON_CHARS } from "./zhLexicon.ts";

export interface PracticePreset {
  id: string;
  label: string;
  description: string;
  text: string;
}

export const PRACTICE_PRESETS: readonly PracticePreset[] = [
  {
    id: "tones4",
    label: "四声入门",
    description: "同音四声对比（阴平/阳平/上声/去声）",
    text: "妈麻马骂，花华化画，汤糖躺烫，衣移椅意，书熟暑树，天田舔添。",
  },
  {
    id: "daily",
    label: "日常问候",
    description: "高频对话词句与轻声词练习",
    text: "你好，请问这个多少钱？麻烦再说一遍，请稍等，我正在打字，谢谢你的帮助！",
  },
  {
    id: "fluency",
    label: "并击提速",
    description: "自然口语短句连打与实时变调",
    text: "今天天气真好，阳光明媚，我想出去走走。中午一起吃午饭吧，喝杯热茶休息一下。",
  },
  {
    id: "twister",
    label: "绕口声调",
    description: "平翘舌与四声切换专项训练",
    text: "四是四，十是十，十四是十四，四十是四十。妈妈骑马，马慢，妈妈骂马。",
  },
  {
    id: "poem",
    label: "古诗韵律",
    description: "经典五言诗句声调韵律练习",
    text: "床前明月光，疑是地上霜。举头望明月，低头思故乡。春眠不觉晓，处处闻啼鸟。",
  },
];

export interface PracticeToken {
  id: number;
  char: string;
  pinyin: string;
  tone: ToneNumber;
  markedPinyin: string;
  isPracticeable: boolean;
  isNewline?: boolean;
}

interface CharReading {
  pinyin: string;
  tone: ToneNumber;
  curated: boolean;
}

interface PhraseSyllable {
  pinyin: string;
  tone: ToneNumber;
}

const HANZI_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u;

const TONE_MARKS: Readonly<Record<string, readonly [string, string, string, string]>> = {
  a: ["ā", "á", "ǎ", "à"],
  o: ["ō", "ó", "ǒ", "ò"],
  e: ["ē", "é", "ě", "è"],
  i: ["ī", "í", "ǐ", "ì"],
  u: ["ū", "ú", "ǔ", "ù"],
  ü: ["ǖ", "ǘ", "ǚ", "ǜ"],
};

const charReadings = new Map<string, CharReading>();
const phraseReadings = new Map<string, PhraseSyllable[]>();
let maxPhraseLen = 2;
let mergedExternal = false;
let lexiconVersion = 0;

function parseNumberedSyllable(raw: string): { pinyin: string; tone: ToneNumber } | null {
  const m = /^([a-zü]+?)([1-5])?$/i.exec(raw.trim());
  if (!m) return null;
  const pinyin = m[1].toLowerCase().replaceAll("ü", "v");
  const rawTone = m[2] ? Number(m[2]) : 1;
  const tone = (rawTone >= 1 && rawTone <= 5 ? rawTone : 1) as ToneNumber;
  return { pinyin, tone };
}

function seedFromZhLexicon(): void {
  // 1. Curated single characters with explicit tones (highest priority for single chars)
  for (const [toned, chars] of Object.entries(TONED_COMMON_CHARS)) {
    const parsed = parseNumberedSyllable(toned);
    if (!parsed) continue;
    for (const ch of Array.from(chars)) {
      if (!charReadings.has(ch)) {
        charReadings.set(ch, {
          pinyin: parsed.pinyin,
          tone: parsed.tone,
          curated: true,
        });
      }
    }
  }

  // 2. Curated everyday phrases (multi-char phrases + fallback single-char readings)
  for (const [word, numbered] of COMMON_PHRASES) {
    const chars = Array.from(word);
    const parts = numbered
      .split(/\s+/)
      .filter(Boolean)
      .map(parseNumberedSyllable)
      .filter((x): x is PhraseSyllable => x !== null);
    if (parts.length !== chars.length || parts.length === 0) continue;

    if (parts.length >= 2) {
      maxPhraseLen = Math.max(maxPhraseLen, Math.min(6, parts.length));
      if (!phraseReadings.has(word)) {
        phraseReadings.set(word, parts);
      }
    }

    for (let i = 0; i < chars.length; i++) {
      if (!charReadings.has(chars[i])) {
        charReadings.set(chars[i], {
          pinyin: parts[i].pinyin,
          tone: parts[i].tone,
          curated: true,
        });
      }
    }
  }

  // 3. Fallback toneless COMMON_CHARS (marked non-curated so mandarin.txt.gz can supply true tones)
  for (const [py, chars] of Object.entries(COMMON_CHARS)) {
    const base = py.toLowerCase();
    for (const ch of Array.from(chars)) {
      if (!charReadings.has(ch)) {
        charReadings.set(ch, {
          pinyin: base,
          tone: 1,
          curated: false,
        });
      }
    }
  }
}

seedFromZhLexicon();

/** Merge Chimera's `mandarin.txt.gz` readings (`word\tpy1 py2 ...`) into the annotator. */
export function mergeAnnotatorLexicon(text: string): void {
  if (mergedExternal) return;
  mergedExternal = true;
  for (const line of text.split(/\r?\n/)) {
    const tab = line.indexOf("\t");
    if (tab <= 0) continue;
    const word = line.slice(0, tab);
    const pyRaw = line.slice(tab + 1).trim();
    if (!pyRaw) continue;
    const chars = Array.from(word);
    const parts = pyRaw
      .split(/\s+/)
      .map(parseNumberedSyllable)
      .filter((x): x is PhraseSyllable => x !== null);
    if (parts.length !== chars.length || parts.length === 0) continue;

    if (chars.length === 1) {
      const existing = charReadings.get(chars[0]);
      if (!existing || !existing.curated) {
        charReadings.set(chars[0], {
          pinyin: parts[0].pinyin,
          tone: parts[0].tone,
          curated: false,
        });
      }
    } else if (chars.length >= 2 && chars.length <= 6) {
      maxPhraseLen = Math.max(maxPhraseLen, chars.length);
      if (!phraseReadings.has(word)) {
        phraseReadings.set(word, parts);
      }
    }
  }
  lexiconVersion++;
}

export function getAnnotatorLexiconVersion(): number {
  return lexiconVersion;
}

/** Format toneless pinyin + tone (1..5) into standard tone-marked display, e.g. `hao`, `3` -> `hǎo`. */
export function formatToneMark(pinyin: string, tone: ToneNumber): string {
  const display = pinyin.toLowerCase().replaceAll("v", "ü");
  if (tone === 5) return display;

  let targetIdx = display.indexOf("a");
  if (targetIdx < 0) targetIdx = display.indexOf("e");
  if (targetIdx < 0) {
    const ouIdx = display.indexOf("ou");
    if (ouIdx >= 0) targetIdx = ouIdx;
  }
  if (targetIdx < 0) {
    for (let i = display.length - 1; i >= 0; i--) {
      if ("iuüo".includes(display[i])) {
        targetIdx = i;
        break;
      }
    }
  }
  if (targetIdx < 0) return display;

  const vowel = display[targetIdx];
  const marks = TONE_MARKS[vowel];
  if (!marks) return display;
  const accented = marks[tone - 1] ?? vowel;
  return `${display.slice(0, targetIdx)}${accented}${display.slice(targetIdx + 1)}`;
}

const reverseSchemeCache = new Map<ShuangpinSchemeId, Map<string, string>>();

function buildReverseMap(scheme: ShuangpinSchemeId): Map<string, string> {
  const existing = reverseSchemeCache.get(scheme);
  if (existing) return existing;

  const map = new Map<string, string>();
  const aliasSet = new Set<string>();
  const keys = rowsForScheme(scheme).flat();
  for (const k1 of keys) {
    for (const k2 of keys) {
      const res = resolveShuangpin(scheme, k1, k2);
      if (!res?.legal) continue;
      const combo = `${k1}${k2}`;
      const prev = map.get(res.pinyin);
      if (!prev) {
        map.set(res.pinyin, combo);
        if (res.isAlias) aliasSet.add(res.pinyin);
      } else if (aliasSet.has(res.pinyin) && !res.isAlias) {
        map.set(res.pinyin, combo);
        aliasSet.delete(res.pinyin);
      }
    }
  }
  reverseSchemeCache.set(scheme, map);
  return map;
}

/** Return the keystroke sequence for `pinyin` under the given input scheme (e.g. `hao` -> `hc` in Xiaohe). */
export function syllableToSchemeKeys(pinyin: string, scheme: InputSchemeId): string {
  const norm = pinyin.toLowerCase();
  if (scheme === "quanpin") return norm;
  return buildReverseMap(scheme).get(norm) ?? norm;
}

/** Short label for the key that enters `tone` under `toneMode` and `bindings`. */
export function toneKeyLabel(
  tone: ToneNumber,
  toneMode: ToneMode,
  bindings: ToneKeyBindings = DEFAULT_TONE_BINDINGS,
): string {
  if (toneMode === "flat") return "平调";
  if (toneMode === "digit") return String(tone);
  if (tone === 5) return "轻";
  if (toneMode === "modifier" && tone === 1) return "直按";
  return formatBindingLabel(bindings[tone]);
}

/** Annotate arbitrary Chinese text with contextual phrase-aware pinyin + tone tokens. */
export function annotatePracticeText(rawText: string): PracticeToken[] {
  const chars = Array.from(rawText.replaceAll("\r\n", "\n"));
  const tokens: PracticeToken[] = [];
  let id = 0;
  let i = 0;

  while (i < chars.length) {
    const ch = chars[i];
    if (ch === "\n") {
      tokens.push({
        id: id++,
        char: "\n",
        pinyin: "",
        tone: 5,
        markedPinyin: "",
        isPracticeable: false,
        isNewline: true,
      });
      i++;
      continue;
    }

    if (!HANZI_RE.test(ch)) {
      tokens.push({
        id: id++,
        char: ch,
        pinyin: "",
        tone: 5,
        markedPinyin: "",
        isPracticeable: false,
      });
      i++;
      continue;
    }

    let matchedPhrase: PhraseSyllable[] | undefined;
    const maxLen = Math.min(maxPhraseLen, chars.length - i);
    for (let len = maxLen; len >= 2; len--) {
      const slice = chars.slice(i, i + len).join("");
      const found = phraseReadings.get(slice);
      if (found && found.length === len) {
        matchedPhrase = found;
        break;
      }
    }

    if (matchedPhrase) {
      for (let k = 0; k < matchedPhrase.length; k++) {
        const syl = matchedPhrase[k];
        const legal = LEGAL_SYLLABLES.has(syl.pinyin);
        tokens.push({
          id: id++,
          char: chars[i + k],
          pinyin: syl.pinyin,
          tone: syl.tone,
          markedPinyin: legal ? formatToneMark(syl.pinyin, syl.tone) : "",
          isPracticeable: legal,
        });
      }
      i += matchedPhrase.length;
      continue;
    }

    const single = charReadings.get(ch);
    if (single && LEGAL_SYLLABLES.has(single.pinyin)) {
      tokens.push({
        id: id++,
        char: ch,
        pinyin: single.pinyin,
        tone: single.tone,
        markedPinyin: formatToneMark(single.pinyin, single.tone),
        isPracticeable: true,
      });
    } else {
      tokens.push({
        id: id++,
        char: ch,
        pinyin: "",
        tone: 5,
        markedPinyin: "",
        isPracticeable: false,
      });
    }
    i++;
  }

  return tokens;
}
