import { useState } from "react";
import { ShieldAlert, Siren, Link2 } from "lucide-react";
import { Framed, LayerStrip, IncidentFeed, Swimlane, Badge, NetworkWave, Drawer, LAYERS } from "../components";
import BlockCanvas from "../BlockCanvas";
import PID from "../PID";
import Scope from "../Scope";
import { TS, EChart, axisStyle } from "../charts";
import { hist, useStore } from "../store";
import { pct, seriesOf, SRCN } from "../data";

export function Banner({ children }: any) {
  const f = hist[hist.length - 1]; useStore((s) => s.tick); const l7 = useStore((s) => s.l7); const map = useStore((s) => s.incMap); const meta = useStore((s) => s.meta);
  const MODE = ["normal", "high-demand", "low-demand", "backwash", "maintenance"]; const open = Object.values(map).filter((x: any) => x.status !== "closed").length;
  const fps = hist.slice(-10).reduce((s, x) => s + (x.ntx || 0), 0) / Math.max(1, Math.min(10, hist.length));
  return (<div className="banner">
    <svg className="art" viewBox="0 0 600 190" preserveAspectRatio="xMaxYMid slice" aria-hidden><g fill="none" stroke="#9fd6d2" strokeWidth="1.4" opacity=".7"><rect x="300" y="70" width="70" height="110"/><rect x="400" y="90" width="60" height="90"/><rect x="490" y="50" width="80" height="130"/><path d="M370 150h30M460 140h30M0 168h600"/><circle cx="335" cy="40" r="14"/><path d="M335 54v16M180 168V110h120M120 168v-40h60"/><circle cx="150" cy="120" r="10"/></g></svg>
    <h1>Water-Treatment ICS Defence</h1><div className="sub">Live plant mode: <b className="mono" style={{ color: "#fff" }}>{MODE[f?.mode ?? 0]}</b> · 8-layer detection-in-depth · {f?.attack && f.attack !== "normal" ? `ATTACK IN PROGRESS: ${f.attack}/${f.variant}` : "no active attack"}</div>
    <div className="kpis"><div className="kpi"><b>{l7 ? (l7.prob * 100).toFixed(0) + "%" : "–"}</b><span>Attack probability</span></div><div className="kpi"><b>{open}</b><span>Open incidents</span></div><div className="kpi"><b>{fps.toFixed(1)}</b><span>Modbus frames/s</span></div><div className="kpi"><b>{f ? `${Math.floor(f.t / 60)}m ${f.t % 60}s` : "–"}</b><span>Sim uptime</span></div></div>{children}</div>);
}

export function ChartsRow() {
  const info = useStore((s) => s.info); const l7 = useStore((s) => s.l7);
  useStore((s) => s.tick);
  const fr = hist.slice(-180); const ips = Object.keys(SRCN);
  const netOpt = { legend: { top: 0, textStyle: { color: "#C9D3DB" } }, xAxis: { type: "category", data: fr.map((f) => f.t), ...axisStyle }, yAxis: [{ type: "value", name: "req/s", ...axisStyle }, { type: "value", name: "wr/rd", ...axisStyle, splitLine: { show: false } }],
    series: [...ips.map((ip) => ({ name: SRCN[ip], type: "line", stack: "s", areaStyle: { opacity: 0.55 }, showSymbol: false, lineStyle: { width: 1 }, data: fr.map((f) => f.net?.src?.[ip] || 0) })), { name: "write/read", type: "line", yAxisIndex: 1, showSymbol: false, lineStyle: { type: "dashed", color: "#D9A441" }, itemStyle: { color: "#D9A441" }, data: fr.map((f) => +((f.net?.wr || 0) / Math.max(1, f.net?.rd || 0)).toFixed(2)) }] };
  return (<div className="grid12">
    <div className="c6"><Framed title="Process trends" tag="syn" right={<span className="muted">% of safe band · red = attack</span>}>
      <TS attacks series={[{ label: "LIT101" }, { label: "FIT101" }, { label: "AIT201" }, { label: "DPIT301" }]} yRange={[-10, 110]}
        build={() => { const d = seriesOf(180, (f) => ["LIT101", "FIT101", "AIT201", "DPIT301"].map((t) => pct(info, t, f.obs?.[t] ?? 0))); return d; }} /></Framed></div>
    <div className="c6"><Framed title="Network" tag="syn" right={<span className="muted">requests/s per source</span>}><EChart name="network" height={205} option={netOpt} /></Framed></div>
    <div className="c6"><Framed title="Stacked ML probability" tag="syn" right={<span className="muted">threshold dashed · mode band below</span>}>
      <TS attacks modes threshold={l7?.thr ?? 0.5} series={[{ label: "p(attack)", fill: "rgba(79,179,174,.18)" }]} yRange={[0, 1.05]} build={() => seriesOf(180, (f) => [f.pr ?? 0])} /></Framed></div>
    <div className="c6"><Framed title="Alert timeline" tag="syn" right={<span className="muted">lane per layer · brackets = fused incidents</span>}><Swimlane height={215} /></Framed></div>
  </div>);
}

export default function Overview() {
  const [tab, setTab] = useState("blocks"); const [scopes, setScopes] = useState<any[]>([]); const [drawer, setDrawer] = useState<number | null>(null);
  const map = useStore((s) => s.incMap); const meta = useStore((s) => s.meta); const al = useStore((s) => s.alerts);
  const f = hist[hist.length - 1]; const open = Object.values(map).filter((x: any) => x.status !== "closed").length; const alarm = f && Object.values(f.layers || {}).some((l: any) => l.alarm);
  const L = drawer ? LAYERS[drawer - 1] : null;
  return (<>
    <Banner />
    <LayerStrip onOpen={setDrawer} />
    <div className="page" style={{ paddingTop: 22 }}>
      <div className="grid12">
        <div className="c8"><Framed title="Live Plant" right={<div className="tabs"><button className={tab === "blocks" ? "act" : ""} onClick={() => setTab("blocks")}>Block diagram</button><button className={tab === "pid" ? "act" : ""} onClick={() => setTab("pid")}>P&ID</button></div>}>
          {tab === "blocks" ? <BlockCanvas onPin={(s: string[], t: string) => setScopes([{ signals: s, title: t }, ...scopes].slice(0, 2))} /> : <PID f={f} />}
          <div className="muted" style={{ fontSize: 11, marginTop: 6 }}>Click a wire or block to pin a scope.</div>
          {scopes.map((s, i) => <div key={i} style={{ marginTop: 8 }}><Scope {...s} onClose={() => setScopes(scopes.filter((_, j) => j !== i))} /></div>)}</Framed></div>
        <div className="c4"><Framed title="System health">
          <div className="badges"><Badge icon={ShieldAlert} label="Detection" value={alarm ? "ALERT" : "ARMED"} /><Badge icon={Siren} label="Incidents" value={open} hl /><Badge icon={Link2} label="Ledger" value={meta.ledger?.ok ? "INTACT" : "BROKEN"} /></div>
          <IncidentFeed max={5} /></Framed></div>
      </div>
      <ChartsRow />
      <NetworkWave className="" h={70} />
    </div>
    {L && <Drawer title={`L${L.n} ${L.name}`} onClose={() => setDrawer(null)}><p>{L.what}</p><h4 style={{ margin: "12px 0 6px" }}>Recent alerts</h4>
      {al.filter((a: any) => a.layer === L.n).slice(0, 12).map((a: any, i: number) => <div key={i} className="feed"><div className={`it ${a.severity}`}><span className="mono">{a.rule}</span> <span className="mitre">{a.mitre_id}</span><div>{a.intent}</div></div></div>)}
      {!al.some((a: any) => a.layer === L.n) && <div className="muted">No alerts from this layer yet.</div>}<p className="muted">Full settings and per-class recall: Detection Layers page.</p></Drawer>}
  </>);
}
