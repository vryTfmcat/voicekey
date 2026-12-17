/**
 * Instant-paint standalone entry for VoiceKey (语键 · 中文发声键盘).
 * Renders the unified top bar, skeleton layout, and interactive scheme setup modal immediately
 * while streaming Chimera's WASM engine in the background.
 */
import { StrictMode, useCallback, useEffect, useState, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import "./xiaohe.css";
import {
  getChimeraProgress,
  initChimera,
  subscribeChimeraProgress,
  type ChimeraLoadProgress,
} from "../wasm/chimera.ts";
import { SetupModal } from "./SetupModal.tsx";
import type { InputSchemeId } from "./schemes.ts";
import { loadToneBindings } from "./toneBindings.ts";
import type { XiaoheAppProps, Page } from "./XiaoheApp.tsx";

const VALID_SCHEMES = new Set<InputSchemeId>(["xiaohe", "ziranma", "ms", "quanpin"]);

function readSavedScheme(): InputSchemeId {
  try {
    const raw = localStorage.getItem("chimera.talkkeys.scheme");
    if (raw) {
      const parsed = JSON.parse(raw) as InputSchemeId;
      if (VALID_SCHEMES.has(parsed)) return parsed;
    }
  } catch {
    // ignore storage read failure
  }
  return "xiaohe";
}

function readInitialTab(): Page {
  if (window.location.hash === "#follow") return "follow";
  if (window.location.hash === "#play") return "play";
  if (window.location.hash === "#studio") return "studio";
  return window.location.hash === "#practice" ? "practice" : "keyboard";
}

function BootCoordinator() {
  const [progress, setProgress] = useState<ChimeraLoadProgress>(() => getChimeraProgress());
  const [AppComp, setAppComp] = useState<ComponentType<XiaoheAppProps> | null>(null);
  const [savedScheme] = useState<InputSchemeId>(() => readSavedScheme());
  const [toneBindings] = useState(() => loadToneBindings());
  const [pickedScheme, setPickedScheme] = useState<InputSchemeId | null>(null);
  const [pendingAutoEnter, setPendingAutoEnter] = useState(false);
  const [activeTab, setActiveTab] = useState<Page>(() => readInitialTab());
  const [offlineText, setOfflineText] = useState<string>(
    () => window.__voicekeyOfflineStatus ?? "准备离线资源",
  );

  useEffect(() => subscribeChimeraProgress(setProgress), []);

  useEffect(() => {
    const onOffline = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (typeof detail === "string") setOfflineText(detail);
    };
    window.addEventListener("voicekey:offline", onOffline);
    return () => window.removeEventListener("voicekey:offline", onOffline);
  }, []);

  const startBoot = useCallback(async () => {
    try {
      await initChimera();
      const mod = await import("./XiaoheApp.tsx");
      setAppComp(() => mod.XiaoheApp);
      window.dispatchEvent(new Event("voicekey:engine-ready"));
    } catch {
      // error state is surfaced through ChimeraLoadProgress
    }
  }, []);

  useEffect(() => {
    void startBoot();
  }, [startBoot]);

  if (AppComp) {
    return (
      <AppComp
        initialPickedScheme={pickedScheme}
        initialSetupOpen={!pendingAutoEnter}
        autoActivateOnMount={pendingAutoEnter}
        initialTab={activeTab}
      />
    );
  }

  return (
    <div className="xh-shell xh-shell-boot">
      <header className="xh-header">
        <div className="xh-navbar">
          <div className="xh-nav-brand">
            <img src="./icon.svg" alt="" className="xh-nav-logo" />
            <span className="xh-brand-name">语键 VoiceKey</span>
            <small id="offline" className="xh-offline-pill">
              {offlineText}
            </small>
          </div>

          <nav className="xh-nav-tabs" aria-label="主导航">
            <button
              type="button"
              className={activeTab === "keyboard" ? "is-active" : ""}
              onClick={() => {
                setActiveTab("keyboard");
                history.replaceState(null, "", "#");
              }}
            >
              实时发声
            </button>
            <button
              type="button"
              className={activeTab === "practice" ? "is-active" : ""}
              onClick={() => {
                setActiveTab("practice");
                window.location.hash = "practice";
              }}
            >
              打字练习
            </button>
            {(["play", "studio"] as const).map(page => (
              <button key={page} className={activeTab === page || (activeTab === "follow" && page === "play") ? "is-active" : ""}
                onClick={() => { setActiveTab(page); window.location.hash = page; }}>
                {page === "play" ? "旋律演奏" : "声音工作台"}
              </button>
            ))}
            <a href="./text.html" className="xh-nav-link">
              常用语 / 文本 ↗
            </a>
            <a
              href="https://vrytfmcat.github.io/ipa-learning-desk/#unicode-sequencer"
              target="_blank"
              rel="noopener noreferrer"
              className="xh-nav-link"
            >
              音素机 ↗
            </a>
          </nav>

          <div className="xh-nav-actions">
            <span className="xh-audio-btn is-loading">
              <span className="xh-dot" data-on={false} />
              {progress.phase === "error"
                ? "加载失败"
                : progress.phase === "compiling"
                  ? "引擎初始化…"
                  : `加载引擎 ${progress.percent}%`}
            </span>
          </div>
        </div>
      </header>

      <main className="xh-stage xh-skeleton-stage" aria-hidden="true">
        <section className="xh-tract-pane xh-skel-box" />
        <section className="xh-right-pane">
          <div className="xh-predict-card xh-skel-box" />
          <div className="xh-stream-card xh-skel-box" />
        </section>
      </main>

      <section className="xh-keyboard-wrap xh-skeleton-kb" aria-hidden="true">
        <div className="xh-skel-line" />
        <div className="xh-skel-keys" />
      </section>

      {(activeTab === "keyboard" || activeTab === "practice") && <SetupModal
        scheme={savedScheme}
        pickedScheme={pickedScheme}
        onPickScheme={setPickedScheme}
        toneBindings={toneBindings}
        onConfirm={() => {
          if (!pickedScheme) return;
          setPendingAutoEnter(true);
        }}
        engineProgress={progress}
        pendingAutoEnter={pendingAutoEnter}
        onRetryEngine={() => void startBoot()}
      />}
    </div>
  );
}

const rootEl = document.getElementById("root")!;
createRoot(rootEl).render(
  <StrictMode>
    <BootCoordinator />
  </StrictMode>,
);
