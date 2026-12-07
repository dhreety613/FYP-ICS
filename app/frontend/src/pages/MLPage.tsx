import { useState } from "react";
import { Framed } from "../components";
import { TS, EChart, axisStyle, MODE_NAME } from "../charts";
import { hist, useStore } from "../store";
import { seriesOf } from "../data";

function Node({ x, y, w = 150, t, v, hl }: any) { return <g><rect x={x} y={y} width={w} height="54" rx="5" fill="#243443" stroke={hl ? "#4FB3AE" : "#3E5163"} strokeWidth={hl ? 2 : 1} /><text x={x + w / 2} y={y + 20} textAnchor="middle" fill="#fff" fontSize="12" fontFamily="Montserrat" fontWeight="700">{t}</text><text x={x + w / 2} y={y + 41} textAnchor="middle" fill="#4FB3AE" fontSize="12" fontFamily="JetBrains Mono">{v}</text></g>; }
export default function MLPage() {
  const l7 = useStore((s) => s.l7); const ev = useStore((s) => s.evalData?.synthetic_eval); const [tag, setTag] = useState("LIT101"); useStore((s) => s.tick);
  const c = l7?.contrib || {}; const w = (k: string) => 1 + Math.min(9, Math.abs(c[k] || 0) * 1.5);
  const curves = ev?.curves || {}; const roc = (k: string) => (curves[k]?.fpr || []).map((x: number, i: number) => [x, curves[k].tpr[i]]); const pr = (k: string) => (curves[k]?.recall || []).map((x: number, i: number) => [x, curves[k].precision[i]]);
  const cm = ev?.confusion_stack_window; const rc = l7?.recon?.[tag];
  const mk = (f: any) => ({ type: "line", showSymbol: false, smooth: false, data: f });
  return (<div className="page">
    <Framed title="Stacked detector — live architecture" tag="syn" right={<span className="muted">edge thickness = contribution to the meta-learner</span>}>
      <svg viewBox="0 0 900 250" style={{ width: "100%", background: "#16212b", borderRadius: 4 }}>
        {[[0, "iforest(net)", 20], [1, "tcn-ae(process)", 100], [2, "xgboost(sup)", 180]].map(([i, k, y]: any) => <line key={k} x1="365" y1={y + 27} x2="520" y2="125" stroke={(c[k] || 0) > 0 ? "#D9A441" : "#6FA8DC"} strokeWidth={w(k)} opacity=".8" />)}
        <Node x={20} y={98} w={140} t="Tier 0 · mode" v={l7 ? `${MODE_NAME[l7.mode]}` : "-"} hl />
        <Node x={215} y={20} t="IsolationForest" v={`score ${l7?.s_if ?? "-"}`} /><Node x={215} y={100} t="Temporal-conv AE" v={`mse× ${l7?.s_ae ?? "-"}`} /><Node x={215} y={180} t="XGBoost" v={`p(att) ${l7?.p_xgb ?? "-"}`} />
        {[47, 127, 207].map((y) => <line key={y} x1="160" y1="125" x2="215" y2={y} stroke="#3E5163" />)}
        <Node x={520} y={98} w={150} t="Tier 2 · meta (LR)" v={l7 ? `logit ${(Math.log(Math.max(1e-4, l7.prob) / Math.max(1e-4, 1 - l7.prob))).toFixed(1)}` : "-"} />
        <line x1="670" y1="125" x2="720" y2="125" stroke="#4FB3AE" strokeWidth="3" /><Node x={720} y={98} w={160} t="Tier 3 · calibrate+decide" v={l7 ? `p=${l7.prob} ${l7.alarm ? "ALARM" : "ok"}` : "-"} hl />
        <text x="520" y="190" fill="#8A99A8" fontSize="11">+ rule flags L1–L6 contribute {c["rule_flags(L1-L6)"] ?? "-"}</text></svg></Framed>
    <div className="grid12">
      <div className="c6"><Framed title="Per-model scores" tag="syn"><TS attacks modes series={[{ label: "IForest" }, { label: "AE mse×" }, { label: "XGB p" }]} build={() => { let a = 0, b = 0, c = 0; return seriesOf(180, (f) => { if (f.l7) { a = f.l7.s_if; b = f.l7.s_ae; c = f.l7.p_xgb; } return [a, Math.min(b, 20), c]; }); }} /></Framed></div>
      <div className="c6"><Framed title="Contribution to meta-learner (current window)"><EChart name="contrib" height={180} option={{ grid: { left: 150, right: 20, top: 10, bottom: 24 }, yAxis: { type: "category", data: Object.keys(c), ...axisStyle }, xAxis: { type: "value", ...axisStyle }, series: [{ type: "bar", data: Object.values(c).map((v: any) => ({ value: v, itemStyle: { color: v > 0 ? "#D9A441" : "#6FA8DC" } })) }] }} /></Framed></div>
      <div className="c6"><Framed title="XGBoost TreeSHAP — top features" tag="syn"><EChart name="shap" height={220} option={{ grid: { left: 130, right: 20, top: 10, bottom: 24 }, yAxis: { type: "category", data: (l7?.shap || []).map((s: any) => s[0]).reverse(), ...axisStyle }, xAxis: { type: "value", ...axisStyle }, series: [{ type: "bar", data: (l7?.shap || []).map((s: any) => ({ value: s[1], itemStyle: { color: s[1] > 0 ? "#D0574E" : "#6FA8DC" } })).reverse() }] }} /><div className="muted" style={{ fontSize: 11 }}>predicted class: {l7?.cls ?? "-"}</div></Framed></div>
      <div className="c6"><Framed title="Operating-mode timeline (Tier 0 vs true)"><TS modes series={[{ label: "Tier-0 cluster" }, { label: "true mode", dash: true }]} yRange={[-0.5, 4.5]} build={() => { let m = 0; return seriesOf(240, (f) => { if (f.l7) m = f.l7.mode; return [m, f.mode]; }); }} /><div className="muted" style={{ fontSize: 11 }}>Cluster ids are unlabelled KMeans clusters; purity vs true mode on test: {ev?.tier0_purity_test?.toFixed(2) ?? "-"}.</div></Framed></div>
      <div className="c6"><Framed title="Autoencoder: reconstruction vs actual" right={<select className="sel" value={tag} onChange={(e) => setTag(e.target.value)}>{["LIT101", "AIT201", "LIT601"].map((t) => <option key={t}>{t}</option>)}</select>}>
        <EChart name="recon" height={200} option={{ legend: { top: 0, textStyle: { color: "#C9D3DB" } }, xAxis: { type: "category", data: (rc?.actual || []).map((_: any, i: number) => i), ...axisStyle }, yAxis: { type: "value", scale: true, ...axisStyle }, series: [{ name: "actual", ...mk(rc?.actual || []) }, { name: "reconstruction", ...mk(rc?.recon || []), lineStyle: { type: "dashed" } }] }} /><div className="muted" style={{ fontSize: 11 }}>last 20 s window</div></Framed></div>
      <div className="c6"><Framed title="ROC & PR curves (window level)" tag="syn"><EChart name="roc_pr" height={240} option={{ legend: { top: 0, textStyle: { color: "#C9D3DB" } }, grid: [{ left: 40, width: "38%", top: 34, bottom: 30 }, { right: 14, width: "38%", top: 34, bottom: 30 }], xAxis: [{ gridIndex: 0, name: "FPR", ...axisStyle, type: "value" }, { gridIndex: 1, name: "recall", ...axisStyle, type: "value" }], yAxis: [{ gridIndex: 0, name: "TPR", ...axisStyle, type: "value" }, { gridIndex: 1, name: "precision", ...axisStyle, type: "value" }],
        series: ["prob", "s_if", "s_ae", "p_xgb"].flatMap((k) => [{ name: k === "prob" ? "stack" : k, ...mk(roc(k)), xAxisIndex: 0, yAxisIndex: 0 }, { name: k === "prob" ? "stack" : k, ...mk(pr(k)), xAxisIndex: 1, yAxisIndex: 1 }]) }} /></Framed></div>
      <div className="c6"><Framed title="Confusion matrix — stack, window level" tag="syn">{cm ? <EChart name="confusion" height={240} option={{ grid: { left: 80, right: 20, top: 20, bottom: 40 }, xAxis: { type: "category", data: ["pred normal", "pred attack"], ...axisStyle }, yAxis: { type: "category", data: ["actual attack", "actual normal"], ...axisStyle }, visualMap: { show: false, min: 0, max: Math.max(cm.tp, cm.tn), inRange: { color: ["#243443", "#2E8B88"] } }, series: [{ type: "heatmap", label: { show: true, color: "#fff" }, data: [[0, 0, cm.fn], [1, 0, cm.tp], [0, 1, cm.tn], [1, 1, cm.fp]] }] }} /> : <div className="muted">loading…</div>}</Framed></div>
    </div></div>);
}
