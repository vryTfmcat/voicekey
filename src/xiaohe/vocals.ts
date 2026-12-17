import { useEffect, useMemo, useState } from "react";
import { toHiragana } from "wanakana";
import { DEMO_SONGS, EnglishG2P, lyricsToSyllables, type Syllable } from "../wasm/engine.ts";
import { DEFAULT_LYRICS, SONGS, type Melody } from "./melody.ts";

export const languages = { zh: "普通话", en: "英语", ko: "韩语", ja: "日语" };
export type SingingLanguage = keyof typeof languages;
export const examples = { zh: DEFAULT_LYRICS, en: "Hello how are you", ko: "안녕하세요", ja: "ありがとう" };
export const guidance = {
  zh: "汉字或带调拼音", en: "按英语音节演唱", ko: "输入韩文，每个音节块一音", ja: "假名或罗马音，每拍一音",
};
const filler = { zh: "啦", en: "la", ko: "라", ja: "ら" };
const english = new EnglishG2P();

// CHIMERA routes kana and Hangul by script. Keep Han out of these routes:
// otherwise the Mandarin dictionary can silently sing Japanese kanji in Mandarin.
export function parseVocals(raw: string, language: SingingLanguage): { syllables: Syllable[]; message: string } {
  let text = raw.trim();
  if (language === "ja") text = text.normalize("NFKC").replace(/[a-zA-Z']+/g, token => toHiragana(token));
  const letters = text.replace(/[^\p{L}\p{N}]/gu, "");
  const invalid = language === "ja" ? /[^\p{Script=Hiragana}\p{Script=Katakana}ー]/u.test(letters)
    : language === "ko" ? /[^\p{Script=Hangul}]/u.test(letters)
    : language === "en" && /[^\p{Script=Latin}]/u.test(letters);
  if (invalid) return { syllables: [], message: language === "ja" ? "请将汉字换为假名，或检查罗马音拼写" :
    language === "ko" ? "请输入韩文音节块" : "请输入英文单词" };
  const syllables = lyricsToSyllables(text, language === "zh" ? "zh" : "en");
  return { syllables, message: syllables.length ? "" : "请输入可演唱的歌词" };
}

export function useVocals(raw: string, language: SingingLanguage, ready: boolean, fill = false) {
  const [dict, setDict] = useState(english.loaded ? "ready" : "idle");
  useEffect(() => {
    if (language !== "en" || english.loaded) return;
    let active = true;
    void english.load("./data/cmudict.txt.gz").then(
      () => { if (active) setDict("ready"); },
      () => { if (active) setDict("fallback"); },
    );
    return () => { active = false; };
  }, [language]);
  return useMemo(() => {
    if ((language === "zh" && !ready) || (language === "en" && !english.loaded && dict === "idle"))
      return { syllables: [], message: "正在加载本地词典" };
    const result = parseVocals(fill && !raw.trim() ? filler[language] : raw, language);
    if (language === "en" && !english.loaded && result.syllables.length) result.message = "词典不可用，已使用拼读规则";
    return result;
  }, [language, raw, ready, dict, fill]);
}

export function phones(s: Syllable) {
  return [...s.onset, s.nucleus, ...s.coda].map(seg => seg.ipa).join("");
}

type Score = { bpm: number; lyrics: string; notes: [number, number][] };
function tune(title: string, language: SingingLanguage, score: Score): Melody {
  let at = 0;
  const notes = score.notes.map(([midi, beats]) => {
    const note = { midi, at, duration: beats * 60 / score.bpm };
    at += note.duration;
    return note;
  });
  return { title, language, bpm: score.bpm, lyrics: score.lyrics, notes };
}

// Traditional Bonjo Arirang. Adapted from CHIMERA PR #243 (MIT).
const arirang: Score = {
  bpm: 96,
  lyrics: "아리랑 아리랑 아라리 - 요, 아리랑 고개로 - 넘어간다. 나를 버리고 가시는 님은, 십리도 못가서 - 발병난다.",
  notes: [
    [60, 1.5], [62, 0.5], [60, 1], [65, 1.5], [67, 0.5], [65, 1], [69, 1],
    [67, 1], [65, 0.5], [62, 0.5], [60, 3], [65, 1.5], [67, 0.5], [65, 1],
    [69, 1], [65, 1], [62, 0.5], [60, 0.5], [65, 1.5], [67, 0.5], [65, 1],
    [65, 3], [72, 2], [72, 1], [72, 1], [69, 1], [67, 1], [69, 1],
    [67, 1], [65, 1], [60, 2], [62, 1], [65, 1.5], [67, 0.5], [65, 1],
    [69, 1], [65, 1], [62, 0.5], [60, 0.5], [65, 1.5], [67, 0.5], [65, 1],
    [65, 3],
  ],
};

export const librarySongs = [
  ...SONGS,
  tune("Twinkle, twinkle · 英语", "en", DEMO_SONGS.find(s => s.name === "Twinkle, twinkle")!),
  tune("아리랑 · 韩语", "ko", arirang),
  tune("さくら さくら · 日语", "ja", DEMO_SONGS.find(s => s.name === "さくら さくら")!),
];
