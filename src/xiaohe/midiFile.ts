import type { Melody, MelodyNote } from "./melody.ts";

export const MAX_MIDI_BYTES = 4 * 1024 * 1024;

class Reader {
  offset = 0;
  constructor(readonly bytes: Uint8Array) {}

  take(length: number) {
    if (this.offset + length > this.bytes.length) throw Error("MIDI 文件不完整，请检查音轨长度。");
    const start = this.offset;
    this.offset += length;
    return this.bytes.subarray(start, this.offset);
  }
  byte() {
    if (this.offset >= this.bytes.length) throw Error("MIDI 事件不完整。");
    return this.bytes[this.offset++];
  }
  uint(size: number) {
    let n = 0;
    while (size--) n = n * 256 + this.byte();
    return n;
  }
  variable() {
    let n = 0;
    for (let i = 0; i < 4; i++) {
      const b = this.byte();
      n = n * 128 + (b & 127);
      if (b < 128) return n;
    }
    throw Error("MIDI 事件的长度或时间无效。");
  }
  chunk(id: string) {
    if (String.fromCharCode(...this.take(4)) !== id) throw Error("未找到 " + id + "，请使用标准 MIDI 文件。");
    return new Reader(this.take(this.uint(4)));
  }
}

interface Tempo { tick: number; micros: number; seconds: number }
interface EventNote { tick: number; end: number; midi: number }

/** Timing events from every track share the same tick clock in SMF 0 and 1. */
function timeline(tempos: Tempo[], ppq: number) {
  tempos.sort((a, b) => a.tick - b.tick);
  const elapsed = (tempo: Tempo, tick: number) => (tick - tempo.tick) * tempo.micros / ppq / 1e6;
  for (let i = 1; i < tempos.length; i++) {
    const prev = tempos[i - 1];
    tempos[i].seconds = prev.seconds + elapsed(prev, tempos[i].tick);
  }
  return (tick: number) => {
    let l = 0, r = tempos.length;
    while (r - l > 1) {
      const mid = (l + r) >> 1;
      if (tempos[mid].tick <= tick) l = mid;
      else r = mid;
    }
    const tempo = tempos[l];
    return { seconds: tempo.seconds + elapsed(tempo, tick), bpm: Math.round(6e7 / tempo.micros) };
  };
}

export function readMidi(bytes: Uint8Array, filename: string): Melody[] {
  if (bytes.length > MAX_MIDI_BYTES) throw Error("请选择 4 MB 以内的 MIDI 文件。");
  const input = new Reader(bytes);
  const header = input.chunk("MThd");
  const format = header.uint(2), count = header.uint(2), ppq = header.uint(2);
  if (format > 1 || !ppq || ppq >= 0x8000) throw Error("请导出为 MIDI 0 或 1 型，使用每拍脉冲计时。");
  if (!count || count > 256) throw Error("MIDI 音轨数量应为 1–256。");
  const tempos: Tempo[] = [{ tick: 0, micros: 500000, seconds: 0 }];
  const parts: { title: string; notes: EventNote[] }[] = [];
  let events = 0;
  for (let t = 1; t <= count; t++) {
    const track = input.chunk("MTrk");
    const channels = new Map<number, EventNote[]>();
    const open = new Map<number, EventNote>();
    let name = "", tick = 0, running = 0;
    while (track.offset < track.bytes.length) {
      if (++events > 250000) throw Error("事件过多，请单独导出旋律音轨。");
      tick += track.variable();
      let status = track.byte();
      if (status < 128) {
        if (!running) throw Error("MIDI 缺少通道状态。");
        track.offset--;
        status = running;
      }
      running = status < 0xf0 ? status : 0;
      if (status === 0xff) {
        const type = track.byte(), data = track.take(track.variable());
        if (type === 0x2f) break;
        if (type === 3) name = new TextDecoder().decode(data.subarray(0, 128)).trim().slice(0, 48);
        if (type === 0x51 && data.length === 3) {
          const micros = new Reader(data).uint(3);
          if (micros) tempos.push({ tick, micros, seconds: 0 });
        }
        continue;
      }
      if (status === 0xf0 || status === 0xf7) {
        track.take(track.variable());
        continue;
      }
      if (status >= 0xf0) throw Error("MIDI 含有不支持的系统事件。");
      const kind = status >> 4, ch = status & 15;
      const midi = track.byte();
      const value = kind === 12 || kind === 13 ? 0 : track.byte();
      if (midi > 127 || value > 127) throw Error("MIDI 事件的数据无效。");
      if ((kind !== 8 && kind !== 9) || ch === 9) continue;
      const key = 128 * ch + midi;
      const held = open.get(key);
      if (held) {
        held.end = tick;
        open.delete(key);
      }
      if (kind === 9 && value > 0) {
        const note = { midi, tick, end: tick };
        const notes = channels.get(ch) ?? [];
        notes.push(note);
        channels.set(ch, notes);
        open.set(key, note);
      }
    }
    for (const note of open.values()) note.end = tick;
    for (const [channel, notes] of channels) {
      parts.push({ title: (name || "音轨 " + t) + " · CH " + (channel + 1), notes });
    }
  }

  const time = timeline(tempos, ppq);
  const melodies: Melody[] = [];
  for (const part of parts) {
    // The singer has one vocal tract. Keep the highest simultaneous note and
    // end overlapping notes at the next onset, preserving actual gaps.
    const line: EventNote[] = [];
    for (const n of part.notes) {
      if (n.end <= n.tick) continue;
      const last = line.at(-1);
      if (last?.tick !== n.tick) line.push(n);
      else if (n.midi > last.midi) line[line.length - 1] = n;
    }
    if (!line.length) continue;
    const first = time(line[0].tick);
    const notes: MelodyNote[] = line.map((n, i) => {
      const start = time(n.tick).seconds;
      const end = time(Math.min(n.end, line[i + 1]?.tick ?? Infinity)).seconds;
      return { midi: n.midi, at: start - first.seconds, duration: end - start };
    });
    melodies.push({ title: filename.replace(/\.midi?$/i, "") + " · " + part.title, bpm: first.bpm, lyrics: "", notes });
  }
  if (!melodies.length) throw Error("文件中没有可演唱的旋律，已略过第 10 通道的鼓轨。");
  return melodies;
}
