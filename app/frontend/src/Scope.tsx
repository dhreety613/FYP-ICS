import { useEffect, useRef } from "react";
import uPlot from "uplot";

const COLORS = ["#ffee33", "#33e6ff", "#ff6bd6", "#7dff6b", "#ff9b33", "#a98bff"];

// Simulink-Scope-like: black screen, dark grid, yellow/cyan traces, 60 s scrolling window. Each trace is shown
// as % of its safe band so different units share one axis; legend shows the raw value.
export default function Scope({ signals, hist, info, tick, paused, onClose, title }: any) {
  const el = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const band = (tag: string) => { const r = info?.registers?.find((x: any) => x.tag === tag); return r ? [r.lo, r.hi] : [0, 1]; };

  useEffect(() => {
    if (!el.current) return;
    const series: any[] = [{}].concat(signals.map((s: string, i: number) => ({
      label: s, stroke: COLORS[i % COLORS.length], width: 1.6, points: { show: false },
      value: (_u: any, v: any) => (v == null ? "--" : (v / 100 * (band(s)[1] - band(s)[0]) + band(s)[0]).toFixed(2)),
    })));
    plot.current = new uPlot({
      width: el.current.clientWidth, height: 190, series, legend: { live: true },
      cursor: { drag: { x: true, y: false } },
      scales: { x: { time: false }, y: { range: [-5, 105] } },
      axes: [
        { stroke: "#7a8a99", grid: { stroke: "#1d2a22", width: 1 }, ticks: { stroke: "#1d2a22" } },
        { stroke: "#7a8a99", grid: { stroke: "#1d2a22", width: 1 }, ticks: { stroke: "#1d2a22" }, values: (_u: any, v: number[]) => v.map((x) => x + "%") },
      ],
    }, [[], ...signals.map(() => [])] as any, el.current);
    return () => { plot.current?.destroy(); plot.current = null; };
  }, [signals.join(",")]);

  useEffect(() => {
    if (paused || !plot.current) return;
    const h = hist.current.slice(-60);
    const x = h.map((f: any) => f.t);
    const ys = signals.map((s: string) => h.map((f: any) => {
      const v = f.obs?.[s] ?? f.act?.[s] ?? f.sp?.[s]; const [lo, hi] = band(s);
      return v == null ? null : ((v - lo) / (hi - lo)) * 100;
    }));
    plot.current.setData([x, ...ys] as any);
  }, [tick, paused]);

  return (
    <div className="scope">
      <div className="scope-h"><b>Scope</b> — {title} <span className="dim">(60 s window, % of safe band)</span>
        <button onClick={onClose}>✕</button></div>
      <div ref={el} />
    </div>
  );
}
