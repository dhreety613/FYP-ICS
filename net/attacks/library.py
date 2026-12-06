"""Attack library. Each attack has a NAIVE and an ADAPTIVE (evasive) variant and
is labelled with a MITRE ATT&CK for ICS technique. Attacks act through three
channels: network requests (gen), field-level sensor bias (sensor_bias), and
on-path response tampering (wire_tamper).

Threat model: attacker is (a) an unknown host on the OT LAN (naive) or (b) a
compromised/on-path host that knows the victim's identity, tid sequence and
polling phase (adaptive). Adaptive variants are designed to evade the layer(s)
that catch the naive one; which still catch them is measured, not assumed.
"""
from __future__ import annotations
from dataclasses import dataclass, field
import numpy as np
from net import modbus as mb
from net.actors import Req, Identity, UNIT
from sim.register_map import BY_TAG, N_REGS


@dataclass
class Ctx:
    ids: dict
    rng: np.random.Generator
    bank: list                       # current register values (raw)
    benign_writes: list              # captured legit write frames (replay source)
    hmi_poll_off: float = 0.35
    obs_hist: list = field(default_factory=list)   # rolling true register vectors (for on-path replay)


class Attack:
    name = "base"; mitre = ""
    def __init__(self, variant: str, start: int, dur: int, rng: np.random.Generator):
        assert variant in ("naive", "adaptive")
        self.variant, self.start, self.dur, self.rng = variant, start, dur, rng
        self.setup()
    def setup(self): ...
    def active(self, t): return self.start <= t < self.start + self.dur
    def gen(self, t: int, c: Ctx) -> list[Req]: return []
    def sensor_bias(self, t: int) -> dict: return {}
    def wire_tamper(self, t: int, raws: list, c: Ctx) -> list: return raws
    def lab(self): return dict(attack_class=self.name, mitre_id=self.mitre, variant=self.variant)
    # helpers
    def _w(self, ident, tag, val, off, **kw):
        return Req(off, ident, mb.write_req(0, UNIT, BY_TAG[tag].addr, val), self.lab(), **kw)
    def _phase(self, c):   # aligned with HMI poll + write offset the benign operator uses
        return c.hmi_poll_off + 0.05 + abs(self.rng.normal(0, 0.008))


def _bump(ident: Identity, c: Ctx):  # shared Identity counter already keeps the victim sequence consistent
    return
    """On-path attacker advances the victim's counter so the victim never reuses the tid."""
    ident.tid = (ident.tid + 1) & 0xFFFF


class Recon(Attack):
    name, mitre = "recon", "T0846"
    def gen(self, t, c):
        a = c.ids["attacker"]
        if self.variant == "naive":
            n = 40
            base = (t - self.start) * n
            return [Req(i / n * 0.9 + 0.05, a, mb.read_req(0, UNIT, 25 + (base + i) % 200, 1), self.lab()) for i in range(n)]
        if (t - self.start) % 3: return []
        h = c.ids["hmi"]; _bump(h, c)
        return [Req(self._phase(c) + 0.1, h, mb.read_req(0, UNIT, 25 + int(self.rng.integers(0, 60)), 1), self.lab())]


class CmdInjection(Attack):
    name, mitre = "cmd_injection", "T0855"
    def setup(self): self.tag = ("P101", "MV101", "P301")[int(self.rng.integers(0, 3))]
    def gen(self, t, c):
        k = t - self.start
        if self.variant == "naive":
            return [self._w(c.ids["attacker"], self.tag, 0, 0.5)] if k % 5 == 0 else []
        if k % 40: return []
        h = c.ids["hmi"]; _bump(h, c)
        return [self._w(h, self.tag, 0, self._phase(c))]   # compromised HMI, phase-aligned


class FDI(Attack):
    name, mitre = "fdi", "T0856"
    def setup(self):
        self.tag, self.mag = [("LIT101", -260.0), ("AIT201", 0.7), ("LIT601", -250.0)][int(self.rng.integers(0, 3))]
    def sensor_bias(self, t):
        k = t - self.start
        if k < 0 or k >= self.dur: return {}
        frac = 1.0 if self.variant == "naive" else min(1.0, k / (0.8 * self.dur))   # slow ramp
        return {self.tag: self.mag * frac}


class Replay(Attack):
    name, mitre = "replay", "T0831"
    def gen(self, t, c):
        k = t - self.start
        if not c.benign_writes or k % 6: return []
        fr = c.benign_writes[int(self.rng.integers(0, len(c.benign_writes)))]
        if self.variant == "naive":
            return [Req(0.55, c.ids["attacker"], fr, self.lab(), keep_tid=True)]
        h = c.ids["hmi"]; _bump(h, c)
        return [Req(self._phase(c) + 0.2, h, fr, self.lab())]       # fresh tid, spoofed HMI, replayed payload


class DoS(Attack):
    name, mitre = "dos", "T0814"
    def gen(self, t, c):
        if self.variant == "naive":
            n, a = 220, c.ids["attacker"]
        else:
            n, a = 2, c.ids["scada"]                                # +2 req/s on the SCADA flow: under any static threshold
        return [Req(0.02 + i * 0.95 / n, a, mb.read_req(0, UNIT, 0, N_REGS), self.lab()) for i in range(n)]


class Setpoint(Attack):
    name, mitre = "setpoint", "T0836"
    def gen(self, t, c):
        k = t - self.start
        if self.variant == "naive":
            if k % 4: return []
            a = c.ids["attacker"]
            return [self._w(a, "SP_PH", 600, 0.4), self._w(a, "SP_ORP", 430, 0.45)]
        if k % 3: return []
        h = c.ids["hmi"]; _bump(h, c)
        v = max(655, 720 - 3 * (k // 3))                              # 0.01 pH/s: under the rate limit, stays in band
        return [self._w(h, "SP_PH", v, self._phase(c))]


class StealthHMI(Attack):
    name, mitre = "stealth_hmi", "T0836"
    def gen(self, t, c):
        k = t - self.start; h = c.ids["hmi"]
        if self.variant == "naive":
            if k % 20: return []
            return [self._w(h, "SP_ORP", 395, float(self.rng.uniform(0.05, 0.95)), keep_tid=False)]
        if k % 15: return []
        _bump(h, c)
        return [self._w(h, "SP_ORP", min(375, 300 + 5 * (k // 15)), self._phase(c))]


class SpoofHMI(Attack):
    name, mitre = "spoof_hmi", "T0830"
    def gen(self, t, c):
        k = t - self.start
        if k % 8: return []
        tag = ("P201", "P301", "P501")[int(self.rng.integers(0, 3))]
        a = c.ids["attacker"]
        if self.variant == "naive":
            h = c.ids["hmi"]
            spoof = Identity("spoof", h.ip, a.mac, a.port, a.tid)       # right IP, wrong MAC/port
            r = self._w(spoof, tag, 0, 0.5); a.tid = spoof.tid
            return [r]
        h = c.ids["hmi"]; _bump(h, c)                                    # full identity + port + tid match
        return [self._w(h, tag, 0, float(self.rng.uniform(0.5, 0.95)))]  # but writes off the poll cadence


class FCAbuse(Attack):
    name, mitre = "fc_abuse", "T0816"
    def gen(self, t, c):
        k = t - self.start
        if self.variant == "naive":
            if k % 4: return []
            a = c.ids["attacker"]
            return [Req(0.3, a, mb.diag_req(0, UNIT, 1), self.lab()),
                    Req(0.6, a, mb.read_req(0, UNIT, 0, N_REGS, length_override=3), self.lab())]
        if k % 20: return []
        h = c.ids["hmi"]; _bump(h, c)
        return [Req(self._phase(c), h, mb.devid_req(0, UNIT), self.lab())]


class MITM(Attack):
    name, mitre = "mitm", "T0830"
    def setup(self): self.frozen = None; self.loop = []
    def gen(self, t, c):
        k = t - self.start
        if k % 10: return []
        return [self._w(c.ids["attacker"], "P301", 0, 0.5)] if self.variant == "naive" else \
               [self._w(c.ids["hmi"], "P301", 0, self._phase(c))]
    def wire_tamper(self, t, raws, c):
        k = t - self.start
        if self.frozen is None:
            self.frozen, self.hist = list(raws), [list(r) for r in c.obs_hist[-60:]] or [list(raws)]
        base = self.frozen if self.variant == "naive" else self.hist[k % len(self.hist)]
        return [base[i] if BY_TAG_SENSOR[i] else raws[i] for i in range(len(raws))]


from sim.register_map import REGISTERS, Kind
BY_TAG_SENSOR = [r.kind is Kind.SENSOR for r in sorted(REGISTERS, key=lambda r: r.addr)]

ATTACKS = {c.name: c for c in (Recon, CmdInjection, FDI, Replay, DoS, Setpoint, StealthHMI, SpoofHMI, FCAbuse, MITM)}
