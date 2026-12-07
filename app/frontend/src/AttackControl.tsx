import { useEffect, useState } from "react";
import { attacks, layersApi, sim } from "./api";
import { hist, useStore } from "./store";
import type { Fired } from "./monitor";

export function useParams(entry: any) {
  const [v, setV] = useState<Record<string, number>>({}); useEffect(() => { const d: any = {}; (entry?.params || []).forEach((p: any) => (d[p.k] = p.default)); setV(d); }, [entry]); return [v, setV] as const;
}

// Attack control card for one layer page: filtered attack list, variant, target, only the parameters that apply, Trigger/Stop/Reset, layer toggle.
export default function AttackControl({ layer, onFired }: { layer: number; onFired: (a: Fired[], key: string) => void }) {
  const cat = useStore((s) => s.catalog); const conn = useStore((s) => s.conn); useStore((s) => s.tick); const en = hist[hist.length - 1]?.en || [1, 2, 3, 4, 5, 6, 7, 8];
  const keys: string[] = cat?.layers?.[layer]?.attacks || []; const [key, setKey] = useState(""); const [variant, setVariant] = useState("naive"); const [target, setTarget] = useState("");
  const [dur, setDur] = useState(90), [delay, setDelay] = useState(0); const [last, setLast] = useState<Fired[]>([]); const [err, setErr] = useState("");
  const entry = cat?.attacks?.[key]; const [pv, setPv] = useParams(entry); const only = en.length === 1 && en[0] === layer;
  useEffect(() => { if (keys.length) setKey(keys[0]); }, [layer, cat]);
  useEffect(() => { if (entry) { setVariant(entry.variants.includes("naive") ? "naive" : entry.variants[0]); setTarget(entry.targets[0] || ""); } }, [key, cat]);
  useEffect(() => { if (conn !== "live") return; layersApi.set(layer === 8 ? [1, 2, 3, 4, 5, 6, 7, 8] : [layer]).catch(() => 0); return () => { layersApi.set([1, 2, 3, 4, 5, 6, 7, 8]).catch(() => 0); }; }, [layer, conn === "live"]);
  const ro = conn !== "live"; if (!cat) return <div className="card">Loading catalog…</div>;
  const trigger = async () => {
    setErr(""); try {
      const r = await attacks.trigger({ name: key, variant, target: target || undefined, params: pv, duration: dur, delay });
      const fired = r.attacks.map((a: any) => ({ id: a.id, name: a.name, start: a.start, end: a.end })); setLast(fired); onFired(fired, key);
    } catch (e: any) { setErr(e.message); }
  };
  return (<div className="card ctl"><h4>Attack control</h4>
    <label>Attack<select className="sel" value={key} onChange={(e) => setKey(e.target.value)}>{keys.map((k) => <option key={k} value={k}>{cat.attacks[k].label}</option>)}</select></label>
    <label>Variant<div className="seg2">{["naive", "adaptive"].map((v) => <button key={v} disabled={!entry?.variants.includes(v)} className={variant === v ? "act" : ""} onClick={() => setVariant(v)}>{v === "naive" ? "Naive" : "Adaptive (evasive)"}</button>)}</div></label>
    {entry?.targets.length > 0 && <label>Target tag<select className="sel" value={target} onChange={(e) => setTarget(e.target.value)}>{entry.targets.map((t: string) => <option key={t}>{t}</option>)}</select></label>}
    {(entry?.params || []).map((p: any) => <label key={p.k}>{p.label}<input className="sel" type="number" min={p.min} max={p.max} step={p.step} value={pv[p.k] ?? p.default} onChange={(e) => setPv({ ...pv, [p.k]: +e.target.value })} /></label>)}
    {!entry?.no_duration && <label>Duration (s)<input className="sel" type="number" min={20} max={300} step={5} value={dur} onChange={(e) => setDur(+e.target.value)} /></label>}
    <label>Start delay (s)<input className="sel" type="number" min={0} max={300} step={5} value={delay} onChange={(e) => setDelay(+e.target.value)} /></label>
    <div className="row2" style={{ marginTop: 8 }}><button className="pill" disabled={ro || !key} onClick={trigger}>Trigger</button>
      <button className="pill ghost dark" disabled={ro} onClick={() => { attacks.clear(); setLast([]); }}>Stop</button><button className="pill ghost dark" disabled={ro} onClick={() => { sim.reset(); setLast([]); onFired([], key); }}>Reset plant</button></div>
    <label className="chk"><input type="checkbox" checked={only || layer === 8 && en.length === 8} disabled={ro || layer === 8} onChange={(e) => layersApi.set(e.target.checked ? [layer] : [1, 2, 3, 4, 5, 6, 7, 8])} />Only this layer active {layer === 8 ? "(fusion always needs the layers feeding it)" : "(off = all layers active)"}</label>
    {err && <div className="red">{err}</div>}{ro && <div className="muted">Read-only demo: triggering needs a live simulation slot.</div>}
    {entry && <div className="muted" style={{ fontSize: 11 }}>MITRE ATT&CK for ICS: {entry.mitre}</div>}
  </div>);
}
