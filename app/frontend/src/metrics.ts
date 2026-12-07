// Ground-truth episodes and detection metrics derived from a run's frames (client-side, reproducible from the exported JSON).
export const GRACE = 20;
export interface Ep { id: number; name: string; variant: string; tags: string[]; start: number; end: number }
export function episodes(frames: any[]): Ep[] {
  const m = new Map<number, Ep>();
  for (const f of frames) for (const a of f.atks || []) { const e = m.get(a[0]); if (!e) m.set(a[0], { id: a[0], name: a[1], variant: a[2], tags: a[3] || [], start: f.t, end: f.t + 1 }); else e.end = f.t + 1; }
  return [...m.values()].sort((a, b) => a.start - b.start);
}
export const enabledAt = (frames: any[], t: number): number[] => (frames.find((f) => f.t >= t)?.en) || [1, 2, 3, 4, 5, 6, 7, 8];
export function layerDetect(frames: any[], ep: Ep, layer: number): { det: boolean; lat: number | null; off: boolean } {
  const en = enabledAt(frames, ep.start); if (!en.includes(layer)) return { det: false, lat: null, off: true };
  for (const f of frames) {
    if (f.t < ep.start || f.t > ep.end + GRACE) continue;
    if (layer === 8 ? (f.incidents || []).some((e: any) => e.kind === "opened") : (f.al || []).some((a: any) => a[0] === layer)) return { det: true, lat: f.t - ep.start, off: false };
  }
  return { det: false, lat: null, off: false };
}
export function incidentsOf(frames: any[]) {
  const m: Record<number, any> = {}; for (const f of frames) for (const [k, v] of Object.entries(f.inc || {})) m[+k] = { ...(m[+k] || {}), ...(v as any) };
  return Object.values(m).sort((a: any, b: any) => a.start - b.start) as any[];
}
export function runMetrics(frames: any[]) {
  const eps = episodes(frames), incs = incidentsOf(frames); let det = 0; const lats: number[] = [];
  for (const ep of eps) {
    const r = [1, 2, 3, 4, 5, 6, 7].map((l) => layerDetect(frames, ep, l)).filter((x) => x.det);
    if (r.length) { det++; lats.push(Math.min(...r.map((x) => x.lat as number))); }
  }
  const fa = incs.filter((i) => !eps.some((e) => i.start <= e.end + GRACE && i.last >= e.start)).length;
  return { attacks: eps.length, detected: det, missed: eps.length - det, falseAlarms: fa, meanLatency: lats.length ? lats.reduce((a, b) => a + b, 0) / lats.length : null, incidents: incs.length, eps, incs };
}
export const KNOWN = ["10.0.0.10", "10.0.0.11", "10.0.0.12"];
export const SRCN: Record<string, string> = { "10.0.0.10": "SCADA", "10.0.0.11": "HMI", "10.0.0.12": "Historian", "10.0.0.66": "Attacker" };
export const pct = (info: any, tag: string, v: number) => { const r = (info?.registers || []).find((x: any) => x.tag === tag); return r ? ((v - r.lo) / (r.hi - r.lo || 1)) * 100 : v; };
export function series(frames: any[], pick: (f: any) => (number | null)[]) { const k = frames.length ? pick(frames[0]).length : 0; return { x: frames.map((f) => f.t), fr: frames, ys: Array.from({ length: k }, (_, i) => frames.map((f) => pick(f)[i])) }; }
