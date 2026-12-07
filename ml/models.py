"""Layer-7 model definitions + runtime scorer (onnxruntime / sklearn / xgboost only; no torch at runtime)."""
from __future__ import annotations
import json
from pathlib import Path
import joblib
import numpy as np

ART = Path(__file__).resolve().parent / "artifacts"
ATTACK_CLASSES = ["normal", "recon", "cmd_injection", "fdi", "replay", "dos", "setpoint", "stealth_hmi", "spoof_hmi", "fc_abuse", "mitm"]


def build_ae():
    import torch.nn as nn
    class TemporalConvAE(nn.Module):
        """1-D temporal-conv autoencoder over 20 s x 16-channel process windows (process view)."""
        def __init__(self, c=16):
            super().__init__()
            self.enc = nn.Sequential(nn.Conv1d(c, 32, 3, padding=1), nn.ReLU(), nn.Conv1d(32, 16, 3, stride=2, padding=1), nn.ReLU(),
                                     nn.Conv1d(16, 6, 3, stride=2, padding=1))
            self.dec = nn.Sequential(nn.ConvTranspose1d(6, 16, 4, stride=2, padding=1), nn.ReLU(),
                                     nn.ConvTranspose1d(16, 32, 4, stride=2, padding=1), nn.ReLU(), nn.Conv1d(32, c, 3, padding=1))
        def forward(self, x): return self.dec(self.enc(x))
    return TemporalConvAE()


def sigmoid(x): return 1 / (1 + np.exp(-x))


class StackedScorer:
    """Tier0 mode -> Tier1 (IF, AE, XGB) -> Tier2 LR meta -> Tier3 isotonic + threshold + k-of-n."""

    def __init__(self, art: Path = ART):
        import onnxruntime as ort, xgboost as xgb
        self.cfg = json.loads((art / "config.json").read_text())
        self.t0 = joblib.load(art / "tier0.joblib")
        nz = np.load(art / "norm.npz"); self.nz = {k: nz[k] for k in nz.files}
        self.iforest = joblib.load(art / "iforest.joblib")
        self.sess = ort.InferenceSession(str(art / "ae.onnx"), providers=["CPUExecutionProvider"])
        self.xgb = xgb.Booster(); self.xgb.load_model(str(art / "xgb.json"))
        self.meta = joblib.load(art / "meta.joblib"); self.iso = joblib.load(art / "iso.joblib")
        self.hist: list[bool] = []

    def reset(self): self.hist = []

    def clone(self) -> "StackedScorer":
        import copy
        c = copy.copy(self); c.hist = []; return c          # models are read-only: shared; only k-of-n history is per session

    def tier0(self, w) -> int:
        return int(self.t0["km"].predict(((w["slow"] - self.t0["mu"]) / self.t0["sd"])[None])[0])

    def _proc_z(self, w, m):
        return (w["proc"] - self.nz["pmu"][m]) / self.nz["psd"][m]

    def _ae_mse(self, w, m):
        z = ((w["ae"] - self.nz["amu"][m]) / self.nz["asd"][m]).astype(np.float32).T[None]       # 1 x 16 x 20
        rec = self.sess.run(None, {"x": z})[0]
        self._recon = rec[0].T * self.nz["asd"][m] + self.nz["amu"][m]          # 20 x 16 in engineering units
        return float(np.mean((rec - z) ** 2))

    def tier1(self, w, m):
        s_if = float(-self.iforest.score_samples(w["net"][None])[0])
        s_ae = self._ae_mse(w, m) / self.nz["ae_base"][m]
        import xgboost as xgb
        x = np.concatenate([w["net"], self._proc_z(w, m)])[None]
        p = self.xgb.predict(xgb.DMatrix(x))[0]                      # softmax over classes
        return s_if, s_ae, p, x

    def meta_features(self, s_if, s_ae, p, m, flags):
        pa = float(np.clip(1 - p[0], 1e-4, 1 - 1e-4))
        oh = np.zeros(5); oh[m] = 1
        return np.concatenate([[s_if, np.log1p(s_ae), np.log(pa / (1 - pa))], oh, np.log1p(flags)])

    def score(self, w) -> dict:
        m = self.tier0(w)
        s_if, s_ae, p, x = self.tier1(w, m)
        f = self.meta_features(s_if, s_ae, p, m, w["flags"])
        z = self.meta.decision_function(f[None])[0]
        prob = float(self.iso.predict([sigmoid(z)])[0])
        self.hist.append(prob >= self.cfg["thr"]); self.hist = self.hist[-self.cfg["n"]:]
        alarm = sum(self.hist) >= self.cfg["k"]
        coef = self.meta.coef_[0]; names = ["iforest(net)", "tcn-ae(process)", "xgboost(sup)"]
        contrib = {n: float(coef[i] * (f[i] - self.cfg["meta_mu"][i])) for i, n in enumerate(names)}
        contrib["rule_flags(L1-L6)"] = float(sum(coef[8:14] * (f[8:14] - np.array(self.cfg["meta_mu"][8:14]))))
        cls = int(np.argmax(p[1:]) + 1) if p[0] < 0.9 else 0
        from ml.features import NET_NAMES, PROC_NAMES
        import xgboost as xgb
        names = NET_NAMES + [n + "_z" for n in PROC_NAMES]
        sh = self.xgb.predict(xgb.DMatrix(x), pred_contribs=True)[0][max(cls, 1)][:-1]
        top = np.argsort(-np.abs(sh))[:6]
        recon = {t: dict(actual=[round(float(v), 2) for v in w["ae"][:, i]], recon=[round(float(v), 2) for v in self._recon[:, i]]) for t, i in (("LIT101", 0), ("AIT201", 2), ("LIT601", 11))}
        return dict(mode=m, prob=prob, alarm=bool(alarm), s_if=s_if, s_ae=float(s_ae), p_xgb=float(1 - p[0]), contrib=contrib,
                    attack_class=ATTACK_CLASSES[cls], logit=float(z),
                    shap=[[names[i], round(float(sh[i]), 3)] for i in top], recon=recon, classes=[round(float(v), 3) for v in p])
