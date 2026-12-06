"""Benign actors (SCADA, HMI, Historian) and the shared identity registry.

Real ICS traffic is periodic; these actors poll on fixed periods with small
jitter, and operator writes ride right after an HMI poll (the cadence L5 learns).
"""
from __future__ import annotations
from dataclasses import dataclass, field
import numpy as np
from net import modbus as mb
from sim.register_map import BY_TAG, N_REGS

UNIT = 1


@dataclass
class Identity:
    name: str
    ip: str
    mac: str
    port: int
    tid: int = 0

    def next_tid(self) -> int:
        self.tid = (self.tid + 1) & 0xFFFF
        return self.tid

    def meta(self, t: float, rng) -> dict:
        return dict(ip=self.ip, mac=self.mac, port=self.port, t=t, rng=rng, name=self.name)


def make_identities() -> dict[str, Identity]:
    return {
        "scada": Identity("scada", "10.0.0.10", "00:1b:44:11:3a:10", 41000),
        "hmi": Identity("hmi", "10.0.0.11", "00:1b:44:11:3a:11", 42000),
        "hist": Identity("hist", "10.0.0.12", "00:1b:44:11:3a:12", 43000),
        "attacker": Identity("attacker", "10.0.0.66", "de:ad:be:ef:00:66", 50123),
    }


@dataclass
class Req:
    off: float                  # offset within tick [0,1)
    ident: Identity
    frame: bytes
    label: dict = field(default_factory=dict)   # {} => benign
    keep_tid: bool = False                       # replayed frames keep their captured trans_id


class BenignTraffic:
    """Generates legit requests for tick t. Operator events are pre-drawn from the seed."""

    def __init__(self, ids: dict[str, Identity], rng: np.random.Generator, duration: int, mode_plan: list[tuple[int, int]]):
        self.ids, self.rng = ids, rng
        self.events: list[tuple[float, list[tuple[str, int]]]] = []   # (time, [(tag,raw)])
        t = 60.0
        while t < duration:
            t += rng.exponential(110.0)
            k = rng.integers(0, 3)
            if k == 0:
                ev = [("SP_PH", int(round(rng.uniform(7.0, 7.4) * 100)))]
            elif k == 1:
                ev = [("SP_ORP", int(round(rng.uniform(285, 325))))]
            else:
                ev = [("P203", int(rng.integers(0, 2)))]
                self.events.append((t + 40, [("P203", 2)]))
            self.events.append((t, ev))
        # operators do not touch set-points during backwash/maintenance (policy L3 relies on this)
        def mode_at(x):
            cur = 0
            for ts, m in mode_plan:
                if ts <= x: cur = m
            return cur
        self.events = [e for e in self.events if not (e[1][0][0].startswith("SP_") and (mode_at(e[0]) in (3, 4) or mode_at(e[0] + 6) in (3, 4) or mode_at(e[0] - 3) in (3, 4)))]
        for ts, m in mode_plan:
            self.events.append((float(ts), [("MODE", m)]))
        self.events.sort(key=lambda e: e[0])
        self.pending = list(self.events)
        self.jit = dict(scada=0.004, hmi=0.015, hist=0.02)
        self.last_write_frames: list[bytes] = []

    def tick(self, t: int) -> list[Req]:
        r, ids, out = self.rng, self.ids, []
        out.append(Req(0.10 + r.normal(0, self.jit["scada"]), ids["scada"], mb.read_req(0, UNIT, 0, N_REGS)))
        poll_off = None
        if t % 2 == 0:
            poll_off = 0.35 + r.normal(0, self.jit["hmi"])
            out.append(Req(poll_off, ids["hmi"], mb.read_req(0, UNIT, 0, 12)))
        if t % 5 == 0:
            out.append(Req(0.70 + r.normal(0, self.jit["hist"]), ids["hist"], mb.read_req(0, UNIT, 12, 13)))
        if poll_off is not None:
            k = 0
            while self.pending and self.pending[0][0] <= t + 1:
                _, evs = self.pending.pop(0)
                for tag, raw in evs:
                    k += 1
                    off = poll_off + 0.04 + 0.01 * k + abs(r.normal(0, 0.008))
                    out.append(Req(off, ids["hmi"], mb.write_req(0, UNIT, BY_TAG[tag].addr, raw)))
        return [q for q in out if 0 <= q.off < 1.0]
