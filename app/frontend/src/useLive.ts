import { useEffect, useRef, useState } from "react";

export type Frame = any;
const MAXH = 900;

export function useLive() {
  const hist = useRef<Frame[]>([]);
  const ws = useRef<WebSocket | null>(null);
  const [tick, setTick] = useState(0);
  const [meta, setMeta] = useState<any>({ running: false, speed: 1, seed: 0, ledger: { ok: true, reason: "intact", n: 0 } });
  const [incidents, setIncidents] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [l7, setL7] = useState<any>(null);
  const [connected, setConnected] = useState(false);
  const lastProb = useRef(0);

  useEffect(() => {
    let stop = false, timer: any;
    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const s = new WebSocket(`${proto}://${location.host}/ws`);
      ws.current = s;
      s.onopen = () => setConnected(true);
      s.onclose = () => { setConnected(false); if (!stop) timer = setTimeout(connect, 1500); };
      s.onmessage = (ev) => {
        const m = JSON.parse(ev.data);
        if (m.type !== "frames") return;
        for (const f of m.frames) {
          if (f.l7) { setL7(f.l7); lastProb.current = f.l7.prob; }
          f.obs = { ...f.obs, L7_prob: lastProb.current };
          hist.current.push(f);
          if (f.incidents?.length) setIncidents((p) => { const q = [...f.incidents.reverse(), ...p]; return q.slice(0, 40); });
          if (f.alerts?.length) setAlerts((p) => [...f.alerts, ...p].slice(0, 60));
        }
        if (hist.current.length > MAXH) hist.current.splice(0, hist.current.length - MAXH);
        setMeta({ running: m.running, speed: m.speed, seed: m.seed, ledger: m.ledger });
        setTick((x) => x + 1);
      };
    };
    connect();
    return () => { stop = true; clearTimeout(timer); ws.current?.close(); };
  }, []);

  const send = (o: any) => ws.current?.readyState === 1 && ws.current.send(JSON.stringify(o));
  const clear = () => { hist.current = []; setIncidents([]); setAlerts([]); };
  return { hist, tick, meta, incidents, alerts, l7, send, connected, clear };
}
