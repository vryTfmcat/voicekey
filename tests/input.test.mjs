import assert from 'node:assert/strict';
import { describe, test } from 'bun:test';
import { LEGAL_SYLLABLES, resolveXiaohe } from '../src/xiaohe/layout.ts';
import { createInputParser } from '../input-core.js';

const { parse, buildMandarinPhrases } = createInputParser({
  legalSyllables: LEGAL_SYLLABLES,
  resolveXiaohe,
});

describe('个人说话键盘 input-core', () => {
  test('parses han and ipa directly', () => {
    assert.deepEqual(parse('  你好，世界！ ', 'han', new Map()), {
      text: '你好，世界！',
      display: '你好，世界！',
      ipa: false,
    });
    assert.deepEqual(parse('ni / hau', 'ipa', new Map()), {
      text: 'ni / hau',
      display: 'ni / hau',
      ipa: true,
    });
  });

  test('parses full pinyin including tones, marks, ü, and single-vowel e4', () => {
    assert.equal(parse('ma1 ma2 ma3 ma4 ma5', 'full', new Map()).text, 'ma1 ma2 ma3 ma4 ma5');
    assert.equal(parse('nǐhǎo', 'full', new Map()).text, 'ni3 hao3');
    assert.equal(parse('lü4', 'full', new Map()).text, 'lv4');
    assert.equal(parse('xi1 an1', 'full', new Map()).text, 'xi1 an1');
    assert.equal(parse('e4', 'full', new Map()).text, 'e4');
    assert.equal(parse('nihao', 'full', new Map()).defaults, 2);
  });

  test('parses Xiaohe double pinyin including digraphs and zero-initial doubles', () => {
    assert.equal(parse('NI3 HC3', 'double', new Map()).text, 'ni3 hao3');
    assert.equal(parse('UO1 HX4', 'double', new Map()).text, 'shuo1 hua4');
    assert.equal(parse('AA1 EE4 OO2', 'double', new Map()).text, 'a1 e4 o2');
  });

  test('supports multi-codepoint and single-codepoint symbol mappings', () => {
    const map = new Map([
      ['◉', '你好'],
      ['👋🏻', '再见'],
      ['AB', '甲乙'],
    ]);
    assert.equal(parse('◉ 👋🏻 AB', 'symbol', map).text, '你好 再见 甲乙');
    assert.throws(() => parse('◉ ❓', 'symbol', map), /请先设置「❓」的读音/);
  });

  test('buildMandarinPhrases preserves standalone a/e/o toned syllables', () => {
    const mockCalls = [];
    const mockMandarin = (txt) => {
      mockCalls.push(txt);
      return [{ segments: [{ ipa: 'n' }, { ipa: 'i', tone: 3, stress: 1, wordEnd: true }], words: [txt], intonation: 'statement', pause: 0.35 }];
    };

    const solo = buildMandarinPhrases('e4', mockMandarin);
    assert.equal(mockCalls.length, 0);
    assert.equal(solo.length, 1);
    assert.deepEqual(solo[0].segments, [
      { ipa: 'ʔ' },
      { ipa: 'ɤ', tone: 4, stress: 1, wordEnd: true },
    ]);

    const mixed = buildMandarinPhrases('ni3 hao3 e4 ？', mockMandarin);
    assert.deepEqual(mockCalls, ['ni3hao3']);
    assert.equal(mixed.length, 1);
    assert.equal(mixed[0].intonation, 'question');
    assert.equal(mixed[0].segments.at(-1).ipa, 'ɤ');
    assert.equal(mixed[0].segments.at(-1).tone, 4);
  });
});
