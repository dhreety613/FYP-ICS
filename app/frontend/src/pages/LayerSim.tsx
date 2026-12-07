import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import AttackControl from "../AttackControl";
import PlantPanel from "../PlantPanel";
import { Crumbs, Framed, LAYERS, LayerDots, SimBar } from "../components";
import { AlertLog, Fired, LayerMetric, ProcessChart, Verdict } from "../monitor";
import { hist, useStore } from "../store";

export default function LayerSim() {
  const { l } = useParams(); const n = Math.min(8, Math.max(1, parseInt((l || "L1").replace("L", "")) || 1)); const L = LAYERS[n - 1]; const nav = useNavigate();
  const cat = useStore((s) => s.catalog); useStore((s) => s.tick); const [fired, setFired] = useState<Fired[]>([]); const [key, setKey] = useState(""); const f = hist[hist.length - 1];
  useEffect(() => { setFired([]); }, [n]);
  const how = cat?.layers?.[n]?.how || ""; const tag = (f?.atks || []).flatMap((a: any) => a[3] || [])[0] || cat?.attacks?.[key]?.targets?.[0] || "LIT101";
  const ep = fired.length ? { start: Math.min(...fired.map((a) => a.start)), end: Math.max(...fired.map((a) => a.end)) } : null;
  const isSensor = ["LIT101", "AIT201", "LIT601", "LIT301", "AIT202", "AIT203", "FIT101"].includes(tag);
  return (<div className="page"><Crumbs items={[["Attacks", "/attacks"], [`L${n} ${L.name}`]]} /><SimBar />
    <div className="lhead"><div><h1 className="ptitle">L{n} · {L.name}</h1><p className="one">{L.one}</p><p className="muted">{how}</p></div>
      <div className="row2"><button className="pill ghost" onClick={() => nav(`/attacks/L${Math.max(1, n - 1)}`)} disabled={n === 1}><ChevronLeft size={14} />Prev</button><Link to="/attacks" className="pill ghost">Flow</Link><button className="pill ghost" onClick={() => n < 8 ? nav(`/attacks/L${n + 1}`) : nav("/attacks/overall")}>{n < 8 ? "Next" : "Overall"}<ChevronRight size={14} /></button></div></div>
    <div className="grid12"><div className="c7"><PlantPanel title="Live plant" /></div><div className="c5"><AttackControl layer={n} onFired={(a, k) => { setFired(a); setKey(k); }} /></div></div>
    <Framed title="Detection monitor" right={<LayerDots frames={hist.slice(-1500)} ep={ep} />}>
      <Verdict layer={n} fired={fired} ledgerTamper={key === "ledger_tamper"} />
      <div className="grid12" style={{ marginTop: 12 }}>
        <div className="c6"><h5 className="mh">L{n} statistic vs threshold</h5><LayerMetric n={n} /></div>
        <div className="c6"><h5 className="mh">{tag}: true vs reported value {isSensor ? "" : "(not an attack target here)"}</h5><ProcessChart tag={tag} /></div>
        <div className="c12"><h5 className="mh">Alert log (L{n})</h5><AlertLog layer={n} /></div>
      </div></Framed>
  </div>);
}
