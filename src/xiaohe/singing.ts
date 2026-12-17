import { engine } from "../audio/AudioEngine.ts";
import { EXHALE_LABEL, planMelisma, planNoteOff, planNoteOn, type Syllable } from "../wasm/engine.ts";
import { useVoice } from "./voice.ts";

interface Note {
  key: string;
  midi: number;
  syl: Syllable;
  tag: number;
  start: number;
}

/** One mouth. A pitch gesture has its own tag so a melisma keeps the vowel alive. */
export class Singer {
  private current?: Note;
  private serial = 1000000;
  private releaseTimer?: ReturnType<typeof setTimeout>;
  private tail?: number;

  play(key: string, midi: number, syl: Syllable, legato: boolean, extend: boolean, velocity = 96) {
    clearTimeout(this.releaseTimer);
    const { voice, body } = useVoice.getState();
    const from = this.current;
    if (this.tail) engine.release(this.tail);
    if (from && extend) {
      engine.release(from.tag + 1);
      engine.scheduleGestures(planMelisma(midi, { tag: from.tag, vibrato: voice.vibrato }));
      this.current = { ...from, key, midi };
      return;
    }
    if (from) {
      engine.release(from.tag);
      engine.release(from.tag + 1);
    }
    this.serial += 2;
    const tag = this.serial;
    const gestures = planNoteOn(syl, midi, {
      body, tag, vibrato: voice.vibrato,
      legatoFrom: legato && from ? { midi: from.midi, syl: from.syl } : undefined,
    });
    // MIDI velocity shapes the pressure gesture. Keyboard and touch keep normal pressure.
    if (velocity !== 96) {
      for (const g of gestures) if (g.targets.breath !== undefined) {
        g.targets.breath *= 0.55 + 0.45 * velocity / 96;
      }
    }
    engine.scheduleGestures(gestures);
    this.current = { key, midi, syl, tag, start: performance.now() };
  }

  release(key: string) {
    const n = this.current;
    if (!n || n.key !== key) return;
    const close = () => {
      if (this.current !== n) return;
      this.current = undefined;
      engine.release(n.tag);
      engine.release(n.tag + 1);
      this.serial += 2;
      this.tail = this.serial;
      const tail = this.serial;
      const gs = planNoteOff(n.syl, n.midi, useVoice.getState().body);
      engine.scheduleGestures(gs.map(g => g.label === EXHALE_LABEL ? { ...g, tag: tail } : g));
    };
    const remaining = n.start + 165 - performance.now();
    if (remaining <= 0) close();
    else this.releaseTimer = setTimeout(close, remaining);
  }

  stop() {
    clearTimeout(this.releaseTimer);
    this.current = this.tail = undefined;
    engine.stopSpeech();
  }
}
