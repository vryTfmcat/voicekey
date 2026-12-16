import { useEffect, useState } from "react";
import type { ChimeraLoadProgress } from "../wasm/chimera.ts";
import { SCHEME_LIST, type InputSchemeId } from "./schemes.ts";
import {
  DEFAULT_TONE_BINDINGS,
  formatBindingLabel,
  type ToneKeyBindings,
} from "./toneBindings.ts";

export interface SetupModalProps {
  scheme: InputSchemeId;
  pickedScheme: InputSchemeId | null;
  onPickScheme: (id: InputSchemeId) => void;
  onConfirm: () => void;
  toneBindings?: ToneKeyBindings;
  onOpenKeybind?: () => void;
  engineProgress?: ChimeraLoadProgress;
  pendingAutoEnter?: boolean;
  onRetryEngine?: () => void;
}

export function SetupModal({
  scheme,
  pickedScheme,
  onPickScheme,
  onConfirm,
  toneBindings = DEFAULT_TONE_BINDINGS,
  onOpenKeybind,
  engineProgress,
  pendingAutoEnter = false,
  onRetryEngine,
}: SetupModalProps) {
  const [slowNetwork, setSlowNetwork] = useState(false);

  const isLoading = Boolean(
    engineProgress && (engineProgress.phase === "downloading" || engineProgress.phase === "compiling"),
  );
  const isError = engineProgress?.phase === "error";

  useEffect(() => {
    if (!isLoading) {
      setSlowNetwork(false);
      return;
    }
    const timer = setTimeout(() => setSlowNetwork(true), 4000);
    return () => clearTimeout(timer);
  }, [isLoading]);

  const pickedMeta = pickedScheme ? SCHEME_LIST.find((x) => x.id === pickedScheme) : null;
  const percent = engineProgress?.percent ?? 100;

  let confirmText = "请先在上方点击选择一个输入方案";
  if (pickedMeta) {
    if (!engineProgress || engineProgress.phase === "ready") {
      confirmText = `使用「${pickedMeta.label}」开始发声并激活音频`;
    } else if (pendingAutoEnter) {
      confirmText = `已选定「${pickedMeta.label}」，声道引擎加载完成后自动进入（${percent}%）…`;
    } else {
      confirmText = `先选定「${pickedMeta.label}」· 引擎就绪后立即进入（${percent}%）`;
    }
  }

  return (
    <div className="xh-setup-backdrop" role="dialog" aria-modal="true" aria-label="选择输入方案与按键说明">
      <div className="xh-setup-card">
        <div className="xh-setup-head">
          <h2>语键 VoiceKey · 选择拼音方案开始说话</h2>
          <p>中文实时发声键盘：每次进入请先确认双拼方案或全拼，按键即刻发声并实时预测汉字</p>
        </div>

        {engineProgress && engineProgress.phase !== "ready" && (
          <div className={`xh-boot-progress ${isError ? "is-error" : ""}`} role="status">
            <div className="xh-boot-progress-top">
              <span>
                {isError
                  ? `声道引擎加载失败：${engineProgress.error || "网络异常"}`
                  : engineProgress.phase === "compiling"
                    ? "正在初始化物理声道引擎…"
                    : "正在后台加载离线声道引擎（约 1.3 MB）…"}
              </span>
              <strong>{isError ? "失败" : `${percent}%`}</strong>
            </div>
            <div className="xh-boot-progress-track">
              <div
                className="xh-boot-progress-fill"
                style={{ width: `${Math.max(4, Math.min(100, percent))}%` }}
              />
            </div>
            {slowNetwork && !isError && (
              <div className="xh-boot-progress-note">
                当前网络较慢，可先在下方选择拼音方案；加载完成后将自动缓存到本地，下次打开可秒开。
              </div>
            )}
            {isError && onRetryEngine && (
              <div className="xh-boot-progress-actions">
                <button type="button" className="retry-btn" onClick={onRetryEngine}>
                  重新加载声道引擎
                </button>
              </div>
            )}
          </div>
        )}

        <div className="xh-setup-schemes" role="radiogroup" aria-label="可选拼音方案">
          {SCHEME_LIST.map((s) => {
            const selected = pickedScheme === s.id;
            const wasLast = scheme === s.id;
            return (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={selected}
                className={`xh-setup-scheme-card ${selected ? "is-selected" : ""}`}
                onClick={() => onPickScheme(s.id)}
              >
                <div className="xh-setup-scheme-top">
                  <strong>{s.label}</strong>
                  {wasLast && <span className="xh-setup-last">上次使用</span>}
                </div>
                <span>{s.description}</span>
              </button>
            );
          })}
        </div>

        <div className="xh-setup-guide">
          <div className="xh-setup-guide-head">
            <div className="xh-setup-guide-title">
              默认「预测调」：不按修饰键自动读预测字声调，也可按住声调键并击改调（顶部可切换平调 / 并击调 / 数字1-5）：
            </div>
            {onOpenKeybind && (
              <button type="button" className="xh-setup-keybind-link" onClick={onOpenKeybind}>
                自定义声调按键
              </button>
            )}
          </div>
          <div className="xh-setup-mod-grid">
            <div className="xh-setup-mod-item" data-mod="none">
              <kbd>直接按</kbd>
              <span>自动预测声调</span>
            </div>
            <div className="xh-setup-mod-item" data-mod="tone1">
              <kbd>{formatBindingLabel(toneBindings[1])} + 键</kbd>
              <span>1 声（平声 ˉ）</span>
            </div>
            <div className="xh-setup-mod-item" data-mod="tone2">
              <kbd>{formatBindingLabel(toneBindings[2])} + 键</kbd>
              <span>2 声（阳平 ˊ）</span>
            </div>
            <div className="xh-setup-mod-item" data-mod="tone3">
              <kbd>{formatBindingLabel(toneBindings[3])} + 键</kbd>
              <span>3 声（上声 ˇ）</span>
            </div>
            <div className="xh-setup-mod-item" data-mod="tone4">
              <kbd>{formatBindingLabel(toneBindings[4])} + 键</kbd>
              <span>4 声（去声 ˋ）</span>
            </div>
          </div>
          <div className="xh-setup-shortcuts">
            <span>
              <kbd>1–9</kbd> 选候选字并读出
            </span>
            <span>
              <kbd>Enter</kbd> 播放整句（标准四声与变调）
            </span>
            <span>
              <kbd>Esc</kbd> 立即静音
            </span>
          </div>
        </div>

        <div className="xh-setup-footer">
          <button
            type="button"
            className="xh-setup-confirm"
            disabled={pickedScheme === null || isError}
            onClick={onConfirm}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}
