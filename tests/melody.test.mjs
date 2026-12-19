import assert from "node:assert/strict";
import { test } from "node:test";
import { keyRows, layoutStart, pitchOffset, hint, keyboardBase, parseNumbers, pitchName, SONGS } from "../src/xiaohe/melody.ts";
import { readMidi, MAX_MIDI_BYTES } from "../src/xiaohe/midiFile.ts";

test("numbered notation keeps time, register, accidentals and rests", () => {
  const score = parseNumbers("5, 0/ | #4. b7/ 1'-", 60);
  assert.deepEqual(score, [
    { midi: 55, at: 0, duration: 1 },
    { midi: 66, at: 1.5, duration: 1.5 },
    { midi: 70, at: 3, duration: 0.5 },
    { midi: 72, at: 3.5, duration: 2 },
  ]);
  assert.deepEqual(score.map(n => hint(n.midi, 60)), ["G", "T", "U", "K"]);
  assert.equal(keyboardBase(73, 60), 72);
  assert.equal(hint(73, 60), "W");
  assert.equal(pitchName(73), "C♯5");
  assert.equal(hint(60, 60), "A");
  assert.equal(SONGS.length, 4);
  assert.equal(SONGS[0].notes.map(n => hint(n.midi, 60)).join(""), "ASDGDSAA");
  for (const s of ["0", "", "1 x 2", "8", "#0", "1///", "3''"]) assert.throws(() => parseNumbers(s));
  for (const bpm of [NaN, 29, 241]) assert.throws(() => parseNumbers("1", bpm));
});

function smf(...tracks) {
  const bytes = [77,84,104,100, 0,0,0,6, 0,Number(tracks.length > 1), 0,tracks.length, 0,96];
  for (const track of tracks) bytes.push(77,84,114,107, 0,0,0,track.length + 4, ...track, 0,255,47,0);
  return Uint8Array.from(bytes);
}

test("type 1 tempo map crosses notes, handles running status, chords, overlaps, rests and percussion", () => {
  const parts = readMidi(smf(
    [96,255,81,3,15,66,64], // 120 to 60 BPM at tick 96
    [0,255,3,4,76,101,97,100, 0,144,60,100, 0,64,100, 48,60,0,
      96,67,90, 12,64,0, 36,67,0, 96,69,90, 96,128,69,40],
    [0,153,48,96, 96,48,0, 0,145,55,96, 96,55,0],
  ), "test.midi");
  assert.equal(parts.length, 2);
  assert.equal(parts[0].title, "test · Lead · CH 1");
  assert.equal(parts[0].bpm, 120);
  assert.deepEqual(parts[0].notes, [
    { midi: 64, at: 0, duration: 1 },
    { midi: 67, at: 1, duration: 0.5 },
    { midi: 69, at: 2.5, duration: 1 },
  ]);
  assert.equal(parts[1].bpm, 60);
  assert.deepEqual(parts[1].notes, [{ midi: 55, at: 0, duration: 1 }]);
});

test("type 0 separates channels and handles multibyte delta times", () => {
  const parts = readMidi(smf([0,192,1, 0,144,60,90, 0,145,64,90, 129,64,128,60,0, 0,129,64,0]), "duet.mid");
  assert.deepEqual(parts.map(p => p.notes[0]), [
    { midi: 60, at: 0, duration: 1 }, { midi: 64, at: 0, duration: 1 },
  ]);
});

test("reject incomplete, unsupported, oversized and drum-only files", () => {
  const file = smf([0,144,60,90, 96,60,0]);
  for (let end = 0; end < file.length; end++) assert.throws(() => readMidi(file.slice(0, end), "bad.mid"));
  for (const bytes of [new Uint8Array(MAX_MIDI_BYTES + 1), file.with(9, 2), file.with(12, 128),
    smf([0,153,60,90, 96,60,0]), smf([0,60,0]), smf([255,255,255,255,2]), smf([0,144,128,0])]) {
    assert.throws(() => readMidi(bytes, "bad.mid"));
  }
});

test("keyboard layouts map every MIDI prompt back to the exact target", () => {
  const code = key => key === "," ? "Comma" : /\d/.test(key) ? "Digit" + key : "Key" + key;
  for (const layout of ["classic", "piano", "scale"]) {
    for (let midi = 0; midi <= 127; midi++) {
      const prompt = hint(midi, 60, layout);
      const key = prompt.at(-1);
      const offset = pitchOffset(code(key), layout, prompt.startsWith("空格+"));
      assert.equal(keyboardBase(midi, 60, layout) + offset, midi, layout + " " + prompt);
    }
    assert.equal(pitchOffset("KeyP", layout), undefined);
    assert.equal(pitchOffset("Numpad2", layout), undefined);
  }
  assert.equal(hint(60, 60, "piano"), "Q");
  assert.equal(hint(60, 60, "scale"), "A");
  assert.equal(hint(73, 60, "scale"), "空格+Q");
  assert.equal(hint(67, 60, "scale"), "G");
  assert.equal(hint(84, 60, "scale"), "I");
  assert.equal(pitchOffset("Digit2", "classic"), 2);
  assert.equal(pitchOffset("Digit2", "piano"), 13);
  assert.equal(pitchOffset("Digit2", "scale"), undefined);
  assert.equal(pitchOffset("Comma", "piano"), pitchOffset("KeyQ", "piano"));
  assert.equal(pitchOffset("KeyK", "scale"), pitchOffset("KeyQ", "scale"));
  assert.equal(pitchOffset("Comma", "scale"), pitchOffset("KeyA", "scale"));
  assert.equal(layoutStart(60, "classic"), 60);
  for (const layout of ["piano","scale"]) {
    assert.equal(layoutStart(60, layout), 48);
    const keys = keyRows[layout].flatMap(row => [...row.labels]);
    assert.equal(new Set(keys).size, keys.length);
    const offsets = keys.map(k => pitchOffset(code(k),layout));
    assert.equal(new Set(offsets).size, layout === "scale" ? 22 : 25);
    if (layout === "scale") {
      for (const k of keys) assert.equal(pitchOffset(code(k),layout,true), pitchOffset(code(k),layout)+1);
    } else assert.deepEqual([...new Set(offsets)].sort((a,b)=>a-b), Array.from({length:25},(_,i)=>i));
  }
});
