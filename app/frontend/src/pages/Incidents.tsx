import { useEffect, useState } from "react";
import { Framed } from "../components";
import { hist, useStore } from "../store";
import { TS } from "../charts";
import { seriesOf } from "../data";

export default function Incidents() {
  const map = useStore((s) => s.incMap); const al = useStore((s) => s.alerts); const [sel, setSel] = useState<number | null>(null); const [refs, setRefs] = useState<any[]>([]);
  const list = Object.values(map).sort((a: any, b: any) => b.start - a.start) as any[]; const cur = sel ? map[sel] : list[0];
  useEffect(() => { fetch("/api/ledger?kind=incident&limit=40").then((r) => r.json()).then((j) => setRefs(j.entries || [])).catch(() => 0); }, [list.length]);
  const alerts = cur ? al.filter((a: any) => a.tick >= cur.start - 1 && a.tick <= cur.last + 1) : [];
  const byLayer: Record<number, any[]> = {}; alerts.forEach((a: any) => (byLayer[a.layer] = byLayer[a.layer] || []).push(a));
  return (<div className="page">
    <div className="band"><h3>Incidents</h3>
      <table><thead><tr><th>#</th><th>start→last</th><th>severity</th><th>technique</th><th>MITRE ICS</th><th>layers</th><th>conf</th><th>status</th></tr></thead><tbody>
        {list.map((x) => <tr key={x.id} className={`click ${cur?.id === x.id ? "sel" : ""}`} onClick={() => setSel(x.id)}><td>{x.id}</td><td className="mono">{x.start}→{x.last}s</td><td><span className={`sev ${x.severity}`}>{x.severity}</span></td><td>{x.technique}</td><td className="mono">{x.mitre_id || "n/a"}</td><td className="mono">{x.layers.map((l: number) => "L" + l).join(" ")}</td><td className="mono">{x.confidence}</td><td>{x.status}</td></tr>)}</tbody></table>
      {!list.length && <div style={{ color: "#6B7680" }}>No incidents yet.</div>}</div>
    {cur && <div className="grid12"><div className="c8"><Framed title={`Incident #${cur.id}`}>
      <p style={{ color: "#fff", fontSize: 14 }}>{cur.summary}</p>
      <h4>Per-layer timeline</h4>{[1, 2, 3, 4, 5, 6, 7, 8].filter((l) => cur.layers.includes(l)).map((l) => <div key={l} className="row2" style={{ marginBottom: 4 }}><b className="mono" style={{ width: 28 }}>L{l}</b><div className="lbar" style={{ flex: 1 }}><i style={{ width: `${Math.round((cur.layer_conf?.[l] || 0) * 100)}%` }} /></div><span className="mono">{cur.layer_conf?.[l]} · {byLayer[l]?.length || 0} alerts</span></div>)}
      <h4 style={{ marginTop: 10 }}>Evidence</h4>{alerts.slice(0, 6).map((a: any, i: number) => <div key={i} className="feed"><div className={`it ${a.severity}`}><span className="mono">{a.rule}</span> <span className="mitre">{a.mitre_id}</span><div>{a.intent}</div></div></div>)}
      <h4>Affected tags</h4><TS attacks series={cur.tags.slice(0, 3).map((t: string) => ({ label: t }))} height={140} build={() => seriesOf(180, (f) => cur.tags.slice(0, 3).map((t: string) => f.obs?.[t] ?? f.act?.[t] ?? null))} />{!cur.tags.length && <div className="muted">Network-level incident (no process tags).</div>}</Framed></div>
      <div className="c4"><Framed title="Simulated response playbook">{cur.playbook?.map((p: string, i: number) => <div key={i} className="row2"><b className="mono">{i + 1}.</b>{p}</div>)}<div className="muted" style={{ fontSize: 11, marginTop: 6 }}>Simulation only — nothing is blocked.</div></Framed>
        <Framed title="Ledger records (incident events)">{refs.filter((r) => r.payload.id === cur.id).map((r) => <div key={r.seq} className="mono" style={{ fontSize: 11 }}>block #{r.seq} · {r.kind} · {r.hash}…</div>)}{!refs.some((r) => r.payload.id === cur.id) && <div className="muted">Not in the latest 40 incident entries (or ledger restarted).</div>}</Framed></div></div>}
  </div>);
}
