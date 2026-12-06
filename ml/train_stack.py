"""Offline training of the 3-tier stacked detector (Layer 7). Torch is used ONLY here (AE) and exported to ONNX.
Strict splits by seed (see data/synth/generate.SPLITS). Writes ml/artifacts/* and eval/results/l7_training.json."""
from __future__ import annotations
import json, sys, time
from pathlib import Path
import joblib, numpy as np
import torch, torch.nn as nn
import xgboost as xgb
from sklearn.cluster import KMeans
from sklearn.ensemble import IsolationForest
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression
from data.synth.generate import SPLITS, load_run
from ml.features import windows_from_run
from ml.models import ART, ATTACK_CLASSES, build_ae, sigmoid

SEED = 7
FOLDS = [[1, 2], [3, 4], [5, 6]]
TARGET_FPR = 0.01


def load_windows(split, seeds):
    out = []
    for s in seeds:
        for w in windows_from_run(load_run(split, s)):
            w["seed"], w["split"] = s, split
            out.append(w)
    return out


def arr(ws, k): return np.stack([w[k] for w in ws])


def fit_ae(Z, epochs=40):
    torch.manual_seed(SEED)
    m, opt = build_ae(), None
    opt = torch.optim.Adam(m.parameters(), 2e-3)
    X = torch.tensor(Z, dtype=torch.float32)
    for ep in range(epochs):
        perm = torch.randperm(len(X))
        for i in range(0, len(X), 128):
            b = X[perm[i:i + 128]]
            loss = nn.functional.mse_loss(m(b), b); opt.zero_grad(); loss.backward(); opt.step()
    return m.eval()


def ae_mse(m, Z):
    with torch.no_grad():
        X = torch.tensor(Z, dtype=torch.float32); return ((m(X) - X) ** 2).mean((1, 2)).numpy()


class Norm:
    """Per-mode normalisation statistics (Tier-0 mode ids)."""
    def fit(self, ws, modes):
        P, A = arr(ws, "proc"), arr(ws, "ae")
        gm, gs = P.mean(0), P.std(0) + 1e-6
        am, asd = A.mean((0, 1)), A.std((0, 1)) + 1e-6
        self.pmu, self.psd, self.amu, self.asd = [], [], [], []
        for k in range(5):
            idx = modes == k
            if idx.sum() < 30: self.pmu.append(gm); self.psd.append(gs); self.amu.append(am); self.asd.append(asd); continue
            self.pmu.append(P[idx].mean(0)); self.psd.append(np.maximum(P[idx].std(0), 0.05 * gs + 1e-6))
            self.amu.append(A[idx].mean((0, 1))); self.asd.append(np.maximum(A[idx].std((0, 1)), 0.05 * asd + 1e-3))
        self.pmu, self.psd, self.amu, self.asd = map(np.stack, (self.pmu, self.psd, self.amu, self.asd))
        return self

    def proc(self, ws, modes): return (arr(ws, "proc") - self.pmu[modes]) / self.psd[modes]
    def ae(self, ws, modes): return np.transpose((arr(ws, "ae") - self.amu[modes][:, None, :]) / self.asd[modes][:, None, :], (0, 2, 1)).astype(np.float32)


def sup_xy(ws, modes, nz, naive_only=True):
    keep = [i for i, w in enumerate(ws) if (w["frac"] == 0 or (w["frac"] >= 0.5 and (w["variant"] == "naive" or not naive_only)))]
    sub = [ws[i] for i in keep]; m = modes[keep]
    X = np.concatenate([arr(sub, "net"), nz.proc(sub, m)], 1)
    y = np.array([ATTACK_CLASSES.index(w["label"]) if w["frac"] >= 0.5 else 0 for w in sub])
    return X, y


def fit_xgb(X, y):
    p = dict(objective="multi:softprob", num_class=len(ATTACK_CLASSES), max_depth=5, eta=0.15, subsample=0.8, colsample_bytree=0.8, seed=SEED, verbosity=0, nthread=4)
    return xgb.train(p, xgb.DMatrix(X, label=y), 120)


def tier1_models(normal_ws, sup_ws, modes_fn, nz):
    """Fit IF (network), AE (process), XGB (supervised, naive attacks only) on the given windows."""
    mn = modes_fn(normal_ws)
    iff = IsolationForest(n_estimators=200, contamination="auto", random_state=SEED).fit(arr(normal_ws, "net"))
    ae = fit_ae(nz.ae(normal_ws, mn))
    msn = ae_mse(ae, nz.ae(normal_ws, mn))
    base = np.array([np.mean(msn[mn == k]) if (mn == k).sum() > 20 else np.mean(msn) for k in range(5)])
    ms = modes_fn(sup_ws); X, y = sup_xy(sup_ws, ms, nz)
    return iff, ae, base, fit_xgb(X, y)


def tier1_scores(models, ws, modes, nz):
    iff, ae, base, bst = models
    s_if = -iff.score_samples(arr(ws, "net"))
    s_ae = ae_mse(ae, nz.ae(ws, modes)) / base[modes]
    X = np.concatenate([arr(ws, "net"), nz.proc(ws, modes)], 1)
    P = bst.predict(xgb.DMatrix(X))
    return s_if, s_ae, P


def meta_X(s_if, s_ae, P, modes, ws):
    pa = np.clip(1 - P[:, 0], 1e-4, 1 - 1e-4)
    return np.concatenate([s_if[:, None], np.log1p(s_ae)[:, None], np.log(pa / (1 - pa))[:, None], np.eye(5)[modes], np.log1p(arr(ws, "flags"))], 1)


def main():
    t0 = time.time(); ART.mkdir(exist_ok=True, parents=True)
    tr = load_windows("ml_train", SPLITS["ml_train"]["seeds"])
    nrm = load_windows("ml_normal", SPLITS["ml_normal"]["seeds"]) + load_windows("layerfit", SPLITS["layerfit"]["seeds"])
    cal = load_windows("cal", SPLITS["cal"]["seeds"])
    pool_normal0 = nrm + [w for w in tr if w["frac"] == 0]
    # ---- Tier 0: operating-mode clustering (slow features) -------------------
    S = arr(pool_normal0, "slow"); mu, sd = S.mean(0), S.std(0) + 1e-6
    km = KMeans(5, n_init=10, random_state=SEED).fit((S - mu) / sd)
    t0m = dict(km=km, mu=mu, sd=sd)
    modes_fn = lambda ws: km.predict((arr(ws, "slow") - mu) / sd)
    tm = np.array([w["true_mode"] for w in pool_normal0]); cm = modes_fn(pool_normal0)
    purity = sum(np.bincount(tm[cm == k]).max() for k in range(5) if (cm == k).any()) / len(tm)
    nz = Norm().fit(pool_normal0, cm)
    # ---- Tier 1 out-of-fold ----------------------------------------------------
    oof = {i: None for i in range(len(tr))}
    m_tr = modes_fn(tr); seeds_tr = np.array([w["seed"] for w in tr])
    S_if, S_ae, PP = np.zeros(len(tr)), np.zeros(len(tr)), np.zeros((len(tr), len(ATTACK_CLASSES)))
    for f in FOLDS:
        te = np.isin(seeds_tr, f)
        trn = [w for w, t in zip(tr, te) if not t]
        normal_f = nrm + [w for w in trn if w["frac"] == 0]
        models = tier1_models(normal_f, trn + [w for w in nrm], modes_fn, nz)
        sub = [w for w, t in zip(tr, te) if t]
        a, b, c = tier1_scores(models, sub, m_tr[te], nz)
        S_if[te], S_ae[te], PP[te] = a, b, c
        print("fold", f, "done", round(time.time() - t0), "s", flush=True)
    # ---- Tier 2 meta-learner on OOF ----------------------------------------------
    y_all = np.array([1 if w["frac"] >= 0.5 else 0 for w in tr]); ok = np.array([(w["frac"] == 0) or (w["frac"] >= 0.5) for w in tr])
    MX = meta_X(S_if, S_ae, PP, m_tr, tr)
    meta_mu = MX[ok].mean(0)
    Xs = MX[ok]; ys = y_all[ok]
    meta = LogisticRegression(C=1.0, max_iter=2000, class_weight="balanced").fit(Xs, ys)
    # isotonic via cross-fitted meta predictions (grouped by fold)
    cf = np.zeros(len(Xs)); fid = np.array([next(i for i, f in enumerate(FOLDS) if s in f) for s in seeds_tr[ok]])
    for i in range(len(FOLDS)):
        mm = LogisticRegression(C=1.0, max_iter=2000, class_weight="balanced").fit(Xs[fid != i], ys[fid != i])
        cf[fid == i] = sigmoid(mm.decision_function(Xs[fid == i]))
    iso = IsotonicRegression(out_of_bounds="clip", y_min=0, y_max=1).fit(cf, ys)
    # ---- final Tier-1 on all training data ----------------------------------------
    final = tier1_models(nrm + [w for w in tr if w["frac"] == 0], tr + nrm, modes_fn, nz)
    iff, ae, base, bst = final
    # ---- Tier 3 threshold from NORMAL calibration set at target FPR ----------------
    m_cal = modes_fn(cal); a, b, c = tier1_scores(final, cal, m_cal, nz)
    pc = iso.predict(sigmoid(meta.decision_function(meta_X(a, b, c, m_cal, cal))))
    thr = float(max(np.quantile(pc, 1 - TARGET_FPR), 0.5))
    cfg = dict(thr=thr, k=2, n=3, target_fpr=TARGET_FPR, meta_mu=meta_mu.tolist(), classes=ATTACK_CLASSES)
    # ---- export ----------------------------------------------------------------------
    joblib.dump(t0m, ART / "tier0.joblib"); joblib.dump(iff, ART / "iforest.joblib"); joblib.dump(meta, ART / "meta.joblib", compress=3); joblib.dump(iso, ART / "iso.joblib")
    np.savez(ART / "norm.npz", pmu=nz.pmu, psd=nz.psd, amu=nz.amu, asd=nz.asd, ae_base=base)
    bst.save_model(str(ART / "xgb.json")); (ART / "config.json").write_text(json.dumps(cfg))
    torch.onnx.export(ae, torch.zeros(1, 16, 20), str(ART / "ae.onnx"), input_names=["x"], output_names=["y"], opset_version=17, dynamo=False)
    rep = dict(tier0_purity_vs_true_mode=float(purity), n_train_windows=len(tr), n_normal_windows=len(pool_normal0), threshold=thr,
               cal_windows=len(cal), cal_fpr_at_thr=float((pc >= thr).mean()), oof_pos_rate=float(y_all[ok].mean()), seconds=time.time() - t0)
    np.savez("data/cache/oof.npz", MX=MX, y=y_all, ok=ok, seeds=seeds_tr, cf=cf)
    Path("eval/results").mkdir(parents=True, exist_ok=True)
    Path("eval/results/l7_training.json").write_text(json.dumps(rep, indent=1)); print(rep)


if __name__ == "__main__":
    main()
