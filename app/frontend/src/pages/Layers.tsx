import { useEffect, useState } from "react";
import { Framed, LAYERS } from "../components";
import { TS, EChart, axisStyle } from "../charts";
import { hist, useStore } from "../store";
import { seriesOf } from "../data";

const CFG: any = { 1: "Inventory learned from normal traffic; port tolerance ±50; rules: unknown_host, ip_mac_mismatch, session_port_anomaly, unit_id_anomaly.",
  2: "Rules: malformed_frame, illegal_function_code (only FC 3/6/16 legal), unit_id_abuse, exception_burst (≥4 in 10 s), transaction_id_anomaly (tid must be previous+1 per session).",
  4: "5 s windows; CUSUM k=1.0σ, h=10 (capped 2h); EWMA λ=0.3 alert at 5σ; scan = >3 new distinct registers (≥8); latency alert at +6σ.",
  5: "Poll tolerance max(9σ_jitter, 12% of period); write-offset window learned from training ±(30 ms + 3σ); byte-identical frame detection.",
  6: "Twin correction gains: levels 0.2, chemistry 0.25; two-sided CUSUM k=0.8σ; h = 1.5 × peak CUSUM on normal training runs.",
  7: "Tier-1: IsolationForest(200), temporal-conv AE (40 epochs), XGBoost(120, depth 5, naive attacks only); meta = logistic regression (OOF); isotonic; threshold = 99th pct of normal calibration windows (min 0.5); 2-of-3 windows.",
  8: "Incident gap 30 s; join on shared src/tag or process/ML-level alert; severity +1 for 2 layers, +2 for ≥3; confidence = 1−Π(1−cᵢ) over per-layer max confidence." };
const KEY: any = { 1: "L1", 2: "L2", 3: "L3", 4: "L4", 5: "L5", 6: "L6", 7: "L7_stacked", 8: "all_L1-L7" };
const INV = ["inv_mass_balance_T101", "inv_flow_actuator", "inv_frozen_sensors", "inv_dry_run", "inv_overflow", "inv_out_of_safe_band"];

export default function Layers() {
  const [n, setN] = useState(1); const L = LAYERS[n - 1]; const [yaml, setYaml] = useState(""); const ev = useStore((s) => s.evalData); const al = useStore((s) => s.alerts); const map = useStore((s) => s.incMap);
  useStore((s) => s.tick);
  useEffect(() => { fetch("/api/rules").then((r) => r.json()).then((j) => setYaml(j.yaml)).catch(() => 0); }, []);
  const cls = ev?.synthetic_eval?.configs?.[KEY[n]]?.per_class || {};
  const names = [...new Set(Object.keys(cls).map((k) => k.split("/")[0]))];
  const last = Object.values(map).sort((a: any, b: any) => b.last - a.last)[0] as any;
  const recent = al.filter((a: any) => a.layer === n).slice(0, 12); const f = hist[hist.length - 1];
  return (<div className="page">
    <div className="tabs" style={{ flexWrap: "wrap" }}>{LAYERS.map((l) => <button key={l.n} className={n === l.n ? "act" : ""} onClick={() => setN(l.n)}>L{l.n} {l.name}</button>)}</div>
    <div className="grid12">
      <div className="c8"><Framed title={`L${n} ${L.name}`} right={<span className="muted">{L.what.slice(0, 0)}</span>}><p style={{ margin: "0 0 8px" }}>{L.what}</p>
        <TS attacks series={[{ label: n === 7 ? "p(attack)" : "alerts / s" }]} yRange={n === 7 ? [0, 1.05] : undefined} threshold={n === 7 ? useStore.getState().l7?.thr : undefined}
          build={() => seriesOf(180, (fr) => [n === 7 ? fr.pr ?? 0 : (fr.al || []).filter((a: any) => n === 8 ? true : a[0] === n).length])} /></Framed>
        {n === 6 && <><Framed title="Measured vs digital-twin prediction" tag="syn"><TS attacks series={[{ label: "LIT101 measured" }, { label: "LIT101 twin", dash: true, color: "#D9A441" }]} build={() => seriesOf(180, (fr) => [fr.obs?.LIT101 ?? null, fr.twin?.LIT101 ?? null])} />
          <TS attacks series={[{ label: "AIT201 measured" }, { label: "AIT201 twin", dash: true, color: "#D9A441" }]} height={140} build={() => seriesOf(180, (fr) => [fr.obs?.AIT201 ?? null, fr.twin?.AIT201 ?? null])} /></Framed>
          <Framed title="Residual CUSUM vs limit" tag="syn"><TS attacks series={[{ label: "max CUSUM" }, { label: "limit", dash: true, color: "#D9A441" }]} build={() => seriesOf(180, (fr) => [fr.cusum ?? 0, fr.cusum_limit ?? 0])} /></Framed></>}
        {n === 8 && <Framed title="Confidence combination (latest incident)">{last ? <><EChart name="fusion" height={200} option={{ xAxis: { type: "category", data: Object.keys(last.layer_conf || {}).map((k) => "L" + k), ...axisStyle }, yAxis: { type: "value", max: 1, ...axisStyle }, series: [{ type: "bar", data: Object.values(last.layer_conf || {}), itemStyle: { color: "#4FB3AE" } }] }} />
          <div className="mono">fused = 1 − Π(1 − cᵢ) = <b style={{ color: "#fff" }}>{last.confidence}</b> · severity {last.severity} · {last.alerts} alerts → 1 incident #{last.id}</div></> : <div className="muted">No incident yet.</div>}</Framed>}
        <Framed title="Alerts"><table><thead><tr><th>t</th><th>rule</th><th>who</th><th>why</th></tr></thead><tbody>{recent.map((a: any, i: number) => <tr key={i}><td className="mono">{a.tick}</td><td className="mono">{a.rule}</td><td className="mono">{a.src || a.tag || "-"}</td><td>{a.intent}</td></tr>)}</tbody></table>{!recent.length && <div className="muted">None yet.</div>}</Framed></div>
      <div className="c4"><Framed title="Rule / threshold config">{n === 3 ? <pre className="mono" style={{ whiteSpace: "pre-wrap", fontSize: 11 }}>{yaml}</pre> : <p className="mono" style={{ fontSize: 12 }}>{CFG[n]}</p>}<div className="muted" style={{ fontSize: 11 }}>Read-only. {n === 3 ? "File is hot-reloaded by the detector when edited on the server." : ""}</div></Framed>
        {n === 6 && <Framed title="Invariants (live)">{INV.map((i) => { const fail = al.some((a: any) => a.rule.endsWith(i) && (f?.t ?? 0) - a.tick < 30); return <div key={i} className="row2 mono" style={{ justifyContent: "space-between" }}><span>{i}</span><b className={fail ? "red" : "ok"}>{fail ? "✖ FAIL" : "✔ pass"}</b></div>; })}</Framed>}
        <Framed title="Per-class recall (last evaluation)" tag="syn"><table><thead><tr><th>class</th><th>naive</th><th>adaptive</th></tr></thead><tbody>{names.map((c) => <tr key={c}><td>{c}</td><td className="mono">{cls[c + "/naive"]?.recall?.toFixed(2)}</td><td className="mono">{cls[c + "/adaptive"]?.recall?.toFixed(2)}</td></tr>)}</tbody></table>
          <div className="muted" style={{ fontSize: 11 }}>{n === 8 ? "union of all layers" : "this layer alone"} · 5 test seeds</div></Framed></div>
    </div></div>);
}
