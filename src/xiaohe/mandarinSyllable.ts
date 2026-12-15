/**
 * Resolves bare Mandarin pinyin syllables (including single-letter `a`, `e`, `o`)
 * into Chimera `Syllable` structs via Chimera's WASM Mandarin front end.
 */
import { lyricsToSyllables, type Syllable } from "../wasm/engine.ts";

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
