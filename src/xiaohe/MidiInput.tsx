import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useXiaoheStore } from "./keyboardAudio.ts";

interface Props {
  down: (key: string, midi: number, shift: boolean, velocity: number) => void;
  up: (key: string) => void;
  stop: () => void;
}

/** Request plain input only on a user gesture. The selected port belongs to this page. */
export function MidiInput(props: Props) {
  const callbacks = useRef(props);
  useLayoutEffect(() => { callbacks.current = props; });
  const [access, setAccess] = useState<MIDIAccess>();
  const [inputs, setInputs] = useState<MIDIInput[]>([]);
  const [selected, setSelected] = useState("");
  const [message, setMessage] = useState("");
  const [waiting, setWaiting] = useState(false);
  const port = inputs.find(i => i.id === selected);

  async function connect() {
    if (!navigator.requestMIDIAccess) {
      setMessage("此环境不支持 MIDI 设备。可在 HTTPS 或本机页面用 Chrome 连接，也可直接导入文件。");
      return;
    }
    setWaiting(true);
    setMessage("");
    void useXiaoheStore.getState().ensureStarted();
    try {
      setAccess(await navigator.requestMIDIAccess({ sysex: false }));
    } catch {
      setMessage("无法访问 MIDI，请检查网站的设备权限后重试。");
    } finally {
      setWaiting(false);
    }
  }

  useEffect(() => {
    if (!access) return;
    function update() {
      if (!access) return;
      const all = [...access.inputs.values()].filter(i => i.state === "connected");
      setInputs(all);
      setSelected(id => all.some(i => i.id === id) ? id : all[0]?.id ?? "");
    }
    update();
    access.addEventListener("statechange", update);
    return () => access.removeEventListener("statechange", update);
  }, [access]);

  useEffect(() => {
    if (!port) return;
    const pedals = new Set<number>();
    const deferred = new Map<string, number>();
    function clear() {
      pedals.clear();
      deferred.clear();
    }
    function handle(e: MIDIMessageEvent) {
      if (!e.data || e.data.length !== 3 || document.hidden || !document.hasFocus()) return;
      const [status, n, velocity] = e.data;
      const channel = status & 15;
      const cmd = status & 240;
      const key = "midi-" + channel + "-" + n;
      if (cmd === 0x90 && velocity) {
        deferred.delete(key);
        callbacks.current.down(key, n, false, velocity);
      } else if (cmd === 0x80 || cmd === 0x90) {
        if (pedals.has(channel)) deferred.set(key, channel);
        else callbacks.current.up(key);
      } else if (cmd === 0xb0 && n === 64) {
        if (velocity >= 64) pedals.add(channel);
        else {
          pedals.delete(channel);
          for (const [k, ch] of deferred) if (ch === channel) {
            deferred.delete(k);
            callbacks.current.up(k);
          }
        }
      } else if (cmd === 0xb0 && (n === 120 || n === 123)) {
        clear();
        callbacks.current.stop();
      }
    }
    let listening = true;
    setMessage("");
    void port.open().catch(() => {
      if (listening) setMessage("无法打开此 MIDI 设备，请换一个输入或重新连接。");
    });
    window.addEventListener("blur", clear);
    port.addEventListener("midimessage", handle);
    return () => {
      listening = false;
      window.removeEventListener("blur", clear);
      port.removeEventListener("midimessage", handle);
      void port.close().catch(() => {});
      callbacks.current.stop();
    };
  }, [port]);

  return <div className="vk-midi">
    {access ? <>
      {inputs.length ? <select aria-label="MIDI 输入设备" value={selected} onChange={e => {
        setSelected(e.target.value);
        e.target.blur();
      }}>
        {inputs.map(p => <option key={p.id} value={p.id}>{p.name || p.manufacturer || p.id}</option>)}
      </select> : <small>等待 MIDI 设备</small>}
      <button onClick={() => { setAccess(undefined); setInputs([]); setSelected(""); setMessage(""); }}>断开 MIDI</button>
    </> : <button onClick={connect} disabled={waiting}>{waiting ? "连接中…" : "连接 MIDI"}</button>}
    {message && <small role="status">{message}</small>}
  </div>;
}
