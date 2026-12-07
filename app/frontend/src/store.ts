import { create } from "zustand";

export const hist: any[] = [];                     // live ring buffer (not reactive; read on tick)
export const MAXH = 1800, MAXRUN = 6000;
export interface Run { id: number; name: string; frames: any[]; demo?: boolean; sid?: string }

interface S {
  tick: number; info: any; catalog: any; conn: "connecting" | "live" | "replay"; meta: any; incMap: Record<number, any>; alerts: any[]; l7: any; toasts: any[];
  runs: Run[]; runSel: number | null; sid: string;
  set: (p: Partial<S>) => void; bump: () => void; toast: (t: any) => void;
}
const sid = (() => { try { let s = sessionStorage.getItem("ics_sid"); if (!s) { s = crypto.randomUUID(); sessionStorage.setItem("ics_sid", s); } return s; } catch { return "default"; } })();

export const useStore = create<S>((set) => ({
  tick: 0, info: null, catalog: null, conn: "connecting", meta: { running: false, speed: 1, seed: 0, ledger: { ok: true, reason: "intact", n: 0, detail: "" } },
  incMap: {}, alerts: [], l7: null, toasts: [], runs: [], runSel: null, sid,
  set: (p) => set(p as any), bump: () => set((s) => ({ tick: s.tick + 1 })),
  toast: (t) => { const id = Math.random(); set((s) => ({ toasts: [...s.toasts, { ...t, id }].slice(-4) })); setTimeout(() => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })), 7000); },
}));

let curRun: Run | null = null;
export function newRun(name?: string) {
  const st = useStore.getState(); const id = (st.runs.reduce((m, r) => Math.max(m, r.id), 0) || 0) + 1;
  curRun = { id, name: name || `Run ${id}`, frames: [], sid: st.sid }; st.set({ runs: [...st.runs, curRun], runSel: id });
}
export function resetBuffers() { hist.length = 0; useStore.getState().set({ incMap: {}, alerts: [], l7: null }); }

let lastP = 0;
export function ingest(frames: any[]) {
  const st = useStore.getState(); let l7 = st.l7, al = st.alerts; const map = { ...st.incMap };
  if (!curRun) newRun();
  for (const f of frames) {
    if (f.l7) { l7 = f.l7; lastP = f.l7.prob; }
    f.pr = lastP; f.obs = { ...f.obs, L7_prob: lastP };
    hist.push(f); if (curRun!.frames.length < MAXRUN) curRun!.frames.push(f);
    for (const [k, v] of Object.entries(f.inc || {})) map[+k] = { ...(map[+k] || {}), ...(v as any) };
    for (const e of f.incidents || []) if (e.kind === "opened") st.toast({ title: `Incident #${e.id}: ${e.technique}`, body: `layers ${e.layers.join(",")} · ${e.mitre_id || "n/a"} · ${e.severity}`, crit: ["HIGH", "CRITICAL"].includes(e.severity) });
    if (f.alerts?.length) al = [...f.alerts.map((a: any) => ({ ...a, tick: f.t })), ...al].slice(0, 400);
  }
  if (hist.length > MAXH) hist.splice(0, hist.length - MAXH);
  st.set({ l7, incMap: map, alerts: al });
}
let pend = false;
export function requestRender() { if (pend) return; pend = true; setTimeout(() => requestAnimationFrame(() => { pend = false; useStore.getState().bump(); }), 100); }

// ---------------- replay (read-only demo when no simulation slot / while Render wakes) ----------------
let scen: any = null; let ri = 0; let rTimer: any = null;
export function loadScenario() { return scen ? Promise.resolve(scen) : fetch("/scenario.json").then((r) => r.json()).then((j) => (scen = j)); }
function replayStep() { if (!scen) return; if (ri >= scen.frames.length) { ri = 0; resetBuffers(); newRun("Demo replay"); } ingest([structuredClone(scen.frames[ri++])]); requestRender(); }
function startReplay() { stopReplay(); newRun("Demo replay"); useStore.getState().set({ conn: "replay", meta: { ...useStore.getState().meta, running: true, speed: 1 } }); rTimer = setInterval(replayStep, 1000); }
export function stopReplay() { clearInterval(rTimer); rTimer = null; }
export async function ensureDemoRun(): Promise<number> {
  const st = useStore.getState(); const ex = st.runs.find((r) => r.demo); if (ex) return ex.id;
  const sc = await loadScenario(); const id = (st.runs.reduce((m, r) => Math.max(m, r.id), 0) || 0) + 1;
  const run = { id, name: "DEMO — recorded full campaign", demo: true, frames: sc.frames.map((f: any) => ({ ...f, pr: f.l7?.prob ?? 0 })) };
  let p = 0; run.frames.forEach((f: any) => { if (f.l7) p = f.l7.prob; f.pr = p; f.obs = { ...f.obs, L7_prob: p }; });
  useStore.getState().set({ runs: [...useStore.getState().runs, run] }); return id;
}

// ---------------- live connection ----------------
let ws: WebSocket | null = null; let live = false;
export function connect() {
  const proto = location.protocol === "https:" ? "wss" : "ws"; const sid = useStore.getState().sid; let got = false;
  const s = new WebSocket(`${proto}://${location.host}/ws?sid=${sid}`); ws = s;
  const fallback = setTimeout(async () => { if (!got && !live) { await loadScenario().catch(() => null); if (!got && !live && scen) { resetBuffers(); startReplay(); } } }, 8000);
  s.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.type === "readonly") { clearTimeout(fallback); loadScenario().then(() => { resetBuffers(); startReplay(); }); return; }
    if (m.type !== "frames") return;
    if (!got) { got = true; live = true; stopReplay(); resetBuffers(); newRun(); useStore.getState().set({ conn: "live" }); }
    ingest(m.frames); useStore.getState().set({ meta: { running: m.running, speed: m.speed, seed: m.seed, ledger: m.ledger } }); requestRender();
  };
  s.onclose = () => { clearTimeout(fallback); live = false; setTimeout(connect, 2500); };
}
export function bootstrap() {
  const poll = () => fetch("/api/info").then((r) => r.json()).then((j) => { useStore.getState().set({ info: j }); if (!j.ready) setTimeout(poll, 2500); }).catch(() => setTimeout(poll, 2500));
  poll(); fetch("/api/catalog").then((r) => r.json()).then((j) => useStore.getState().set({ catalog: j })).catch(() => 0); connect();
}
export const isLive = () => useStore.getState().conn === "live";
