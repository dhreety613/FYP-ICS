"""REAL-DATA benchmark (BATADAL, process view only): stacked detector vs its base models.
Split (no test tuning): normal train = dataset03[:80%]; normal calibration = dataset03[80%:];
meta-learner trained on dataset04[:50%] (labelled, chronological); TEST = dataset04[50%:].
Usage: python -m data.download batadal && python -m eval.batadal_eval"""
import json
from pathlib import Path
import numpy as np
from sklearn.decomposition import PCA
from sklearn.ensemble import IsolationForest
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score, average_precision_score, precision_recall_fscore_support
from sklearn.preprocessing import StandardScaler
from sklearn.svm import OneClassSVM
from data.adapters.batadal import load, tag_cols


def feats(X):  # level + 1-step delta
    d = np.vstack([np.zeros((1, X.shape[1])), np.diff(X, axis=0)])
    return np.hstack([X, d])


def main():
    d3, d4 = load("BATADAL_dataset03.csv"), load("BATADAL_dataset04.csv")
    cols = [c for c in tag_cols(d3) if d3[c].std() > 1e-6]
    n3 = int(0.8 * len(d3)); mid = len(d4) // 2
    sc = StandardScaler().fit(d3[cols].values[:n3])
    F = lambda df: feats(sc.transform(df[cols].values))
    Xtr, Xcal, X4 = F(d3.iloc[:n3]), F(d3.iloc[n3:]), F(d4)
    iff = IsolationForest(n_estimators=300, random_state=0).fit(Xtr)
    pca = PCA(n_components=0.95, random_state=0).fit(Xtr)
    ocs = OneClassSVM(nu=0.05, gamma="scale").fit(Xtr[::2])
    base = {"iforest": lambda X: -iff.score_samples(X), "pca_spe": lambda X: ((X - pca.inverse_transform(pca.transform(X))) ** 2).sum(1),
            "ocsvm": lambda X: -ocs.score_samples(X)}
    S = lambda X: np.column_stack([f(X) for f in base.values()])
    Scal, S4 = S(Xcal), S(X4)
    mu, sd = Scal.mean(0), Scal.std(0) + 1e-9
    Z = lambda s: (s - mu) / sd
    y4 = d4["label"].values
    meta = LogisticRegression(C=1.0, class_weight="balanced", max_iter=2000).fit(Z(S4[:mid]), y4[:mid])
    stack = lambda s: meta.decision_function(Z(s))
    ytest = y4[mid:]; res = {"data": "REAL: BATADAL dataset03/04 (hourly), test = second half of dataset04", "n_test": int(len(ytest)), "attack_rate_test": float(ytest.mean()), "models": {}}
    names = list(base) + ["stacked"]
    for i, n in enumerate(names):
        sc_cal = Scal[:, i] if n != "stacked" else stack(Scal); sc_te = S4[mid:, i] if n != "stacked" else stack(S4[mid:])
        thr = np.quantile(sc_cal, 0.99)                    # 1% FPR on held-out NORMAL calibration data
        pred = sc_te >= thr
        p, r, f, _ = precision_recall_fscore_support(ytest, pred, average="binary", zero_division=0)
        res["models"][n] = dict(roc_auc=float(roc_auc_score(ytest, sc_te)), pr_auc=float(average_precision_score(ytest, sc_te)), precision=float(p), recall=float(r), f1=float(f), fpr=float((pred & (ytest == 0)).sum() / max(1, (ytest == 0).sum())))
    Path("eval/results").mkdir(parents=True, exist_ok=True); Path("eval/results/batadal.json").write_text(json.dumps(res, indent=1))
    for n, m in res["models"].items(): print(n, {k: round(v, 3) for k, v in m.items()})
    print(res["n_test"], res["attack_rate_test"])


if __name__ == "__main__":
    main()
