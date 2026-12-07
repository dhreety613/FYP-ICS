import { useState } from "react";
import { ChevronDown } from "lucide-react";
import PlantPanel from "../PlantPanel";
import Scope from "../Scope";
import { MODE_NAME, TS } from "../charts";
import { Pill, SimBar } from "../components";
import { hist, useStore } from "../store";
import { pct, series } from "../metrics";

export default function Plant() {
  useStore((s) => s.tick); const info = useStore((s) => s.info); const [scopes, setScopes] = useState<any[]>([]); const [open, setOpen] = useState(false); const f = hist[hist.length - 1]; const o = f?.obs || {};
  const k = (l: string, v: string, u = "") => <div className="kpi"><b>{v}<small>{u}</small></b><span>{l}</span></div>;
  return (<div className="page">
    <h1 className="ptitle">The Plant</h1><SimBar />
    <PlantPanel title="Live plant" onPin={(s: string[], t: string) => setScopes([{ signals: s, title: t }, ...scopes].slice(0, 2))} />
    {scopes.map((s, i) => <Scope key={i} {...s} onClose={() => setScopes(scopes.filter((_, j) => j !== i))} />)}
    <div className="card desc"><h4>What you are looking at</h4><p>A five-stage water-treatment plant modelled on SWaT: raw-water intake, chemical dosing, ultrafiltration, dechlorination and reverse osmosis. A soft-PLC runs the control loop every second and talks to the HMI over real Modbus TCP. Sensors, pumps and valves use SWaT tag names (LIT101, P101, AIT201…). This is the system our 8 layers defend.</p><div className="muted" style={{ fontSize: 12 }}>Hover any equipment for its tag, live value and safe band. In the block diagram, click a wire to open a scope.</div></div>
    <div className="kpistrip">{k("T101 level", f ? o.LIT101?.toFixed(0) : "–", " mm")}{k("T301 level", f ? o.LIT301?.toFixed(0) : "–", " mm")}{k("T601 level", f ? o.LIT601?.toFixed(0) : "–", " mm")}{k("Product flow", f ? o.FIT501?.toFixed(2) : "–", " m³/h")}{k("pH", f ? o.AIT201?.toFixed(2) : "–")}{k("Plant mode", MODE_NAME[f?.mode ?? 0])}</div>
    <div className="collapsible"><button className="pill ghost" onClick={() => setOpen(!open)}><ChevronDown size={14} style={{ transform: open ? "rotate(180deg)" : "" }} /> Live trends</button>
      {open && <div className="framed" style={{ marginTop: 10 }}><div className="fb"><TS height={190} yRange={[-10, 110]} series={[{ label: "LIT101" }, { label: "FIT501" }, { label: "AIT201" }, { label: "DPIT301" }]} build={() => series(hist.slice(-60), (x) => ["LIT101", "FIT501", "AIT201", "DPIT301"].map((t) => pct(info, t, x.obs?.[t] ?? 0)))} /><div className="muted" style={{ fontSize: 11 }}>60 s window · % of each tag's safe band</div></div></div>}</div>
    <div><Pill to="/attacks">See how we defend it → Attacks</Pill></div>
  </div>);
}
