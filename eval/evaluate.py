"""Reproduces every number in docs/results.md:  python -m eval.evaluate   ->  eval/results/synthetic_eval.json
Data: SYNTHETIC (our simulator) - train/cal/test seeds disjoint (see data/synth/generate.SPLITS)."""
from __future__ import annotations
import json, pickle
from pathlib import Path
import joblib, numpy as np
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression
from data.synth.generate import SPLITS, load_run, CACHE
from detect.l8_fusion import L8Fusion
from eval.metrics import evaluate_alerts, alert_ticks, summarise, second_masks, window_auc, fpr_on_normal, G
from ml.features import windows_from_run
from ml.models import StackedScorer, sigmoid

OUT = Path("eval/results")


def window_table(run, sc: StackedScorer):
    sc.reset(); rows = []
    for w in windows_from_run(run):
        m = sc.tier0(w); s_if, s_ae, p, _ = sc.tier1(w, m)
        f = sc.meta_features(s_if, s_ae, p, m, w["flags"])
        o = sc.score(w)
        rows.append(dict(t=w["t"], f=f, prob=o["prob"], alarm=o["alarm"], s_if=s_if, s_ae=s_ae, p_xgb=float(1 - p[0]), frac=w["frac"], label=w["label"], variant=w["variant"], mode=m, true_mode=w["true_mode"], cls=o["attack_class"]))
    return rows


def kofn(flags, k=2, n=3):
    out, h = [], []
    for f in flags: h = (h + [bool(f)])[-n:]; out.append(sum(h) >= k)
    return out


def mask_from(rows, flags, n):
    m = np.zeros(n, bool)
    for r, f in zip(rows, flags):
        if f and r["t"] < n: m[r["t"]] = True
    return m


def q_thr(cal_scores, fpr=0.01): return float(np.quantile(cal_scores, 1 - fpr))


def main():
    sc = StackedScorer(); cfg = sc.cfg
    test = [(s, load_run("test", s)) for s in SPLITS["test"]["seeds"]]
    tnorm = [(s, load_run("test_normal", s)) for s in SPLITS["test_normal"]["seeds"]]
    cal = [window_table(load_run("cal", s), sc) for s in SPLITS["cal"]["seeds"]]
    TW = {s: window_table(r, sc) for s, r in test}; NW = {s: window_table(r, sc) for s, r in tnorm}
    calrows = [r for t in cal for r in t]
    # base-model thresholds: 1% FPR on the NORMAL calibration set (same recipe as the stack)
    thr = {k: q_thr([r[k] for r in calrows]) for k in ("s_if", "s_ae", "p_xgb")}
    # meta without rule flags (ablation: how much of L7 is just L1-L6 in disguise?)
    oof = np.load(CACHE / "oof.npz"); ok = oof["ok"]; X = oof["MX"][ok][:, :8]; y = oof["y"][ok]
    lr = LogisticRegression(C=1.0, max_iter=2000, class_weight="balanced").fit(X, y)
    iso = IsotonicRegression(out_of_bounds="clip", y_min=0, y_max=1).fit(sigmoid(lr.decision_function(X)), y)
    pnf = lambda rows: [float(iso.predict([sigmoid(lr.decision_function(r["f"][None][:, :8])[0])])[0]) for r in rows]
    thr_nf = max(q_thr(pnf(calrows)), 0.5)

    res = {"data": "synthetic (own simulator); test seeds %s" % SPLITS["test"]["seeds"], "thresholds": thr | {"stack": cfg["thr"], "stack_noflags": thr_nf}}
    layer_ids = [1, 2, 3, 4, 5, 6]

    def l7_flags(rows, kind):
        if kind == "L7_stacked": return [r["alarm"] for r in rows]
        if kind == "L7_stacked_noflags": return kofn([p >= thr_nf for p in pnf(rows)])
        key = {"L7_iforest": "s_if", "L7_tcn_ae": "s_ae", "L7_xgboost": "p_xgb"}[kind]
        return kofn([r[key] >= thr[key] for r in rows])

    def masks_for(seed, run, rows, cfgname):
        n = len(run["recs"]); alerts = run["alerts"]
        if cfgname.startswith("L7_"): return mask_from(rows, l7_flags(rows, cfgname), n)
        if cfgname == "rules_L1-L6": return alert_ticks(alerts, n)
        if cfgname == "all_L1-L7": return alert_ticks(alerts, n) | mask_from(rows, l7_flags(rows, "L7_stacked"), n)
        if cfgname.startswith("leave_out_L"):
            k = int(cfgname[-1])
            m = alert_ticks([a for a in alerts if a.layer != k], n)
            return m | (mask_from(rows, l7_flags(rows, "L7_stacked"), n) if k != 7 else 0)
        k = int(cfgname[1:]); return alert_ticks([a for a in alerts if a.layer == k], n)

    names = [f"L{i}" for i in layer_ids] + ["L7_stacked", "L7_stacked_noflags", "L7_iforest", "L7_tcn_ae", "L7_xgboost", "rules_L1-L6", "all_L1-L7"] + [f"leave_out_L{i}" for i in range(1, 8)]
    res["configs"] = {}
    for name in names:
        per = []
        for s, run in test:
            n = len(run["recs"]); m = masks_for(s, run, TW[s], name)
            per.append(evaluate_alerts(m, run["episodes"], n))
        fpn = [fpr_on_normal(masks_for(s, r, NW[s], name), len(r["recs"])) for s, r in tnorm]
        d = summarise(per); d["fpr_normal_only_runs"] = [float(np.mean(fpn)), float(np.std(fpn))]
        res["configs"][name] = d
    # window-level AUCs for L7 (stack vs bases)
    aucs = {}; curves = {}
    for var in ("all", "naive", "adaptive"):
        ys, sc_ = [], {k: [] for k in ("prob", "s_if", "s_ae", "p_xgb")}
        for s, run in test:
            n = len(run["recs"]); _, ign = second_masks(run["episodes"], n)
            for r in TW[s]:
                if r["t"] < n and ign[r["t"] - 1]: continue
                if 0 < r["frac"] < 0.5: continue
                if r["frac"] >= 0.5 and var != "all" and r["variant"] != var: continue
                ys.append(int(r["frac"] >= 0.5))
                for k in sc_: sc_[k].append(r[k])
        aucs[var] = {k: dict(zip(("roc_auc", "pr_auc"), window_auc(ys, v))) for k, v in sc_.items()}
        if var == "all":
            from sklearn.metrics import roc_curve, precision_recall_curve
            ys_a = np.array(ys)
            for k, v in sc_.items():
                f_, t_, _ = roc_curve(ys_a, v); p_, r_, _ = precision_recall_curve(ys_a, v)
                ix = np.linspace(0, len(f_) - 1, min(80, len(f_))).astype(int); jx = np.linspace(0, len(p_) - 1, min(80, len(p_))).astype(int)
                curves[k] = dict(fpr=f_[ix].round(4).tolist(), tpr=t_[ix].round(4).tolist(), precision=p_[jx].round(4).tolist(), recall=r_[jx].round(4).tolist())
            pr = np.array(sc_["prob"]) >= cfg["thr"]
            res["confusion_stack_window"] = dict(tp=int((pr & (ys_a == 1)).sum()), fp=int((pr & (ys_a == 0)).sum()), fn=int((~pr & (ys_a == 1)).sum()), tn=int((~pr & (ys_a == 0)).sum()))
    res["curves"] = curves
    res["window_auc"] = aucs
    # tier-0 mode purity on test windows
    tm = np.array([r["true_mode"] for s in TW for r in TW[s]]); cm = np.array([r["mode"] for s in TW for r in TW[s]])
    res["tier0_purity_test"] = float(sum(np.bincount(tm[cm == k]).max() for k in range(5) if (cm == k).any()) / len(tm))
    # L8: dedup effect + incident-level recall
    inc_stats = []
    for s, run in test:
        l8 = L8Fusion(); al = sorted(run["alerts"] + [], key=lambda a: a.ts)
        # add L7 alerts (as pipeline would)
        from detect.alert import Alert, Severity
        for r in TW[s]:
            if r["alarm"]: al.append(Alert(float(r["t"]), 7, "L7.stacked_anomaly", Severity.HIGH, min(.99, r["prob"]), None, None, None, "", evidence=dict(tick=r["t"])))
        al.sort(key=lambda a: a.ts); by = {}
        for a in al: by.setdefault(int(a.ts), []).append(a)
        for t in range(len(run["recs"]) + GAP_END): l8.ingest(by.get(t, []), float(t))
        incs = l8.closed + l8.open
        hit = 0
        for e in run["episodes"]:
            if any(i.start <= e.start + e.dur + G and i.last >= e.start for i in incs): hit += 1
        inc_stats.append(dict(alerts=len(al), incidents=len(incs), episodes=len(run["episodes"]), episodes_with_incident=hit,
                              multi_layer=sum(len(i.layers) >= 2 for i in incs), mean_layers=float(np.mean([len(i.layers) for i in incs]))))
    res["l8"] = inc_stats
    OUT.mkdir(parents=True, exist_ok=True); (OUT / "synthetic_eval.json").write_text(json.dumps(res, indent=1, default=float))
    print(json.dumps({k: (v["episode_recall_naive"], v["episode_recall_adaptive"], v["fpr"][0], v["f1"][0]) for k, v in res["configs"].items()}, indent=0))
    print(json.dumps(res["window_auc"]["all"], indent=0)); print(res["l8"], res["tier0_purity_test"])


GAP_END = 40
if __name__ == "__main__":
    main()
