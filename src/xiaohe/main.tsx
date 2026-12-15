/**
 * Standalone entry for the Xiaohe Shuangpin Speaking Keyboard.
 * Loads Chimera's WASM engine before importing XiaoheApp (which imports wasm/engine.ts).
 */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./xiaohe.css";
import { initChimera } from "../wasm/chimera.ts";

const rootEl = document.getElementById("root")!;

async function boot(): Promise<void> {
  try {
    await initChimera();
    const { XiaoheApp } = await import("./XiaoheApp.tsx");
    createRoot(rootEl).render(
      <StrictMode>
        <XiaoheApp />
      </StrictMode>,
    );
  } catch (err) {
    rootEl.replaceChildren();
    const box = document.createElement("div");
    box.className = "boot-error";
    const msg = document.createElement("p");
    msg.textContent = `声道引擎加载失败：${err instanceof Error ? err.message : String(err)}`;
    const retry = document.createElement("button");
    retry.className = "retry-btn";
    retry.textContent = "重新加载";
    retry.onclick = () => void boot();
    box.append(msg, retry);
    rootEl.append(box);
  }
}

void boot();
