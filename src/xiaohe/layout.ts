/**
 * Standard Xiaohe Shuangpin (小鹤双拼) layout, initial/final mapping, and legal Mandarin syllable
 * resolver matching Chimera's Mandarin front end (`crates/chimera/src/phonetics/mandarin.rs`).
 */

export const QWERTY_ROWS: readonly (readonly string[])[] = [
  ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
  ["a", "s", "d", "f", "g", "h", "j", "k", "l"],
  ["z", "x", "c", "v", "b", "n", "m"],
];

export type InitialKind = "fricative" | "sonorant" | "stop" | "affricate" | "zero";

export interface InitialSpec {
  key: string;
  /** Pinyin initial ("b", "sh", ...) or "" for zero-initial starters (a/e/o) */
  initial: string;
  /** Label drawn on the keycap */
  label: string;
  kind: InitialKind;
  /** Representative IPA symbol for Key 1 preview */
  ipa: string;
  /** Aspiration flag for stops and affricates */
  aspirated?: boolean;
  /** Whether this key is a special Xiaohe digraph (u->sh, i->ch, v->zh) */
  isDigraph?: boolean;
  /** Whether this key starts a zero-initial syllable (a, e, o) */
  isZeroStarter?: boolean;
}

export const INITIALS: Readonly<Record<string, InitialSpec>> = {
  q: { key: "q", initial: "q", label: "q", kind: "affricate", ipa: "tɕ", aspirated: true },
  w: { key: "w", initial: "w", label: "w", kind: "sonorant", ipa: "w" },
  e: { key: "e", initial: "", label: "e·零", kind: "zero", ipa: "ɤ", isZeroStarter: true },
  r: { key: "r", initial: "r", label: "r", kind: "sonorant", ipa: "ɻ" },
  t: { key: "t", initial: "t", label: "t", kind: "stop", ipa: "t", aspirated: true },
  y: { key: "y", initial: "y", label: "y", kind: "sonorant", ipa: "j" },
  u: { key: "u", initial: "sh", label: "sh", kind: "fricative", ipa: "ʂ", isDigraph: true },
  i: { key: "i", initial: "ch", label: "ch", kind: "affricate", ipa: "tʂ", aspirated: true, isDigraph: true },
  o: { key: "o", initial: "", label: "o·零", kind: "zero", ipa: "ɔ", isZeroStarter: true },
  p: { key: "p", initial: "p", label: "p", kind: "stop", ipa: "p", aspirated: true },

  a: { key: "a", initial: "", label: "a·零", kind: "zero", ipa: "a", isZeroStarter: true },
  s: { key: "s", initial: "s", label: "s", kind: "fricative", ipa: "s" },
  d: { key: "d", initial: "d", label: "d", kind: "stop", ipa: "t", aspirated: false },
  f: { key: "f", initial: "f", label: "f", kind: "fricative", ipa: "f" },
  g: { key: "g", initial: "g", label: "g", kind: "stop", ipa: "k", aspirated: false },
  h: { key: "h", initial: "h", label: "h", kind: "fricative", ipa: "h" },
  j: { key: "j", initial: "j", label: "j", kind: "affricate", ipa: "tɕ", aspirated: false },
  k: { key: "k", initial: "k", label: "k", kind: "stop", ipa: "k", aspirated: true },
  l: { key: "l", initial: "l", label: "l", kind: "sonorant", ipa: "l" },

  z: { key: "z", initial: "z", label: "z", kind: "affricate", ipa: "ts", aspirated: false },
  x: { key: "x", initial: "x", label: "x", kind: "fricative", ipa: "ɕ" },
  c: { key: "c", initial: "c", label: "c", kind: "affricate", ipa: "ts", aspirated: true },
  v: { key: "v", initial: "zh", label: "zh", kind: "affricate", ipa: "tʂ", aspirated: false, isDigraph: true },
  b: { key: "b", initial: "b", label: "b", kind: "stop", ipa: "p", aspirated: false },
  n: { key: "n", initial: "n", label: "n", kind: "sonorant", ipa: "n" },
  m: { key: "m", initial: "m", label: "m", kind: "sonorant", ipa: "m" },
};

/** Exact Xiaohe Shuangpin finals mapped to each of the 26 keys. */
export const FINALS: Readonly<Record<string, readonly string[]>> = {
  q: ["iu"],
  w: ["ei"],
  e: ["e"],
  r: ["uan"],
  t: ["ue", "ve"],
  y: ["un"],
  u: ["u"],
  i: ["i"],
  o: ["uo", "o"],
  p: ["ie"],

  a: ["a"],
  s: ["ong", "iong"],
  d: ["ai"],
  f: ["en"],
  g: ["eng"],
  h: ["ang"],
  j: ["an"],
  k: ["ing", "uai"],
  l: ["iang", "uang"],

  z: ["ou"],
  x: ["ia", "ua"],
  c: ["ao"],
  v: ["ui", "v"],
  b: ["in"],
  n: ["iao"],
  m: ["ian"],
};

/** Official Xiaohe zero-initial two-key combinations. */
const ZERO_OFFICIAL: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  a: { a: "a", i: "ai", n: "an", o: "ao", h: "ang" },
  e: { e: "e", i: "ei", n: "en", g: "eng", r: "er" },
  o: { o: "o", u: "ou" },
};

/** Convenience aliases for zero-initial syllables when users press Key 2 by final position. */
const ZERO_ALIAS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  a: { d: "ai", j: "an", c: "ao" },
  e: { w: "ei", f: "en" },
  o: { z: "ou" },
};

/**
 * Exact Mandarin syllable inventory matching `SYLLABLES` in
 * `crates/chimera/src/phonetics/mandarin.rs`.
 */
export const LEGAL_SYLLABLES: ReadonlySet<string> = new Set([
  "a", "ai", "an", "ang", "ao", "ba", "bai", "ban", "bang", "bao", "bei", "ben", "beng", "bi",
  "bian", "biao", "bie", "bin", "bing", "bo", "bu", "ca", "cai", "can", "cang", "cao", "ce",
  "cen", "ceng", "cha", "chai", "chan", "chang", "chao", "che", "chen", "cheng", "chi", "chong",
  "chou", "chu", "chua", "chuai", "chuan", "chuang", "chui", "chun", "chuo", "ci", "cong", "cou",
  "cu", "cuan", "cui", "cun", "cuo", "da", "dai", "dan", "dang", "dao", "de", "dei", "den",
  "deng", "di", "dia", "dian", "diao", "die", "ding", "diu", "dong", "dou", "du", "duan", "dui",
  "dun", "duo", "e", "ei", "en", "eng", "er", "fa", "fan", "fang", "fei", "fen", "feng", "fiao",
  "fo", "fou", "fu", "ga", "gai", "gan", "gang", "gao", "ge", "gei", "gen", "geng", "gong", "gou",
  "gu", "gua", "guai", "guan", "guang", "gui", "gun", "guo", "ha", "hai", "han", "hang", "hao",
  "he", "hei", "hen", "heng", "hong", "hou", "hu", "hua", "huai", "huan", "huang", "hui", "hun",
  "huo", "ji", "jia", "jian", "jiang", "jiao", "jie", "jin", "jing", "jiong", "jiu", "ju", "juan",
  "jue", "jun", "ka", "kai", "kan", "kang", "kao", "ke", "ken", "keng", "kong", "kou", "ku",
  "kua", "kuai", "kuan", "kuang", "kui", "kun", "kuo", "la", "lai", "lan", "lang", "lao", "le",
  "lei", "leng", "li", "lia", "lian", "liang", "liao", "lie", "lin", "ling", "liu", "long", "lou",
  "lu", "luan", "lun", "luo", "lv", "lve", "m", "ma", "mai", "man", "mang", "mao", "me", "mei",
  "men", "meng", "mi", "mian", "miao", "mie", "min", "ming", "miu", "mo", "mou", "mu", "n", "na",
  "nai", "nan", "nang", "nao", "ne", "nei", "nen", "neng", "ni", "nian", "niang", "niao", "nie",
  "nin", "ning", "niu", "nong", "nou", "nu", "nuan", "nun", "nuo", "nv", "nve", "o", "ou", "pa",
  "pai", "pan", "pang", "pao", "pei", "pen", "peng", "pi", "pian", "piao", "pie", "pin", "ping",
  "po", "pou", "pu", "qi", "qia", "qian", "qiang", "qiao", "qie", "qin", "qing", "qiong", "qiu",
  "qu", "quan", "que", "qun", "ran", "rang", "rao", "re", "ren", "reng", "ri", "rong", "rou",
  "ru", "rua", "ruan", "rui", "run", "ruo", "sa", "sai", "san", "sang", "sao", "se", "sen",
  "seng", "sha", "shai", "shan", "shang", "shao", "she", "shei", "shen", "sheng", "shi", "shou",
  "shu", "shua", "shuai", "shuan", "shuang", "shui", "shun", "shuo", "si", "song", "sou", "su",
  "suan", "sui", "sun", "suo", "ta", "tai", "tan", "tang", "tao", "te", "teng", "ti", "tian",
  "tiao", "tie", "ting", "tong", "tou", "tu", "tuan", "tui", "tun", "tuo", "wa", "wai",
  "wan", "wang", "wei", "wen", "weng", "wo", "wu", "xi", "xia", "xian", "xiang", "xiao", "xie",
  "xin", "xing", "xiong", "xiu", "xu", "xuan", "xue", "xun", "ya", "yan", "yang", "yao", "ye",
  "yi", "yin", "ying", "yo", "yong", "you", "yu", "yuan", "yue", "yun", "za", "zai", "zan",
  "zang", "zao", "ze", "zei", "zen", "zeng", "zha", "zhai", "zhan", "zhang", "zhao", "zhe",
  "zhen", "zheng", "zhi", "zhong", "zhou", "zhu", "zhua", "zhuai", "zhuan", "zhuang", "zhui",
  "zhun", "zhuo", "zi", "zong", "zou", "zu", "zuan", "zui", "zun", "zuo",
]);

export interface KeyCapInfo {
  key: string;
  upper: string;
  initialLabel: string;
  finalLabel: string;
  isDigraph: boolean;
  isZeroStarter: boolean;
  kind: InitialKind;
}

export const KEY_INFO: Readonly<Record<string, KeyCapInfo>> = Object.fromEntries(
  QWERTY_ROWS.flat().map((key) => {
    const ini = INITIALS[key];
    const fins = FINALS[key];
    return [
      key,
      {
        key,
        upper: key.toUpperCase(),
        initialLabel: ini.label,
        finalLabel: fins.map((f) => (f === "v" ? "ü" : f === "ve" ? "üe" : f)).join(" / "),
        isDigraph: Boolean(ini.isDigraph),
        isZeroStarter: Boolean(ini.isZeroStarter),
        kind: ini.kind,
      },
    ];
  }),
);

export interface ResolvedXiaohe {
  pinyin: string;
  initialDisplay: string;
  finalDisplay: string;
  legal: boolean;
  isAlias?: boolean;
}

function formatFinal(fin: string): string {
  return fin === "v" ? "ü" : fin === "ve" ? "üe" : fin;
}

/** Resolve a two-key Xiaohe sequence (`k1` + `k2`) into a Mandarin syllable. */
export function resolveXiaohe(rawK1: string, rawK2: string): ResolvedXiaohe | null {
  const k1 = rawK1.toLowerCase();
  const k2 = rawK2.toLowerCase();
  const iniSpec = INITIALS[k1];
  const finCandidates = FINALS[k2];
  if (!iniSpec || !finCandidates) return null;

  if (iniSpec.isZeroStarter) {
    const official = ZERO_OFFICIAL[k1]?.[k2];
    if (official && LEGAL_SYLLABLES.has(official)) {
      return {
        pinyin: official,
        initialDisplay: "零",
        finalDisplay: official,
        legal: true,
      };
    }
    const alias = ZERO_ALIAS[k1]?.[k2];
    if (alias && LEGAL_SYLLABLES.has(alias)) {
      return {
        pinyin: alias,
        initialDisplay: "零",
        finalDisplay: alias,
        legal: true,
        isAlias: true,
      };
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

export interface ValidFinalMatch {
  pinyin: string;
  finalDisplay: string;
  isAlias?: boolean;
}

/** Return every valid Key 2 match for a given Key 1 (keyed by lowercase letter `a`..`z`). */
export function validFinalsFor(rawK1: string): Map<string, ValidFinalMatch> {
  const k1 = rawK1.toLowerCase();
  const out = new Map<string, ValidFinalMatch>();
  for (const k2 of QWERTY_ROWS.flat()) {
    const res = resolveXiaohe(k1, k2);
    if (res?.legal) {
      out.set(k2, { pinyin: res.pinyin, finalDisplay: res.finalDisplay, isAlias: res.isAlias });
    }
  }
  return out;
}

/** Map KeyboardEvent.code (`KeyA`..`KeyZ`) to lowercase letter `a`..`z`, immune to IME states. */
export function codeToLetter(code: string): string | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  return null;
}

export const KIND_ZH: Readonly<Record<InitialKind, string>> = {
  fricative: "擦音·持续气流",
  sonorant: "响音·浊声预备",
  stop: "塞音·闭塞蓄压",
  affricate: "塞擦音·闭塞蓄压",
  zero: "零声母",
};
