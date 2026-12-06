"""Common layer base: streaming interface + alert cooldown (suppresses repeats of the same rule/source)."""
from __future__ import annotations
from detect.alert import Alert, Severity


class Layer:
    layer = 0
    cooldown = 5.0

    def __init__(self):
        self._last: dict = {}

    def fit(self, runs: list[list]) -> "Layer":      # runs: list of lists of TickRec (normal only)
        return self

    def reset(self) -> None:
        self._last = {}

    def on_tick(self, rec) -> list[Alert]:
        raise NotImplementedError

    def _emit(self, rec, ts, rule, sev, conf, tag, src, intent, mitre=None, key=None, dst="10.0.0.1", **ev):
        k = (rule, src, tag, key)
        if ts - self._last.get(k, -1e9) < self.cooldown:
            return None
        self._last[k] = ts
        return Alert(ts=ts, layer=self.layer, rule=f"L{self.layer}.{rule}", severity=sev, confidence=conf, tag=tag,
                     src=src, dst=dst, intent=intent, mitre_id=mitre, evidence=ev, true_label=getattr(rec, "label", None))

    @staticmethod
    def out(*alerts):
        return [a for a in alerts if a is not None]
