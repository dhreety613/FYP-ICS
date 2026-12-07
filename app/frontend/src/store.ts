import { create } from "zustand";

export const hist: any[] = [];           // ring buffer of frames (not reactive; read on tick)
export const txlog: any[] = [];          // flat recent Modbus rows
export const MAXH = 1800;

interface S {
  tick: number; info: any; conn: "connecting" | "live" | "replay" | "present";
  meta: any; incidents: any[]; incMap: Record<number, any>; alerts: any[]; l7: any; toasts: any[]; evalData: any; schedule: any[];
  set: (p: Partial<S>) => void; bump: () => void; toast: (t: any) => void;
}
export const useStore = create<S>((set, get) => ({
  tick: 0, info: null, conn: "connecting", meta: { running: false, speed: 1, seed: 0, ledger: { ok: true, reason: "intact", n: 0, detail: "" } },
  incidents: [], incMap: {}, alerts: [], l7: null, toasts: [], evalData: null, schedule: [],
  set: (p) => set(p as any), bump: () => set((s) => ({ tick: s.tick + 1 })),
  toast: (t) => { const id = Math.random(); set((s) => ({ toasts: [...s.toasts, { ...t, id }].slice(-4) })); setTimeout(() => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })), 7000); },
}));

let lastP = 0;
export function ingest(frames: any[]) {
  const st = useStore.getState();
  let l7 = st.l7, incs = st.incidents, al = st.alerts; const map = { ...st.incMap };
  for (const f of frames) {
    if (f.l7) { l7 = f.l7; lastP = f.l7.prob; }
    f.pr = lastP; f.obs = { ...f.obs, L7_prob: lastP };
    hist.push(f);
    for (const tx of f.tx || []) { txlog.push(tx); }
    for (const [k, v] of Object.entries(f.inc || {})) map[+k] = { ...(map[+k] || {}), ...(v as any) };
    for (const e of f.incidents || []) {
      map[e.id] = { ...(map[e.id] || {}), ...e }; incs = [e, ...incs].slice(0, 80);
      if (e.kind === "opened") st.toast({ title: `Incident #${e.id}: ${e.technique}`, body: `layers ${e.layers.join(",")} · ${e.mitre_id || "n/a"} · ${e.severity}`, crit: ["HIGH", "CRITICAL"].includes(e.severity) });
    }
    if (f.alerts?.length) al = [...f.alerts.map((a: any) => ({ ...a, tick: f.t })), ...al].slice(0, 400);
  }
  if (hist.length > MAXH) hist.splice(0, hist.length - MAXH);
  if (txlog.length > 600) txlog.splice(0, txlog.length - 600);
  st.set({ l7, incidents: incs, incMap: map, alerts: al });
  schedule(st);
}
function schedule(st: any) {
  const f = hist[hist.length - 1]; if (!f || !st.schedule.length) return;
  const due = st.schedule.filter((x: any) => !x.done && f.t >= x.t);
  if (due.length) { due.forEach((x: any) => { x.done = true; send({ cmd: "inject", name: x.name, variant: x.variant, dur: x.dur || 60 }); }); st.set({ schedule: [...st.schedule] }); }
}
// throttled UI refresh (<=10 Hz) on rAF
let pend = false;
export function requestRender() { if (pend) return; pend = true; setTimeout(() => requestAnimationFrame(() => { pend = false; useStore.getState().bump(); }), 100); }

let ws: WebSocket | null = null;
export function send(o: any) { if (ws?.readyState === 1) ws.send(JSON.stringify(o)); else replayCmd(o); }
export function resetAll() { hist.length = 0; txlog.length = 0; useStore.getState().set({ incidents: [], incMap: {}, alerts: [], l7: null }); }

// ---------------- replay (DEMO_MODE fallback while Render wakes; also viva scenario) ----------------
let scen: any = null; let ri = 0; let rTimer: any = null; let rRun = true; let rSpeed = 1; let present = false;
export function loadScenario() { return scen ? Promise.resolve(scen) : fetch("/scenario.json").then((r) => r.json()).then((j) => (scen = j)); }
function replayStep() { if (!scen) return; if (ri >= scen.frames.length) ri = 0; if (ri === 0) resetAll(); ingest([structuredClone(scen.frames[ri++])]); requestRender(); }
function startReplay(mode: "replay" | "present") {
  stopReplay(); useStore.getState().set({ conn: mode }); rTimer = setInterval(() => { if (rRun) replayStep(); }, 1000 / rSpeed);
}
export function stopReplay() { clearInterval(rTimer); rTimer = null; }
function replayCmd(o: any) {
  if (o.cmd === "run") rRun = true; else if (o.cmd === "pause") rRun = false; else if (o.cmd === "step") replayStep();
  else if (o.cmd === "speed") { rSpeed = o.value; if (rTimer) startReplay(useStore.getState().conn as any); }
  useStore.getState().set({ meta: { ...useStore.getState().meta, running: rRun, speed: rSpeed } });
}
export const player = {
  async start() { await loadScenario(); present = true; ri = 0; resetAll(); rRun = true; rSpeed = 1; startReplay("present"); },
  stop() { present = false; stopReplay(); resetAll(); connect(); },
  play: (v: boolean) => { rRun = v; useStore.getState().set({ meta: { ...useStore.getState().meta, running: v } }); },
  seek(i: number) { resetAll(); ri = 0; while (ri < i) ingest([structuredClone(scen.frames[ri++])]); requestRender(); },
  get index() { return ri; }, get total() { return scen?.frames.length || 0; }, get steps() { return scen?.steps || []; },
};

export function connect() {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  let got = false;
  const s = new WebSocket(`${proto}://${location.host}/ws`); ws = s;
  const fallback = setTimeout(async () => { if (!got && !present) { await loadScenario().catch(() => null); if (!got && !present && scen) { resetAll(); startReplay("replay"); } } }, 7000);
  s.onmessage = (ev) => {
    const m = JSON.parse(ev.data); if (m.type !== "frames" || present) return;
    if (!got) { got = true; stopReplay(); resetAll(); useStore.getState().set({ conn: "live" }); }
    ingest(m.frames); useStore.getState().set({ meta: { running: m.running, speed: m.speed, seed: m.seed, ledger: m.ledger } }); requestRender();
  };
  s.onclose = () => { clearTimeout(fallback); if (!present) setTimeout(connect, 2000); };
}
export function bootstrap() {
  const poll = () => fetch("/api/info").then((r) => r.json()).then((j) => { useStore.getState().set({ info: j }); if (!j.ready) setTimeout(poll, 2500); }).catch(() => setTimeout(poll, 2500));
  poll(); fetch("/api/eval").then((r) => r.json()).then((j) => useStore.getState().set({ evalData: j })).catch(() => 0);
  connect();
}
