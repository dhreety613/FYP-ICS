import { useEffect, useState } from "react";
import { LayerStrip, Swimlane, Framed, IncidentFeed } from "../components";
import { Banner } from "./Overview";
import BlockCanvas from "../BlockCanvas";
import { TS } from "../charts";
import { hist, player, useStore } from "../store";
import { seriesOf, pct } from "../data";

export default function Presentation() {
  const tick = useStore((s) => s.tick); const info = useStore((s) => s.info); const [run, setRun] = useState(true);
  useEffect(() => { player.start(); return () => player.stop(); }, []);
  const f = hist[hist.length - 1]; const t = f?.t ?? 0; const steps = player.steps; const idx = steps.findIndex((s: any) => t >= s.t0 && t <= s.t1); const st = steps[idx] || steps[steps.length - 1];
  const focus = st?.focus;
  const jump = (i: number) => { const s = steps[Math.max(0, Math.min(steps.length - 1, i))]; player.seek(s.t0); };
  return (<div className="present" style={{ paddingBottom: 120 }}>
    <Banner />
    <div className={focus === "layers" ? "" : ""}><LayerStrip /></div>
    <div className="page" style={{ paddingTop: 22 }}><div className="grid12">
      <div className="c8"><Framed title="Live Plant" focus={focus === "process"}><BlockCanvas /></Framed></div>
      <div className="c4"><Framed title="Incidents" focus={focus === "layers" || focus === "network"}><IncidentFeed max={4} /></Framed></div>
      <div className="c6"><Framed title="Process trends" focus={focus === "process"}><TS attacks height={190} series={[{ label: "LIT101" }, { label: "AIT201" }, { label: "AIT202" }]} yRange={[-10, 110]} build={() => seriesOf(180, (fr) => ["LIT101", "AIT201", "AIT202"].map((x) => pct(info, x, fr.obs?.[x] ?? 0)))} /></Framed></div>
      <div className="c6"><Framed title="Alert timeline" focus={focus === "timeline" || focus === "ml"}><Swimlane height={200} /></Framed></div>
    </div></div>
    <div className="cap"><div style={{ flex: 1 }}><h3>{st?.title}</h3><p>{st?.caption}</p><div className="muted mono">t = {t}s · step {idx + 1}/{steps.length} · deterministic recorded frames (works offline)</div></div>
      <button className="pill ghost" onClick={() => jump(idx - 1)}>◀ Prev</button><button className="pill" onClick={() => { player.play(!run); setRun(!run); }}>{run ? "Pause" : "Play"}</button><button className="pill ghost" onClick={() => jump(idx + 1)}>Next ▶</button></div>
  </div>);
}
