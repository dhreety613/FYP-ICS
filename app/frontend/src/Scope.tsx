import { useEffect, useRef } from "react";
import uPlot from "uplot";
import { hist, useStore } from "./store";

const COL = ["#4FB3AE", "#D9A441", "#FFFFFF", "#6FA8DC", "#B48EAD", "#8FBC8F"];
// Simulink-Scope-style: black-navy screen, grid, teal/amber/white traces; each trace as % of its safe band (legend: raw value).
export default function Scope({ signals, title, onClose, paused }: any) {
  const el = useRef<HTMLDivElement>(null), plot = useRef<uPlot | null>(null); const tick = useStore((s) => s.tick); const info = useStore((s) => s.info);
  const band = (t: string) => { const r = info?.registers?.find((x: any) => x.tag === t); return r ? [r.lo, r.hi] : [0, 1]; };
  useEffect(() => {
    if (!el.current) return;
    plot.current = new uPlot({ width: el.current.clientWidth || 300, height: 150, scales: { x: { time: false }, y: { range: [-5, 105] } }, cursor: { drag: { x: true, y: false } },
      series: [{}, ...signals.map((s: string, i: number) => ({ label: s, stroke: COL[i % COL.length], width: 1.5, points: { show: false }, value: (_u: any, v: any) => v == null ? "--" : (v / 100 * (band(s)[1] - band(s)[0]) + band(s)[0]).toFixed(2) }))],
      axes: [{ stroke: "#8A99A8", font: "10px JetBrains Mono", grid: { stroke: "#243443", width: 1 } }, { stroke: "#8A99A8", font: "10px JetBrains Mono", grid: { stroke: "#243443", width: 1 }, size: 40, values: (_: any, v: number[]) => v.map((x) => x + "%") }] } as any,
      [[], ...signals.map(() => [])] as any, el.current);
    const ro = new ResizeObserver(() => plot.current && el.current && plot.current.setSize({ width: el.current.clientWidth, height: 150 })); ro.observe(el.current);
    return () => { ro.disconnect(); plot.current?.destroy(); plot.current = null; };
  }, [signals.join(","), info]);
  useEffect(() => {
    if (paused || !plot.current) return; const h = hist.slice(-60);
    plot.current.setData([h.map((f) => f.t), ...signals.map((s: string) => h.map((f) => { const v = f.obs?.[s] ?? f.act?.[s] ?? f.sp?.[s]; const [lo, hi] = band(s); return v == null ? null : ((v - lo) / (hi - lo || 1)) * 100; }))] as any);
  }, [tick, paused]);
  return <div className="scope"><div className="scope-h">SCOPE · {title}<span className="muted">60 s · % of safe band</span><button onClick={onClose} aria-label="close scope">✕</button></div><div ref={el} /></div>;
}
