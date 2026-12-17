import { useCallback, useEffect, useRef, useState } from "react";
import { engine } from "../audio/AudioEngine.ts";
import { BEAT_PRESETS, BEAT_SOUNDS, CREATURES, NEUTRAL, beatReady, parseBeat,
  type BeatStep, type ParamDef } from "../wasm/engine.ts";
import { useXiaoheStore } from "./keyboardAudio.ts";
import { midiToHz, syncVoice, useVoice } from "./voice.ts";

import type { InstrumentMode } from "./pages.ts";

export const beatKeys = "1234567890";
export const animalNames: Record<string, string> = {
  songbird: "鸣禽", seal: "威德尔海豹", alligator: "短吻鳄", elephant: "非洲象",
};

// Adapted from CHIMERA's store.creatureKeyHz: transpose whole octaves to keep
// intervals playable around middle C, then fold outlying MIDI keys into range.
export function creatureHz(midi: number, p: Pick<ParamDef, "min" | "max">) {
  const shift = Math.round(Math.log2(Math.sqrt(p.min * p.max) / midiToHz(60)));
  let hz = midiToHz(midi) * 2 ** shift;
  while (hz > p.max) hz /= 2;
  while (hz < p.min) hz *= 2;
  return Math.min(p.max, hz);
}

export function atFraction(p: ParamDef, x: number) {
  const f = Math.max(0, Math.min(1, x));
  return p.log ? p.min * (p.max / p.min) ** f : p.min + (p.max - p.min) * f;
}

function preset(index: number) {
  const { bpm, swing, text } = BEAT_PRESETS[index];
  return { index, steps: parseBeat(text), bpm, swing };
}

type Values = Record<string, number>;
type Held = { midi: number; velocity: number };
export function useTractInstrument(mode: InstrumentMode) {
  const creature = mode === "creature";
  const effect = creature || mode === "beatbox";
  const [def, setDef] = useState(CREATURES[0]);
  const [settings, setSettings] = useState<Record<string, Values>>({});
  const params = settings[def.id] ?? {};
  const [gesture, setGesture] = useState("");
  const call = def.calls.find(c => c.id === gesture);
  const pitch = def.params.find(p => def.id === "elephant" && (params.mode ?? 0) > 0.5
    ? p.key === "lipPitch" : p.role === "pitch")!;
  const pressure = def.params.find(p => p.key === "pressure")!;
  const [pattern, setPattern] = useState(() => preset(0));
  const currentPattern = useRef(pattern);
  const [sound, setSound] = useState(0);
  const [looping, setLooping] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const [hum, setHum] = useState({ lipAp: -0.25, velum: 0.9 });
  const held = useRef(new Map<string, Held>());
  const dragParams = useRef<Values>({});
  const session = useRef({ epoch: 0, model: "", drag: false, loop: false });
  const manual = useRef<{ key: number; text: string; until: number } | null>(null);
  const beatWord = useRef<{ key: number; text: string } | null>(null);
  const bass = useRef(48);

  // The worklet holds one active airway. Stop scheduled human gestures before
  // swapping to a creature, and release both gate and calls before returning.
  const silence = useCallback(() => {
    const s = session.current;
    s.epoch++;
    s.drag = s.loop = false;
    held.current.clear();
    manual.current = beatWord.current = null;
    if (s.model) {
      engine.gate(0);
      engine.stopCall();
      engine.setBeat({ playing: false });
      engine.stopSpeech();
      if (s.model !== "human") engine.setCreature("human");
      engine.setArtic(NEUTRAL);
      syncVoice();
      s.model = "";
    }
  }, []);
  const stop = useCallback(() => {
    silence();
    setActive(null);
    setLooping(false);
  }, [silence]);
  useEffect(() => silence, [silence]);

  function play(action: () => void) {
    const s = session.current;
    const epoch = s.epoch;
    function start() {
      if (s.epoch !== epoch) return;
      if (!engine.running) { stop(); return; }
      if (!s.model) {
        engine.gate(0);
        engine.stopSpeech();
        s.model = creature ? def.id : "human";
        if (creature) engine.setCreature(def.id, params);
        else engine.setArtic(beatReady(useVoice.getState().body));
      }
      action();
    }
    if (engine.running) start();
    else void useXiaoheStore.getState().ensureStarted().then(start);
  }

  function change(values: Values) {
    setSettings(all => ({ ...all, [def.id]: { ...all[def.id], ...values } }));
    if (session.current.model === def.id) engine.setCreatureParams(values);
  }

  function soundHeld(n: Held) {
    const { midi, velocity } = n;
    setActive(midi);
    const level = Math.min(1, 0.4 + velocity / 160);
    if (creature) {
      if (call) {
        engine.gate(0);
        // A natural call can use a different source from the sustained voice,
        // e.g. the elephant's trunk valve instead of its vocal folds.
        const hz = call.pitchRef ? call.pitchRef * 2 ** ((Math.max(48, Math.min(72, midi)) - 60) / 12) : undefined;
        engine.playCall(call.id, hz, level);
        return;
      }
      change({ [pitch.key]: creatureHz(midi, pitch) });
    } else {
      bass.current = midi;
      engine.setArtic(hum);
      engine.setSource({ f0: midiToHz(midi) });
    }
    engine.gate(level);
  }

  function down(key: string, midi: number, velocity: number) {
    const note = { midi, velocity };
    held.current.delete(key);
    held.current.set(key, note);
    play(() => {
      if (!session.current.drag && held.current.get(key) === note) soundHeld(note);
    });
  }
  function resume() {
    const last = [...held.current.values()].at(-1);
    if (last && !call) soundHeld(last);
    else {
      setActive(null);
      engine.gate(0);
      if (!creature) engine.setArtic({ ...beatReady(useVoice.getState().body), velum: NEUTRAL.velum });
    }
  }
  function up(key: string) {
    if (!held.current.has(key)) return;
    const current = [...held.current.keys()].at(-1) === key;
    held.current.delete(key);
    if (current && !session.current.drag && session.current.model) resume();
  }

  function drag(x: number, y: number, first: boolean) {
    const s = session.current;
    if (first) s.drag = true;
    if (!s.drag) return;
    const values = { [pitch.key]: atFraction(pitch, x), pressure: atFraction(pressure, 1 - y) };
    dragParams.current = values;
    change(values);
    if (first) play(() => {
      if (!s.drag) return;
      engine.stopCall();
      engine.setCreatureParams(dragParams.current);
      engine.gate(1);
    });
  }
  function lift() {
    if (!session.current.drag) return;
    session.current.drag = false;
    if (session.current.model) resume();
  }

  function strike(index: number) {
    const { id } = BEAT_SOUNDS[index];
    setSound(index);
    play(() => {
      const time = performance.now();
      manual.current = { key: time, text: id, until: time + 180 };
      engine.beatHit(id, id === "m" ? bass.current : undefined);
    });
  }
  function toggle() {
    const s = session.current;
    s.loop = !s.loop;
    setLooping(s.loop);
    if (!s.loop) { engine.setBeat({ playing: false }); return; }
    play(() => {
      const { steps, bpm, swing } = currentPattern.current;
      if (s.loop) engine.setBeat({ steps, bpm, swing, playing: true });
    });
  }
  function update(patch: Partial<typeof pattern>) {
    currentPattern.current = { ...currentPattern.current, ...patch };
    setPattern(currentPattern.current);
    if (session.current.model === "human") {
      const { index, ...beat } = patch;
      engine.setBeat(beat);
    }
  }
  function write(i: number) {
    const steps = currentPattern.current.steps.slice();
    const id = BEAT_SOUNDS[sound].id;
    const step: BeatStep = id === "m" ? { id, note: bass.current } : { id };
    steps[i] = steps[i]?.id === id ? null : step;
    update({ steps, index: -1 });
  }

  function mouth() {
    if (manual.current && performance.now() < manual.current.until) return manual.current;
    const step = engine.latest?.beatStep ?? -1;
    const text = pattern.steps[step]?.id;
    if (!text || !session.current.loop) return null;
    if (step !== beatWord.current?.key || text !== beatWord.current.text) beatWord.current = { key: step, text };
    return beatWord.current;
  }

  return { effect, creature, def, params, pitch, pressure, gesture, active, looping, sound, pattern, hum,
    stop, down, up, drag, lift, change, toggle, strike, update, write, mouth,
    select(index: number) { stop(); setDef(CREATURES[index]); setGesture(""); },
    articulate(id: string) { stop(); setGesture(id); },
    load(index: number) { update(preset(index)); },
    clear() { update({ steps: Array(16).fill(null), index: -1 }); },
    shape(values: Partial<typeof hum>) {
      setHum(prev => ({ ...prev, ...values }));
      if (held.current.size) engine.setArtic(values);
    },
  };
}

export type Instrument = ReturnType<typeof useTractInstrument>;
