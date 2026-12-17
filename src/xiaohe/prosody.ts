import { EXHALE_LABEL, planPhrases, type Gesture, type Phrase, type Plan } from "../wasm/engine.ts";
import { midiToHz, type Voice } from "./voice.ts";
import type { PendingInitial } from "./keyboardAudio.ts";

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Keep the lexicon's sandhi and phrase contours. Shorten unstressed finals and
 * give the last syllable room to finish before a punctuation break. */
export function sentencePlan(phrases: Phrase[], v: Voice, text: string, readings: number[] = []): Plan {
  // When Hanzi alone lose lexical neutral tones (e.g. 谢谢), use the aligned phrase reading.
  const aligned = phrases.flatMap(p => p.segments.filter(s => s.tone)).length === readings.length;
  let index = 0;
  const groups = phrases.map((p, i) => {
    const last = i === phrases.length - 1;
    return {
      ...p,
      intonation: last && /[吗呢么][。！]?$/u.test(text) ? "question" as const : p.intonation,
      pause: last ? p.pause : clamp(p.pause / v.rate, 0.12, 0.48),
      segments: p.segments.map(s => {
        if (!s.tone) return s;
        const light = aligned && readings[index++] === 5;
        return light || s.tone === 5 ? { ...s, tone: 5, stress: 0, dur: 0.108 } : s;
      }),
    };
  });
  return planPhrases(groups, { body: { female: v.female, child: v.child }, f0: midiToHz(v.midi), t0: 0, rate: v.rate });
}

const LEAD = 0.006;
const MAX_WAIT = 0.46;

/** Times in seconds on AudioContext.currentTime, independent of display refresh.
 * The next preview must not move the mouth while the last rhyme is still active. */
export class MandarinStream {
  private end = 0;
  private last = -Infinity;
  private beat = 0.34;
  private count = 0;
  private pending: Gesture[] = [];

  reset() {
    this.last = -Infinity;
    this.end = this.count = 0;
    this.beat = 0.34;
    this.pending = [];
  }

  pause(now: number) {
    this.count = 0;
    this.last = -Infinity;
    this.end = Math.max(now + 0.12, Math.min(now + MAX_WAIT, this.end + 0.12));
  }

  protect(until: number) {
    this.end = Math.max(this.end, until);
  }

  remaining(now: number) { return Math.max(0, this.end - now); }

  next(phrases: Phrase[], voice: Voice, now: number, preview: PendingInitial | null, flat = false) {
    const interval = now - this.last;
    if (interval > 0.72) {
      this.beat = 0.34;
      this.count = 0;
    } else {
      this.beat = 0.35 * this.beat + 0.65 * clamp(interval, 0.135, 0.47);
    }
    this.last = now;
    // Spend less time on unstressed syllables, not on erasing nasal closures or aspiration.
    const backlog = this.remaining(now);
    const pace = clamp((this.beat - backlog * 0.42) * 0.95 / voice.rate, 0.145, 0.365);
    const said = preview?.sounding && performance.now() - preview.startedAt > 50;
    const groups = phrases.map(p => {
      const nucleus = p.segments.findIndex(s => s.tone !== undefined);
      if (nucleus < 0) return p;
      const coda = nucleus < p.segments.length - 1 ? clamp(pace * 0.21, 0.042, 0.073) : 0;
      const first = p.segments[0];
      const continuous = said && (preview.kind === "fricative" || preview.kind === "sonorant");
      const attack = first.aspirated ? clamp(pace * 0.33, 0.075, 0.116)
        : continuous ? 0.026 : said || first.ipa === "ʔ" ? 0.038 : clamp(pace * 0.26, 0.045, 0.088);
      const vowel = clamp(pace - coda - attack, 0.09, 0.215);
      return {
        ...p,
        segments: p.segments.map((s, i) => {
          if (i < nucleus) return { ...s, dur: attack / nucleus,
            vot: s.aspirated ? Math.min(s.vot ?? 0.05, attack * 0.63) : s.vot };
          if (i > nucleus) return { ...s, dur: coda / (p.segments.length - nucleus - 1) };
          return { ...s, dur: s.tone === 5 ? vowel * 0.68 : vowel };
        }),
      };
    });
    // A small declination across a run; keep lexical contours (including the third-tone dip).
    const pitch = midiToHz(voice.midi - (flat ? 0 : Math.min(this.count++, 7) * 0.135));
    const plan = planPhrases(groups, { body: { female: voice.female, child: voice.child }, t0: -0.054, f0: pitch, rate: 1, intonation: "flat" });
    plan.gestures = plan.gestures.filter(g => g.label !== EXHALE_LABEL);
    if (flat) for (const g of plan.gestures) if (g.targets.f0) g.targets.f0 = pitch;

    // In a sustained burst, retime only what is left. Negative starts keep
    // in-progress gestures in their current phase without replaying a syllable.
    this.pending = this.pending.filter(g => g.t1 + g.rampOut > now);
    const replace = backlog > MAX_WAIT;
    if (replace) {
      const factor = 0.32 / backlog;
      this.pending = this.pending.map(g => ({
        ...g, t0: now + (g.t0 - now) * factor, t1: now + (g.t1 - now) * factor,
        rampIn: g.rampIn * factor, rampOut: g.rampOut * factor,
      }));
      this.end = now + 0.32;
    }
    const lead = Math.max(LEAD, this.end - now - 0.012);
    this.end = now + lead + plan.end;
    for (const g of plan.gestures) {
      this.pending.push({ ...g, t0: now + lead + g.t0, t1: now + lead + g.t1 });
    }
    if (replace) {
      plan.gestures = this.pending.map(g => ({ ...g, t0: g.t0 - now - lead, t1: g.t1 - now - lead }));
    }
    return { plan, replace, lead, duration: this.end - now };
  }
}
