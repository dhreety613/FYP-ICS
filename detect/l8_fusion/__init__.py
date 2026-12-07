"""L8 Correlation, fusion & response. Groups alerts from L1-L7 into incidents (time window + shared
source/tag), fuses layer confidences (Dempster-Shafer on {attack, unknown}: reduces to noisy-OR because
each layer supports only 'attack' or 'unknown'), escalates severity when independent layers agree,
maps to MITRE ATT&CK for ICS and a SIMULATED response playbook. Dedup: a 45 s flood = 1 incident."""
from __future__ import annotations
from collections import Counter
from dataclasses import dataclass, field
from detect.alert import Alert, Severity

GAP = 30.0
TECH = {
    "T0846": ("Remote System Discovery", ["Isolate source host at the OT firewall (simulated)", "Notify operator", "Review asset inventory"]),
    "T0855": ("Unauthorized Command Message", ["Block source / revoke write permission (simulated)", "Force actuators to AUTO", "Notify operator"]),
    "T0856": ("Spoof Reporting Message", ["Switch affected loop to redundant sensor / manual", "Cross-check with digital-twin estimate", "Notify operator"]),
    "T0832": ("Manipulation of View", ["Verify HMI against independent sensor path", "Notify operator"]),
    "T0831": ("Manipulation of Control", ["Force plant to safe state (pumps off, valves safe) (simulated)", "Notify operator"]),
    "T0814": ("Denial of Service", ["Rate-limit/blackhole source (simulated)", "Fail over to local control", "Notify operator"]),
    "T0836": ("Modify Parameter", ["Restore last-known-good set-points (simulated)", "Lock set-point writes", "Notify operator"]),
    "T0830": ("Adversary-in-the-Middle", ["Quarantine host with IP/MAC conflict (simulated)", "Re-key / re-authenticate HMI session", "Notify operator"]),
    "T0816": ("Device Restart/Shutdown", ["Block diagnostic function codes at gateway (simulated)", "Notify operator"]),
}
DEFAULT_PB = ["Notify operator", "Increase monitoring"]


@dataclass
class Incident:
    id: int
    start: float
    last: float
    alerts: int = 0
    layers: set = field(default_factory=set)
    layer_conf: dict = field(default_factory=dict)
    srcs: set = field(default_factory=set)
    tags: set = field(default_factory=set)
    mitre: Counter = field(default_factory=Counter)
    max_sev: int = 0
    rules: Counter = field(default_factory=Counter)
    intents: list = field(default_factory=list)
    status: str = "open"
    actions_done: list = field(default_factory=list)

    @property
    def confidence(self) -> float:
        p = 1.0
        for c in self.layer_conf.values(): p *= (1 - c)
        return 1 - p

    @property
    def severity(self) -> Severity:
        esc = 0 if len(self.layers) < 2 else (1 if len(self.layers) < 3 else 2)
        return Severity(min(int(Severity.CRITICAL), self.max_sev + esc))

    @property
    def technique(self):
        t = self.mitre.most_common(1)[0][0] if self.mitre else None
        return t, TECH.get(t, ("Unclassified anomaly", DEFAULT_PB))

    def to_dict(self):
        t, (name, pb) = self.technique
        return dict(id=self.id, start=self.start, last=self.last, alerts=self.alerts, layers=sorted(self.layers),
                    confidence=round(self.confidence, 3), severity=self.severity.name, mitre_id=t, technique=name,
                    srcs=sorted(self.srcs), tags=sorted(self.tags), status=self.status, playbook=pb,
                    actions_done=self.actions_done, top_rules=[r for r, _ in self.rules.most_common(3)],
                    layer_conf={str(k): round(v, 3) for k, v in self.layer_conf.items()}, summary=self.summary())

    def summary(self) -> str:
        t, (name, _) = self.technique
        who = ", ".join(sorted(self.srcs)) or "process-level"
        return (f"{name} ({t or 'n/a'}) — {self.alerts} alerts from layers {sorted(self.layers)} on "
                f"{', '.join(sorted(self.tags)) or 'plant'} by {who}; fused confidence {self.confidence:.2f}. {self.intents[0] if self.intents else ''}")


class L8Fusion:
    layer = 8

    def __init__(self, gap: float = GAP, min_conf: float = 0.0):
        self.gap, self.next_id, self.open, self.closed = gap, 1, [], []

    def reset(self): self.__init__(self.gap)

    def _find(self, a: Alert):
        best = None
        for inc in self.open:
            if a.ts - inc.last > self.gap: continue
            share = (a.src and a.src in inc.srcs) or (a.tag and a.tag in inc.tags) or (not a.src and not a.tag)
            if share or (inc.srcs == set() and not a.src) or a.layer in (6, 7):
                if best is None or inc.last > best.last: best = inc
        return best

    def ingest(self, alerts: list[Alert], now: float) -> list[tuple[str, Incident]]:
        events = []
        for inc in [i for i in self.open if now - i.last > self.gap]:
            inc.status = "closed"; self.open.remove(inc); self.closed.append(inc); events.append(("closed", inc))
        for a in sorted(alerts, key=lambda x: x.ts):
            inc = self._find(a); new = inc is None
            if new:
                inc = Incident(self.next_id, a.ts, a.ts); self.next_id += 1; self.open.append(inc)
            inc.last = max(inc.last, a.ts); inc.alerts += 1; inc.layers.add(a.layer)
            inc.layer_conf[a.layer] = max(inc.layer_conf.get(a.layer, 0), a.confidence)
            if a.src: inc.srcs.add(a.src)
            if a.tag: inc.tags.add(a.tag)
            if a.mitre_id: inc.mitre[a.mitre_id] += 1
            inc.rules[a.rule] += 1; inc.max_sev = max(inc.max_sev, int(a.severity))
            if len(inc.intents) < 3 and a.intent not in inc.intents: inc.intents.append(a.intent)
            events.append(("opened" if new else "updated", inc))
        for kind, inc in events:
            if kind in ("opened", "updated") and inc.severity >= Severity.HIGH and "playbook_simulated" not in inc.actions_done:
                inc.actions_done.append("playbook_simulated")
        return events
