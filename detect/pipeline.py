"""Full 8-layer pipeline used by the live app and the evaluation harness."""
from __future__ import annotations
import copy
from detect.l1_access import L1Access
from detect.l2_protocol import L2Protocol
from detect.l3_semantic import L3Semantic
from detect.l4_flow import L4Flow
from detect.l5_cadence import L5Cadence
from detect.l6_physics import L6Physics
from detect.l8_fusion import L8Fusion
from ledger.chain import Ledger


class Pipeline:
    def __init__(self, layers16, l7=None, ledger: Ledger | None = None):
        self.l16 = [copy.deepcopy(l) for l in layers16]; self.l7 = l7; self.l8 = L8Fusion(); self.ledger = ledger
        self.recent: list = []; self.enabled = set(range(1, 9))

    def reset(self):
        for l in self.l16: l.reset()
        if self.l7: self.l7.reset()
        self.l8.reset()

    def process(self, rec) -> dict:
        alerts = []
        for l in self.l16:
            alerts += l.on_tick(rec)
        for a in alerts: a.evidence["tick"] = rec.t
        alerts = [a for a in alerts if a.layer in self.enabled]          # disabled layers are silenced (live ablation)
        if self.l7:
            a7 = self.l7.on_tick(rec, alerts)                              # L7 only sees the rule flags of enabled layers
            for a in a7: a.evidence["tick"] = rec.t
            if 7 in self.enabled: alerts += a7
        events = self.l8.ingest(alerts, float(rec.t)) if 8 in self.enabled else []
        if self.ledger is not None:
            for tx in rec.txs:
                if tx.fc in (6, 16): self.ledger.append("command", dict(src=tx.src_ip, reg=tx.register, val=tx.value_raw, fc=tx.fc, exc=tx.exception), ts=tx.ts)
            for a in alerts: self.ledger.append("alert", dict(rule=a.rule, layer=a.layer, tag=a.tag, src=a.src, conf=round(a.confidence, 3), intent=a.intent), ts=a.ts)
            for kind, inc in events:
                if kind in ("opened", "closed"): self.ledger.append("incident_" + kind, dict(id=inc.id, mitre=inc.technique[0], conf=round(inc.confidence, 3), sev=inc.severity.name), ts=float(rec.t))
        return dict(alerts=alerts, events=events)
