import { useRef, useEffect, useCallback, type RefObject } from "react";
import { engine } from "../../audio/AudioEngine.ts";
import { useXiaoheStore } from "../keyboardAudio.ts";
import { useVoice } from "../voice.ts";
import { utter, type Unit } from "./phonetics.ts";

// Keep fast keystrokes in order. A navigation or blur invalidates pending audio startup too.
export function useSpeaker(stopRef: RefObject<(() => void) | null>) {
  const session = useRef(0),
    tail = useRef(0),
    timer = useRef<number | undefined>(undefined);
  const stop = useCallback(() => {
    session.current++;
    window.clearTimeout(timer.current);
    engine.stopSpeech();
    tail.current = 0;
  }, []);
  useEffect(() => {
    stopRef.current = stop;
    const off = engine.onRebuilt(stop);
    const hidden = () => {
      if (document.hidden) stop();
    };
    window.addEventListener("blur", stop);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      stopRef.current = null;
      off();
      stop();
      window.removeEventListener("blur", stop);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [stop, stopRef]);
  const speak = useCallback(
    async (units: Unit[], demo = false) => {
      if (demo) stop();
      const id = session.current;
      if (!engine.running) await useXiaoheStore.getState().ensureStarted();
      if (session.current !== id || !engine.running) return;
      const play = (i: number) => {
        if (id !== session.current) return;
        const u = units[i];
        const now = performance.now() / 1000;
        const lead = Math.max(0.006, tail.current - now);
        const { body, voice } = useVoice.getState();
        const p = utter(u, body, voice.rate * (demo ? 1 : 1.06 + Math.min(0.45, lead * 0.5)));
        engine.scheduleGestures(p.gestures, lead);
        tail.current = now + lead + p.end;
        if (i + 1 < units.length)
          timer.current = window.setTimeout(
            () => play(i + 1),
            1000 * (p.end + lead + (units[i + 1].id === u.id ? -0.025 : 0.045)),
          );
      };
      if (units.length) play(0);
    },
    [stop],
  );
  return { speak, stop };
}
