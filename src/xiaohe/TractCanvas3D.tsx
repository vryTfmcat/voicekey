/**
 * Rotatable glowing 3D vocal-tract head canvas for VoiceKey's melody performance page.
 * Adapts Chimera's AnatomyView3D (Three.js + OrbitControls + Anatomy3D + Petting + Glow)
 * to VoiceKey's AudioEngine and useVoice state without importing Chimera's main store.
 */
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { engine } from "../audio/AudioEngine.ts";
import { VoiceModel } from "../ui/analysis.ts";
import { sameBody } from "../ui/body.ts";
import { V } from "../ui/colors.ts";
import { mouthWords, type MouthWord } from "../ui/mouthWords.ts";
import type { ViewFlags } from "../ui/render/anatomy.ts";
import { Anatomy3D } from "../ui/render/anatomy3d.ts";
import { Petting } from "../ui/render/petting.ts";
import { Glow } from "../ui/render/vector.ts";
import { cssScale } from "../ui/useCanvas.ts";
import { NEUTRAL } from "../wasm/engine.ts";
import { useVoice } from "./voice.ts";

const VIEW_FLAGS: ViewFlags = {
  pressure: true,
  particles: true,
  grid: false,
  calipers: false,
};

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export interface TractCanvas3DProps {
  getMouthWord?: () => MouthWord | null;
  resetSignal?: number;
  onWebGLUnavailable?: () => void;
}

export function TractCanvas3D({
  getMouthWord,
  resetSignal = 0,
  onWebGLUnavailable,
}: TractCanvas3DProps) {
  const body = useVoice((s) => s.body);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const modelRef = useRef<VoiceModel | null>(null);
  const mouthWordRef = useRef(getMouthWord);
  mouthWordRef.current = getMouthWord;
  const unavailableRef = useRef(onWebGLUnavailable);
  unavailableRef.current = onWebGLUnavailable;
  const homeRef = useRef<(() => void) | null>(null);
  const prevResetRef = useRef(resetSignal);

  useEffect(() => {
    const m = new VoiceModel(body, engine.sampleRate || 48000);
    modelRef.current = m;
    return () => {
      if (modelRef.current === m) modelRef.current = null;
      m.dispose();
    };
  }, [body]);

  useEffect(() => {
    if (resetSignal !== prevResetRef.current) {
      prevResetRef.current = resetSignal;
      homeRef.current?.();
    }
  }, [resetSignal]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    const wrap = wrapRef.current!;
    const glCanvas = document.createElement("canvas");
    let gl: THREE.WebGLRenderer;
    try {
      gl = new THREE.WebGLRenderer({
        canvas: glCanvas,
        antialias: true,
        alpha: false,
        powerPreference: "high-performance",
      });
      if (!gl.getContext()) {
        gl.dispose();
        unavailableRef.current?.();
        return;
      }
    } catch {
      unavailableRef.current?.();
      return;
    }

    gl.outputColorSpace = THREE.LinearSRGBColorSpace;
    gl.setClearColor(0x000000, 1);

    const r = new Anatomy3D();
    r.centred = true;
    r.facing = 1;
    const glow = new Glow();
    const camera = r.camera;
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.rotateSpeed = 0.7;
    controls.zoomSpeed = 0.8;
    controls.screenSpacePanning = true;
    controls.minDistance = 20;
    controls.maxDistance = 220;

    const tween = {
      on: false,
      t: 0,
      dur: 1,
      p0: new THREE.Vector3(),
      q0: new THREE.Vector3(),
      p1: new THREE.Vector3(),
      q1: new THREE.Vector3(),
    };
    const s0 = new THREE.Spherical();
    const s1 = new THREE.Spherical();
    const off = new THREE.Vector3();

    const moveTo = (pos: THREE.Vector3, target: THREE.Vector3, dur: number) => {
      tween.p0.copy(camera.position);
      tween.q0.copy(controls.target);
      tween.p1.copy(pos);
      tween.q1.copy(target);
      tween.t = 0;
      tween.dur = dur;
      tween.on = true;
    };

    const stepTween = (dt: number) => {
      if (!tween.on) return;
      tween.t = Math.min(1, tween.t + dt / tween.dur);
      const e = ease(tween.t);
      s0.setFromVector3(off.copy(tween.p0).sub(tween.q0));
      s1.setFromVector3(off.copy(tween.p1).sub(tween.q1));
      let dth = s1.theta - s0.theta;
      dth -= Math.round(dth / (2 * Math.PI)) * 2 * Math.PI;
      s0.set(
        s0.radius + (s1.radius - s0.radius) * e,
        s0.phi + (s1.phi - s0.phi) * e,
        s0.theta + dth * e,
      );
      controls.target.lerpVectors(tween.q0, tween.q1, e);
      camera.position.copy(controls.target).add(off.setFromSpherical(s0));
      if (tween.t >= 1) tween.on = false;
    };

    const onControlStart = () => {
      tween.on = false;
    };
    controls.addEventListener("start", onControlStart);

    let posed: VoiceModel | null = null;
    const posedTarget = new THREE.Vector3();
    const home = () => {
      const m = modelRef.current;
      if (m) {
        const p = r.poses(m);
        moveTo(p.home, p.target, 0.9);
      }
    };
    homeRef.current = home;
    canvas.addEventListener("dblclick", home);

    const pet = new Petting();
    let crown: { x: number; y: number; cmPx: number } | null = null;
    let lastPt: [number, number] | null = null;
    const onHover = (e: PointerEvent) => {
      if (e.buttons !== 0 || e.pointerType === "touch" || !crown) {
        lastPt = null;
        return;
      }
      const p: [number, number] = [e.offsetX, e.offsetY];
      const near =
        Math.hypot(p[0] - crown.x, p[1] - crown.y) < 6 * crown.cmPx &&
        p[1] < crown.y + 4.5 * crown.cmPx;
      if (near && lastPt) {
        pet.stroke(Math.hypot(p[0] - lastPt[0], p[1] - lastPt[1]) / crown.cmPx);
      }
      lastPt = near ? p : null;
    };
    const offHead = () => {
      lastPt = null;
    };
    canvas.addEventListener("pointermove", onHover);
    canvas.addEventListener("pointerleave", offHead);

    const mouthOverlay = mouthWords(
      () => mouthWordRef.current?.() ?? null,
      V.green,
      (view, lips) => (view.X(lips) >= view.X({ x: lips.x - 1, y: lips.y }) ? 1 : -1),
    );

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
      gl.setPixelRatio(dpr);
      gl.setSize(Math.max(1, w), Math.max(1, h), false);
      r.resize(Math.max(1, w), Math.max(1, h));
    };
    const ro = new ResizeObserver(fit);
    ro.observe(wrap);

    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      const elapsed = Math.min(0.5, (now - last) / 1000);
      last = now;
      if (Math.min(2, window.devicePixelRatio || 1) !== dpr) fit();

      const { body: activeBody } = useVoice.getState();
      const tele = engine.latest && sameBody(engine.latest.body, activeBody) ? engine.latest : null;
      const artic = tele ? VoiceModel.articFromArray(tele.t.artic) : NEUTRAL;

      r.face.content = pet.content;
      r.face.update(tele, elapsed);

      const m = modelRef.current;
      if (m && w > 0 && h > 0) {
        if (posed !== m) {
          const p = r.poses(m);
          if (!posed) {
            camera.position.copy(p.side);
            controls.target.copy(p.target);
            moveTo(p.home, p.target, 1.6);
          } else {
            off.copy(p.target).sub(posedTarget);
            camera.position.add(off);
            controls.target.add(off);
          }
          posedTarget.copy(p.target);
          posed = m;
        }
        stepTween(dt);
        controls.update(dt);

        const f = m.frame(artic);
        r.update(m, f, artic, tele, VIEW_FLAGS, dt);
        gl.render(r.scene, camera);

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = "source-over";
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(glCanvas, 0, 0, canvas.width, canvas.height);
        cssScale(ctx, w, h);

        mouthOverlay(ctx, r.faceView(m, f, artic), m, f, artic, { w, h, dt });
        crown = r.crown(m);
        pet.update(
          elapsed,
          [crown.x + r.facing * 7 * crown.cmPx, crown.y + 0.5 * crown.cmPx],
          crown.cmPx,
        );
        pet.draw(ctx, r.facing, crown.cmPx);
        glow.apply(canvas, ctx, dpr);
      }
      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    return () => {
      homeRef.current = null;
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.removeEventListener("start", onControlStart);
      canvas.removeEventListener("dblclick", home);
      canvas.removeEventListener("pointermove", onHover);
      canvas.removeEventListener("pointerleave", offHead);
      controls.dispose();
      r.dispose();
      gl.dispose();
      gl.forceContextLoss();
    };
  }, []);

  return (
    <div ref={wrapRef} className="tract-canvas-wrap tract-canvas-3d-wrap">
      <canvas
        ref={canvasRef}
        className="tract-canvas tract-canvas-3d"
        aria-label="3D 可旋转声道人头，拖拽旋转，滚轮缩放，双击复位视角"
        role="img"
      />
    </div>
  );
}
