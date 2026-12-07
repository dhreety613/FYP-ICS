import { hist } from "./store";
export const SRCN: Record<string, string> = { "10.0.0.10": "SCADA", "10.0.0.11": "HMI", "10.0.0.12": "Historian", "10.0.0.66": "Attacker" };
export const regs = (info: any) => info?.registers || [];
export const pct = (info: any, tag: string, v: number) => { const r = regs(info).find((x: any) => x.tag === tag); return r ? ((v - r.lo) / (r.hi - r.lo || 1)) * 100 : v; };
export function seriesOf(n: number, pick: (f: any) => (number | null)[]) { const fr = hist.slice(-n); const k = fr.length ? pick(fr[0]).length : 0; return { x: fr.map((f) => f.t), fr, ys: Array.from({ length: k }, (_, i) => fr.map((f) => pick(f)[i])) }; }
