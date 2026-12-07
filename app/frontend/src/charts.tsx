import { useEffect, useRef } from "react";
import uPlot from "uplot";
import * as echarts from "echarts";
import { hist, useStore } from "./store";

export const PAL = ["#4FB3AE", "#E8EEF2", "#D9A441", "#6FA8DC", "#B48EAD", "#D0574E", "#8FBC8F", "#C9D3DB"];
export const MODE_COL = ["#2E8B88", "#D9A441", "#6FA8DC", "#B48EAD", "#8A99A8"];
export const MODE_NAME = ["normal", "high-demand", "low-demand", "backwash", "maintenance"];

export const win = (n = 60) => hist.slice(-n);

type Ser = { label: string; color?: string; dash?: boolean; fill?: string; width?: number; dots?: boolean };
// Shared uPlot theme: dark panel, --panel-border grid, mono ticks, red translucent attack windows, dashed amber threshold.
export function TS({ series, build, height = 170, yRange, attacks, modes, threshold, deps = [] }: { series: Ser[]; build: () => { x: number[]; ys: any[][]; fr: any[] }; height?: number; yRange?: [number, number]; attacks?: boolean; modes?: boolean; threshold?: number; deps?: any[] }) {
  const el = useRef<HTMLDivElement>(null); const plot = useRef<uPlot | null>(null); const fr = useRef<any[]>([]);
  const tick = useStore((s) => s.tick);
  useEffect(() => {
    if (!el.current) return;
    const hooks: any = { drawClear: [(u: uPlot) => {
      const ctx = u.ctx; const { left, top, width, height: h } = u.bbox; const xs = u.data[0] as number[]; const f = fr.current;
      if (!xs.length) return;
      ctx.save();
      if (attacks) {
        ctx.fillStyle = "rgba(208,87,78,.22)"; let s = -1;
        for (let i = 0; i <= xs.length; i++) {
          const a = i < xs.length && f[i]?.attack && f[i].attack !== "normal";
          if (a && s < 0) s = i; if (!a && s >= 0) { const x0 = u.valToPos(xs[s], "x", true), x1 = u.valToPos(xs[i - 1], "x", true); ctx.fillRect(x0, top, Math.max(2, x1 - x0), h); s = -1; }
        }
      }
      if (modes) {
        for (let i = 0; i < xs.length; i++) { const x0 = u.valToPos(xs[i], "x", true), x1 = i + 1 < xs.length ? u.valToPos(xs[i + 1], "x", true) : left + width; ctx.fillStyle = MODE_COL[f[i]?.mode ?? 0] + "aa"; ctx.fillRect(x0, top + h - 7 * devicePixelRatio, x1 - x0 + 1, 7 * devicePixelRatio); }
      }
      if (threshold != null) { const y = u.valToPos(threshold, "y", true); ctx.strokeStyle = "#D9A441"; ctx.setLineDash([6, 5]); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(left + width, y); ctx.stroke(); }
      ctx.restore();
    }] };
    plot.current = new uPlot({
      width: el.current.clientWidth || 300, height, hooks, legend: { show: true, live: true }, cursor: { points: { show: false } },
      scales: { x: { time: false }, y: yRange ? { range: yRange } : {} },
      series: [{ label: "t" }, ...series.map((s, i) => ({ label: s.label, stroke: s.color || PAL[i % PAL.length], width: s.dots ? 0 : s.width || 1.6, dash: s.dash ? [6, 4] : undefined, fill: s.fill, points: s.dots ? { show: true, size: 6, fill: s.color || PAL[i % PAL.length], stroke: s.color || PAL[i % PAL.length] } : { show: false } }))],
      axes: [{ stroke: "#8A99A8", font: "10px JetBrains Mono", grid: { stroke: "#33465A55", width: 1 }, ticks: { stroke: "#33465A" } }, { stroke: "#8A99A8", font: "10px JetBrains Mono", grid: { stroke: "#33465A55", width: 1 }, ticks: { stroke: "#33465A" }, size: 46 }],
    } as any, [[], ...series.map(() => [])] as any, el.current);
    const ro = new ResizeObserver(() => plot.current && el.current && plot.current.setSize({ width: el.current.clientWidth, height }));
    ro.observe(el.current);
    return () => { ro.disconnect(); plot.current?.destroy(); plot.current = null; };
  }, [series.map((s) => s.label).join("|"), height]);
  useEffect(() => { if (!plot.current) return; const d = build(); fr.current = d.fr; plot.current.setData([d.x, ...d.ys] as any); }, [tick, ...deps]);
  return <div ref={el} />;
}

export function EChart({ option, height = 260, name = "chart" }: { option: any; height?: number; name?: string }) {
  const el = useRef<HTMLDivElement>(null); const ch = useRef<echarts.ECharts | null>(null);
  useEffect(() => {
    if (!el.current) return; ch.current = echarts.init(el.current, undefined, { renderer: "canvas" });
    const ro = new ResizeObserver(() => ch.current?.resize()); ro.observe(el.current);
    return () => { ro.disconnect(); ch.current?.dispose(); };
  }, []);
  useEffect(() => {
    ch.current?.setOption({ backgroundColor: "transparent", textStyle: { color: "#C9D3DB", fontFamily: "Inter" }, color: PAL, animation: false,
      grid: { left: 46, right: 16, top: 34, bottom: 34 }, tooltip: { backgroundColor: "#18232E", borderColor: "#33465A", textStyle: { color: "#fff" } }, ...option }, true);
  }, [option]);
  const exp = () => { const u = ch.current?.getDataURL({ type: "png", pixelRatio: 2, backgroundColor: "#243443" }); if (!u) return; const a = document.createElement("a"); a.href = u; a.download = `${name}.png`; a.click(); };
  return <div style={{ position: "relative" }}><button className="pill ghost" style={{ position: "absolute", right: 4, bottom: -2, zIndex: 2, padding: "2px 9px", fontSize: 11 }} onClick={exp} title="Export PNG">PNG</button><div ref={el} style={{ height }} /></div>;
}
export const axisStyle = { axisLine: { lineStyle: { color: "#33465A" } }, axisLabel: { color: "#8A99A8", fontFamily: "JetBrains Mono", fontSize: 10 }, splitLine: { lineStyle: { color: "#33465A55" } } };
