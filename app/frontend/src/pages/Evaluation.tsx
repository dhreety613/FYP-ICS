import { Framed } from "../components";
import { EChart, axisStyle } from "../charts";
import { useStore } from "../store";

const CF = ["L1", "L2", "L3", "L4", "L5", "L6", "L7_stacked", "rules_L1-L6", "all_L1-L7"];
const LBL = (c: string) => c.replace("_stacked", "").replace("rules_L1-L6", "L1-6").replace("all_L1-L7", "ALL");
const q = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); const i = (s.length - 1) * p, lo = Math.floor(i); return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo); };

export default function Evaluation() {
  const ev = useStore((s) => s.evalData); if (!ev?.synthetic_eval) return <div className="page muted">Loading evaluation results…</div>;
  const s = ev.synthetic_eval, b = ev.batadal, C = s.configs; const leg = { top: 0, textStyle: { color: "#C9D3DB" } };
  const bar = (name: string, data: number[]) => ({ name, type: "bar", data });
  const f1 = CF.map((c) => C[c].f1);
  const errF1 = { type: "custom", name: "± std", z: 5, data: CF.map((c, i) => [i, C[c].f1[0] - C[c].f1[1], C[c].f1[0] + C[c].f1[1]]), renderItem: (_: any, api: any) => { const x = api.value(0), lo = api.coord([x, api.value(1)]), hi = api.coord([x, api.value(2)]); const st = { stroke: "#fff", lineWidth: 1.5 }; return { type: "group", children: [{ type: "line", shape: { x1: lo[0], y1: lo[1], x2: hi[0], y2: hi[1] }, style: st }, { type: "line", shape: { x1: lo[0] - 5, y1: lo[1], x2: lo[0] + 5, y2: lo[1] }, style: st }, { type: "line", shape: { x1: hi[0] - 5, y1: hi[1], x2: hi[0] + 5, y2: hi[1] }, style: st }] }; } };
  const loo = ["all_L1-L7", ...[1, 2, 3, 4, 5, 6, 7].map((i) => `leave_out_L${i}`)];
  const classes = Object.keys(C["L1"].per_class), rows = ["L1", "L2", "L3", "L4", "L5", "L6", "L7_stacked", "all_L1-L7"];
  const heat: any[] = []; rows.forEach((r, i) => classes.forEach((k, j) => heat.push([j, i, C[r].per_class[k].recall])));
  const box = CF.map((c) => { const a = C[c].latencies || []; return a.length ? [Math.min(...a), q(a, 0.25), q(a, 0.5), q(a, 0.75), Math.max(...a)] : [0, 0, 0, 0, 0]; });
  return (<div className="page"><div className="grid12">
    <div className="c12"><div className="band"><h3>Read this first</h3><p style={{ margin: "6px 0 0" }}>Synthetic panels come from our simulator (5 unseen test seeds × 20 attack episodes, mean ± std). Adaptive attackers were designed by us against our own layers — treat as a stress test, not real-world rates. Real-data panels: BATADAL only. HAI/SWaT/WADI were not evaluated. Reproduce: <code>python -m eval.evaluate</code>.</p></div></div>
    <div className="c12"><Framed title="Ablation: each layer alone vs combined" tag="syn"><EChart name="ablation" height={300} option={{ legend: leg, xAxis: { type: "category", data: CF.map(LBL), ...axisStyle }, yAxis: { type: "value", max: 1, ...axisStyle }, series: [bar("precision", CF.map((c) => C[c].precision[0])), bar("recall", CF.map((c) => C[c].recall[0])), bar("F1", CF.map((c) => C[c].f1[0])), bar("FPR", CF.map((c) => C[c].fpr[0]))] }} /></Framed></div>
    <div className="c6"><Framed title="F1 — mean ± std over 5 seeds" tag="syn"><EChart name="f1_err" height={260} option={{ xAxis: { type: "category", data: CF.map(LBL), ...axisStyle }, yAxis: { type: "value", max: 1.05, ...axisStyle }, series: [{ type: "bar", data: f1.map((x: number[]) => x[0]), itemStyle: { color: "#2E8B88" } }, errF1] }} /></Framed></div>
    <div className="c6"><Framed title="Leave-one-layer-out" tag="syn"><EChart name="leave_one_out" height={260} option={{ legend: leg, xAxis: { type: "category", data: loo.map((c) => c === "all_L1-L7" ? "all" : "−" + c.slice(-2)), ...axisStyle }, yAxis: { type: "value", max: 1, ...axisStyle }, series: [bar("recall (s)", loo.map((c) => C[c].recall[0])), bar("F1", loo.map((c) => C[c].f1[0])), bar("FPR", loo.map((c) => C[c].fpr[0]))] }} /></Framed></div>
    <div className="c12"><Framed title="Per-class episode recall (layer × attack/variant)" tag="syn"><EChart name="class_heatmap" height={330} option={{ grid: { left: 70, right: 20, top: 10, bottom: 100 }, xAxis: { type: "category", data: classes, ...axisStyle, axisLabel: { ...axisStyle.axisLabel, rotate: 55 } }, yAxis: { type: "category", data: rows.map(LBL), ...axisStyle }, visualMap: { min: 0, max: 1, show: true, orient: "horizontal", left: "center", bottom: 0, inRange: { color: ["#243443", "#2E8B88", "#E8EEF2"] }, textStyle: { color: "#C9D3DB" } }, series: [{ type: "heatmap", data: heat, label: { show: true, color: "#fff", fontSize: 9, formatter: (p: any) => p.value[2].toFixed(1) } }] }} /></Framed></div>
    <div className="c6"><Framed title="Detection latency (s) — detected episodes" tag="syn"><EChart name="latency" height={280} option={{ xAxis: { type: "category", data: CF.map(LBL), ...axisStyle }, yAxis: { type: "value", name: "s", ...axisStyle }, series: [{ type: "boxplot", data: box, itemStyle: { color: "#2E8B8866", borderColor: "#4FB3AE" } }] }} /></Framed></div>
    <div className="c6"><Framed title="Naive vs adaptive episode recall" tag="syn"><EChart name="naive_adaptive" height={280} option={{ legend: leg, xAxis: { type: "category", data: CF.map(LBL), ...axisStyle }, yAxis: { type: "value", max: 1, ...axisStyle }, series: [bar("naive", CF.map((c) => C[c].episode_recall_naive)), bar("adaptive", CF.map((c) => C[c].episode_recall_adaptive))] }} /></Framed></div>
    <div className="c8"><Framed title="BATADAL (real data, process view)" tag="real"><EChart name="batadal" height={250} option={{ legend: leg, xAxis: { type: "category", data: Object.keys(b.models), ...axisStyle }, yAxis: { type: "value", max: 1, ...axisStyle }, series: [bar("ROC-AUC", Object.values(b.models).map((m: any) => m.roc_auc)), bar("PR-AUC", Object.values(b.models).map((m: any) => m.pr_auc)), bar("F1", Object.values(b.models).map((m: any) => m.f1))] }} />
      <div className="muted" style={{ fontSize: 11 }}>Stacking does not beat the best base model here; realised FPR &gt; 1% target due to dataset shift.</div></Framed></div>
    <div className="c4"><Framed title="HAI eTaPR" tag="todo"><p>Not evaluated: no HAI adapter was written in this build. See <code>data/SOURCES.md</code>.</p></Framed></div>
  </div></div>);
}
