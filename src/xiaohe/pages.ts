export type InstrumentMode = "play" | "follow" | "beatbox" | "creature";
export const isInstrument = (page: string): page is InstrumentMode =>
  page === "play" || page === "follow" || page === "beatbox" || page === "creature";

export type Page = "keyboard" | "practice" | "studio" | "learn" | "learn-rules" | InstrumentMode;

export function pageFromHash(): Page {
  const hash = window.location.hash.slice(1);
  if (hash === "learn-ipa") return "learn";
  return hash === "learn" || hash === "learn-rules" || hash === "practice" || hash === "studio" || isInstrument(hash) ? hash : "keyboard";
}
