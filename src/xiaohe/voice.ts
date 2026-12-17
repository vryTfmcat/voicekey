import { create } from "zustand";
import { engine } from "../audio/AudioEngine.ts";
import { OUTPUTS, type Output } from "../audio/output.ts";
import { PRESETS, sameBody } from "../ui/body.ts";
import type { BodyMix, VoiceSource } from "../wasm/types.ts";
import type { BodyName } from "../worklet/protocol.ts";

export const BODY_DEFAULT_MIDI = { male: 49, female: 57, child: 62 };
export const midiToHz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export const ranges = {
  midi: ["说话音高", 38, 68, 1], rate: ["语速", 0.7, 1.5, 0.05],
  female: ["男声 → 女声", 0, 1, 0.01], child: ["成人 → 童声", 0, 1, 0.01],
  brightness: ["明亮度", 0, 1, 0.01], breathiness: ["气声", 0, 0.65, 0.01],
  pressure: ["肺压", 4, 10, 0.1], tension: ["声带张力", 0.2, 0.85, 0.01],
  roughness: ["粗糙度", 0, 0.5, 0.01], fry: ["颗粒感", 0, 0.5, 0.01],
  drift: ["自然波动", 0, 16, 1], glide: ["滑音时间", 0.01, 0.14, 0.005],
  vibrato: ["演奏颤音", 0, 90, 1], vibratoRate: ["颤音速率", 3, 8, 0.1],
} as const;
export type Control = keyof typeof ranges;
export type Voice = Record<Control, number> & { output: Output };
const natural: Voice = {
  female: 0, child: 0, midi: 49, rate: 0.95, brightness: 0.29, breathiness: 0.12,
  pressure: 7.2, tension: 0.5, roughness: 0.08, fry: 0, drift: 5, glide: 0.03,
  vibrato: 24, vibratoRate: 5.5, output: "natural",
};

export const presets: Record<string, Voice> = {
  自然男声: natural,
  温柔女声: { ...natural, female: 1, midi: 57, breathiness: 0.22, pressure: 6.5, tension: 0.45 },
  清亮少年: { ...natural, female: 0.44, child: 0.52, midi: 59, brightness: 0.44 },
  沉稳低音: { ...natural, midi: 45, rate: 0.9, brightness: 0.2, roughness: 0.15, fry: 0.08 },
  清晰播报: { ...natural, female: 0.36, midi: 52, brightness: 0.38, breathiness: 0.06, output: "clear" },
  空灵气声: { ...natural, female: 0.9, midi: 55, breathiness: 0.35, pressure: 6.1, output: "stage" },
  机械声: { ...natural, midi: 48, glide: 0.01, drift: 0, roughness: 0, breathiness: 0, vibrato: 0, output: "dry" },
  歌唱声: { ...natural, female: 0.6, midi: 56, glide: 0.05, brightness: 0.37, vibrato: 40, output: "stage" },
};

function read(key: string) {
  try { return JSON.parse(localStorage.getItem(key) ?? "null"); } catch { return null; }
}
function save(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}
function sanitize(value: Partial<Voice>): Voice {
  const v = { ...natural };
  for (const k of Object.keys(ranges) as Control[]) {
    const n = value[k];
    const [, min, max] = ranges[k];
    if (typeof n === "number" && Number.isFinite(n)) v[k] = Math.max(min, Math.min(max, n));
  }
  if (typeof value.output === "string" && Object.hasOwn(OUTPUTS, value.output)) v.output = value.output;
  return v;
}
const current = sanitize(read("voicekey.voice") ?? {});
if (read("talkkeys.mic") === false) current.output = "dry";
else if (read("talkkeys.mic") === true && current.output === "dry") current.output = "natural";
const saved = read("voicekey.saved");

function apply(v: Voice, previous?: Voice) {
  engine.setOutput(v.output);
  if (!engine.ctx) return;
  if (!sameBody(previous, v)) engine.setBody({ female: v.female, child: v.child });
  const { brightness, pressure, breathiness, tension, fry, roughness, glide, drift, vibratoRate } = v;
  const source: Partial<VoiceSource> = {
    brightness, pressure, breathiness, tension, fry, roughness, glide, drift, vibratoRate,
    f0: midiToHz(v.midi), vibratoDepth: 0, voiced: true,
  };
  engine.setSource(source);
  if (!previous || previous.vibrato !== v.vibrato) engine.setSungVibrato(v.vibrato);
}

interface State {
  voice: Voice;
  body: BodyMix;
  saved: Voice | null;
  connected: boolean;
  lastOutput: Output;
  change: (patch: Partial<Voice>) => void;
  setBody: (name: BodyName) => void;
  setConnected: (enabled: boolean) => void;
  saveVoice: () => boolean;
}

export const useVoice = create<State>((set, get) => ({
  voice: current,
  body: { female: current.female, child: current.child },
  saved: saved ? sanitize(saved) : null,
  connected: read("voicekey.connected") !== false,
  lastOutput: current.output === "dry" ? "natural" : current.output,
  change(patch) {
    const previous = get().voice;
    const voice = sanitize({ ...previous, ...patch });
    const body = sameBody(previous, voice) ? get().body : { female: voice.female, child: voice.child };
    set({ voice, body, lastOutput: voice.output === "dry" ? get().lastOutput : voice.output });
    save("voicekey.voice", voice);
    save("talkkeys.mic", voice.output !== "dry");
    apply(voice, previous);
  },
  setBody(name) { get().change({ ...PRESETS[name], midi: BODY_DEFAULT_MIDI[name] }); },
  setConnected(connected) { set({ connected }); save("voicekey.connected", connected); },
  saveVoice() {
    const saved = get().voice;
    if (!save("voicekey.saved", saved)) return false;
    set({ saved });
    return true;
  },
}));

export function syncVoice() { apply(useVoice.getState().voice); }
engine.onRebuilt(syncVoice);
