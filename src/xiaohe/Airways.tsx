import { useEffect, useRef, useState, type PointerEvent } from "react";
import { engine } from "../audio/AudioEngine.ts";
import { CreatureTubes } from "../ui/components/CreatureTubes.tsx";
import { CreatureView } from "../ui/components/CreatureView.tsx";
import { liveTelemetry } from "../ui/creatureLive.ts";
import { BEAT_PRESETS, BEAT_SOUNDS, CREATURES, type ParamDef } from "../wasm/engine.ts";
import { animalNames, atFraction, beatKeys, type Instrument } from "./tractInstrument.ts";

const paramNames: Record<string, string> = {
  pitch: "音高", interval: "双侧音程", voices: "左右鸣管", drive: "激励", tension: "张力", pressure: "气压",
  purity: "纯度", oec: "口食道腔", gape: "喙开度", pulseRate: "脉冲频率", pulse: "脉冲深度",
  duty: "占空比", bright: "明亮度", rough: "粗糙度", mouth: "开口度", chaos: "不规则度",
  nostrils: "鼻孔开度", hiss: "嘶声", mode: "喉部 → 象鼻", lipPitch: "鼻端音高", trunk: "象鼻通道",
};
const calls: Record<string, string> = {
  flute: "笛音", trill: "颤鸣", chirps: "啁啾", buzz: "嗡鸣", zap: "扫频", whistle: "哨音",
  chug: "脉冲", bellow: "长吼", growl: "低吼", hiss: "嘶声", dance: "水面振动",
  rumble: "低鸣", trumpet: "长鸣", squeak: "尖鸣",
};
const beats: Record<string, string> = {
  B: "底鼓", t: "闭镲", tss: "开镲", Pf: "军鼓", K: "击边", "^K": "吸气鼓",
  "!": "弹舌", "P!": "弹唇", kch: "吊镲", m: "哼鸣",
};

function Slider({ label, value, set, display, min = 0, max = 1, step = 0.01 }: {
  label: string; value: number; set: (v: number) => void; display: string; min?: number; max?: number; step?: number;
}) {
  return <label className="vk-fader">{label}<output>{display}</output>
    <input aria-label={label} type="range" min={min} max={max} step={step} value={value}
      aria-valuetext={display} onChange={e => set(e.target.valueAsNumber)}/>
  </label>;
}

// Only this readout repaints with the worklet. The two canvases read their own
// geometry, pressure per tube section and source amplitudes every frame.
function CreatureMeter({ model }: { model: Instrument }) {
  const [frame, setFrame] = useState(() => liveTelemetry(model.def.id));
  useEffect(() => {
    const id = setInterval(() => setFrame(liveTelemetry(model.def.id)), 60);
    return () => clearInterval(id);
  }, [model.def]);
  const { pressure, params } = model;
  const pitch = model.def.id === "elephant" && frame && frame.params.mode > 0.5
    ? model.def.params.find(p => p.key === "lipPitch")! : model.pitch;
  const value = (p: ParamDef) => frame?.params[p.key] ?? params[p.key] ?? p.default;
  return <div className="vk-telemetry">
    <strong>{frame?.call ? calls[frame.call] : (frame?.gate ?? 0) > 0.02 ? "持续发声" : "待奏"}</strong>
    <span>{value(pitch).toFixed(1)} Hz</span>
    <span>{value(pressure).toFixed(2)} {pressure.unit}</span>
    <meter aria-label="模型输出" min={0} max={1} value={Math.min(1, Math.sqrt((frame?.outRms ?? 0) * 4))}/>
  </div>;
}

export function AnimalStage({ model }: { model: Instrument }) {
  const pointer = useRef<number | null>(null);
  function steer(e: PointerEvent<HTMLDivElement>, first = false) {
    if (pointer.current !== e.pointerId) return;
    const box = e.currentTarget.getBoundingClientRect();
    model.drag((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height, first);
  }
  function release(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerId !== pointer.current) return;
    pointer.current = null;
    model.lift();
  }
  return <>
    <CreatureMeter model={model} key={model.def.id}/>
    <div className="vk-animal-stage" data-model={model.def.id} onPointerDown={e => {
      if (e.button !== 0 || pointer.current !== null) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      pointer.current = e.pointerId;
      steer(e, true);
    }} onPointerMove={e => steer(e)} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}>
      <CreatureView key={model.def.id} def={model.def} params={model.params}/>
      <span>↑ 气压</span><span>音高 →</span>
    </div>
    <CreatureTubes def={model.def} params={model.params}/>
    <small>按住剖面直接发声，左右滑动变音高，上下改变气压。下方各段显示声道截面与实时声压。</small>
  </>;
}

export function SpeciesSelect({ model }: { model: Instrument }) {
  return <select aria-label="动物声道模型" value={model.def.id} onChange={e => {
        model.select(e.target.selectedIndex); e.target.blur();
      }}>{CREATURES.map(c => <option value={c.id} key={c.id}>{animalNames[c.id]}</option>)}</select>;
}

export function AnimalControls({ model }: { model: Instrument }) {
  const { def, params } = model;
  const main = [model.pitch.key, "pressure", ...({
    songbird: ["gape", "voices"], seal: ["mouth", "pulseRate"],
    elephant: ["trunk", "mode"], alligator: ["hiss", "mouth"],
  } as Record<string, string[]>)[def.id]];
  function control(p: ParamDef) {
    const v = params[p.key] ?? p.default;
    const ratio = p.log ? Math.log(v / p.min) / Math.log(p.max / p.min) : (v - p.min) / (p.max - p.min);
    return <Slider key={p.key} label={paramNames[p.key] ?? p.label} value={ratio} step={0.001}
      display={v.toFixed(p.digits ?? (p.max > 100 ? 0 : 2)) + (p.unit ? " " + p.unit : "")}
      set={x => model.change({ [p.key]: atFraction(p, x) })}/>;
  }
  return <>
    <div className="vk-row vk-model-select">
      <label>琴键动作 <select aria-label="发声动作" value={model.gesture} onChange={e => {
        model.articulate(e.target.value); e.target.blur();
      }}>
        <option value="">自由持音</option>
        {def.calls.map(c => <option key={c.id} value={c.id}>{calls[c.id] ?? c.name}</option>)}
      </select></label>
      <button onClick={() => model.change(Object.fromEntries(def.params.map(p => [p.key, p.default])))}>复原参数</button>
    </div>
    <div className="vk-grid">{main.map(k => control(def.params.find(p => p.key === k)!))}</div>
    <details><summary>其余声道参数</summary><div className="vk-grid">{def.params.filter(p => !main.includes(p.key)).map(control)}</div></details>
    <small>{model.gesture ? "每次按键由模型走完一次叫声动作，按 Esc 截止。切回自由持音可连续调节。" :
      "按住琴键吹气，叠按换音。音高自动映射到模型音域，可边弹边调声道。"}</small>
  </>;
}

function Timeline({ model }: { model: Instrument }) {
  const [step, setStep] = useState(-1);
  useEffect(() => engine.onTelemetry(t => setStep(t.beatStep)), []);
  return <div className="vk-timeline" aria-label="十六步节奏">
    {model.pattern.steps.map((s, i) => <button key={i} aria-label={"第 " + (i + 1) + " 步 · " + (s ? beats[s.id] : "休止")}
      data-role={s ? BEAT_SOUNDS.find(b => b.id === s.id)?.role : "rest"} aria-current={model.looping && i === step}
      onClick={e => { model.write(i); e.currentTarget.blur(); }}>
      <span>{i + 1}</span><b>{s ? s.id : "·"}</b>
    </button>)}
  </div>;
}

export function BeatControls({ model }: { model: Instrument }) {
  const { pattern } = model;
  return <>
    <div className="vk-row vk-beats">
      <select aria-label="节奏预设" value={pattern.index} onChange={e => {
        model.load(Number(e.target.value)); e.target.blur();
      }}>
        {pattern.index === -1 && <option value={-1}>自编节奏</option>}
        {BEAT_PRESETS.map((p, i) => <option key={p.name} value={i}>{p.name}</option>)}
      </select>
      <button className="vk-primary" onClick={e => { model.toggle(); e.currentTarget.blur(); }}>{model.looping ? "停止循环" : "开始循环"}</button>
      <button onClick={model.clear}>清空节奏</button>
    </div>
    <Timeline model={model}/>
    <div className="vk-grid">
      <Slider label="速度" value={pattern.bpm} min={40} max={240} step={1} display={pattern.bpm + " BPM"} set={bpm => model.update({ bpm })}/>
      <Slider label="摇摆" value={pattern.swing} max={0.5} display={Math.round(pattern.swing * 100) + "%"} set={swing => model.update({ swing })}/>
    </div>
    <div className="vk-row">
      <select aria-label="口技动作" value={model.sound} onChange={e => {
        model.strike(Number(e.target.value)); e.currentTarget.blur();
      }}>
        {BEAT_SOUNDS.map((s, i) => <option value={i} key={s.id}>{beatKeys[i]} · {s.id} {beats[s.id]}</option>)}
      </select>
      <button onPointerDown={e => { e.preventDefault(); model.strike(model.sound); }}
        onClick={e => { if (e.detail === 0) model.strike(model.sound); }}>击奏</button>
      <small>数字 1–0 演奏，点节奏格写入或擦除，空格循环。</small>
    </div>
  </>;
}

export function HumControls({ model }: { model: Instrument }) {
  const { hum } = model;
  return <div className="vk-grid">
    <Slider label="哼唱唇隙" value={hum.lipAp} min={-0.25} max={1.2} display={hum.lipAp.toFixed(2) + " cm"} set={lipAp => model.shape({ lipAp })}/>
    <Slider label="哼唱软腭" value={hum.velum} min={-0.15} display={hum.velum.toFixed(2)} set={velum => model.shape({ velum })}/>
  </div>;
}
