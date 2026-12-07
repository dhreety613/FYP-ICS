import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { ledgerApi } from "../api";
import { Crumbs, Framed, LAYERS, Swimlane } from "../components";
import { EChart, MODE_NAME, TS, axisStyle } from "../charts";
import { LayerMetric, ProcessChart } from "../monitor";
import { ensureDemoRun, useStore } from "../store";
import { GRACE, episodes, incidentsOf, layerDetect, runMetrics, series, SRCN } from "../metrics";
import { IncidentList, RunSummary, Scorecard, exportRun } from "./Overall";

const sg = (x: number) => 1 / (1 + Math.exp(-x));
function Node({ x, y, w = 150, t, v, hl }: any) { return <g><rect x={x} y={y} width={w} height="54" rx="5" fill="#243443" stroke={hl ? "#4FB3AE" : "#3E5163"} strokeWidth={hl ? 2 : 1} /><text x={x + w / 2} y={y + 20} textAnchor="middle" fill="#fff" fontSize="12" fontFamily="Montserrat" fontWeight="700">{t}</text><text x={x + w / 2} y={y + 41} textAnchor="middle" fill="#4FB3AE" fontSize="12" fontFamily="JetBrains Mono">{v}</text></g>; }
export function TierDiagram({ l7 }: { l7: any }) {
  const c = l7?.contrib || {}; const w = (k: string) => 1 + Math.min(9, Math.abs(c[k] || 0) * 1.5);
  return (<svg viewBox="0 0 1000 250" style={{ width: "100%", background: "#16212b", borderRadius: 4 }} role="img" aria-label="Stacked ML tiers">
    {[["iforest(net)", 20], ["tcn-ae(process)", 100], ["xgboost(sup)", 180]].map(([k, y]: any) => <line key={k} x1="365" y1={y + 27} x2="520" y2="125" stroke={(c[k] || 0) > 0 ? "#D9A441" : "#6FA8DC"} strokeWidth={w(k)} opacity=".85" />)}
    <Node x={20} y={98} w={140} t="Mode (Tier 0)" v={l7 ? MODE_NAME[l7.mode] ?? `cluster ${l7.mode}` : "-"} hl />{[47, 127, 207].map((y) => <line key={y} x1="160" y1="125" x2="215" y2={y} stroke="#3E5163" />)}
    <Node x={215} y={20} t="IsolationForest" v={`score ${l7?.s_if ?? "-"}`} /><Node x={215} y={100} t="Autoencoder" v={`mse× ${l7?.s_ae ?? "-"}`} /><Node x={215} y={180} t="XGBoost" v={`p(att) ${l7?.p_xgb ?? "-"}`} />
    <Node x={520} y={98} w={150} t="Meta-learner" v={l7 ? `out ${sg(l7.logit).toFixed(2)}` : "-"} /><line x1="670" y1="125" x2="710" y2="125" stroke="#4FB3AE" strokeWidth="3" />
    <Node x={710} y={98} w={130} t="Calibration" v={l7 ? `p=${l7.prob}` : "-"} /><line x1="840" y1="125" x2="865" y2="125" stroke="#4FB3AE" strokeWidth="3" />
    <Node x={865} y={98} w={120} t="FINAL" v={l7 ? (l7.alarm ? "ATTACK" : "normal") : "-"} hl />
    <text x="520" y="190" fill="#8A99A8" fontSize="11">rule flags L1–L6 contribute {c["rule_flags(L1-L6)"] ?? "-"} · edge thickness = |contribution|</text></svg>);
}

export default function Results() {
  const runs = useStore((s) => s.runs); const sel = useStore((s) => s.runSel); const set = useStore((s) => s.set); const sid = useStore((s) => s.sid); const conn = useStore((s) => s.conn);
  useEffect(() => { ensureDemoRun().then((id) => { const st = useStore.getState(); if (!st.runs.some((r) => r.frames.length > 5 && !r.demo)) set({ runSel: id }); }); }, []);
  const run = runs.find((r) => r.id === sel) || runs[runs.length - 1]; const frames = run?.frames || []; const m = runMetrics(frames); const [scrub, setScrub] = useState(1); const canvas = useRef<HTMLCanvasElement | null>(null);
  const [selInc, setSelInc] = useState<number | null>(null); const [led, setLed] = useState<any>(null); const info = useStore((s) => s.info);
  const lf = frames.filter((f) => f.l7); const idx = Math.min(lf.length - 1, Math.max(0, Math.round(scrub * (lf.length - 1)))); const cur = lf[idx]; const l7 = cur?.l7;
  const loadLed = () => !run?.demo && fetch(`/api/ledger?sid=${sid}&limit=10`).then((r) => r.json()).then(setLed).catch(() => 0);
  useEffect(() => { loadLed(); }, [run?.id]);
  const inc = m.incs.find((i) => i.id === selInc) || m.incs[0]; const deps = [run?.id, frames.length];
  const hasTag = (m.eps.flatMap((e) => e.tags)[0]) || "LIT101"; const aff = [...new Set(m.eps.flatMap((e) => e.tags).filter((t) => ["LIT101", "AIT201", "LIT601", "LIT301"].includes(t)))];
  const verdicts = m.eps.map((e) => { const w = frames.filter((f) => f.l7 && f.t >= e.start && f.t <= e.end + GRACE); const peak = Math.max(0, ...w.map((f) => f.l7.prob)); const al = w.find((f) => f.l7.alarm); return { e, peak, dec: !!al, lat: al ? al.t - e.start : null }; });
  const srcKeys = Object.keys(SRCN);
  return (<div className="page"><Crumbs items={[["Results"]]} />
    <div className="lhead"><h1 className="ptitle">Results</h1><div className="row2"><select className="sel" value={run?.id} onChange={(e) => set({ runSel: +e.target.value })}>{runs.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.frames.length}s)</option>)}</select><button className="pill" onClick={() => exportRun(frames, (run?.name || "run").replace(/\W+/g, "_"), canvas.current)}><Download size={14} />Export all</button></div></div>
    {run?.demo && <div className="chip warn"><i className="d" />Showing the recorded demo campaign (no live run selected). Run attacks on the Attacks pages to see your own session's results here.</div>}
    <RunSummary frames={frames} />
    <Framed title="Alert swimlane L1–L8" right={<span className="muted">attack bars · fused incident brackets</span>}><Swimlane frames={frames} height={270} canvasRef={canvas} /></Framed>
    <div className="grid12"><div className="c6"><Framed title="Attacked tags: true vs reported">{aff.length ? aff.slice(0, 2).map((t) => <ProcessChart key={t} tag={t} frames={frames} height={150} deps={deps} />) : <ProcessChart tag="LIT101" frames={frames} height={150} deps={deps} />}</Framed></div>
      <div className="c6"><Framed title="Traffic rate per source (req/s)"><TS attacks height={210} deps={deps} series={srcKeys.map((k) => ({ label: SRCN[k] }))} build={() => series(frames, (f) => srcKeys.map((k) => f.net?.src?.[k] || 0))} /></Framed></div></div>
    <h3 className="sec">Per-layer decisions</h3>
    <div className="grid4">{LAYERS.map((l) => { const en = (frames[frames.length - 1]?.en || [1, 2, 3, 4, 5, 6, 7, 8]).includes(l.n); const al = frames.flatMap((f) => (f.alerts || []).filter((a: any) => a.layer === l.n)); const top = al[0];
      return <div key={l.n} className={`lp ${en ? "" : "off"}`}><div className="row2"><b>L{l.n} {l.name}</b><span className="muted mono" style={{ marginLeft: "auto" }}>{en ? `${frames.filter((f) => (f.al || []).some((a: any) => a[0] === l.n)).length} firing s` : "disabled"}</span></div>
        <LayerMetric n={l.n} frames={frames} height={110} deps={deps} /><div className="why">{top ? top.intent.slice(0, 120) : "quiet during this run"}</div></div>; })}</div>
    <h3 className="sec">Stacked ML — how each model reacted</h3>
    <Framed title="Tier diagram at selected time" right={<span className="mono muted">t = {cur?.t ?? "-"} s</span>}><TierDiagram l7={l7} />
      <input type="range" className="scrub" min={0} max={1} step={0.001} value={scrub} onChange={(e) => setScrub(+e.target.value)} aria-label="time scrubber" />
      <div className="grid12"><div className="c6"><TS attacks modes height={200} deps={[...deps, scrub]} threshold={l7?.thr ?? 0.5} yRange={[0, 1.05]} series={[{ label: "IForest" }, { label: "AE mse×/10" }, { label: "XGB p" }, { label: "meta out" }, { label: "calibrated p" }]}
          build={() => { let a = 0, b = 0, c = 0, d = 0; return series(frames, (f) => { if (f.l7) { a = Math.min(1, f.l7.s_if); b = Math.min(1, f.l7.s_ae / 10); c = f.l7.p_xgb; d = sg(f.l7.logit); } return [a, b, c, d, f.pr ?? 0]; }); }} /></div>
        <div className="c6"><EChart name="contrib_bars" height={200} option={{ grid: { left: 150, right: 20, top: 10, bottom: 24 }, yAxis: { type: "category", data: Object.keys(l7?.contrib || {}), ...axisStyle }, xAxis: { type: "value", ...axisStyle }, series: [{ type: "bar", data: Object.values(l7?.contrib || {}).map((v: any) => ({ value: v, itemStyle: { color: v > 0 ? "#D9A441" : "#6FA8DC" } })) }] }} /></div></div>
      <table><thead><tr><th>attack episode</th><th>peak probability</th><th>decision</th><th>latency</th></tr></thead><tbody>{verdicts.map((v) => <tr key={v.e.id}><td>{v.e.name}/{v.e.variant}</td><td className="mono">{v.peak.toFixed(2)}</td><td className={v.dec ? "ok" : "red"}>{v.dec ? "ATTACK ✓" : "not flagged ✗"}</td><td className="mono">{v.lat == null ? "–" : v.lat + " s"}</td></tr>)}</tbody></table></Framed>
    <div className="grid12"><div className="c8"><Framed title="Scorecard — attacks × layers"><Scorecard frames={frames} /></Framed></div>
      <div className="c4"><Framed title="Incidents"><IncidentList frames={frames} sel={inc?.id} onSel={setSelInc} /></Framed></div></div>
    {inc && <div className="band"><h3>Incident #{inc.id} — detail</h3><p style={{ color: "#1F2A33", margin: "6px 0" }}>{inc.summary}</p>
      <div className="grid12"><div className="c4"><b>Per-layer confidence</b>{Object.entries(inc.layer_conf || {}).map(([l, c]: any) => <div key={l} className="row2"><span className="mono" style={{ width: 28 }}>L{l}</span><div className="lbar dark" style={{ flex: 1 }}><i style={{ width: `${c * 100}%` }} /></div><span className="mono">{c}</span></div>)}</div>
        <div className="c4"><b>Simulated response</b><ol style={{ margin: "4px 0", paddingLeft: 18 }}>{(inc.playbook || []).map((p: string) => <li key={p}>{p}</li>)}</ol><span style={{ fontSize: 11, color: "#6B7680" }}>Simulation only — nothing is blocked.</span></div>
        <div className="c4"><b>Evidence / timeline</b><div className="mono" style={{ fontSize: 11 }}>{inc.start}s → {inc.last}s · tags {inc.tags?.join(", ") || "network-level"} · sources {inc.srcs?.join(", ") || "process-level"}</div><div className="mono" style={{ fontSize: 11 }}>top rules: {(inc.top_rules || []).join(", ")}</div></div></div></div>}
    <Framed title="Forensic ledger" right={<div className="row2"><button className="pill" disabled={run?.demo || conn !== "live"} onClick={() => ledgerApi.act("verify").then(loadLed)}>Verify</button><button className="pill danger" disabled={run?.demo || conn !== "live"} onClick={() => ledgerApi.act("tamper").then(loadLed)}>Tamper demo</button><button className="pill ghost" disabled={run?.demo || conn !== "live"} onClick={() => ledgerApi.act("repair").then(loadLed)}>Restore</button></div>}>
      {run?.demo || !led?.entries ? <div className="muted">Ledger blocks are available for live sessions (the recorded demo has no ledger server).</div> : <>
        <div className="row2"><span className={`sev ${led.status.ok ? "" : "CRITICAL"}`} style={{ background: led.status.ok ? "#3AA6A0" : undefined, padding: "4px 12px", fontSize: 13 }}>{led.status.ok ? "INTACT" : "COMPROMISED"}</span><span className="mono">{led.status.detail}</span></div>
        <div className="muted" style={{ margin: "6px 0" }}>{led.total} entries · anchor: {led.anchor === "FirestoreAnchor" ? "Firestore" : "local file (Firestore not configured)"}</div>
        <div className="chain">{led.entries.map((e: any, i: number) => <div key={e.seq} style={{ display: "flex" }}><div className={`blkc ${led.status.index === e.seq ? "bad" : ""}`}><b>#{e.seq} · {e.kind}</b><div>hash {e.hash}…</div><div>prev {e.prev}…</div>{led.status.index === e.seq && <div style={{ color: "#D0574E", fontWeight: 700 }}>FIRST BROKEN: {led.status.reason}</div>}</div>{i < led.entries.length - 1 && <span className="arrow">→</span>}</div>)}</div></>}</Framed>
  </div>);
}
