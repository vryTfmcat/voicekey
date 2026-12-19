import { BLACK_KEYS, WHITE_KEYS, keyRows, pitchName, type Layout } from "./melody.ts";

interface Props {
  layout: Layout;
  base: number;
  live: boolean;
  raised: boolean;
  strikeRaised: boolean;
  lit: number | null | undefined;
  prompt: string;
  down: (id: string, pitch: number, extend: boolean) => void;
  up: (id: string) => void;
}

const blackPositions = [1, 2, 4, 5, 6];

export function PitchKeyboard({ layout, base, live, raised, strikeRaised, lit, prompt, down, up }: Props) {
  const scale = layout === "scale";
  const needsSharp = prompt.startsWith("空格+");
  const rows = keyRows[layout];

  return <div className="vk-keybed" data-layout={layout}>
    {rows.map(({ offset, labels }) => {
      function key(semitone: number, black: boolean) {
        const degree = WHITE_KEYS.indexOf(semitone);
        const shortcut = live ? (black ? "" : String(degree + 1)) : labels[scale ? degree : semitone];
        const natural = base + offset + semitone;
        const pitch = natural + Number(raised);
        const target = !!prompt && shortcut === prompt.at(-1);
        // Keep the sounding pitch visible if Space is released before the note, or a MIDI
        // sharp sounds on the diatonic layout. Only subsequent strikes use the new modifier.
        const sounding = lit === natural + Number(scale && strikeRaised);
        return <button key={semitone} aria-label={pitchName(pitch)} data-key={shortcut}
          data-target={target && raised === needsSharp} data-prepare={target && raised !== needsSharp}
          className={black ? "vk-black" : "vk-white"} aria-pressed={sounding}
          style={black ? { left: blackPositions[BLACK_KEYS.indexOf(semitone)] * 12.5 + "%" } : undefined}
          onPointerDown={e => {
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            down("p" + e.pointerId, pitch, e.shiftKey);
          }}
          onLostPointerCapture={e => up("p" + e.pointerId)}
          onPointerUp={e => up("p" + e.pointerId)}
          onPointerCancel={e => up("p" + e.pointerId)}
          onClick={e => {
            if (e.detail === 0) {
              const id = "tap" + performance.now();
              down(id, pitch, e.shiftKey);
              setTimeout(() => up(id), 240);
            }
          }}>
          <span>{pitchName(sounding && lit != null ? lit : pitch)}</span><b>{shortcut}</b>
        </button>;
      }
      return <div className="vk-piano" key={offset}>
        {WHITE_KEYS.map(n => key(n, false))}
        {!scale && BLACK_KEYS.map(n => key(n, true))}
      </div>;
    })}
  </div>;
}
