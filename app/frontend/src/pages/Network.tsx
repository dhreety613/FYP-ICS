import { useEffect, useMemo, useRef, useState } from "react";
import { Framed } from "../components";
import { EChart, TS, axisStyle } from "../charts";
import { hist, txlog, useStore } from "../store";
import { SRCN, seriesOf } from "../data";

function VList({ rows }: { rows: any[] }) {
  const [top, setTop] = useState(0); const RH = 24, H = 330; const start = Math.max(0, Math.floor(top / RH) - 2), end = Math.min(rows.length, start + Math.ceil(H / RH) + 5);
  return <div className="vlist" onScroll={(e) => setTop((e.target as any).scrollTop)}><div style={{ height: rows.length * RH, position: "relative" }}>
    {rows.slice(start, end).map((r, i) => <div key={start + i} className={`vrow ${r[10] ? "atk" : ""}`} style={{ position: "absolute", top: (start + i) * RH, left: 0, right: 0 }}>
      <span>{r[0].toFixed(1)}</span><span>{SRCN[r[1]] || r[1]}</span><span>FC{r[2]}</span><span>{r[4]}{r[3] >= 25 ? `@${r[3]}` : ""}</span><span>{r[5] >= 0 ? r[5] : "-"}</span><span>#{r[6]}</span>
      <span>{r[7].map((l: number) => <b key={l} className="sev" style={{ background: "#D0574E" }}>L{l}</b>)}{r[8] ? <b className="sev">exc {r[8]}</b> : null}</span></div>)}</div></div>;
}
export default function Network() {
  const tick = useStore((s) => s.tick); const [assets, setAssets] = useState<any[]>([]); const [actor, setActor] = useState("10.0.0.11");
  useEffect(() => { fetch("/api/assets").then((r) => r.json()).then((j) => setAssets(j.assets || [])).catch(() => 0); }, []);
  const rows = useMemo(() => [...txlog].reverse(), [tick]);
  const fc: Record<string, number> = {}; txlog.forEach((r) => (fc["FC" + r[2]] = (fc["FC" + r[2]] || 0) + 1));
  // inter-arrival histogram for polls (FC3) of the chosen actor
  const ts = txlog.filter((r) => r[1] === actor && r[2] === 3).map((r) => r[0]).sort((a, b) => a - b); const dts = ts.slice(1).map((t, i) => t - ts[i]);
  const bins = Array.from({ length: 30 }, (_, i) => i * 0.1); const hv = bins.map((b) => dts.filter((d) => d >= b && d < b + 0.1).length);
  const topRegs = ["LIT101", "FIT101", "AIT201", "AIT202", "LIT301", "P101", "P301", "P501", "SP_PH", "SP_ORP", "MODE", "-"]; const srcs = Object.keys(SRCN);
  const heat: any[] = []; srcs.forEach((s, i) => topRegs.forEach((t, j) => heat.push([j, i, txlog.filter((r) => r[1] === s && r[4] === t).length])));
  return (<div className="page"><div className="grid12">
    <div className="c8"><Framed title="Live Modbus frames" tag="syn" right={<span className="muted">{txlog.length} buffered · red = attack-labelled (ground truth)</span>}>
      <div className="vrow mono" style={{ fontWeight: 600, color: "#fff" }}><span>t</span><span>src</span><span>fc</span><span>tag</span><span>val</span><span>tid</span><span>layer verdicts</span></div><VList rows={rows} /></Framed></div>
    <div className="c4"><Framed title="Function-code distribution" tag="syn"><EChart name="fc" height={250} option={{ xAxis: { type: "category", data: Object.keys(fc), ...axisStyle }, yAxis: { type: "value", ...axisStyle }, series: [{ type: "bar", data: Object.values(fc), itemStyle: { color: "#4FB3AE" } }] }} /></Framed></div>
    <div className="c6"><Framed title="Per-source request rate" tag="syn"><TS series={Object.values(SRCN).map((l) => ({ label: l }))} attacks build={() => seriesOf(180, (f) => Object.keys(SRCN).map((ip) => f.net?.src?.[ip] || 0))} /></Framed></div>
    <div className="c6"><Framed title="Response latency (ms)" tag="syn"><TS attacks series={[{ label: "mean latency" }]} build={() => seriesOf(180, (f) => [f.net?.lat ?? 0])} /></Framed></div>
    <div className="c6"><Framed title="Inter-arrival histogram (L5 cadence)" tag="syn" right={<select className="sel" value={actor} onChange={(e) => setActor(e.target.value)}>{["10.0.0.10", "10.0.0.11", "10.0.0.12"].map((a) => <option key={a} value={a}>{SRCN[a]} polls</option>)}</select>}>
      <EChart name="interarrival" height={230} option={{ xAxis: { type: "category", data: bins.map((b) => b.toFixed(1)), name: "s", ...axisStyle }, yAxis: { type: "value", ...axisStyle }, series: [{ type: "bar", data: hv, itemStyle: { color: "#D9A441" } }] }} /></Framed></div>
    <div className="c6"><Framed title="Register-access heatmap" tag="syn"><EChart name="heatmap" height={230} option={{ grid: { left: 70, right: 20, top: 10, bottom: 50 }, xAxis: { type: "category", data: topRegs, ...axisStyle, axisLabel: { ...axisStyle.axisLabel, rotate: 40 } }, yAxis: { type: "category", data: srcs.map((s) => SRCN[s]), ...axisStyle }, visualMap: { min: 0, max: Math.max(1, ...heat.map((h) => h[2])), show: false, inRange: { color: ["#243443", "#2E8B88", "#E8EEF2"] } }, series: [{ type: "heatmap", data: heat }] }} /></Framed></div>
    <div className="c12"><div className="band"><h3>Asset inventory (L1)</h3><table><thead><tr><th>IP</th><th>MAC</th><th>Role</th><th>Session ports</th><th>Allow-listed</th></tr></thead><tbody>
      {assets.map((a) => <tr key={a.ip}><td className="mono">{a.ip}</td><td className="mono">{a.macs.join(", ")}</td><td>{a.role}</td><td className="mono">{a.ports[0]}–{a.ports[1]}</td><td>yes</td></tr>)}
      <tr><td className="mono">10.0.0.66</td><td className="mono">unknown</td><td>Attacker (appears only during attacks)</td><td>—</td><td style={{ color: "#D0574E" }}>no</td></tr></tbody></table></div></div>
  </div></div>);
}
