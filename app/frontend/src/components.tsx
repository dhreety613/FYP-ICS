import { useEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { ShieldCheck, FileCheck, ScanSearch, Waves, Timer, Activity, Brain, GitMerge, LayoutDashboard, Factory, Network, Layers, BrainCircuit, Siren, Link2, BarChart3, Database, Presentation, ChevronsLeft, Play, Pause, SkipForward, RotateCcw, Skull, X } from "lucide-react";
import { hist, useStore, send, resetAll } from "./store";
import { MODE_NAME } from "./charts";

export const LAYERS = [
  { n: 1, name: "Access Control", icon: ShieldCheck, what: "Learns the asset inventory (IP→MAC, session ports, unit ids). Flags unknown hosts, IP/MAC binding violations and hijacked sessions." },
  { n: 2, name: "Protocol", icon: FileCheck, what: "Parses raw Modbus/TCP frames: malformed length, illegal function codes (FC 8/43), exception bursts, transaction-id anomalies (replay/injection)." },
  { n: 3, name: "Semantic DPI", icon: ScanSearch, what: "YAML policy: unauthorised writers, writes to sensors, out-of-band or too-fast set-points, register scans, writes in forbidden modes." },
  { n: 4, name: "Flow / Volume", icon: Waves, what: "Per-source 5 s flow features; EWMA + CUSUM vs learned baseline catch floods (including slow ones), scans and latency degradation." },
  { n: 5, name: "Cadence", icon: Timer, what: "Learns per-host poll period/jitter and write-offset-after-poll. Flags off-cadence writes from spoofed hosts and byte-identical replays." },
  { n: 6, name: "Physics / Twin", icon: Activity, what: "Process invariants plus a digital twin driven by the commanded actuators; two-sided CUSUM on measured−predicted residuals." },
  { n: 7, name: "Stacked ML", icon: Brain, what: "Tier-0 mode → Isolation Forest + temporal-conv AE + XGBoost → logistic meta-learner on out-of-fold scores → isotonic calibration, 2-of-3 windows." },
  { n: 8, name: "Fusion & Forensics", icon: GitMerge, what: "Groups alerts into incidents, fuses layer confidences (noisy-OR), escalates on independent agreement, maps to MITRE ATT&CK for ICS; signed hash-chain ledger." },
];
const NAV = [["/", "Overview", LayoutDashboard], ["/plant", "Plant Simulation", Factory], ["/network", "Network", Network], ["/layers", "Detection Layers", Layers], ["/ml", "Stacked ML", BrainCircuit], ["/incidents", "Incidents", Siren], ["/ledger", "Ledger", Link2], ["/evaluation", "Evaluation", BarChart3], ["/datasets", "Datasets", Database], ["/present", "Presentation Mode", Presentation]] as any[];

export function NetworkWave({ className = "wave", h = 90 }: any) {
  const path = (a: number, f: number, ph: number) => { let d = ""; for (let x = 0; x <= 400; x += 8) d += `${x ? "L" : "M"}${x},${h / 2 + a * Math.sin(x / f + ph)} `; return d; };
  return <svg className={className} viewBox={`0 0 400 ${h}`} preserveAspectRatio="none" height={h}>{[0, 1, 2, 3, 4].map((i) => <path key={i} d={path(8 + i * 5, 34 + i * 6, i)} fill="none" stroke="#4FB3AE" strokeWidth=".8" opacity={0.9 - i * 0.14} />)}{Array.from({ length: 14 }, (_, i) => <circle key={i} cx={20 + i * 28} cy={h / 2 + 14 * Math.sin(i)} r="1.6" fill="#4FB3AE" />)}</svg>;
}

export function Sidebar() {
  const [mini, setMini] = useState(false);
  return (<aside className={`sidebar ${mini ? "mini" : ""}`}>
    <div className="brand"><div className="mono-logo">IF</div><b>ICS_FYP</b></div>
    <nav className="nav">{NAV.map(([to, label, Icon]) => <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => (isActive ? "active" : "")}><Icon size={18} strokeWidth={1.5} /><span className="nl">{label}</span></NavLink>)}</nav>
    <button className="collapse" onClick={() => setMini(!mini)} aria-label="Collapse sidebar"><ChevronsLeft size={16} /></button>
    <NetworkWave />
  </aside>);
}

export function Chip({ ok = true, warn = false, label, children }: any) { return <span className={`chip ${warn ? "warn" : ok ? "ok" : "bad"}`}><i className="d" aria-hidden />{label}{children && <b className="mono" style={{ color: "#fff" }}>{children}</b>}</span>; }

export function TopBar() {
  const { meta, conn, info } = useStore(); useStore((s) => s.tick);
  const f = hist[hist.length - 1]; const loc = useLocation();
  const [atk, setAtk] = useState("cmd_injection"), [v, setV] = useState("naive"), [open, setOpen] = useState(false);
  const title = (NAV.find(([to]) => (to === "/" ? loc.pathname === "/" : loc.pathname.startsWith(to))) || [0, "Overview"])[1];
  return (<header className="topbar">
    <h2>{title}</h2>
    <button className={`pill ${meta.running ? "on" : ""}`} onClick={() => send({ cmd: "run" })}><Play size={14} />Run</button>
    <button className="pill ghost" onClick={() => send({ cmd: "pause" })}><Pause size={14} />Pause</button>
    <button className="pill ghost" onClick={() => send({ cmd: "step", n: 1 })}><SkipForward size={14} />Step</button>
    <select className="sel" aria-label="speed" value={meta.speed} onChange={(e) => send({ cmd: "speed", value: +e.target.value })}>{[1, 2, 5, 10, 20].map((s) => <option key={s} value={s}>{s}×</option>)}</select>
    <button className="pill ghost" onClick={() => { send({ cmd: "reset", seed: Math.floor(Math.random() * 1000) }); resetAll(); }} title={`seed ${meta.seed}`}><RotateCcw size={14} />Reset</button>
    <span style={{ position: "relative" }}>
      <button className="pill danger" onClick={() => setOpen(!open)}><Skull size={14} />Inject Attack</button>
      {open && <div style={{ position: "absolute", top: 38, left: 0, background: "#18232E", border: "1px solid #33465A", borderRadius: 6, padding: 10, zIndex: 20, width: 230 }}>
        <select className="sel" style={{ width: "100%", marginBottom: 8 }} value={atk} onChange={(e) => setAtk(e.target.value)}>{(info?.attacks || ["cmd_injection"]).map((a: string) => <option key={a}>{a}</option>)}</select>
        <div className="row2"><select className="sel" value={v} onChange={(e) => setV(e.target.value)}><option>naive</option><option>adaptive</option></select>
          <button className="pill danger" onClick={() => { send({ cmd: "inject", name: atk, variant: v, dur: 90 }); setOpen(false); }}>Fire</button></div>
        <button className="pill ghost" style={{ marginTop: 8, width: "100%" }} onClick={() => { send({ cmd: "clear" }); setOpen(false); }}>Clear attacks</button></div>}
    </span>
    <span style={{ flex: 1 }} />
    <Chip ok={conn !== "connecting"} warn={conn === "replay"} label={conn === "live" ? "PLC online" : conn === "replay" ? "REPLAY (waking)" : conn === "present" ? "SCENARIO" : "connecting"} />
    <Chip label="fps">{f?.ntx ?? 0}</Chip><Chip label="t">{f ? `${f.t}s` : "-"}</Chip>
    <Chip label="mode">{MODE_NAME[f?.mode ?? 0]}</Chip>
    <Chip ok={meta.ledger?.ok} label="ledger">{meta.ledger?.ok ? "INTACT" : "COMPROMISED"}</Chip>
  </header>);
}

export function Toasts() { const t = useStore((s) => s.toasts); return <div className="toasts" role="status">{t.map((x: any) => <div key={x.id} className={`toast ${x.crit ? "crit" : ""}`}><b>{x.title}</b><div className="mono" style={{ fontSize: 11 }}>{x.body}</div></div>)}</div>; }
export function Drawer({ onClose, title, children }: any) { return <div className="drawer"><div className="row2" style={{ marginBottom: 10 }}><h3 style={{ flex: 1 }}>{title}</h3><button className="pill ghost" onClick={onClose} aria-label="close"><X size={14} /></button></div>{children}</div>; }
export function Tag({ kind }: { kind: "real" | "syn" | "todo" }) { return <span className={`tag ${kind}`}>{kind === "real" ? "REAL" : kind === "syn" ? "SYNTHETIC" : "NOT RUN"}</span>; }
export function Framed({ title, children, right, tag, focus, className = "" }: any) { return <section className={`framed ${focus ? "focus" : ""} ${className}`}><div className="fh"><h3>{title}</h3>{tag && <Tag kind={tag} />}<span className="sp" />{right}</div><div className="fb">{children}</div></section>; }
export function Badge({ icon: Icon, label, value, hl }: any) { return <div className={`badge ${hl ? "hl" : ""}`}><div className="c"><Icon size={24} strokeWidth={1.5} /></div><b>{value}</b><span>{label}</span></div>; }

export function Spark({ data, color = "#2E8B88", w = 120, h = 26 }: any) {
  const mx = Math.max(1e-9, ...data), pts = data.map((v: number, i: number) => `${(i / Math.max(1, data.length - 1)) * w},${h - 2 - (v / mx) * (h - 4)}`).join(" ");
  return <svg width="100%" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" height={h}><polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" /></svg>;
}
export const layerSeries = (n: number, len = 60) => hist.slice(-len).map((f) => n === 7 ? (f.pr ?? 0) : n === 8 ? (f.al?.length ?? 0) : (f.al || []).filter((a: any) => a[0] === n).length);
export const layerCount5 = (n: number) => hist.slice(-300).reduce((s, f) => s + (f.al || []).filter((a: any) => a[0] === n).length, 0);

export function LayerStrip({ onOpen, focus }: any) {
  useStore((s) => s.tick); const f = hist[hist.length - 1]; const l7 = useStore((s) => s.l7);
  return <div className="strip">{LAYERS.map(({ n, name, icon: Icon }) => { const al = f?.layers?.[n]?.alarm; const c5 = layerCount5(n);
    return <div key={n} className={`lcard ${al ? "alarm" : ""}`} onClick={() => onOpen?.(n)} role="button" tabIndex={0} style={focus === n ? { background: "#fff" } : undefined}>
      <span className="st"><i />{al ? "ALERT" : "OK"}</span><Icon className="ic" size={22} strokeWidth={1.5} /><h5>L{n} {name}</h5>
      <Spark data={layerSeries(n)} color={al ? "#D0574E" : "#2E8B88"} /><div className="m">{n === 7 ? `p=${l7?.prob ?? 0}` : `${c5} alerts / 5 min`}</div></div>; })}</div>;
}

const SEVC = ["#6FA8DC", "#6FA8DC", "#D9A441", "#D0574E", "#D0574E"];
export function Swimlane({ n = 600, height = 230 }: any) {
  const ref = useRef<HTMLCanvasElement>(null); const tick = useStore((s) => s.tick); const incMap = useStore((s) => s.incMap);
  useEffect(() => {
    const c = ref.current; if (!c) return; const dpr = devicePixelRatio || 1; const W = c.clientWidth, H = height; c.width = W * dpr; c.height = H * dpr;
    const g = c.getContext("2d")!; g.scale(dpr, dpr); g.clearRect(0, 0, W, H);
    const fr = hist.slice(-n); if (!fr.length) return; const t0 = fr[0].t, t1 = Math.max(fr[fr.length - 1].t, t0 + 60); const L = 38, top = 22, lh = (H - top - 18) / 8;
    const X = (t: number) => L + ((t - t0) / (t1 - t0)) * (W - L - 6);
    g.font = "10px JetBrains Mono"; g.fillStyle = "#8A99A8";
    for (let i = 0; i < 8; i++) { g.fillText(`L${i + 1}`, 6, top + i * lh + lh / 2 + 3); g.strokeStyle = "#33465A66"; g.beginPath(); g.moveTo(L, top + (i + 1) * lh); g.lineTo(W, top + (i + 1) * lh); g.stroke(); }
    g.fillStyle = "rgba(208,87,78,.16)"; let s = -1;
    fr.forEach((f, i) => { const a = f.attack && f.attack !== "normal"; if (a && s < 0) s = i; if ((!a || i === fr.length - 1) && s >= 0) { g.fillRect(X(fr[s].t), top, Math.max(2, X(f.t) - X(fr[s].t)), 8 * lh); s = -1; } });
    fr.forEach((f) => (f.al || []).forEach(([l, sv]: number[]) => { g.fillStyle = SEVC[sv] || "#6FA8DC"; g.fillRect(X(f.t) - 1, top + (l - 1) * lh + 3, 2.4, lh - 6); }));
    Object.values(incMap).forEach((e: any) => { if (e.last < t0) return; const x0 = X(Math.max(e.start, t0)), x1 = X(Math.min(e.last + 1, t1)), ls = e.layers.map((l: number) => l - 1); const a = top + Math.min(...ls) * lh + 1, b = top + (Math.max(...ls) + 1) * lh - 1;
      g.strokeStyle = "#4FB3AE"; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x0 + 4, a); g.lineTo(x0, a); g.lineTo(x0, b); g.lineTo(x0 + 4, b); g.moveTo(x1 - 4, a); g.lineTo(x1, a); g.lineTo(x1, b); g.lineTo(x1 - 4, b); g.stroke(); g.lineWidth = 1; g.fillStyle = "#4FB3AE"; g.fillText(`#${e.id}`, x0 + 3, top - 6); });
  }, [tick, incMap]);
  return <canvas ref={ref} style={{ width: "100%", height }} aria-label="Alert timeline swimlane: one lane per layer, fused incidents as brackets" />;
}

export function IncidentFeed({ max = 5 }: any) {
  const map = useStore((s) => s.incMap); const list = Object.values(map).sort((a: any, b: any) => b.last - a.last).slice(0, max) as any[];
  return <div className="feed">{!list.length && <div className="muted">No incidents yet. Use “Inject Attack” in the top bar.</div>}
    {list.map((x) => <div key={x.id} className={`it ${x.severity}`}><b>#{x.id}</b><span className="sev">{x.severity}</span><span className="mitre">{x.mitre_id || "n/a"}</span><span className="muted"> · {x.status} · conf {x.confidence}</span><div>{x.summary?.slice(0, 150)}</div></div>)}</div>;
}
