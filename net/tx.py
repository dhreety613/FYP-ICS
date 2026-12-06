"""Transaction record = common network_schema row (one request/response pair)."""
from __future__ import annotations
from dataclasses import dataclass, field, asdict


@dataclass
class Transaction:
    ts: float
    src_ip: str
    src_mac: str
    src_port: int
    dst_ip: str
    dst_port: int
    trans_id: int
    unit_id: int
    fc: int
    register: int
    count: int
    value_raw: int          # first written value / -1 for reads
    resp_latency_ms: float
    exception: int = 0
    malformed: str = ""
    nbytes: int = 0
    # --- labels (evaluation only; never read by detectors) ---
    label: int = 0
    attack_class: str = "normal"
    mitre_id: str = ""
    variant: str = ""
    frame: bytes = field(default=b"", repr=False)        # raw request bytes (L2 parses these)
    resp_frame: bytes = field(default=b"", repr=False)

    def row(self) -> dict:
        d = asdict(self)
        d.pop("frame"); d.pop("resp_frame")
        return d
