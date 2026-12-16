/**
 * The CHIMERA engine (Rust, compiled to wasm) on the main thread: one compiled module, shared
 * with the AudioWorklet (which instantiates its own copy), and a synchronous JSON call interface
 * for everything that is not real time (planning, G2P, geometry, catalogues).
 * `initChimera()` must resolve before anything calls into the engine (main.tsx awaits it).
 */
type Fn = (...a: number[]) => number;
export interface ChimeraExports {
  memory: WebAssembly.Memory;
  chimera_alloc: Fn;
  chimera_free: Fn;
  chimera_call: Fn;
  chimera_result_ptr: Fn;
  chimera_result_len: Fn;
  [name: string]: Fn | WebAssembly.Memory;
}

export interface ChimeraLoadProgress {
  phase: "downloading" | "compiling" | "ready" | "error";
  loaded: number;
  total: number;
  percent: number;
  error?: string;
}

const FALLBACK_WASM_BYTES = 1_360_000;

let module: WebAssembly.Module | null = null;
let exports: ChimeraExports | null = null;
let loading: Promise<void> | null = null;
let lastProgress: ChimeraLoadProgress = {
  phase: "downloading",
  loaded: 0,
  total: FALLBACK_WASM_BYTES,
  percent: 0,
};
const progressListeners = new Set<(p: ChimeraLoadProgress) => void>();

function emitProgress(next: ChimeraLoadProgress): void {
  lastProgress = next;
  for (const fn of progressListeners) fn(next);
}

export function getChimeraProgress(): ChimeraLoadProgress {
  return lastProgress;
}

export function subscribeChimeraProgress(listener: (p: ChimeraLoadProgress) => void): () => void {
  progressListeners.add(listener);
  listener(lastProgress);
  return () => {
    progressListeners.delete(listener);
  };
}

async function fetchWasmBytes(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`engine: ${url}: HTTP ${res.status}`);

  const rawLen = Number(res.headers.get("content-length") || 0);
  const compressed = Boolean(res.headers.get("content-encoding"));
  const declaredTotal = Number.isFinite(rawLen) && rawLen > 0 ? rawLen : 0;

  if (!res.body?.getReader) {
    const buf = await res.arrayBuffer();
    emitProgress({ phase: "compiling", loaded: buf.byteLength, total: buf.byteLength, percent: 97 });
    return buf;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    chunks.push(value);
    loaded += value.byteLength;
    const estTotal = compressed || loaded > declaredTotal ? Math.max(declaredTotal, FALLBACK_WASM_BYTES, loaded) : Math.max(declaredTotal, FALLBACK_WASM_BYTES);
    const percent = Math.min(96, Math.max(1, Math.round((loaded / estTotal) * 96)));
    emitProgress({
      phase: "downloading",
      loaded,
      total: estTotal,
      percent,
    });
  }

  const buffer = new ArrayBuffer(loaded);
  const bytes = new Uint8Array(buffer);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  emitProgress({ phase: "compiling", loaded, total: loaded, percent: 97 });
  return buffer;
}

/** Compile and instantiate the engine (once). `source`: the wasm bytes or a URL (default: the bundled build). */
export function initChimera(source?: BufferSource | string): Promise<void> {
  if (exports) {
    emitProgress({ phase: "ready", loaded: lastProgress.loaded, total: lastProgress.total, percent: 100 });
    return Promise.resolve();
  }
  if (loading) return loading;
  emitProgress({ phase: "downloading", loaded: 0, total: FALLBACK_WASM_BYTES, percent: 0 });
  loading = (async () => {
    try {
      let mod: WebAssembly.Module;
      let loadedBytes = FALLBACK_WASM_BYTES;
      if (source && typeof source !== "string") {
        loadedBytes = source.byteLength;
        emitProgress({ phase: "compiling", loaded: loadedBytes, total: loadedBytes, percent: 97 });
        mod = await WebAssembly.compile(source);
      } else {
        const url = source ?? (await import("./chimera.wasm?url")).default;
        const bytes = await fetchWasmBytes(url);
        loadedBytes = bytes.byteLength;
        mod = await WebAssembly.compile(bytes);
      }
      if (WebAssembly.Module.imports(mod).length) throw new Error("engine: the wasm module must not have imports");
      exports = (await WebAssembly.instantiate(mod, {})).exports as unknown as ChimeraExports;
      module = mod;
      emitProgress({ phase: "ready", loaded: loadedBytes, total: loadedBytes, percent: 100 });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      emitProgress({
        phase: "error",
        loaded: lastProgress.loaded,
        total: lastProgress.total,
        percent: lastProgress.percent,
        error: msg,
      });
      loading = null; // a failed load may be retried
      throw err;
    }
  })();
  return loading;
}

export function chimeraReady(): boolean {
  return exports !== null;
}

/** The compiled module, for the AudioWorklet's own instance. */
export function chimeraModule(): WebAssembly.Module {
  if (!module) throw new Error("engine not loaded (await initChimera())");
  return module;
}

function x(): ChimeraExports {
  if (!exports) throw new Error("engine not loaded (await initChimera())");
  return exports;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

/** Call the engine's JSON interface (crates/chimera-wasm/src/api.rs); throws on an engine error. */
export function call<T>(fn: string, args: Record<string, unknown> = {}): T {
  const e = x();
  const bytes = enc.encode(JSON.stringify({ fn, ...args }));
  const p = e.chimera_alloc(bytes.length);
  new Uint8Array(e.memory.buffer, p, bytes.length).set(bytes);
  const status = e.chimera_call(p, bytes.length);
  e.chimera_free(p, bytes.length);
  const out = dec.decode(new Uint8Array(e.memory.buffer, e.chimera_result_ptr(), e.chimera_result_len()));
  const v = JSON.parse(out);
  if (status !== 0) throw new Error(`engine ${fn}: ${v.error}`);
  return v as T;
}
