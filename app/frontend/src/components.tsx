import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { ShieldCheck, FileCheck, ScanSearch, Waves, Timer, Activity, Brain, GitMerge, Play, Pause, RotateCcw, Layers as LayersIcon } from "lucide-react";
import { hist, useStore } from "./store";
import { sim } from "./api";
import { episodes } from "./metrics";
import { MODE_NAME } from "./charts";

export const LAYERS = [
  { n: 1, name: "Access Control", icon: ShieldCheck, one: "Blocks unknown devices and IP/MAC spoofing of trusted hosts." },
  { n: 2, name: "Protocol Conformance", icon: FileCheck, one: "Rejects malformed Modbus frames, illegal function codes, bad transaction IDs." },
  { n: 3, name: "Semantic DPI", icon: ScanSearch, one: "Rule checks on what each command does: who writes what, and is it safe." },
  { n: 4, name: "Flow & Volumetric", icon: Waves, one: "Detects floods, slow DoS and scanning from traffic volume patterns." },
  { n: 5, name: "Cadence Fingerprint", icon: Timer, one: "Flags commands that break the normal timing rhythm of the HMI/PLC." },
  { n: 6, name: "Physics & Digital Twin", icon: Activity, one: "Compares the plant to its physics model; catches spoofed or stealthy changes." },
  { n: 7, name: "Stacked ML", icon: Brain, one: "Mode model + 3 detectors + meta-learner score the overall attack probability." },
  { n: 8, name: "Fusion & Forensics", icon: GitMerge, one: "Merges alerts into incidents, maps MITRE ATT&CK, writes a tamper-proof log." },
];

export function NetworkWave({ className = "wave", h = 90 }: any) {
  const path = (a: number, f: number, ph: number) => { let d = ""; for (let x = 0; x <= 400; x += 8) d += `${x ? "L" : "M"}${x},${h / 2 + a * Math.sin(x / f + ph)} `; return d; };
  return <svg className={className} viewBox={`0 0 400 ${h}`} preserveAspectRatio="none" height={h} aria-hidden>{[0, 1, 2, 3, 4].map((i) => <path key={i} d={path(8 + i * 5, 34 + i * 6, i)} fill="none" stroke="#4FB3AE" strokeWidth=".8" opacity={0.9 - i * 0.14} />)}{Array.from({ length: 14 }, (_, i) => <circle key={i} cx={20 + i * 28} cy={h / 2 + 14 * Math.sin(i)} r="1.6" fill="#4FB3AE" />)}</svg>;
}
export function Chip({ ok = true, warn = false, label, children }: any) { return <span className={`chip ${warn ? "warn" : ok ? "ok" : "bad"}`}><i className="d" aria-hidden />{label}{children !== undefined && <b className="mono" style={{ color: "#fff" }}>{children}</b>}</span>; }
export function Tag({ kind }: { kind: "real" | "syn" | "todo" }) { return <span className={`tag ${kind}`}>{kind === "real" ? "REAL" : kind === "syn" ? "SYNTHETIC" : "NOT RUN"}</span>; }
export function Framed({ title, children, right, tag, focus, className = "" }: any) { return <section className={`framed ${focus ? "focus" : ""} ${className}`}><div className="fh"><h3>{title}</h3>{tag && <Tag kind={tag} />}<span className="sp" />{right}</div><div className="fb">{children}</div></section>; }
export function Badge({ icon: Icon, label, value, hl }: any) { return <div className={`badge ${hl ? "hl" : ""}`}><div className="c"><Icon size={26} strokeWidth={1.5} /></div><b>{value}</b><span>{label}</span></div>; }

export function ModeToggle() {
  const loc = useLocation(); const cur = loc.pathname.startsWith("/attacks") ? "attacks" : loc.pathname.startsWith("/results") ? "results" : loc.pathname.startsWith("/plant") ? "plant" : "";
  return <nav className="seg" aria-label="Main">{[["plant", "/plant", "PLANT"], ["attacks", "/attacks", "ATTACKS"], ["results", "/results", "RESULTS"]].map(([k, to, l]) => <NavLink key={k} to={to} className={cur === k ? "act" : ""}>{l}</NavLink>)}</nav>;
}
export function TopBar() {
  const { meta, conn } = useStore(); useStore((s) => s.tick); const f = hist[hist.length - 1];
  return (<header className="topbar"><Link to="/" className="brand"><div className="mono-logo">IF</div><b>ICS_FYP</b></Link><div className="center"><ModeToggle /></div>
    <div className="chips"><Chip ok={conn !== "connecting"} warn={conn === "replay"} label={conn === "live" ? "PLC online" : conn === "replay" ? "DEMO REPLAY" : "connecting"} /><Chip label="t">{f ? `${f.t}s` : "-"}</Chip><Chip label="mode">{MODE_NAME[f?.mode ?? 0]}</Chip><Chip ok={meta.ledger?.ok} label="ledger">{meta.ledger?.ok ? "INTACT" : "COMPROMISED"}</Chip></div></header>);
}
export function SimBar() {
  const { meta, conn } = useStore(); const ro = conn !== "live";
  return (<div className="simbar"><button className={`pill ${meta.running ? "on" : ""}`} disabled={ro} onClick={() => sim.run()}><Play size={13} />Run</button><button className="pill ghost" disabled={ro} onClick={() => sim.pause()}><Pause size={13} />Pause</button>
    <button className="pill ghost" disabled={ro} onClick={() => sim.reset()}><RotateCcw size={13} />Reset</button>
    <select className="sel" aria-label="speed" disabled={ro} value={meta.speed} onChange={(e) => sim.speed(+e.target.value)}>{[1, 2, 5, 10, 20].map((s) => <option key={s} value={s}>{s}×</option>)}</select>
    <span className="muted mono">seed {meta.seed}</span>{ro && <span className="chip warn"><i className="d" />Read-only demo replay — no live simulation slot</span>}</div>);
}
export function Crumbs({ items }: { items: [string, string?][] }) { return <div className="crumbs">{items.map(([l, to], i) => <span key={i}>{i > 0 && " › "}{to ? <Link to={to}>{l}</Link> : <b>{l}</b>}</span>)}</div>; }
export function Toasts() { const t = useStore((s) => s.toasts); return <div className="toasts" role="status">{t.map((x: any) => <div key={x.id} className={`toast ${x.crit ? "crit" : ""}`}><b>{x.title}</b><div className="mono" style={{ fontSize: 11 }}>{x.body}</div></div>)}</div>; }

export function LayerDots({ frames, ep }: { frames: any[]; ep?: { start: number; end: number } | null }) {
  const en = frames[frames.length - 1]?.en || [1, 2, 3, 4, 5, 6, 7, 8];
  const fired = new Set<number>(); if (ep) for (const f of frames) if (f.t >= ep.start && f.t <= ep.end + 20) { (f.al || []).forEach((a: any) => fired.add(a[0])); if ((f.incidents || []).some((e: any) => e.kind === "opened")) fired.add(8); }
  return <div className="dots" aria-label="Which layers fired">{LAYERS.map((l) => { const off = !en.includes(l.n), on = fired.has(l.n); return <div key={l.n} className={`dot ${off ? "off" : on ? "fire" : ""}`} title={`${l.name}${off ? " (disabled)" : on ? " — fired" : " — quiet"}`}><i />L{l.n}<small>{off ? "off" : on ? "fired ✓" : "quiet"}</small></div>; })}</div>;
}

const SEVC = ["#6FA8DC", "#6FA8DC", "#D9A441", "#D0574E", "#D0574E"];
export function Swimlane({ frames, height = 250, canvasRef }: { frames?: any[]; height?: number; canvasRef?: any }) {
  const ref = useRef<HTMLCanvasElement>(null); const tick = useStore((s) => s.tick);
  useEffect(() => {
    const c = ref.current; if (!c) return; if (canvasRef) canvasRef.current = c;
    const dpr = devicePixelRatio || 1; const W = c.clientWidth, H = height; c.width = W * dpr; c.height = H * dpr; const g = c.getContext("2d")!; g.scale(dpr, dpr); g.clearRect(0, 0, W, H);
    const fr = frames || hist.slice(-600); if (!fr.length) return; const t0 = fr[0].t, t1 = Math.max(fr[fr.length - 1].t, t0 + 60); const L = 38, top = 34, lh = (H - top - 18) / 8;
    const X = (t: number) => L + ((t - t0) / (t1 - t0)) * (W - L - 6);
    g.font = "10px JetBrains Mono"; g.fillStyle = "#8A99A8";
    for (let i = 0; i < 8; i++) { g.fillText(`L${i + 1}`, 6, top + i * lh + lh / 2 + 3); g.strokeStyle = "#33465A66"; g.beginPath(); g.moveTo(L, top + (i + 1) * lh); g.lineTo(W, top + (i + 1) * lh); g.stroke(); }
    const eps = episodes(fr); g.fillStyle = "rgba(208,87,78,.14)"; eps.forEach((e) => g.fillRect(X(e.start), top, Math.max(2, X(e.end) - X(e.start)), 8 * lh));
    eps.forEach((e, i) => { g.fillStyle = "#D0574E"; g.fillRect(X(e.start), 4 + (i % 2) * 13, Math.max(3, X(e.end) - X(e.start)), 10); g.fillStyle = "#fff"; g.fillText(`${e.name}/${e.variant[0]}`, X(e.start) + 3, 13 + (i % 2) * 13); });
    fr.forEach((f) => (f.al || []).forEach(([l, sv]: number[]) => { g.fillStyle = SEVC[sv] || "#6FA8DC"; g.fillRect(X(f.t) - 1, top + (l - 1) * lh + 3, 2.4, lh - 6); }));
    const incs: Record<number, any> = {}; fr.forEach((f) => Object.entries(f.inc || {}).forEach(([k, v]) => (incs[+k] = { ...(incs[+k] || {}), ...(v as any) })));
    Object.values(incs).forEach((e: any) => { const x0 = X(Math.max(e.start, t0)), x1 = X(Math.min(e.last + 1, t1)), ls = e.layers.map((l: number) => l - 1); const a = top + Math.min(...ls) * lh + 1, b = top + (Math.max(...ls) + 1) * lh - 1;
      g.strokeStyle = "#4FB3AE"; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x0 + 4, a); g.lineTo(x0, a); g.lineTo(x0, b); g.lineTo(x0 + 4, b); g.moveTo(x1 - 4, a); g.lineTo(x1, a); g.lineTo(x1, b); g.lineTo(x1 - 4, b); g.stroke(); g.lineWidth = 1; });
  }, [tick, frames, frames?.length]);
  return <canvas ref={ref} style={{ width: "100%", height }} aria-label="Alert swimlane: row per layer, attack bars on top, fused incidents as brackets" />;
}
export const useWidth = () => { const [w, setW] = useState(window.innerWidth); useEffect(() => { const f = () => setW(window.innerWidth); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []); return w; };
export function Pill({ to, children }: any) { const nav = useNavigate(); return <button className="pill" onClick={() => nav(to)}>{children}</button>; }
export const IconLayers = LayersIcon;
