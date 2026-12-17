import { engine } from "../audio/AudioEngine.ts";
import { planSong, type Syllable } from "../wasm/engine.ts";
import type { MelodyNote } from "./melody.ts";
import { useVoice } from "./voice.ts";

/** Queue short groups on the audio clock. Keep rests between groups, and leave the
 * animation frame loop in charge of the playhead rather than individual note attacks. */
export function previewSong(
  notes: MelodyNote[], syllables: Syllable[], speed: number,
  move: (i: number | null, rest: boolean) => void,
) {
  const clock = engine.ctx!;
  const start = clock.currentTime + 0.15;
  const { voice, body } = useVoice.getState();
  const end = notes.at(-1)!;
  let queued = 0, cursor = -1, frame = 0, resting = false;
  function step() {
    const t = (clock.currentTime - start) * speed;
    // Skip stale onsets after a suspended tab and bound work for very dense files.
    while (queued < notes.length && notes[queued].at + notes[queued].duration < t) queued++;
    let groups = 0;
    while (queued < notes.length && notes[queued].at < t + 0.6 * speed && groups++ < 6) {
      const first = queued++;
      while (queued < notes.length && queued - first < 24) {
        const prev = notes[queued - 1];
        if (notes[queued].at - prev.at - prev.duration > 0.001) break;
        queued++;
      }
      // One beat at 60 BPM equals one second. The file's tempo map is already applied.
      const part = notes.slice(first, queued).map((n, i) => ({
        midi: n.midi, beats: Math.max(0.01, n.duration / speed), syl: syllables[(first + i) % syllables.length],
      }));
      const { gestures } = planSong(part, { t0: 0, body, vibrato: voice.vibrato, bpm: 60 });
      engine.scheduleGestures(gestures, Math.max(0, start + notes[first].at / speed - clock.currentTime));
    }
    let current = cursor;
    while (current + 1 < notes.length && notes[current + 1].at <= t) current++;
    const gap = current < 0 ? notes[0].at > 0 :
      current + 1 < notes.length && t > notes[current].at + notes[current].duration;
    if (current !== cursor || gap !== resting) {
      cursor = current;
      resting = gap;
      move(Math.max(cursor, 0), gap);
    }
    if (t >= end.at + end.duration + 0.12) {
      move(null, false);
      return;
    }
    frame = requestAnimationFrame(step);
  }
  step();
  return () => cancelAnimationFrame(frame);
}
