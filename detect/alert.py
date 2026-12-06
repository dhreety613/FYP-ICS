"""Shared alert type emitted by every detection layer (L1-L8).

Threat addressed: a single schema lets L8 fuse independent layers and lets the
UI/ledger render every alert as what/where/who/why.
"""
from __future__ import annotations
from dataclasses import dataclass, field, asdict
from enum import IntEnum
from typing import Any


class Severity(IntEnum):
    INFO = 0
    LOW = 1
    MEDIUM = 2
    HIGH = 3
    CRITICAL = 4


@dataclass
class Alert:
    ts: float
    layer: int                       # 1..8
    rule: str                        # stable rule id, e.g. "L3.write_to_sensor"
    severity: Severity
    confidence: float                # [0,1]
    tag: str | None                  # affected register tag
    src: str | None
    dst: str | None
    intent: str                      # human-readable sentence: what/where/who/why
    mitre_id: str | None = None
    evidence: dict[str, Any] = field(default_factory=dict)
    true_label: str | None = None    # evaluation only, never used by detectors

    def __post_init__(self) -> None:
        if not 1 <= self.layer <= 8:
            raise ValueError("layer must be 1..8")
        if not 0.0 <= self.confidence <= 1.0:
            raise ValueError("confidence must be in [0,1]")

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        d["severity"] = self.severity.name
        d.pop("true_label")  # never leak labels to clients
        return d
