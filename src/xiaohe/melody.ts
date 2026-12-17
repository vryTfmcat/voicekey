import type { SingingLanguage } from "./vocals.ts";

/** Score times are in seconds, before applying the player's speed multiplier. */
export interface MelodyNote {
  midi: number;
  at: number;
  duration: number;
}

export interface Melody {
  title: string;
  notes: MelodyNote[];
  lyrics: string;
  language?: SingingLanguage;
  bpm: number;
}

export const DEFAULT_LYRICS = "晚风轻轻吹过山谷";
export const PIANO_KEYS = "AWSEDFTGYHUJK";
export const WHITE_KEYS = [0, 2, 4, 5, 7, 9, 11, 12];
export const BLACK_KEYS = [1, 3, 6, 8, 10];
const names = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
export const pitchName = (midi: number) => names[midi % 12] + (Math.floor(midi / 12) - 1);

/** Keep the preferred C-to-C span when possible, including its upper C. */
export function keyboardBase(midi: number, preferred: number) {
  return midi >= preferred && midi <= preferred + 12 ? preferred : Math.floor(midi / 12) * 12;
}

export function hint(midi: number, preferred: number) {
  return PIANO_KEYS[midi - keyboardBase(midi, preferred)];
}

const scale = [0, 2, 4, 5, 7, 9, 11];

/** C major numbered notation. Each digit starts a beat. '/' halves it and '-' adds a beat. */
export function parseNumbers(text: string, bpm = 96): MelodyNote[] {
  if (text.length > 12000 || !Number.isFinite(bpm) || bpm < 30 || bpm > 240)
    throw Error("简谱最多 12000 个字符，速度范围 30–240 BPM。");
  const clean = text.replace(/[\s|｜]/g, "").replaceAll("’", "'").replaceAll("，", ",");
  const read = /([#b]?)([0-7])([',]?)(\/{0,2})(\.?)(-*)/y;
  const result: MelodyNote[] = [];
  let at = 0;
  for (let i = 0; i < clean.length; i = read.lastIndex) {
    const token = read.exec(clean);
    if (!token) throw Error("无法识别「" + clean.slice(i, i + 5) + "」，请检查简谱。");
    const [, accidental, digit, octave, halves, dot, extra] = token;
    const duration = (2 ** -halves.length * (dot ? 1.5 : 1) + extra.length) * 60 / bpm;
    if (digit !== "0") {
      const midi = 60 + scale[Number(digit) - 1] + (octave === "'" ? 12 : octave ? -12 : 0)
        + (accidental === "#" ? 1 : accidental ? -1 : 0);
      result.push({ midi, at, duration });
    } else if (accidental || octave) throw Error("休止符 0 不能带升降或八度标记。");
    at += duration;
  }
  if (!result.length) throw Error("请至少输入一个音符。");
  return result;
}

function song(title: string, digits: string, lyrics: string, bpm: number): Melody {
  return { title, notes: parseNumbers(digits, bpm), lyrics, bpm };
}

// Original practice lines, aligned one character per note.
export const SONGS: Melody[] = [
  song("晚风 · 入门", "1 2 3 5 | 3 2 1 1-", DEFAULT_LYRICS, 86),
  song("小星星", "1155 665- | 4433 221- | 5544 332- | 5544 332- | 1155 665- | 4433 221-",
    "天边亮起一颗星小船摇过水青青微风吹呀晚风轻小小波纹像眼睛天边亮起一颗星小船摇过水青青", 102),
  song("欢乐颂", "3345 5432 | 1123 3.2/2- | 3345 5432 | 1123 2.1/1-",
    "听见清晨的风吹来窗前开满了鲜花一起沿着河边走吧放声唱出心里话", 112),
  song("两只老虎", "1231 1231 | 345- 345- | 5/6/5/4/31 5/6/5/4/31 | 15,1- 15,1-",
    "两只老虎两只老虎穿过桥穿过桥一只戴着草帽一只拎着背包去春游去春游", 110),
];
