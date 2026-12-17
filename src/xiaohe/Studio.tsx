import { useState } from "react";
import { OUTPUTS, type Output } from "../audio/output.ts";
import { panicSilence, speakReferenceText, useXiaoheStore } from "./keyboardAudio.ts";
import { predictor } from "./predictor.ts";
import { TractCanvas } from "./TractCanvas.tsx";
import { midiToHz, presets, ranges, useVoice, type Control } from "./voice.ts";

function valueLabel(key: Control, n: number) {
  switch (key) {
    case "midi": return Math.round(midiToHz(n)) + " Hz";
    case "pressure": return n.toFixed(1) + " cmH₂O";
    case "rate": return n.toFixed(2) + "×";
    case "glide": return Math.round(n * 1000) + " ms";
    case "vibratoRate": return n.toFixed(1) + " Hz";
    case "drift":
    case "vibrato": return n + " 音分";
    default: return Math.round(n * 100) + "%";
  }
}

export function Fader({ name }: { name: Control }) {
  const value = useVoice(s => s.voice[name]);
  const [label, min, max, step] = ranges[name];
  return <label className="vk-fader">
    <span>{label}</span><output>{valueLabel(name, value)}</output>
    <input type="range" aria-label={label} min={min} max={max} step={step} value={value}
      onChange={e => useVoice.getState().change({ [name]: Number(e.target.value) })} />
  </label>;
}

const examples = ["你好，我想喝水。", "四是四，十是十。", "前，强，民，明。", "请稍等一下。"];
const basic: Control[] = ["midi", "rate", "female", "child", "brightness", "breathiness"];
const advanced: Control[] = ["pressure", "tension", "roughness", "fry", "drift", "glide", "vibrato", "vibratoRate"];

export function Studio({ sentence }: { sentence: string }) {
  const { voice, saved, change, saveVoice, connected, setConnected } = useVoice();
  const playing = useXiaoheStore(s => s.sentenceSpeaking);
  const [sample, setSample] = useState(sentence || examples[0]);
  const [notice, setNotice] = useState("");
  const [learning, setLearning] = useState(predictor.learning);
  const selected = Object.keys(presets).find(k => Object.keys(voice).every(
    key => presets[k][key as keyof typeof voice] === voice[key as keyof typeof voice]));
  return <main className="vk-page vk-studio">
    <section className="vk-panel">
      <div className="vk-title"><h2>声音工作台</h2><strong>{selected ?? "自定义"}</strong></div>
      <div className="vk-presets">
        {Object.keys(presets).map(name =>
          <button key={name} aria-pressed={selected === name}
            onClick={() => { panicSilence(); change(presets[name]); setNotice(""); }}>{name}</button>)}
      </div>
      <div className="vk-grid">{basic.map(name => <Fader key={name} name={name}/>)}</div>
      <details>
        <summary>高级调节 · 声源与演奏</summary>
        <div className="vk-grid">{advanced.map(name => <Fader key={name} name={name}/>)}</div>
      </details>
      <div className="vk-row">
        <button className="vk-primary" onClick={() => setNotice(saveVoice() ? "已保存在本机" : "浏览器无法保存")}>保存音色</button>
        <button disabled={!saved} onClick={() => { if (saved) change(saved); setNotice(""); }}>载入我的音色</button>
        <button onClick={() => { change(presets.自然男声); setNotice(""); }}>恢复默认</button>
        <small role="status">{notice}</small>
      </div>
      <div className="vk-settings">
        <label><input type="checkbox" checked={connected} onChange={e => setConnected(e.target.checked)}/> 智能连读</label>
        <label><input type="checkbox" checked={learning} onChange={e => {
          predictor.setLearning(e.target.checked);
          setLearning(e.target.checked);
        }}/> 记住选词偏好</label>
        <button onClick={() => { predictor.clearPersonal(); setNotice("本机词频已清空"); }}>清空词频</button>
      </div>
      <small>开启后，只在本机记录主动点选的候选词及次数，最多保留 256 项。</small>
    </section>
    <section className="vk-panel vk-listen">
      <div className="vk-title"><h2>声道试听</h2>
        <select aria-label="输出效果" value={voice.output}
          onChange={e => change({ output: e.target.value as Output })}>
          {Object.entries(OUTPUTS).map(([id, name]) => <option value={id} key={id}>{name}</option>)}
        </select>
      </div>
      <TractCanvas/>
      <textarea rows={2} maxLength={100} value={sample} aria-label="试听文本" onChange={e => setSample(e.target.value)}/>
      <div className="vk-row vk-examples">
        {[...new Set([sentence, ...examples])].filter(Boolean).map((s, i) =>
          <button onClick={() => setSample(s)} key={s}>{!i && sentence ? "当前句" : s.replace(/[，。]/gu, "")}</button>)}
      </div>
      <div className="vk-row">
        <button disabled={!sample.trim()} onClick={() => void speakReferenceText(sample, true)}>A · 经典近麦</button>
        <button disabled={!sample.trim()} className="vk-primary" onClick={() => void speakReferenceText(sample)}>B · 当前效果</button>
        <button disabled={!playing} onClick={panicSilence}>停止</button>
      </div>
      <small>用相同音色比较原有朗读与近麦效果、当前韵律与输出设置。调整会自动保留。</small>
    </section>
  </main>;
}
