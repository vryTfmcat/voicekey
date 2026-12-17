/** All profiles use the same dry synth. Keep a true bypass for reference listening. */
export const OUTPUTS = {
  dry: "原始声道", natural: "自然人声", clear: "清晰外放",
  focus: "穿透人声", stage: "歌唱舞台", classic: "经典近麦",
};
export type Output = keyof typeof OUTPUTS;

// Bass, presence, threshold, ratio, output trim. Only the classic profile boosts sub-bass.
const settings = {
  natural: [-1, 1.4, -17, 1.8, 1.06],
  clear: [-3, 2.8, -21, 2.5, 1.15],
  focus: [-5, 3.5, -24, 3.4, 1.28],
  stage: [1, 1.6, -19, 2, 1.05],
  classic: [9, 3, -28, 5, 2.2],
};

export function createOutput(ctx: AudioContext, input: AudioNode, master: GainNode) {
  const dry = ctx.createGain();
  const bass = ctx.createBiquadFilter();
  const presence = ctx.createBiquadFilter();
  const comp = ctx.createDynamicsCompressor();
  const gain = ctx.createGain();
  bass.type = "lowshelf";
  bass.frequency.value = 120;
  presence.type = "peaking";
  presence.Q.value = 0.8;
  comp.knee.value = 8;
  comp.release.value = 0.12;
  input.connect(dry).connect(master);
  input.connect(bass).connect(presence).connect(comp).connect(gain).connect(master);

  // Two short, quiet reflections, no feedback or downloaded impulse responses.
  const room = ctx.createGain();
  for (const t of [0.041, 0.073]) {
    const delay = ctx.createDelay(0.1);
    delay.delayTime.value = t;
    comp.connect(delay).connect(room);
  }
  room.connect(master);
  return (mode: Output, initial = false) => {
    const [low, high, threshold, ratio, trim] = settings[mode === "dry" ? "natural" : mode];
    const set = (param: AudioParam, value: number) => {
      if (initial) param.value = value;
      else param.setTargetAtTime(value, ctx.currentTime, 0.008);
    };
    set(bass.gain, low);
    set(presence.frequency, mode === "classic" ? 3500 : 2800);
    set(presence.gain, high);
    set(comp.threshold, threshold);
    set(comp.ratio, ratio);
    set(comp.attack, mode === "classic" ? 0.002 : 0.007);
    set(dry.gain, mode === "dry" ? 1 : 0);
    set(gain.gain, mode === "dry" ? 0 : trim);
    set(room.gain, mode === "stage" ? 0.085 : 0);
  };
}
