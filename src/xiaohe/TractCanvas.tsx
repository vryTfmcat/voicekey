/**
 * Standalone glowing 2D sagittal vocal tract canvas for the Xiaohe Speaking Keyboard.
 * Reuses Chimera's AnatomyRenderer, Glow pass, VoiceModel, and live worklet telemetry
 * without importing Chimera's main app store.
 */
import { useEffect, useRef } from "react";
import { engine } from "../audio/AudioEngine.ts";
import { VoiceModel } from "../ui/analysis.ts";
import { sameBody } from "../ui/body.ts";
import { V } from "../ui/colors.ts";
import { mouthWords, type MouthWord } from "../ui/mouthWords.ts";
import { AnatomyRenderer, type Slot, type ViewFlags } from "../ui/render/anatomy.ts";
import { Glow } from "../ui/render/vector.ts";
import { cssScale } from "../ui/useCanvas.ts";
import { NEUTRAL } from "../wasm/engine.ts";
import { midiToHz, useVoice } from "./voice.ts";
import { useXiaoheStore } from "./keyboardAudio.ts";

const VIEW_FLAGS: ViewFlags = {
  pressure: true,
  particles: true,
  grid: false,
  calipers: false,
};

function nearestVowelLabel(m: VoiceModel, F1: number, F2: number): string {
  let best = "";
  let bd = Infinity;
  for (const v of m.vowels) {
    const d = Math.hypot(Math.log(F1 / v.F1) * 2.2, Math.log(F2 / v.F2));
    if (d < bd) {
      bd = d;
      best = v.ipa;
    }
  }
  return best || "-";
}

function currentMouthWord(): MouthWord | null {
  const st = useXiaoheStore.getState();
  if (st.activeSyllable) {
    return {
      key: `syl:${st.activeSyllable.startedAt}`,
      text: `${st.activeSyllable.pinyin}`,
    };
  }
  if (st.pending) {
    return {
      key: `ini:${st.pending.previewTag}`,
      text: st.pending.initial || st.pending.keyChar,
    };
  }
  if (st.quanpinBuffer) {
    return {
      key: `qp:${st.quanpinBuffer}`,
      text: st.quanpinBuffer,
    };
  }
  return null;
}

export function TractCanvas({ getMouthWord, focused = false }: { focused?: boolean; getMouthWord?: () => MouthWord | null } = {}) {
  const body = useVoice(s => s.body);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const modelRef = useRef<VoiceModel | null>(null);
  const mouthWordRef = useRef(getMouthWord);
  mouthWordRef.current = getMouthWord;

  useEffect(() => {
    const m = new VoiceModel(body, engine.sampleRate || 48000);
    modelRef.current = m;
    return () => {
      if (modelRef.current === m) modelRef.current = null;
      m.dispose();
    };
  }, [body]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    const wrap = wrapRef.current!;
    const renderer = new AnatomyRenderer();
    const glow = new Glow();
    const mouthOverlay = mouthWords(() => (mouthWordRef.current ?? currentMouthWord)(), V.green);

    let w = 0;
    let h = 0;
    let dpr = 1;

    const fit = () => {
      const b = wrap.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = b.width;
      h = b.height;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      renderer.resize(w, h, focused);
    };

    const ro = new ResizeObserver(fit);
    ro.observe(wrap);

    let raf = 0;
    let last = performance.now();
    let fTick = 0;
    let formants: number[] = [];

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      const elapsed = Math.min(0.5, (now - last) / 1000);
      last = now;
      if (Math.min(2, window.devicePixelRatio || 1) !== dpr) fit();

      const { voice, body } = useVoice.getState();
      const tele = engine.latest && sameBody(engine.latest.body, body) ? engine.latest : null;
      const artic = tele ? VoiceModel.articFromArray(tele.t.artic) : NEUTRAL;
      renderer.face.update(tele, elapsed);

      const m = modelRef.current;
      if (m && w > 0 && h > 0) {
        const frame = m.frame(artic);
        if (++fTick % 4 === 0 || formants.length === 0) {
          formants = m.transfer(artic).formants;
        }

        const slots: Slot[] = [
          formants.length >= 2
            ? { label: "舌头", value: nearestVowelLabel(m, formants[0], formants[1]), color: V.green, ipa: true }
            : { label: "舌头", value: "-", color: V.green },
          { label: "下颌", value: artic.jaw.toFixed(1), unit: "cm", color: V.red },
          { label: "嘴唇", value: artic.lipAp.toFixed(1), unit: "cm", color: V.pink },
          frame.velumPort > 0.02
            ? { label: "软腭", value: frame.velumPort.toFixed(2), unit: "cm²", color: V.white }
            : { label: "软腭", value: "闭合", color: V.white },
        ];

        const info: string[] = [
          `F0 ${(tele && tele.t.voicing > 0.25 ? tele.t.f0 : midiToHz(voice.midi)).toFixed(0)} Hz`,
          `口唇 ${frame.lipArea.toFixed(1)} cm²`,
        ];
        if (tele) {
          info.push(`肺压 ${tele.t.pLung.toFixed(1)} cmH₂O`);
        }

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = "source-over";
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        cssScale(ctx, w, h);

        renderer.draw(ctx, m, frame, artic, tele, VIEW_FLAGS, {
          hover: null,
          drag: null,
          showHandles: false,
          dt,
          formants: focused ? [] : formants,
          slots: focused ? [] : slots,
          info: focused ? [] : info,
        });

        mouthOverlay(ctx, renderer, m, frame, artic, { w, h, dt });
        glow.apply(canvas, ctx, dpr);
      }
      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [focused]);

  return (
    <div ref={wrapRef} className="tract-canvas-wrap">
      <canvas ref={canvasRef} className="tract-canvas" aria-label="实时声道剖面可视化" />
    </div>
  );
}
