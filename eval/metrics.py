"""Evaluation metrics. Conventions (documented in docs/results.md):
 * episode = one injected attack [start, start+dur). Grace G=20 s after end: alerts there are not FPs
   (physical transients after an attack stops) and those seconds are excluded from per-second scoring.
 * per-second prediction: second t is positive if the detector alerted in (t-10, t].
 * detection latency: first alert tick - episode start (episodes missed are excluded from the mean)."""
from __future__ import annotations
import numpy as np
from sklearn.metrics import roc_auc_score, average_precision_score

G, HOLD = 20, 10


def second_masks(episodes, n):
    gt = np.zeros(n, bool); ignore = np.zeros(n, bool)
    for e in episodes:
        gt[e.start:min(n, e.start + e.dur)] = True
        ignore[min(n, e.start + e.dur):min(n, e.start + e.dur + G)] = True
    return gt, ignore


def alert_ticks(alerts, n):
    a = np.zeros(n, bool)
    for x in alerts:
        t = x.evidence.get("tick", int(x.ts))
        if 0 <= t < n: a[t] = True
    return a


def evaluate_alerts(alert_tick_mask, episodes, n):
    gt, ign = second_masks(episodes, n)
    pred = np.zeros(n, bool)
    idx = np.flatnonzero(alert_tick_mask)
    for t in idx: pred[t:min(n, t + HOLD)] = True
    keep = ~ign
    tp = int((pred & gt & keep).sum()); fp = int((pred & ~gt & keep).sum()); fn = int((~pred & gt & keep).sum()); tn = int((~pred & ~gt & keep).sum())
    prec = tp / max(1, tp + fp); rec = tp / max(1, tp + fn)
    f1 = 2 * prec * rec / max(1e-9, prec + rec)
    eps = []
    for e in episodes:
        hit = idx[(idx >= e.start) & (idx < e.start + e.dur + G)]
        eps.append(dict(name=e.name, variant=e.variant, detected=bool(len(hit)), latency=int(hit[0] - e.start) if len(hit) else None))
    return dict(precision=prec, recall=rec, f1=f1, fpr=fp / max(1, fp + tn), episodes=eps)


def fpr_on_normal(alert_tick_mask, n):
    pred = np.zeros(n, bool)
    for t in np.flatnonzero(alert_tick_mask): pred[t:min(n, t + HOLD)] = True
    return float(pred.mean())


def summarise(per_seed: list[dict]) -> dict:
    out = {}
    for k in ("precision", "recall", "f1", "fpr"):
        v = np.array([s[k] for s in per_seed]); out[k] = [float(v.mean()), float(v.std())]
    cls = {}
    for s in per_seed:
        for e in s["episodes"]: cls.setdefault((e["name"], e["variant"]), []).append(e)
    out["per_class"] = {f"{n}/{v}": dict(recall=float(np.mean([e["detected"] for e in es])), n=len(es)) for (n, v), es in sorted(cls.items())}
    for var in ("naive", "adaptive"):
        es = [e for s in per_seed for e in s["episodes"] if e["variant"] == var]
        out[f"episode_recall_{var}"] = float(np.mean([e["detected"] for e in es]))
    lat = [e["latency"] for s in per_seed for e in s["episodes"] if e["latency"] is not None]
    out["latency_mean_s"] = float(np.mean(lat)) if lat else None
    out["latencies"] = [int(x) for x in lat]
    out["episode_recall"] = float(np.mean([e["detected"] for s in per_seed for e in s["episodes"]]))
    return out


def window_auc(y, score):
    y = np.asarray(y)
    if y.min() == y.max(): return None, None
    return float(roc_auc_score(y, score)), float(average_precision_score(y, score))
