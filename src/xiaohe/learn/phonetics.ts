import {
  type BodyMix,
  type Segment,
  fetchGzText,
  EnglishG2P,
  lyricsToSyllables,
  tokenizeIpa,
  planUtterance,
} from "../../wasm/engine.ts";
import { getJyutpingList, jyutpingToIPA } from "to-jyutping";
export type Unit = {
  word: string;
  id: number;
  ipa: string;
  keys: string[];
  segments: Segment[];
  stress?: number;
  weak?: boolean;
  split?: number;
  jyut?: string;
  tone?: number;
  checked?: boolean;
};
export const reverse = new Map<string, string[]>();
const known = new Set<string>();
export const on: Record<string, string> = {
  A: "ŋ",
  B: "b",
  C: "tʃ",
  D: "d",
  E: "ʒ",
  F: "f",
  G: "ɡ",
  H: "h",
  I: "st",
  J: "dʒ",
  K: "k",
  L: "l",
  M: "m",
  N: "n",
  O: "",
  P: "p",
  Q: "θ",
  R: "ɹ",
  S: "s",
  T: "t",
  U: "ð",
  V: "v",
  W: "w",
  X: "ʃ",
  Y: "j",
  Z: "z",
};
export const rh: Record<string, string> = {
  A: "æ",
  B: "ɔ",
  C: "aɪs",
  D: "id",
  E: "ɛ",
  F: "ə",
  G: "ʊ",
  H: "eɪ",
  I: "aɪ",
  J: "ɪ",
  K: "aɪk",
  L: "ɛl",
  M: "æm",
  N: "ɪn",
  O: "oʊ",
  P: "ɔɪ",
  Q: "ɑ",
  R: "ɝ",
  S: "i",
  T: "it",
  U: "u",
  V: "ʌ",
  W: "aʊ",
  X: "ɪŋ",
  Y: "ən",
  Z: "æŋ",
};
Object.assign(on, { 1: "kɹ", 2: "bɹ", 3: "ɡɹ", 4: "kl", 5: "tɹ", 6: "sk", 7: "fl", 8: "sp", 9: "bl", 0: "pɹ" });
Object.assign(rh, {
  1: "æn",
  2: "iz",
  3: "ɪl",
  4: "ʌn",
  5: "ɛn",
  6: "in",
  7: "oʊz",
  8: "ɔɹ",
  9: "aɪl",
  0: "eɪn",
});
Object.assign(rh, { ";": "ɚ", ",": "əm", ".": "əl", "/": "" });
const fix = (s: string) => s.replaceAll("g", "ɡ");
const priority = new Set(
  "i a to you the and in is it he she me them our us are that this those what we here hear be bee there their they your for four or at not no know now on how hello hi do so good morning nice meet thanks day bye yes like night knight right write see sea one won two too tea time word world read red new can tell name say speak english love my have help need want live very well computer go eat learn light knew think dear deer flower flour".split(
    " ",
  ),
);
function add(ipa: string, w: string) {
  if (!ipa) return;
  if (!reverse.has(ipa)) reverse.set(ipa, []);
  const ar = reverse.get(ipa)!;
  if (!ar.includes(w)) priority.has(w) ? ar.unshift(w) : ar.push(w);
}
let loading: Promise<void> | undefined;
export function loadWords() {
  return (loading ??= fetchGzText("./data/cmudict.txt.gz")
    .then(indexWords)
    .catch((err) => {
      loading = undefined;
      throw err;
    }));
}
export function indexWords(text: string) {
  new EnglishG2P().setDictionaryText(text);
  const ph: Record<string, string> = {
    AA: "ɑ",
    AE: "æ",
    AH: "ʌ",
    AO: "ɔ",
    AW: "aʊ",
    AY: "aɪ",
    B: "b",
    CH: "tʃ",
    D: "d",
    DH: "ð",
    EH: "ɛ",
    ER: "ɝ",
    EY: "eɪ",
    F: "f",
    G: "ɡ",
    HH: "h",
    IH: "ɪ",
    IY: "i",
    JH: "dʒ",
    K: "k",
    L: "l",
    M: "m",
    N: "n",
    NG: "ŋ",
    OW: "oʊ",
    OY: "ɔɪ",
    P: "p",
    R: "ɹ",
    S: "s",
    SH: "ʃ",
    T: "t",
    TH: "θ",
    UH: "ʊ",
    UW: "u",
    V: "v",
    W: "w",
    Y: "j",
    Z: "z",
    ZH: "ʒ",
    ER0: "ɚ",
    AH0: "ə",
  };
  for (const l of text.trim().split("\n")) {
    const [w, p] = l.split("\t");
    if (!p) continue;
    known.add(w);
    add(
      p
        .trim()
        .split(/ +/)
        .map((k) => ph[k] || ph[k.replace(/[012]$/, "")])
        .join(""),
      w,
    );
  }
  for (const [w, ipa] of Object.entries({
    close: "kloʊz",
    lead: "lid",
    live: "lɪv",
    wind: "wɪnd",
    wound: "wund",
    read: "ɹid",
    to: "tə",
    the: "ði",
    a: "eɪ",
    and: "ænd",
    of: "əv",
    for: "fɚ",
    can: "kən",
    you: "jə",
    was: "wəz",
    "i'm": "aɪm",
    there: "ðɛɹ",
    their: "ðɛɹ",
    are: "ɑɹ",
  }))
    add(ipa, w);
}
function splitKeys(sound: string, table: Record<string, string>) {
  const entries = Object.entries(table)
    .filter(([k, v]) => v)
    .sort((a, b) => b[1].length - a[1].length);
  const result = [];
  while (sound) {
    const pair = entries.find(([k, v]) => sound.startsWith(v));
    if (!pair) throw Error("暂时无法编码音素 " + sound);
    result.push(pair[0]);
    sound = sound.slice(pair[1].length);
  }
  return result;
}
export function englishUnits(text: string): Unit[] {
  const clean = text.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[’‘]/g, "'").toLowerCase();
  if (/[^a-z\s\p{P}]/u.test(clean)) throw Error("请输入英文，数字请写成英文单词");
  const words = clean.match(/[a-z]+(?:'[a-z]+)*/g) || [];
  const units = [];
  for (let [id, w] of words.entries()) {
    const raw = lyricsToSyllables(w, "en");
    if (!raw.length) {
      const segments = new EnglishG2P().word(w, false);
      if (!segments.length) throw Error("无法解析 " + w + "，请换一种拼写");
      raw.push({
        text: w,
        wordEnd: true,
        phraseEnd: false,
        onset: segments,
        nucleus: { ipa: "", stress: 0 },
        coda: [],
      });
    }

    for (const syl of raw) {
      const onset = fix(syl.onset.map((x) => x.ipa).join(""));
      const vowel = fix(syl.nucleus.ipa),
        coda = fix(syl.coda.map((x) => x.ipa).join(""));
      const left = onset ? splitKeys(onset, on) : ["O"];
      const rhyme = vowel + coda;
      const vowelKey = !vowel
        ? "/"
        : Object.keys(rh)
            .filter((k) => rhyme.startsWith(rh[k]))
            .sort((a, b) => rh[b].length - rh[a].length)[0];
      if (!vowelKey) throw Error("暂时无法表示 " + rhyme);
      const right = splitKeys(rhyme.slice(rh[vowelKey].length), on);
      const keys = [...left.map((k, i) => (i ? "⇧" + k : k)), vowelKey, ...right.map((k) => "⇧" + k)];
      units.push({
        word: w,
        id,
        ipa: onset + rhyme,
        stress: syl.nucleus.stress,
        weak: !known.has(w),
        keys,
        split: left.length,
        segments: vowel ? [...syl.onset, syl.nucleus, ...syl.coda] : syl.onset,
      });
    }
  }
  return units;
}
export function cantonUnit(input: string, word = input, id = 0): Unit {
  const jyut = input.toLowerCase();
  const ipa = jyutpingToIPA(jyut);
  if (!ipa || ipa === "NaN" || !/^[a-z]+[1-6]$/.test(jyut) || /[ptk][245]$/.test(jyut))
    throw Error("请检查粤拼和声调 " + input + "，例如 nei5 hou2");
  const tone = Number(jyut.at(-1));
  const normalized = ipa
    .replace(/[˥˦˧˨˩̯̩̑̍̚͡]/gu, "")
    .replaceAll("ʷ", "w")
    .replaceAll("ɵ", "ø");
  const segments = tokenizeIpa(normalized);
  if (!segments.length) throw Error("暂时无法发音 " + jyut);
  const checked = /[ptk][136]$/.test(jyut);
  if (/^(ng|m)[1-6]$/.test(jyut)) segments[0].dur = 0.23;
  else
    for (const s of segments)
      if (/^[aeiouɑɔɛɐœøyɪʊ]$/.test(s.ipa))
        s.dur = checked ? 0.111 : normalized.includes("ː") ? 0.202 : segments.length > 2 ? 0.108 : 0.17;
  if (checked) segments.at(-1)!.dur = 0.059;
  return { word, id, ipa, jyut, keys: [...jyut.toUpperCase()], tone, checked, segments };
}
export function cantonUnits(text: string): Unit[] {
  const out = [];
  for (const token of text
    .normalize("NFKC")
    .toLowerCase()
    .match(/[\p{Script=Han}]+|[a-z]+[1-6]?|[^\s\p{P}]/gu) || []) {
    if (/\p{Script=Han}/u.test(token)) {
      for (const [ch, pron] of getJyutpingList(token)) {
        if (!pron) throw Error("没有查到「" + ch + "」，可直接改为带调粤拼");
        for (const v of pron.split(/\s+/)) out.push(cantonUnit(v, ch, out.length));
      }
    } else out.push(cantonUnit(token, token, out.length));
  }
  return out;
}
export function utter(u: Unit, body: BodyMix, rate = 1) {
  // The Mandarin tone IDs do not encode Cantonese contours. Replace only pitch gestures.
  const p = planUtterance(u.segments, {
    t0: -0.015,
    body,
    rate,
    f0: 154,
    englishSpeech: !u.tone,
    intonation: "flat",
  });
  if (u.tone) {
    const [lo, hi] = [[], [205, 205], [154, 207], [157, 157], [136, 104], [116, 160], [132, 132]][u.tone];
    p.gestures = p.gestures.filter((g) => g.targets.f0 === undefined);
    const span = p.end - (u.checked ? 0.06 : 0);
    const count = hi === lo ? 1 : 5;
    for (let i = 0; i < count; i++)
      p.gestures.push({
        t0: (i * span) / count,
        t1: ((i + 1) * span) / count,
        rampIn: 0.035,
        rampOut: 0.035,
        strength: 1,
        targets: { f0: lo + ((hi - lo) * i) / Math.max(1, count - 1) },
        label: "pitch",
      });
  }
  return p;
}
