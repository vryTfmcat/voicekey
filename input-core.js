const VOWELS = ['āáǎà', 'ēéěè', 'īíǐì', 'ōóǒò', 'ūúǔù', 'ǖǘǚǜ'];

function baseLetter(c) {
  const i = VOWELS.findIndex((group) => group.includes(c));
  return i < 0 ? (c === 'ü' ? 'v' : c) : 'aeiouv'[i];
}

function singleVowelSegments(letter, tone) {
  const l = letter.toLowerCase();
  const ipa = l === 'a' ? 'a' : l === 'o' ? 'u̠ɔ' : tone === 5 ? 'ə' : 'ɤ';
  return [
    { ipa: 'ʔ' },
    { ipa, tone, stress: tone === 5 ? 0 : 1, wordEnd: true },
  ];
}

const STANDALONE_VOWEL_RE = /(?:^|(?<=[\s，,。.!！?？、;；]))([aeo])([1-5])(?=$|[\s，,。.!！?？、;；])/i;
const PHRASE_DELIM_RE = /([，,。.!！?？、;；\n])/;

export function createInputParser({ legalSyllables, resolveXiaohe }) {
  function splitWord(word, isDouble) {
    const paths = Array(word.length + 1);
    paths[word.length] = [];
    for (let i = word.length - 1; i >= 0; i--) {
      for (let n = isDouble ? 2 : 6; n >= (isDouble ? 2 : 1); n--) {
        const tail = paths[i + n];
        if (!tail) continue;
        const part = word.slice(i, i + n);
        const marked = [...part]
          .map((c) => VOWELS.find((g) => g.includes(c))?.indexOf(c))
          .filter((x) => x != null && x >= 0);
        if (marked.length > 1) continue;
        let syllable = [...part].map(baseLetter).join('');
        if (isDouble) {
          if (syllable.length !== 2) continue;
          const result = resolveXiaohe(syllable[0], syllable[1]);
          if (!result?.legal) continue;
          syllable = result.pinyin;
        } else if (!legalSyllables.has(syllable)) {
          continue;
        }
        if (!paths[i] || tail.length + 1 < paths[i].length) {
          paths[i] = [{ syllable, tone: marked.length ? marked[0] + 1 : 0 }, ...tail];
        }
      }
    }
    if (!paths[0]) throw Error('请检查音节「' + word + '」，可用空格分开。');
    return paths[0];
  }

  function parse(text, mode, mapping) {
    const raw = text.trim().normalize('NFC');
    if (!raw) throw Error('先输入想说的话。');

    if (mode === 'symbol') {
      const keys = [...mapping.keys()].sort((a, b) => b.length - a.length);
      const words = [];
      let i = 0;
      while (i < raw.length) {
        if (/\s/u.test(raw[i])) {
          i += 1;
          continue;
        }
        const matched = keys.find((k) => raw.startsWith(k, i));
        if (matched) {
          words.push(mapping.get(matched));
          i += matched.length;
        } else {
          const ch = Array.from(raw.slice(i))[0];
          throw Error('请先设置「' + ch + '」的读音。');
        }
      }
      if (!words.length) throw Error('先输入想说的话。');
      if (words.join(' ').length > 240) throw Error('请分成短句。');
      return { text: words.join(' '), display: raw };
    }

    if (mode === 'han' || mode === 'ipa') {
      return { text: raw, display: raw, ipa: mode === 'ipa' };
    }

    const items = [];
    let defaults = 0;
    const tokens = raw.toLowerCase().match(/[a-züāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]+[1-5]?|[^\s'’]/gu) || [];
    for (const token of tokens) {
      if (/^[，,。.!！?？、;；]$/u.test(token)) {
        items.push(token);
        continue;
      }
      const number = Number(token.at(-1)) || 0;
      const parts = splitWord(number ? token.slice(0, -1) : token, mode === 'double');
      if (number) parts.at(-1).tone = number;
      for (const { syllable, tone } of parts) {
        if (!tone) defaults++;
        items.push(syllable + (tone || 1));
      }
    }
    if (!items.some((s) => /[1-5]$/.test(s))) throw Error('请补充音节。');
    return { text: items.join(' '), display: items.join(' '), defaults };
  }

  /**
   * Build Mandarin phrases, handling standalone single-letter toned syllables (`a1..5`, `e1..5`, `o1..5`)
   * that Chimera's `Pinyin::claims` ignores because of its 2-letter English protection.
   */
  function buildMandarinPhrases(text, mandarinPhrasesFn) {
    if (!STANDALONE_VOWEL_RE.test(text)) {
      const joined = text.replace(/([1-5]) +(?=[a-z]+[1-5])/gi, '$1');
      return mandarinPhrasesFn(joined);
    }

    const parts = text.split(PHRASE_DELIM_RE);
    const phrases = [];
    for (let i = 0; i < parts.length; i += 2) {
      const chunk = (parts[i] || '').trim();
      const delim = parts[i + 1] || '';
      if (!chunk) continue;

      const segments = [];
      const words = [];
      let pendingRun = [];

      const flushRun = () => {
        if (!pendingRun.length) return;
        const runText = pendingRun.join(' ').replace(/([1-5]) +(?=[a-z]+[1-5])/gi, '$1');
        pendingRun = [];
        for (const p of mandarinPhrasesFn(runText)) {
          segments.push(...p.segments);
          if (p.words) words.push(...p.words);
        }
      };

      for (const tok of chunk.split(/\s+/)) {
        const m = /^([aeo])([1-5])$/i.exec(tok);
        if (m) {
          flushRun();
          const tone = Number(m[2]);
          segments.push(...singleVowelSegments(m[1], tone));
          words.push(tok.toLowerCase());
        } else {
          pendingRun.push(tok);
        }
      }
      flushRun();

      if (segments.length) {
        phrases.push({
          segments,
          words,
          intonation: delim === '？' || delim === '?' ? 'question' : 'statement',
          pause: /[,，、;；]/.test(delim) ? 0.18 : 0.35,
        });
      }
    }
    return phrases;
  }

  return { parse, buildMandarinPhrases };
}
