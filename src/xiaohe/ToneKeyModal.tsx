import { useEffect, useState } from "react";
import type { InputSchemeId } from "./schemes.ts";
import {
  bindingsUseSpace,
  codeMatchesBinding,
  DEFAULT_TONE_BINDINGS,
  formatBindingLabel,
  TONE_KEY_PRESETS,
  validateToneKeyCandidate,
  type BindableTone,
  type ToneKeyBindings,
} from "./toneBindings.ts";

export interface ToneKeyModalProps {
  bindings: ToneKeyBindings;
  scheme: InputSchemeId;
  onChange: (next: ToneKeyBindings) => void;
  onClose: () => void;
}

const TONE_META: { tone: BindableTone; label: string; mark: string }[] = [
  { tone: 1, label: "1 声（平声 / 阴平）", mark: "ˉ" },
  { tone: 2, label: "2 声（阳平）", mark: "ˊ" },
  { tone: 3, label: "3 声（上声）", mark: "ˇ" },
  { tone: 4, label: "4 声（去声）", mark: "ˋ" },
];

export function ToneKeyModal({ bindings, scheme, onChange, onClose }: ToneKeyModalProps) {
  const [recordingTone, setRecordingTone] = useState<BindableTone | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (recordingTone === null) {
        if (e.code === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
        return;
      }

      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;

      if (e.code === "Escape") {
        setRecordingTone(null);
        setErrorMsg(null);
        return;
      }

      const invalidReason = validateToneKeyCandidate(e.code, scheme);
      if (invalidReason) {
        setErrorMsg(invalidReason);
        return;
      }

      const next: ToneKeyBindings = { ...bindings };
      for (const t of [1, 2, 3, 4] as const) {
        if (t !== recordingTone && codeMatchesBinding(e.code, next[t])) {
          next[t] = bindings[recordingTone];
        }
      }
      next[recordingTone] = e.code;
      onChange(next);
      setRecordingTone(null);
      setErrorMsg(null);
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [recordingTone, bindings, scheme, onChange, onClose]);

  const activePresetId =
    TONE_KEY_PRESETS.find(
      (p) =>
        p.bindings[1] === bindings[1] &&
        p.bindings[2] === bindings[2] &&
        p.bindings[3] === bindings[3] &&
        p.bindings[4] === bindings[4],
    )?.id ?? null;

  const hasSpace = bindingsUseSpace(bindings);
  const hasMsConflict =
    scheme === "ms" && ([1, 2, 3, 4] as const).some((t) => bindings[t] === "Semicolon");

  return (
    <div
      className="xh-keybind-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="自定义声调按键"
      onClick={(e) => {
        if (e.target === e.currentTarget && recordingTone === null) onClose();
      }}
    >
      <div className="xh-keybind-card">
        <div className="xh-setup-head">
          <h2>声调按键设置 · 双手分工或单键录制</h2>
          <p>
            可一键选用左右手协同方案减轻左手压力，或点击右侧按键直接录制任意非字母功能键/符号键
          </p>
        </div>

        <div className="xh-kb-section-title">快捷手感预设</div>
        <div className="xh-kb-preset-grid" role="group" aria-label="声调按键预设">
          {TONE_KEY_PRESETS.map((preset) => {
            const active = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                className={`xh-kb-preset-card ${active ? "is-active" : ""}`}
                onClick={() => {
                  setRecordingTone(null);
                  setErrorMsg(null);
                  onChange({ ...preset.bindings });
                }}
              >
                <div className="xh-kb-preset-top">
                  <strong>{preset.label}</strong>
                  <span className="xh-kb-preset-keys">
                    {formatBindingLabel(preset.bindings[1])} / {formatBindingLabel(preset.bindings[2])} /{" "}
                    {formatBindingLabel(preset.bindings[3])} / {formatBindingLabel(preset.bindings[4])}
                  </span>
                </div>
                <span>{preset.description}</span>
              </button>
            );
          })}
        </div>

        <div className="xh-kb-section-title">逐声调自定义按键（按住修饰键再敲拼音）</div>
        <div className="xh-kb-rows">
          {TONE_META.map(({ tone, label, mark }) => {
            const isRec = recordingTone === tone;
            return (
              <div key={tone} className="xh-kb-row">
                <div className="xh-kb-row-label">
                  <span className="xh-kb-tone-badge" data-tone={tone}>
                    {mark}
                  </span>
                  <span>{label}</span>
                </div>
                <button
                  type="button"
                  data-tone-bind={tone}
                  className={`xh-kb-record-btn ${isRec ? "is-recording" : ""}`}
                  onClick={() => {
                    setErrorMsg(null);
                    setRecordingTone(isRec ? null : tone);
                  }}
                >
                  {isRec ? "请按下任意按键…（Esc 取消）" : formatBindingLabel(bindings[tone])}
                </button>
              </div>
            );
          })}
        </div>

        {errorMsg && <div className="xh-kb-error">{errorMsg}</div>}

        {hasSpace && (
          <div className="xh-kb-warn">
            提示：按住「空格」同时敲拼音可触发对应声调；单点「空格」仍可正常用于全拼上音或插入逗号停顿。
          </div>
        )}

        {hasMsConflict && (
          <div className="xh-kb-warn">
            注意：当前为「微软双拼」，分号键 <code>;</code> 用于韵母 <code>ing</code>，建议将声调键改绑到其他按键。
          </div>
        )}

        <div className="xh-kb-footer">
          <button
            type="button"
            className="xh-prac-tool-btn"
            onClick={() => {
              setRecordingTone(null);
              setErrorMsg(null);
              onChange({ ...DEFAULT_TONE_BINDINGS });
            }}
          >
            恢复默认（空格 / 左Shift / ; / &apos;）
          </button>
          <button
            type="button"
            className="xh-prac-apply-btn"
            onClick={() => {
              setRecordingTone(null);
              onClose();
            }}
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
}
