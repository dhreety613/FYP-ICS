"""L7 runtime wrapper: streams ticks into the window featuriser and the stacked scorer."""
from detect.alert import Alert, Severity
from ml.features import WindowFeaturizer


class L7Stacked:
    layer = 7

    def __init__(self, scorer=None):
        from ml.models import StackedScorer
        self.scorer = scorer or StackedScorer(); self.fz = WindowFeaturizer(); self.last = None; self.history = []

    def reset(self): self.fz.reset(); self.scorer.reset(); self.last = None; self.history = []

    def on_tick(self, rec, prior_alerts=()):
        w = self.fz.push(rec, list(prior_alerts))
        if w is None: return []
        s = self.scorer.score(w); s["t"] = rec.t; s["window"] = w; self.last = s; self.history.append({k: v for k, v in s.items() if k != "window"})
        if not s["alarm"]: return []
        top = sorted(s["contrib"].items(), key=lambda kv: -kv[1])[:2]
        return [Alert(ts=float(rec.t), layer=7, rule="L7.stacked_anomaly", severity=Severity.HIGH if s["prob"] > 0.8 else Severity.MEDIUM,
                      confidence=min(0.99, s["prob"]), tag=None, src=None, dst=None,
                      intent=f"Stacked ML detector: anomaly probability {s['prob']:.2f} in mode {s['mode']} (likely {s['attack_class']}); driven by " + ", ".join(f"{k} ({v:+.1f})" for k, v in top) + ".",
                      mitre_id=None, evidence=dict(s_if=s["s_if"], s_ae=s["s_ae"], p_xgb=s["p_xgb"], contrib=s["contrib"], cls=s["attack_class"]), true_label=getattr(rec, "label", None))]
