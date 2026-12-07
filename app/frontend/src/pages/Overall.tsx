import { useMemo, useRef, useState } from "react";
import { Download, Trash2 } from "lucide-react";
import { attacks, layersApi, sim } from "../api";
import PlantPanel from "../PlantPanel";
import { Crumbs, Framed, LAYERS, Pill, SimBar, Swimlane } from "../components";
import { LayerMetric } from "../monitor";
import { hist, useStore } from "../store";
import { episodes, incidentsOf, layerDetect, runMetrics } from "../metrics";

const PRESETS: Record<string, any[]> = {
  "Full campaign": [["recon", "naive", 0, 40], ["spoof_hmi", "adaptive", 50, 60], ["fdi", "adaptive", 120, 80], ["dos", "naive", 220, 40], ["cmd_injection", "adaptive", 280, 50]],
  "Stealth campaign": [["stealth_hmi", "adaptive", 0, 90], ["stealth_bias", "adaptive", 60, 90], ["mitm", "adaptive", 150, 60]],
  "Network storm": [["dos", "naive", 0, 50], ["recon", "naive", 20, 40], ["malformed_frame", "naive", 40, 40], ["rogue_host", "naive", 0, 80]],
  "Viva demo": [["recon", "naive", 0, 40], ["fdi", "naive", 60, 60], ["stealth_hmi", "adaptive", 140, 60], ["dos", "naive", 220, 40], ["off_cadence", "adaptive", 290, 60]],
};
export function curRunFrames() { const s = useStore.getState(); return (s.runs.find((r) => r.id === s.runSel) || s.runs[s.runs.length - 1])?.frames || []; }

export function Scorecard({ frames }: { frames: any[] }) {
  const eps = episodes(frames); const l7 = (id: number) => id;
  return (<div style={{ overflowX: "auto" }}><table className="score"><thead><tr><th>attack</th>{LAYERS.map((l) => <th key={l.n}>L{l.n}</th>)}</tr></thead><tbody>
    {eps.map((e) => <tr key={e.id}><td>{e.name}/{e.variant} <span className="muted mono">@{e.start}s</span></td>{LAYERS.map((l) => { const r = layerDetect(frames, e, l.n); return <td key={l.n} className={r.off ? "off" : r.det ? "yes" : "no"}>{r.off ? "—" : r.det ? `✓ ${r.lat}s` : "✗"}</td>; })}</tr>)}</tbody></table>
    {!eps.length && <div className="muted">Trigger attacks to fill the scorecard. ✓ = fired (latency), ✗ = missed, — = layer disabled.</div>}</div>);
}
export function IncidentList({ frames, onSel, sel }: any) {
  const incs = incidentsOf(frames);
  return <div className="feed">{!incs.length && <div className="muted">No incidents.</div>}{incs.slice().reverse().map((x: any) => <div key={x.id} className={`it ${x.severity} ${sel === x.id ? "selit" : ""}`} onClick={() => onSel?.(x.id)} style={{ cursor: onSel ? "pointer" : "default" }}><b>#{x.id}</b><span className="sev">{x.severity}</span><span className="mitre">{x.mitre_id || "n/a"}</span><span className="muted"> · layers {x.layers.map((l: number) => "L" + l).join(" ")} · conf {x.confidence}</span><div>{x.technique}</div></div>)}</div>;
}
export function RunSummary({ frames }: { frames: any[] }) {
  const m = runMetrics(frames); const led = useStore((s) => s.meta.ledger);
  const c = (l: string, v: any, cls = "") => <div className="sc"><b className={cls}>{v}</b><span>{l}</span></div>;
  return <div className="sumstrip">{c("attacks run", m.attacks)}{c("detected", m.detected, "ok")}{c("missed", m.missed, m.missed ? "red" : "")}{c("false alarms", m.falseAlarms)}{c("mean latency", m.meanLatency == null ? "–" : m.meanLatency.toFixed(1) + " s")}{c("incidents", m.incidents)}{c("ledger", led?.ok ? "INTACT" : "BROKEN", led?.ok ? "ok" : "red")}</div>;
}
export function download(name: string, data: string, mime: string) { const a = document.createElement("a"); a.href = mime.startsWith("image") || data.startsWith("data:") ? data : URL.createObjectURL(new Blob([data], { type: mime })); a.download = name; a.click(); }
export function exportRun(frames: any[], name: string, canvas?: HTMLCanvasElement | null) {
  const m = runMetrics(frames);
  download(`${name}.json`, JSON.stringify({ run: name, summary: { ...m, eps: undefined, incs: undefined }, episodes: m.eps, incidents: m.incs.map((i) => ({ id: i.id, start: i.start, last: i.last, severity: i.severity, mitre: i.mitre_id, layers: i.layers, confidence: i.confidence })),
    scorecard: m.eps.map((e) => ({ attack: e.name, variant: e.variant, start: e.start, layers: Object.fromEntries(LAYERS.map((l) => [`L${l.n}`, layerDetect(frames, e, l.n)])) })), timeline: frames.map((f) => ({ t: f.t, atks: f.atks, al: f.al, en: f.en, p: f.pr })) }), "application/json");
  if (canvas) download(`${name}_swimlane.png`, canvas.toDataURL("image/png"), "image/png");
}

export default function Overall() {
  const cat = useStore((s) => s.catalog); const conn = useStore((s) => s.conn); useStore((s) => s.tick); const f = hist[hist.length - 1]; const en: number[] = f?.en || [1, 2, 3, 4, 5, 6, 7, 8];
  const [queue, setQueue] = useState<any[]>([]); const [sel, setSel] = useState<number | null>(null); const [msg, setMsg] = useState(""); const canvas = useRef<HTMLCanvasElement | null>(null); const [selInc, setSelInc] = useState<number | null>(null);
  const [form, setForm] = useState({ key: "recon", variant: "naive", target: "", start: 0, dur: 60 }); const entry = cat?.attacks?.[form.key]; const ro = conn !== "live";
  const frames = curRunFrames(); const led = useStore((s) => s.meta.ledger); const runName = useStore.getState().runs.find((r) => r.id === useStore.getState().runSel)?.name || "run";
  const mk = (key: string, variant: string, start: number, dur: number, target = "") => ({ uid: Math.random(), key, variant, target: target || cat?.attacks?.[key]?.targets?.[0] || "", start, dur });
  const setLayers = (e: number[]) => layersApi.set(e).catch((x) => setMsg(x.message));
  const fire = async (items: any[]) => { setMsg(""); try { for (const q of items) await attacks.trigger({ name: q.key, variant: q.variant, target: q.target || undefined, duration: q.dur, delay: q.start, params: {} }); } catch (e: any) { setMsg(e.message); } };
  const span = Math.max(120, ...queue.map((q) => q.start + q.dur));
  return (<div className="page"><Crumbs items={[["Attacks", "/attacks"], ["Overall attacks"]]} /><SimBar />
    <h1 className="ptitle">Overall attacks</h1>
    <div className="grid12"><div className="c6"><PlantPanel title="Live plant" small /></div>
      <div className="c6"><div className="card ctl"><h4>Layers</h4><div className="chips2">{LAYERS.map((l) => <button key={l.n} disabled={ro} className={`cp ${en.includes(l.n) ? "act" : ""}`} onClick={() => setLayers(en.includes(l.n) ? en.filter((x) => x !== l.n) : [...en, l.n])}>L{l.n}</button>)}</div>
        <div className="row2" style={{ margin: "6px 0 10px" }}>{[["All", [1, 2, 3, 4, 5, 6, 7, 8]], ["Network only (L1–L5)", [1, 2, 3, 4, 5, 8]], ["Process only (L6–L7)", [6, 7, 8]], ["None", []]].map(([l, v]: any) => <button key={l} disabled={ro} className="pill ghost dark sm" onClick={() => setLayers(v)}>{l}</button>)}</div>
        <h4>Attack builder</h4>
        <div className="row2"><select className="sel" value={form.key} onChange={(e) => { const c = cat.attacks[e.target.value]; setForm({ ...form, key: e.target.value, variant: c.variants[0], target: c.targets[0] || "" }); }}>{Object.entries(cat?.attacks || {}).map(([k, v]: any) => <option key={k} value={k}>{v.label}</option>)}</select>
          <select className="sel" value={form.variant} onChange={(e) => setForm({ ...form, variant: e.target.value })}>{(entry?.variants || ["naive"]).map((v: string) => <option key={v}>{v}</option>)}</select>
          {entry?.targets.length > 0 && <select className="sel" value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })}>{entry.targets.map((t: string) => <option key={t}>{t}</option>)}</select>}
          <label className="inl">start <input className="sel w60" type="number" min={0} value={form.start} onChange={(e) => setForm({ ...form, start: +e.target.value })} />s</label><label className="inl">dur <input className="sel w60" type="number" min={20} value={form.dur} onChange={(e) => setForm({ ...form, dur: +e.target.value })} />s</label>
          <button className="pill" onClick={() => setQueue([...queue, mk(form.key, form.variant, form.start, form.dur, form.target)])}>Add</button></div>
        <div className="row2" style={{ margin: "8px 0" }}><span className="muted">Presets:</span>{Object.entries(PRESETS).map(([k, v]) => <button key={k} className="pill ghost dark sm" onClick={() => setQueue(v.map(([a, b, c, d]: any) => mk(a, b, c, d)))}>{k}</button>)}</div>
        <svg viewBox={`0 0 520 ${Math.max(60, 18 * queue.length + 20)}`} className="gantt">{queue.map((q, i) => <g key={q.uid} onClick={() => setSel(q.uid)} style={{ cursor: "pointer" }}><rect x={10 + (q.start / span) * 500} y={8 + i * 18} width={Math.max(4, (q.dur / span) * 500)} height="14" rx="2" fill={sel === q.uid ? "#4FB3AE" : q.variant === "adaptive" ? "#B48EAD" : "#D0574E"} /><text x={14 + (q.start / span) * 500} y={19 + i * 18} fontSize="9" fill="#fff">{q.key}/{q.variant[0]} @{q.start}</text></g>)}<text x="10" y={Math.max(52, 18 * queue.length + 14)} fontSize="9" fill="#6B7680">0 → {span}s after trigger · click a bar to select</text></svg>
        <div className="row2">{queue.map((q) => <span key={q.uid} className="chip">{q.key}/{q.variant[0]} <button className="x" onClick={() => setQueue(queue.filter((x) => x.uid !== q.uid))} aria-label="remove"><Trash2 size={11} /></button></span>)}</div>
        <div className="row2" style={{ marginTop: 10 }}><button className="pill" disabled={ro || !queue.length} onClick={() => fire(queue)}>Trigger all</button><button className="pill ghost dark" disabled={ro || sel == null} onClick={() => fire(queue.filter((q) => q.uid === sel).map((q) => ({ ...q, start: 0 })))}>Trigger selected</button><button className="pill ghost dark" disabled={ro} onClick={() => attacks.clear()}>Stop all</button><button className="pill ghost dark" disabled={ro} onClick={() => sim.reset()}>Reset</button></div>
        {msg && <div className="red">{msg}</div>}{ro && <div className="muted">Read-only demo: no live simulation slot.</div>}</div></div></div>
    <Framed title="Alert swimlane (L1–L8)" right={<span className="muted">attack bars on top · brackets = fused incidents</span>}><Swimlane height={270} canvasRef={canvas} /></Framed>
    <div className="grid12"><div className="c6"><Framed title="Stacked-ML probability"><LayerMetric n={7} height={190} /></Framed></div><div className="c6"><Framed title="Run summary"><RunSummary frames={frames} /><div className="row2" style={{ marginTop: 10 }}><button className="pill" onClick={() => exportRun(frames, runName.replace(/\W+/g, "_"), canvas.current)}><Download size={14} />Export run report</button><Pill to="/results">View results →</Pill></div></Framed></div>
      <div className="c8"><Framed title="Scorecard — attacks × layers"><Scorecard frames={frames} /></Framed></div>
      <div className="c4"><Framed title="Incidents" right={<span className={`chip ${led?.ok ? "ok" : "bad"}`}><i className="d" />ledger {led?.ok ? "INTACT" : "COMPROMISED"}</span>}><IncidentList frames={frames} sel={selInc} onSel={setSelInc} /></Framed></div></div></div>);
}
