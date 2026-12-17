/**
 * Resolves bare Mandarin pinyin syllables (including single-letter `a`, `e`, `o`)
 * into Chimera `Syllable` structs via Chimera's WASM Mandarin front end.
 */
import { lyricsToSyllables, mandarinPhrases, type Phrase, type Syllable } from "../wasm/engine.ts";

const SINGLE_VOWEL_MANDARIN: Readonly<Record<string, string>> = {
  a: "a",
  e: "ɤ",
  o: "u̠ɔ",
};

/**
 * Resolve a bare Mandarin pinyin syllable (without tone digit) into a Chimera `Syllable`.
 * Single-letter syllables (`a`, `e`, `o`) are constructed directly to match `mandarin.rs`,
 * because `Pinyin::claims` ignores 1-letter words to avoid hijacking English `"a"`.
 */
export function resolveMandarinSyllable(pinyin: string): Syllable | null {
  if (pinyin === "m" || pinyin === "n") {
    return { text: pinyin, onset: [], nucleus: { ipa: pinyin }, coda: [], wordEnd: true, phraseEnd: false };
  }
  const vowelIpa = SINGLE_VOWEL_MANDARIN[pinyin];
  if (vowelIpa) {
    return {
      text: pinyin,
      onset: [{ ipa: "ʔ" }],
      nucleus: { ipa: vowelIpa },
      coda: [],
      wordEnd: true,
      phraseEnd: false,
      closing: 0.2,
      onsetShare: 0.55,
    };
  }
  const rawSyl = lyricsToSyllables(`${pinyin}1`, "zh")[0];
  return rawSyl ? structuredClone(rawSyl) : null;
}

/** One-letter input would otherwise be claimed by the Latin text front end. */
export function spokenPhrases(pinyin: string, tone: number): Phrase[] {
  const vowel = SINGLE_VOWEL_MANDARIN[pinyin];
  const nasal = pinyin === "m" || pinyin === "n";
  if (!nasal && !vowel) return mandarinPhrases(pinyin + tone);
  const ipa = nasal ? pinyin : pinyin === "e" && tone === 5 ? "ə" : vowel;
  return [{
    words: [pinyin + tone], intonation: "statement", pause: 0.25,
    segments: [
      ...(nasal ? [] : [{ ipa: "ʔ" }]),
      { ipa, tone, stress: tone === 5 ? 0 : 1, wordEnd: true },
    ],
  }];
}
