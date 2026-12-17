import { useRef } from "react";
import { usePhosphor } from "../usePhosphor.ts";
// Adapted from CHIMERA Bestiary (MIT). VoiceKey supplies the current voice and settings.
import type { CreatureDef } from "../../wasm/types.ts";
import { liveTelemetry, previewTelemetry } from "../creatureLive.ts";
import { TEXT, V, SLOTS, heat, pressureLevel } from "../colors.ts";
import { beamPts, dot, label, LABEL_MIN, ring, seg, type Pt } from "../render/vector.ts";

type P = [number, number];

/** Catmull-Rom through the points; closed shapes wrap around. */
function smooth(pts: P[], per: number, closed: boolean): P[] {
  const n = pts.length;
  if (n < 3) return pts.slice();
  const at = (i: number) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  const out: P[] = [];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  if (!closed) out.push(pts[n - 1]);
  return out;
}

interface TubeGeom {
  tube: string;
  label?: string;
  inView: boolean;
  pts: P[];
  cum: number[];
  length: number;
}

interface Geom {
  silhouette: P[];
  parts: { shade: number; pts: P[] }[];
  tubes: TubeGeom[];
}

const geoms = new Map<string, Geom>();
function geometry(def: CreatureDef): Geom {
  let g = geoms.get(def.id);
  if (g) return g;
  const v = def.visual;
  g = {
    silhouette: smooth(v.silhouette, 8, true),
    parts: (v.parts ?? []).map((p) => ({ shade: p.shade, pts: smooth(p.pts, 6, true) })),
    tubes: v.tubes.map((t) => {
      const pts = smooth(t.path, 6, false);
      const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      return { tube: t.tube, label: t.label, inView: t.inView !== false, pts, cum, length: cum[cum.length - 1] };
    }),
  };
  geoms.set(def.id, g);
  return g;
}

function pointAt(t: TubeGeom, s: number): P {
  let i = 1;
  while (i < t.cum.length - 1 && t.cum[i] < s) i++;
  const u = Math.max(0, Math.min(1, (s - t.cum[i - 1]) / Math.max(1e-9, t.cum[i] - t.cum[i - 1])));
  return [t.pts[i - 1][0] + (t.pts[i][0] - t.pts[i - 1][0]) * u, t.pts[i - 1][1] + (t.pts[i][1] - t.pts[i - 1][1]) * u];
}

export interface AirwayProps {
  def: CreatureDef;
  params: Record<string, number>;
}

// Callouts stay outside narrow tubes even on a phone. Each line starts at
// the actual source or the midpoint of its simulated airway.
const anchors: Record<string, Record<string, P>> = {
  songbird: { 气管: [.44,.18], 喙: [.89,.18], 左鸣管: [.35,.86], 右鸣管: [.64,.82] },
  seal: { 气管: [.47,.2], 咽: [.68,.17], 口腔: [.87,.22], 喉部: [.65,.82] },
  alligator: { 气管: [.46,.24], 咽: [.66,.21], 鼻腔: [.86,.24], 口腔: [.82,.76], 喉部: [.56,.77] },
  elephant: { 气管: [.40,.53], 咽: [.57,.09], 口腔: [.78,.12], 象鼻: [.89,.73], 声带: [.55,.66], 鼻端瓣: [.88,.43] },
};
const labelsZh: Record<string, string> = {
  "Left voice": "左鸣管", "Right voice": "右鸣管", "Larynx": "喉部", "Vocal folds": "声带",
  "Trunk valve": "鼻端瓣", "Trachea": "气管", "Beak": "喙", "Pharynx": "咽",
  "Mouth": "口腔", "Nostrils": "鼻腔", "Trunk": "象鼻",
};

/**
 * The creature as a vector drawing, in the language of the human face: the outline in bright blue,
 * tissue dimmer, airway walls at the simulated width with cross-section rungs lit by sound
 * pressure, sound sources as rings in slot colours with ripples paced by the pitch, and labelled sound sources.
 */
export function CreatureView({ def, params }: AirwayProps) {
  const glyph = useRef<{ peak: Record<string, number>; phase: Record<string, number> }>({ peak: {}, phase: {} });
  const ref = usePhosphor(({ ctx, w, h, dt }) => {
    const vis = def.visual;
    const geo = geometry(def);
    const live = liveTelemetry(def.id);
    const tele = live ?? previewTelemetry(def, params);
    const vw = vis.view.x1 - vis.view.x0, vh = vis.view.y1 - vis.view.y0;
    const sc = Math.min((w * 0.86) / vw, ((h - 36) * 0.9) / vh);
    const ox = w / 2 - ((vis.view.x0 + vis.view.x1) / 2) * sc;
    const oy = h / 2 + ((vis.view.y0 + vis.view.y1) / 2) * sc;
    const S = ([x, y]: P): Pt => [ox + x * sc, oy - y * sc];

    beamPts(ctx, geo.silhouette.map(S), V.blue, 1.7, { hot: true, close: true });
    for (const part of geo.parts) beamPts(ctx, part.pts.map(S), part.shade > 0.5 ? V.blueMid : V.blueDim, 1, { close: true, alpha: 0.9 });

    // airways: walls at the simulated width (drawn wider than life so narrow tubes stay legible)
    const exaggerate = vis.tubeScale ?? 1.6;
    const labels: { text: string; x: number; y: number; color: string }[] = [];
    for (const tg of geo.tubes) {
      const data = tele.tubes[tg.tube];
      if (!data) continue;
      const n = data.areas.length;
      const half = (k: number) => Math.sqrt(Math.max(0, data.areas[Math.min(n - 1, k)]) / Math.PI) * exaggerate;
      const frame = (s: number) => {
        const a = pointAt(tg, Math.max(0, s - 0.02 * tg.length)), b = pointAt(tg, Math.min(tg.length, s + 0.02 * tg.length));
        const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
        return { p: pointAt(tg, s), nx: -dy / l, ny: dx / l };
      };
      const wallA: Pt[] = [], wallB: Pt[] = [];
      for (let k = 0; k <= n; k++) {
        const { p, nx, ny } = frame((k / n) * tg.length);
        const r = half(k);
        wallA.push(S([p[0] + nx * r, p[1] + ny * r]));
        wallB.push(S([p[0] - nx * r, p[1] - ny * r]));
      }
      beamPts(ctx, wallA, V.blue, 1.2, { hot: true });
      beamPts(ctx, wallB, V.blue, 1.2, { hot: true });
      for (let k = 0; k < n; k++) {
        const { p, nx, ny } = frame(((k + 0.5) / n) * tg.length);
        const r = half(k);
        const lvl = live ? Math.pow(pressureLevel(data.rms[k] * 0.6), 0.85) : 0;
        const [x0, y0] = S([p[0] + nx * r, p[1] + ny * r]), [x1, y1] = S([p[0] - nx * r, p[1] - ny * r]);
        seg(ctx, x0, y0, x1, y1, live ? heat(lvl) : V.blueDim, 1, { alpha: live ? 0.35 + 0.65 * lvl : 0.6 });
      }
      if (tg.label && tg.inView) {
        const m = S(pointAt(tg, tg.length * 0.5));
        labels.push({ text: labelsZh[tg.label] ?? tg.label, x: m[0], y: m[1], color: TEXT.secondary });
      }
    }

    // sound sources: a ring sized by the vibration envelope, ripples paced by the pitch
    const pp = def.params.find((p) => p.role === "pitch");
    const paramValue = (key: string, dflt: number) => (live ? (live.params[key] ?? dflt) : (params?.[key] ?? dflt));
    const pitch = pp ? paramValue(pp.key, pp.default) : 200;
    const rate = 1.2 + 4.8 * Math.max(0, Math.min(1, Math.log(pitch / 10) / Math.log(900)));
    (vis.sources ?? []).forEach((s, i) => {
      const color = SLOTS[i % 4];
      const raw = Math.max(0, Math.min(1, live?.source[s.key] ?? 0));
      const pk = Math.max(raw, (glyph.current.peak[s.key] ?? 0) * Math.exp(-dt / 0.18));
      glyph.current.peak[s.key] = pk;
      const ph = ((glyph.current.phase[s.key] ?? 0) + dt * rate) % 1;
      glyph.current.phase[s.key] = ph;
      const [x, y] = S(s.at);
      const r0 = 3.5 + 6 * pk;
      if (pk > 0.04) for (let j = 0; j < 3; j++) {
        const u = (ph + j / 3) % 1;
        ring(ctx, x, y, r0 + u * 24, color, 1, { alpha: (1 - u) * Math.min(1, pk * 1.3) * 0.8 });
      }
      ring(ctx, x, y, r0, color, 1.5, { hot: true });
      dot(ctx, x, y, 1.8, color);
      labels.push({ text: labelsZh[s.label] ?? s.label, x, y, color });
    });

    for (const l of labels) {
      const anchor = anchors[def.id]?.[l.text];
      if (!anchor) continue;
      const [x, y] = anchor;
      seg(ctx, l.x, l.y, w * x, h * y, l.color, 0.9, { alpha: 0.55 });
      label(ctx, l.text, w * x, h * y, { size: LABEL_MIN, color: l.color, align: "center", baseline: "middle" });
    }
  });
  return <canvas ref={ref} className="creature-canvas" aria-label="动物声道剖面、声源与实时声压" role="img"/>;
}
