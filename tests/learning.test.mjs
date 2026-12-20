import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { initChimera } from '../src/wasm/chimera.ts';
import { lessons, cantoLessons, recordResult } from '../src/xiaohe/learn/lessons.ts';
import { MONOPHTHONGS, DIPHTHONGS, CONSONANTS, CONTRAST_SETS } from '../src/xiaohe/learn/ipaChartData.ts';

await initChimera(readFileSync(new URL('../src/wasm/chimera.wasm', import.meta.url)));
const { indexWords, englishUnits, cantonUnits, utter, reverse, on, rh } = await import('../src/xiaohe/learn/phonetics.ts');
const dictionary = gunzipSync(readFileSync(new URL('../public/data/cmudict.txt.gz', import.meta.url))).toString();
indexWords(dictionary);

test('the first lessons require two keys and the first five words all use the same rhyme', () => {
  for (const [i, lesson] of lessons.entries()) {
    for (const [word] of lesson.words) {
      const units = englishUnits(word);
      assert.ok(units.length);
      if (i < 3) assert.equal(units[0].keys.length, 2);
      if (!i) assert.equal(units[0].keys[1], 'S');
    }
  }
  assert.deepEqual(englishUnits('communication').map(u => u.keys.join('')), ['KF', 'M⇧YU', 'NF', 'KH', 'XY']);
  assert.ok(reverse.get('naɪt').includes('night') && reverse.get('naɪt').includes('knight'));
});

test('the CMU headwords round trip via audio keys, including consonant-only and alternate readings', () => {
  let count = 0;
  for (const line of dictionary.split('\n')) {
    const word = line.split('\t')[0];
    if (!/^[a-z]+(?:'[a-z]+)*$/.test(word)) continue;
    const units = englishUnits(word);
    const ipa = units.map(u => u.keys.map((key,i) => (i===u.split ? rh : on)[key.at(-1)]).join('')).join('');
    assert.equal(ipa, units.map(u=>u.ipa).join(''),word);
    assert.ok(reverse.get(ipa)?.includes(word), word);
    count++;
  }
  assert.ok(count > 120000);
});

test('Cantonese decks and six pitch contours are playable offline', () => {
  for (const lesson of cantoLessons) for (const [word] of lesson.words) assert.ok(cantonUnits(word).length);
  assert.deepEqual(cantonUnits('你好').map(u=>u.jyut), ['nei5','hou2']);
  const contours = cantonUnits('si1 si2 si3 si4 si5 si6').map(u =>
    utter(u,{female:0.35,child:0}).gestures.filter(g=>g.targets.f0).map(g=>g.targets.f0));
  assert.equal(new Set(contours.map(c=>c.join(','))).size,6);
  assert.throws(()=>cantonUnits('sik2'));
});

test('a missed card is due immediately and a clean run increases its interval', () => {
  const now = 1000;
  const first = recordResult(undefined,false,now);
  assert.equal(first.due,now);
  const second = recordResult(first,true,now);
  assert.equal(second.due,now+86400000);
  assert.equal(recordResult(second,true,now).due,now+3*86400000);
  assert.equal(recordResult(second,false,now).streak,0);
});

test('intro pairs change only the vowel key, not the onset or coda', () => {
  for (const [one, two, keys] of [['ship', 'sheep', 'JS'], ['lip', 'leap', 'JS'], ['pick', 'peak', 'JS'], ['bad', 'bed', 'AE']]) {
    const [a, b] = [one, two].map(word => englishUnits(word)[0].keys);
    assert.equal(a.length, 3);
    assert.equal(a[1] + b[1], keys);
    assert.deepEqual(b, [a[0], keys[1], a[2]]);
  }
});

test('IPA reference chart symbols and example words match VoiceKey mappings', () => {
  assert.equal(MONOPHTHONGS.length, 12);
  assert.equal(DIPHTHONGS.length, 5);
  assert.equal(CONSONANTS.length, 24);
  for (const item of [...MONOPHTHONGS, ...DIPHTHONGS]) {
    assert.equal(rh[item.key], item.ipa, `vowel ${item.key}`);
    for (const word of item.words) {
      const units = englishUnits(word);
      assert.ok(units.some(u => u.keys[u.split] === item.key), `${item.key} missing in ${word}`);
    }
  }
  for (const item of CONSONANTS) {
    assert.equal(on[item.key], item.ipa, `consonant ${item.key}`);
    for (const word of item.words) {
      const units = englishUnits(word);
      assert.ok(units.some(u => u.keys.some((k, i) => i !== u.split && k.endsWith(item.key))), `${item.key} missing in ${word}`);
    }
  }
  for (const set of CONTRAST_SETS) {
    for (const [one, two] of set.pairs) {
      const [a, b] = [one, two].map(word => englishUnits(word)[0]);
      assert.equal(a.keys[a.split], set.keys[0], `${set.id} ${one}`);
      assert.equal(b.keys[b.split], set.keys[1], `${set.id} ${two}`);
      assert.deepEqual(
        a.keys.filter((_, i) => i !== a.split),
        b.keys.filter((_, i) => i !== b.split),
        `${set.id} frame ${one}/${two}`
      );
    }
  }
});
