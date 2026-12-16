/**
 * Customizable tone keybindings, ergonomic presets, persistence, and key-code matching
 * for VoiceKey's live tone control (1..4). Zero WASM dependencies.
 */
import type { InputSchemeId } from "./schemes.ts";

export type BindableTone = 1 | 2 | 3 | 4;
export type ToneKeyBindings = Record<BindableTone, string>;

export interface ToneKeyPreset {
  id: string;
  label: string;
  description: string;
  bindings: ToneKeyBindings;
}

export const TONE_KEY_PRESETS: readonly ToneKeyPreset[] = [
  {
    id: "two_hand_space",
    label: "双手主区（默认）",
    description: "空格=1声平声，左Shift=2声，右 ;=3声，右 '=4声（微软双拼下 ; 为 ing）",
    bindings: { 1: "Space", 2: "ShiftLeft", 3: "Semicolon", 4: "Quote" },
  },
  {
    id: "classic_left",
    label: "左手控调（Tab / 空格 / Shift / Ctrl）",
    description: "以空格替代大写键，兼容无右 Shift 键盘",
    bindings: { 1: "Tab", 2: "Space", 3: "Shift", 4: "Control" },
  },
  {
    id: "two_hand",
    label: "双手均衡（Tab / 左Shift / 右Shift / '）",
    description: "左手 Tab / 左Shift 控 1/2 声，右手 右Shift / ' 控 3/4 声",
    bindings: { 1: "Tab", 2: "ShiftLeft", 3: "ShiftRight", 4: "Quote" },
  },
  {
    id: "two_hand_mods",
    label: "双手对称修饰",
    description: "左Alt / 左Shift + 右Shift / 右Alt，左右手分工按压",
    bindings: { 1: "AltLeft", 2: "ShiftLeft", 3: "ShiftRight", 4: "AltRight" },
  },
  {
    id: "right_punct",
    label: "右手符号控调",
    description: "右手 [ / ' / / / 右Shift 专控四声，左手专注拼音",
    bindings: { 1: "BracketLeft", 2: "Quote", 3: "Slash", 4: "ShiftRight" },
  },
];

export const DEFAULT_TONE_BINDINGS: ToneKeyBindings = { ...TONE_KEY_PRESETS[0].bindings };

const STORAGE_KEY = "voicekey.toneKeyBindings.v3";

export function loadToneBindings(): ToneKeyBindings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TONE_BINDINGS };
    const parsed = JSON.parse(raw) as Partial<Record<string, unknown>>;
    const b1 = parsed["1"];
    const b2 = parsed["2"];
    const b3 = parsed["3"];
    const b4 = parsed["4"];
    if (
      typeof b1 === "string" &&
      b1 &&
      b1 !== "CapsLock" &&
      typeof b2 === "string" &&
      b2 &&
      b2 !== "CapsLock" &&
      typeof b3 === "string" &&
      b3 &&
      b3 !== "CapsLock" &&
      typeof b4 === "string" &&
      b4 &&
      b4 !== "CapsLock"
    ) {
      return { 1: b1, 2: b2, 3: b3, 4: b4 };
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_TONE_BINDINGS };
}

export function saveToneBindings(bindings: ToneKeyBindings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(bindings));
  } catch {
    // ignore storage errors
  }
}

export function codeMatchesBinding(code: string, binding: string): boolean {
  if (binding === "Shift") return code === "ShiftLeft" || code === "ShiftRight" || code === "Shift";
  if (binding === "Control") return code === "ControlLeft" || code === "ControlRight" || code === "Control";
  if (binding === "Alt") return code === "AltLeft" || code === "AltRight" || code === "Alt";
  return code === binding;
}

export function isBindingActive(heldCodes: ReadonlySet<string>, binding: string): boolean {
  for (const code of heldCodes) {
    if (codeMatchesBinding(code, binding)) return true;
  }
  return false;
}

export function isCodeBoundToAnyTone(code: string, bindings: ToneKeyBindings): boolean {
  return (
    codeMatchesBinding(code, bindings[1]) ||
    codeMatchesBinding(code, bindings[2]) ||
    codeMatchesBinding(code, bindings[3]) ||
    codeMatchesBinding(code, bindings[4])
  );
}

export function resolveToneFromHeldCodes(
  heldCodes: ReadonlySet<string>,
  bindings: ToneKeyBindings,
): BindableTone | undefined {
  const ordered = [...heldCodes].reverse();
  for (const code of ordered) {
    if (codeMatchesBinding(code, bindings[4])) return 4;
    if (codeMatchesBinding(code, bindings[3])) return 3;
    if (codeMatchesBinding(code, bindings[2])) return 2;
    if (codeMatchesBinding(code, bindings[1])) return 1;
  }
  return undefined;
}

export function bindingsUseAlt(bindings: ToneKeyBindings): boolean {
  return ([1, 2, 3, 4] as const).some((t) => {
    const b = bindings[t];
    return b === "Alt" || b === "AltLeft" || b === "AltRight";
  });
}

export function bindingsUseControl(bindings: ToneKeyBindings): boolean {
  return ([1, 2, 3, 4] as const).some((t) => {
    const b = bindings[t];
    return b === "Control" || b === "ControlLeft" || b === "ControlRight";
  });
}

export function bindingsUseSpace(bindings: ToneKeyBindings): boolean {
  return ([1, 2, 3, 4] as const).some((t) => bindings[t] === "Space");
}

const BINDING_LABELS: Readonly<Record<string, string>> = {
  Space: "空格",
  Tab: "Tab",
  CapsLock: "CapsLock",
  Shift: "Shift",
  ShiftLeft: "左Shift",
  ShiftRight: "右Shift",
  Control: "Ctrl",
  ControlLeft: "左Ctrl",
  ControlRight: "右Ctrl",
  Alt: "Alt",
  AltLeft: "左Alt",
  AltRight: "右Alt",
  Quote: "'",
  Slash: "/",
  Period: ".",
  Comma: ",",
  Semicolon: ";",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
};

export function formatBindingLabel(binding: string): string {
  if (BINDING_LABELS[binding]) return BINDING_LABELS[binding];
  if (/^Numpad[0-9]$/.test(binding)) return `小键盘${binding.slice(6)}`;
  return binding;
}

export function validateToneKeyCandidate(code: string, scheme: InputSchemeId): string | null {
  if (code === "CapsLock") return "CapsLock 易触发系统大小写锁定，已弃用，请改用空格或其他按键";
  if (/^Key[A-Z]$/.test(code)) return "字母键用于拼音输入，不能设为声调键";
  if (/^Digit[0-9]$/.test(code)) return "数字键用于选候选字或数字标调，不能绑定";
  if (code === "Backspace" || code === "Enter" || code === "Escape") {
    return "功能键（退格/回车/Esc）不能绑定";
  }
  if (code === "MetaLeft" || code === "MetaRight" || code === "OSLeft" || code === "OSRight") {
    return "Command / Win 键会被系统拦截，请改用其他按键";
  }
  if (code === "Semicolon" && scheme === "ms") {
    return "微软双拼下 ; 用于韵母 ing，请换其他按键";
  }
  return null;
}
