import { CheckCircle2, XCircle, Hourglass } from "lucide-react";
import { TS } from "./charts";
import { hist, useStore } from "./store";
import { GRACE, KNOWN, layerDetect, series } from "./metrics";

export interface Fired { id: number; name: string; start: number; end: number }

// Statistic-vs-threshold chart for each layer (live buffer or a finished run's frames).
export function LayerMetric({ n, frames, tag, height = 170, deps = [] }: { n: number; frames?: any[]; tag?: string; height?: number; deps?: any[] }) {
  const src = () => frames || hist.slice(-240); const l7 = useStore((s) => s.l7);
  const cnt = (f: any, l: number) => (f.al || []).filter((a: any) => a[0] === l).length;
  const props: any = { attacks: true, height, deps };
  switch (n) {
    case 1: return <TS {...props} threshold={0.5} series={[{ label: "unknown hosts sending" }]} build={() => series(src(), (f) => [Object.keys(f.net?.src || {}).filter((ip) => !KNOWN.includes(ip)).length])} />;
    case 2: return <TS {...props} threshold={0.5} series={[{ label: "protocol violations/s" }]} build={() => series(src(), (f) => [cnt(f, 2)])} />;
    case 3: return <TS {...props} threshold={0.5} series={[{ label: "policy violations/s" }]} build={() => series(src(), (f) => [cnt(f, 3)])} />;
    case 4: return <TS {...props} series={[{ label: "max CUSUM" }, { label: "limit h", dash: true, color: "#D9A441" }]} build={() => series(src(), (f) => [f.l4?.cusum ?? 0, f.l4?.h ?? 10])} />;
    case 5: return <TS {...props} series={[{ label: "write offset after poll (s)", dots: true }, { label: "learned min", dash: true, color: "#D9A441" }, { label: "learned max", dash: true, color: "#D9A441" }]} yRange={[0, 1]} build={() => series(src(), (f) => [f.l5?.off ?? null, f.l5?.lo ?? null, f.l5?.hi ?? null])} />;
    case 6: return <TS {...props} series={[{ label: "residual CUSUM" }, { label: "limit", dash: true, color: "#D9A441" }]} build={() => series(src(), (f) => [f.cusum ?? 0, f.cusum_limit ?? 0])} />;
    case 7: return <TS {...props} modes threshold={l7?.thr ?? 0.5} series={[{ label: "calibrated p(attack)" }, { label: "IForest" }, { label: "AE mse× /10" }, { label: "XGB p" }]} yRange={[0, 1.05]}
      build={() => { let a = 0, b = 0, c = 0; return series(src(), (f) => { if (f.l7) { a = f.l7.s_if; b = Math.min(1, f.l7.s_ae / 10); c = f.l7.p_xgb; } return [f.pr ?? 0, Math.min(1, a), b, c]; }); }} />;
    default: return <TS {...props} series={[{ label: "alerts into fusion /s" }, { label: "fused incidents opened", dots: true }]} build={() => series(src(), (f) => [(f.al || []).length, (f.incidents || []).some((e: any) => e.kind === "opened") ? 1 : null])} />;
  }
}

export function ProcessChart({ tag, frames, height = 170, deps = [] }: { tag: string; frames?: any[]; height?: number; deps?: any[] }) {
  return <TS attacks height={height} deps={deps} series={[{ label: `${tag} true` }, { label: `${tag} reported`, dash: true, color: "#D9A441" }]}
    build={() => series(frames || hist.slice(-240), (f) => [f.tr?.[tag] ?? null, f.obs?.[tag] ?? null])} />;
}

export function AlertLog({ layer, max = 8 }: { layer: number; max?: number }) {
  const al = useStore((s) => s.alerts).filter((a: any) => a.layer === layer).slice(0, max);
  return <div className="feed">{!al.length && <div className="muted">No alerts from this layer yet.</div>}{al.map((a: any, i: number) => <div key={i} className={`it ${a.severity}`}><span className="mono">t={a.tick} · {a.rule}</span> <span className="mitre">{a.mitre_id}</span><div>{a.intent}</div><div className="mono muted" style={{ fontSize: 10 }}>{JSON.stringify(a.evidence).slice(0, 140)}</div></div>)}</div>;
}

// DETECTED / MISSED / Waiting for the attacks triggered from this page, judged for ONE layer.
export function Verdict({ layer, fired, ledgerTamper }: { layer: number; fired: Fired[]; ledgerTamper?: boolean }) {
  useStore((s) => s.tick); const meta = useStore((s) => s.meta); const f = hist[hist.length - 1]; const now = f?.t ?? 0;
  if (!fired.length) return <div className="verdict wait"><Hourglass size={34} /><div><b>Waiting…</b><span>Trigger an attack to see this layer's verdict.</span></div></div>;
  const frames = hist.slice(-1500); const res = fired.map((a) => ({ a, ...(ledgerTamper ? (meta.ledger?.ok === false ? { det: true, lat: 0, off: false } : { det: false, lat: null, off: false }) : layerDetect(frames, { id: a.id, name: a.name, variant: "", tags: [], start: a.start, end: a.end }, layer)) }));
  const hit = res.find((r) => r.det); const over = res.every((r) => now > r.a.end + GRACE);
  if (ledgerTamper && hit) return <div className="verdict ok"><CheckCircle2 size={34} /><div><b>DETECTED ✓</b><span>Ledger verification failed and localised block #{meta.ledger.index} ({meta.ledger.reason}).</span></div></div>;
  if (hit) return <div className="verdict ok"><CheckCircle2 size={34} /><div><b>DETECTED ✓ in {hit.lat}s</b><span>{hit.a.name}: layer L{layer} raised its first alert {hit.lat}s after the attack began.</span></div></div>;
  if (over) return <div className="verdict bad"><XCircle size={34} /><div><b>MISSED ✗</b><span>L{layer} raised no alert for {res.map((r) => r.a.name).join(", ")}. Check “Other layers” to see who did (needs “All layers active”).</span></div></div>;
  const startsIn = Math.max(0, Math.min(...res.map((r) => r.a.start)) - now);
  return <div className="verdict wait"><Hourglass size={34} /><div><b>{startsIn > 0 ? `Attack starts in ${startsIn}s` : "Watching…"}</b><span>Window closes {GRACE}s after the attack ends.</span></div></div>;
}
