/**
 * Multi-scheme Mandarin live keyboard mappings:
 *  - xiaohe  (小鹤双拼)
 *  - ziranma (自然码双拼)
 *  - ms      (微软双拼, 27 keys including ';' = ing and 'o' zero-initial)
 *  - quanpin (全拼, incremental live buffer with maximal / boundary auto-commit)
 */
import {
  FINALS as XIAOHE_FINALS,
  INITIALS as XIAOHE_INITIALS,
  LEGAL_SYLLABLES,
  QWERTY_ROWS,
  resolveXiaohe,
  type InitialKind,
  type InitialSpec,
  type ResolvedXiaohe,
  type ValidFinalMatch,
} from "./layout.ts";

export type InputSchemeId = "xiaohe" | "ziranma" | "ms" | "quanpin";
export type ShuangpinSchemeId = Exclude<InputSchemeId, "quanpin">;

export interface SchemeMeta {
  id: InputSchemeId;
  label: string;
  shortLabel: string;
  description: string;
}

export const SCHEME_LIST: readonly SchemeMeta[] = [
  { id: "xiaohe", label: "小鹤双拼", shortLabel: "小鹤", description: "标准 26 键小鹤双拼（u=sh, i=ch, v=zh）" },
  { id: "ziranma", label: "自然码", shortLabel: "自然码", description: "经典 26 键自然码双拼" },
  { id: "ms", label: "微软双拼", shortLabel: "微软", description: "27 键微软双拼（;=ing, o 为零声母引导）" },
  { id: "quanpin", label: "全拼", shortLabel: "全拼", description: "逐键拼读，自动切分音节或空格上音" },
];

const MS_ROWS: readonly (readonly string[])[] = [
  QWERTY_ROWS[0],
  [...QWERTY_ROWS[1], ";"],
  QWERTY_ROWS[2],
];

const ZIRANMA_FINALS: Readonly<Record<string, readonly string[]>> = {
  q: ["iu"],
  w: ["ia", "ua"],
  e: ["e"],
  r: ["uan", "er"],
  t: ["ue", "ve"],
  y: ["uai", "ing"],
  u: ["u"],
  i: ["i"],
  o: ["uo", "o"],
  p: ["un"],

  a: ["a"],
  s: ["ong", "iong"],
  d: ["iang", "uang"],
  f: ["en"],
  g: ["eng"],
  h: ["ang"],
  j: ["an"],
  k: ["ao"],
  l: ["ai"],

  z: ["ei"],
  x: ["ie"],
  c: ["iao"],
  v: ["ui", "v"],
  b: ["ou"],
  n: ["in"],
  m: ["ian"],
};

const MS_FINALS: Readonly<Record<string, readonly string[]>> = {
  q: ["iu"],
  w: ["ia", "ua"],
  e: ["e"],
  r: ["uan", "er"],
  t: ["ue", "ve"],
  y: ["uai"],
  u: ["u"],
  i: ["i"],
  o: ["uo", "o"],
  p: ["un"],

  a: ["a"],
  s: ["ong", "iong"],
  d: ["iang", "uang"],
  f: ["en"],
  g: ["eng"],
  h: ["ang"],
  j: ["an"],
  k: ["ao"],
  l: ["ai"],
  ";": ["ing"],

  z: ["ei"],
  x: ["ie"],
  c: ["iao"],
  v: ["ui", "v"],
  b: ["ou"],
  n: ["in"],
  m: ["ian"],
};

const ZIRANMA_ZERO_OFFICIAL: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  a: { a: "a", i: "ai", n: "an", o: "ao", h: "ang" },
  e: { e: "e", i: "ei", n: "en", g: "eng", r: "er" },
  o: { o: "o", u: "ou" },
};

const ZIRANMA_ZERO_ALIAS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  a: { l: "ai", j: "an", k: "ao" },
  e: { z: "ei", f: "en" },
  o: { b: "ou" },
};

const MS_ZERO_OFFICIAL: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  o: {
    a: "a",
    l: "ai",
    j: "an",
    h: "ang",
    k: "ao",
    e: "e",
    z: "ei",
    f: "en",
    g: "eng",
    r: "er",
    o: "o",
    b: "ou",
  },
};

const MS_ZERO_ALIAS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  a: { a: "a", l: "ai", j: "an", k: "ao", h: "ang" },
  e: { e: "e", z: "ei", f: "en", g: "eng", r: "er" },
};

export interface SchemeInitialSpec extends InitialSpec {
  isFinalOnly?: boolean;
}

const MS_INITIALS: Readonly<Record<string, SchemeInitialSpec>> = {
  ...XIAOHE_INITIALS,
  a: { key: "a", initial: "", label: "a", kind: "zero", ipa: "a", isZeroStarter: true },
  e: { key: "e", initial: "", label: "e", kind: "zero", ipa: "ɤ", isZeroStarter: true },
  o: { key: "o", initial: "", label: "零·o", kind: "zero", ipa: "ɔ", isZeroStarter: true },
  ";": { key: ";", initial: "", label: "—", kind: "zero", ipa: "i", isFinalOnly: true },
};

const QUANPIN_INITIALS: Readonly<Record<string, { label: string; kind: InitialKind; ipa: string; aspirated?: boolean; isZero?: boolean }>> = {
  b: { label: "b", kind: "stop", ipa: "p", aspirated: false },
  p: { label: "p", kind: "stop", ipa: "p", aspirated: true },
  m: { label: "m", kind: "sonorant", ipa: "m" },
  f: { label: "f", kind: "fricative", ipa: "f" },
  d: { label: "d", kind: "stop", ipa: "t", aspirated: false },
  t: { label: "t", kind: "stop", ipa: "t", aspirated: true },
  n: { label: "n", kind: "sonorant", ipa: "n" },
  l: { label: "l", kind: "sonorant", ipa: "l" },
  g: { label: "g", kind: "stop", ipa: "k", aspirated: false },
  k: { label: "k", kind: "stop", ipa: "k", aspirated: true },
  h: { label: "h", kind: "fricative", ipa: "h" },
  j: { label: "j", kind: "affricate", ipa: "tɕ", aspirated: false },
  q: { label: "q", kind: "affricate", ipa: "tɕ", aspirated: true },
  x: { label: "x", kind: "fricative", ipa: "ɕ" },
  r: { label: "r", kind: "sonorant", ipa: "ɻ" },
  z: { label: "z", kind: "affricate", ipa: "ts", aspirated: false },
  c: { label: "c", kind: "affricate", ipa: "ts", aspirated: true },
  s: { label: "s", kind: "fricative", ipa: "s" },
  y: { label: "y", kind: "sonorant", ipa: "j" },
  w: { label: "w", kind: "sonorant", ipa: "w" },
  a: { label: "a", kind: "zero", ipa: "a", isZero: true },
  e: { label: "e", kind: "zero", ipa: "ɤ", isZero: true },
  o: { label: "o", kind: "zero", ipa: "ɔ", isZero: true },
  i: { label: "i", kind: "zero", ipa: "i" },
  u: { label: "u", kind: "zero", ipa: "u" },
  v: { label: "ü", kind: "zero", ipa: "y" },
};

function formatFinal(fin: string): string {
  return fin === "v" ? "ü" : fin === "ve" ? "üe" : fin;
}

export function rowsForScheme(scheme: InputSchemeId): readonly (readonly string[])[] {
  return scheme === "ms" ? MS_ROWS : QWERTY_ROWS;
}

export function initialSpecForScheme(scheme: InputSchemeId, key: string): SchemeInitialSpec | null {
  const k = key.toLowerCase();
  if (scheme === "ms") return MS_INITIALS[k] ?? null;
  return XIAOHE_INITIALS[k] ?? null;
}

export interface SchemeKeyCap {
  key: string;
  upper: string;
  initialLabel: string;
  finalLabel: string;
  isDigraph: boolean;
  isZeroStarter: boolean;
  isFinalOnly: boolean;
}

export function keyInfoForScheme(scheme: InputSchemeId, key: string): SchemeKeyCap {
  const k = key.toLowerCase();
  const upper = k === ";" ? ";" : k.toUpperCase();
  if (scheme === "quanpin") {
    const q = QUANPIN_INITIALS[k];
    return {
      key: k,
      upper,
      initialLabel: q?.isZero ? "零声" : "",
      finalLabel: q ? (k === "v" ? "ü" : k) : "",
      isDigraph: false,
      isZeroStarter: Boolean(q?.isZero),
      isFinalOnly: false,
    };
  }
  const ini = initialSpecForScheme(scheme, k);
  const finals = scheme === "xiaohe" ? XIAOHE_FINALS[k] : scheme === "ziranma" ? ZIRANMA_FINALS[k] : MS_FINALS[k];
  return {
    key: k,
    upper,
    initialLabel: ini?.label ?? "",
    finalLabel: (finals ?? []).map(formatFinal).join(" / "),
    isDigraph: Boolean(ini?.isDigraph),
    isZeroStarter: Boolean(ini?.isZeroStarter),
    isFinalOnly: Boolean(ini?.isFinalOnly),
  };
}

export function resolveShuangpin(
  scheme: ShuangpinSchemeId,
  rawK1: string,
  rawK2: string,
): ResolvedXiaohe | null {
  if (scheme === "xiaohe") return resolveXiaohe(rawK1, rawK2);

  const k1 = rawK1.toLowerCase();
  const k2 = rawK2.toLowerCase();
  const iniSpec = initialSpecForScheme(scheme, k1);
  const finalsTable = scheme === "ziranma" ? ZIRANMA_FINALS : MS_FINALS;
  const finCandidates = finalsTable[k2];
  if (!iniSpec || iniSpec.isFinalOnly || !finCandidates) return null;

  if (iniSpec.isZeroStarter) {
    const officialMap = scheme === "ziranma" ? ZIRANMA_ZERO_OFFICIAL : MS_ZERO_OFFICIAL;
    const aliasMap = scheme === "ziranma" ? ZIRANMA_ZERO_ALIAS : MS_ZERO_ALIAS;
    const official = officialMap[k1]?.[k2];
    if (official && LEGAL_SYLLABLES.has(official)) {
      return { pinyin: official, initialDisplay: "零", finalDisplay: official, legal: true };
    }
    const alias = aliasMap[k1]?.[k2];
    if (alias && LEGAL_SYLLABLES.has(alias)) {
      return { pinyin: alias, initialDisplay: "零", finalDisplay: alias, legal: true, isAlias: true };
    }
    return {
      pinyin: `${k1}${k2}`,
      initialDisplay: "零",
      finalDisplay: finCandidates.map(formatFinal).join("/"),
      legal: false,
    };
  }

  for (const fin of finCandidates) {
    const candidate = `${iniSpec.initial}${fin}`;
    if (LEGAL_SYLLABLES.has(candidate)) {
      return {
        pinyin: candidate,
        initialDisplay: iniSpec.initial,
        finalDisplay: formatFinal(fin),
        legal: true,
      };
    }
  }

  return {
    pinyin: `${iniSpec.initial}${finCandidates[0]}`,
    initialDisplay: iniSpec.initial,
    finalDisplay: finCandidates.map(formatFinal).join("/"),
    legal: false,
  };
}

export function validFinalsForScheme(
  scheme: ShuangpinSchemeId,
  rawK1: string,
): Map<string, ValidFinalMatch> {
  const k1 = rawK1.toLowerCase();
  const out = new Map<string, ValidFinalMatch>();
  for (const k2 of rowsForScheme(scheme).flat()) {
    const res = resolveShuangpin(scheme, k1, k2);
    if (res?.legal) {
      out.set(k2, { pinyin: res.pinyin, finalDisplay: res.finalDisplay, isAlias: res.isAlias });
    }
  }
  return out;
}

// ---- Quanpin incremental prefix tables ----

const ALL_SYLLABLES = [...LEGAL_SYLLABLES];

export const QUANPIN_PREFIXES: ReadonlySet<string> = (() => {
  const set = new Set<string>();
  for (const syl of ALL_SYLLABLES) {
    for (let i = 1; i <= syl.length; i++) {
      set.add(syl.slice(0, i));
    }
  }
  set.add("zh");
  set.add("ch");
  set.add("sh");
  return set;
})();

export const QUANPIN_MAXIMAL: ReadonlySet<string> = (() => {
  const set = new Set<string>();
  for (const syl of ALL_SYLLABLES) {
    const hasExtension = ALL_SYLLABLES.some((other) => other.length > syl.length && other.startsWith(syl));
    if (!hasExtension) set.add(syl);
  }
  return set;
})();

export interface QuanpinNextMatch {
  nextBuffer: string;
  legal: boolean;
  maximal: boolean;
}

export function validNextLettersQuanpin(buffer: string): Map<string, QuanpinNextMatch> {
  const out = new Map<string, QuanpinNextMatch>();
  for (const ch of QWERTY_ROWS.flat()) {
    const next = `${buffer}${ch}`;
    if (QUANPIN_PREFIXES.has(next)) {
      out.set(ch, {
        nextBuffer: next,
        legal: LEGAL_SYLLABLES.has(next),
        maximal: QUANPIN_MAXIMAL.has(next),
      });
    }
  }
  return out;
}

export function quanpinPreviewInitial(buffer: string): InitialSpec | null {
  if (!buffer) return null;
  if (buffer === "zh" || buffer === "ch" || buffer === "sh") {
    const key = buffer === "zh" ? "v" : buffer === "ch" ? "i" : "u";
    return XIAOHE_INITIALS[key] ?? null;
  }
  if (buffer.length === 1) {
    if (buffer === "u" || buffer === "i" || buffer === "v") return null;
    return XIAOHE_INITIALS[buffer] ?? null;
  }
  return null;
}

export function codeToSchemeKey(code: string, scheme: InputSchemeId): string | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (scheme === "ms" && code === "Semicolon") return ";";
  return null;
}

export function schemeKeyToCode(key: string): string {
  return key === ";" ? "Semicolon" : `Key${key.toUpperCase()}`;
}
