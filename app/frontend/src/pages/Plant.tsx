import { useState } from "react";
import { Framed } from "../components";
import BlockCanvas from "../BlockCanvas";
import PID from "../PID";
import Scope from "../Scope";
import { hist, useStore } from "../store";

const PARAMS: any = {
  P1: ["Tank T101 area 0.5 m²", "Inlet Q 2.4 m³/h (MV101)", "Pump P101 2.2 m³/h", "Valve lag τ 8 s · pump lag τ 3 s", "Hysteresis MV101: on <500 mm, off >800 mm"],
  P2: ["Chemical mixing τ 25 s", "pH: HCl −1.6 pH at full duty; NaOCl +190 mV ORP", "PID pH kp 0.35 ki 0.0015 · ORP kp 0.006 ki 0.0004", "Time-proportional dosing, 10 s period"],
  P3: ["Tank T301 area 0.5 m²", "UF pump 2.0 m³/h", "Fouling 4e-4 kPa/s at full flow; backwash at ΔP>24 kPa (60 s)"],
  P4: ["ORP decay τ 20 s", "NaHSO3 dosing hysteresis on >175 mV, off <130 mV", "UV on when UF flow >0.3 m³/h"],
  P5: ["RO pump 1.5 m³/h (derated by fouling)", "T601 area 1.5 m²; demand 0.06·√h·mode factor (Torricelli)", "Hysteresis P501: on <450 mm, off >800 mm"],
  PLC: ["Scan 1 s · physics RK4 dt 0.1 s", "Interlocks: dry-run (<200 mm), overflow (>900 mm)", "Network writes to actuators = 120 s manual override; value 2 = AUTO"],
};
export default function Plant() {
  const [tab, setTab] = useState("blocks"); const [scopes, setScopes] = useState<any[]>([]); const [dlg, setDlg] = useState<any>(null); const [paused, setPaused] = useState(false);
  useStore((s) => s.tick); const info = useStore((s) => s.info); const sched = useStore((s) => s.schedule); const set = useStore((s) => s.set);
  const f = hist[hist.length - 1]; const [form, setForm] = useState({ t: 60, name: "fdi", variant: "naive" });
  const now = f?.t ?? 0;
  return (<div className="page"><div className="grid12">
    <div className="c9"><Framed title="Plant simulation" right={<div className="tabs"><button className={tab === "blocks" ? "act" : ""} onClick={() => setTab("blocks")}>Block diagram</button><button className={tab === "pid" ? "act" : ""} onClick={() => setTab("pid")}>P&ID</button></div>}>
      {tab === "blocks" ? <BlockCanvas className="flowbox tall" onPin={(s: string[], t: string) => setScopes([...scopes, { signals: s, title: t }].slice(-6))} onDbl={(d: any) => setDlg(d)} /> : <PID f={f} />}
      <div className="muted" style={{ fontSize: 11, margin: "6px 0" }}>Click wires/blocks to pin scopes (up to 6) · double-click a block for its parameters.</div></Framed>
      <Framed title="Scope rack" right={<button className="pill ghost" onClick={() => setPaused(!paused)}>{paused ? "Resume" : "Pause"} scopes</button>}>
        {!scopes.length && <div className="muted">No scopes pinned.</div>}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(360px,1fr))", gap: 10 }}>{scopes.map((s, i) => <Scope key={i} {...s} paused={paused} onClose={() => setScopes(scopes.filter((_, j) => j !== i))} />)}</div></Framed></div>
    <div className="c3">
      <Framed title="Actuators & set-points"><div className="mono" style={{ fontSize: 12 }}>
        {Object.entries(f?.act || {}).map(([k, v]: any) => <div key={k} className="row2" style={{ justifyContent: "space-between" }}><span>{k}</span><b style={{ color: v === 1 ? "#4FB3AE" : "#8A99A8" }}>{v === 1 ? "ON" : "off"}</b></div>)}
        {Object.entries(f?.sp || {}).map(([k, v]: any) => <div key={k} className="row2" style={{ justifyContent: "space-between" }}><span>{k}</span><b>{v}</b></div>)}</div>
        <div className="muted" style={{ marginTop: 8, fontSize: 11 }}>Read-only. (Operator editing is not wired; use the attack menu to perturb the plant.)</div></Framed>
      <Framed title="Attack schedule"><div className="row2"><input aria-label="time" className="sel" style={{ width: 66 }} type="number" value={form.t} onChange={(e) => setForm({ ...form, t: +e.target.value })} />
        <select className="sel" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}>{(info?.attacks || []).map((a: string) => <option key={a}>{a}</option>)}</select>
        <select className="sel" value={form.variant} onChange={(e) => setForm({ ...form, variant: e.target.value })}><option>naive</option><option>adaptive</option></select>
        <button className="pill" onClick={() => set({ schedule: [...sched, { ...form, t: now + form.t, dur: 60 }] })}>Add (+t s)</button></div>
        <svg viewBox="0 0 300 100" style={{ width: "100%", marginTop: 10, background: "#16212b", borderRadius: 4 }}>
          {sched.slice(-6).map((s: any, i: number) => { const x0 = 10 + ((s.t - now) / 300) * 280; return <g key={i}><rect x={Math.max(10, x0)} y={8 + i * 14} width={Math.max(4, (60 / 300) * 280)} height="10" fill={s.done ? "#8A99A8" : "#D0574E"} rx="2" /><text x={Math.max(10, x0) + 3} y={16 + i * 14} fontSize="8" fill="#fff">{s.name}/{s.variant[0]}</text></g>; })}
          <line x1="10" x2="10" y1="0" y2="100" stroke="#4FB3AE" /><text x="14" y="98" fontSize="8" fill="#8A99A8">now → +300 s</text></svg></Framed>
    </div></div>
    {dlg && <div className="dlg" onClick={() => setDlg(null)}><div onClick={(e) => e.stopPropagation()}><h3 style={{ color: "#1F2A33" }}>{dlg.title}</h3>
      <ul>{(PARAMS[dlg.id] || ["No tunable parameters on this block."]).map((p: string) => <li key={p}>{p}</li>)}</ul>
      <p style={{ color: "#6B7680", fontSize: 12 }}>Read-only view — parameters are defined in <code>sim/plant.py</code> / <code>sim/plc.py</code>; live editing is not implemented.</p><button className="pill" onClick={() => setDlg(null)}>Close</button></div></div>}
  </div>);
}
