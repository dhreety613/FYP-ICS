"""Soft-PLC: scan cycle (read inputs -> logic -> write outputs), 1 s.

Threat addressed: provides legitimate control behaviour + interlocks (dry-run
protection, overflow trip) so attacks must fight real logic. Network writes to
actuator registers become time-limited manual OVERRIDES (value 0/1); writing 2
releases to AUTO. Set-points are plain writable registers.
"""
from __future__ import annotations
from dataclasses import dataclass, field
from sim.register_map import BY_TAG, MODES

OVERRIDE_TTL = 120.0
LL, HL = 200.0, 900.0


@dataclass
class PID:
    kp: float
    ki: float
    out: float = 0.0
    i: float = 0.0

    def step(self, err: float, dt: float = 1.0) -> float:
        self.i = max(-1.0, min(1.0, self.i + self.ki * err * dt))
        self.out = max(0.0, min(1.0, self.kp * err + self.i))
        return self.out


@dataclass
class SoftPLC:
    setpoints: dict = field(default_factory=lambda: {"SP_PH": 7.2, "SP_ORP": 300.0})
    mode: int = 0
    overrides: dict = field(default_factory=dict)       # tag -> (value, expiry)
    latched: dict = field(default_factory=dict)          # hysteresis state per pump
    backwash_until: float = -1.0
    pid_ph: PID = field(default_factory=lambda: PID(0.35, 0.0015))
    pid_orp: PID = field(default_factory=lambda: PID(0.006, 0.0004))
    trips: list = field(default_factory=list)

    def network_write(self, tag: str, value: int, now: float) -> None:
        if tag in self.setpoints:
            self.setpoints[tag] = value
        elif tag == "MODE":
            self.mode = int(value)
        elif value == 2:
            self.overrides.pop(tag, None)
        else:
            self.overrides[tag] = (int(value), now + OVERRIDE_TTL)

    def _hyst(self, name: str, on_cond: bool, off_cond: bool) -> int:
        cur = self.latched.get(name, 0)
        if on_cond:
            cur = 1
        elif off_cond:
            cur = 0
        self.latched[name] = cur
        return cur

    def scan(self, y: dict, now: float) -> dict:
        """y: measured sensors (eng. units) -> dict of actuator commands (0/1)."""
        for t in [t for t, (_, e) in self.overrides.items() if e < now]:
            del self.overrides[t]
        m = self.mode
        lit101, lit301, lit601 = y["LIT101"], y["LIT301"], y["LIT601"]
        dp = y["DPIT301"]
        if (dp > 24.0 or m == 3) and now > self.backwash_until + 120 and self.backwash_until < now:
            self.backwash_until = now + 60
        backwash = now < self.backwash_until
        c = {}
        c["MV101"] = self._hyst("mv", lit101 < 500, lit101 > 800)
        c["P101"] = self._hyst("p1", lit101 > 300 and lit301 < 600, lit101 < 250 or lit301 > 800)
        c["P301"] = 0 if backwash else self._hyst("p3", lit301 > 300 and lit601 < 750, lit301 < 250 or lit601 > 850)
        c["MV301"] = 1 if backwash else 0
        c["P501"] = 0 if (m == 4 or backwash) else self._hyst("p5", lit601 < 450 and y["FIT301"] > 0.5 or lit601 < 300, lit601 > 800)
        c["UV401"] = 1 if y["FIT301"] > 0.3 else 0
        orp4 = y["AIT402"]
        c["P403"] = self._hyst("p403", orp4 > 175, orp4 < 130)
        # time-proportional dosing (10 s period) driven by PID duty
        duty_ph = self.pid_ph.step(y["AIT201"] - self.setpoints["SP_PH"])
        duty_orp = self.pid_orp.step(self.setpoints["SP_ORP"] - y["AIT202"])
        phase = (now % 10) / 10
        c["P202"] = 1 if duty_ph > phase else 0
        c["P201"] = 1 if duty_orp > phase else 0
        c["P203"] = self._hyst("p203", y["AIT203"] < 270, y["AIT203"] > 320)
        # operator overrides
        for tag, (v, _) in self.overrides.items():
            if tag in c:
                c[tag] = v
        # interlocks (always win)
        if lit101 < LL or lit101 > HL + 40:
            if c["P101"]:
                self.trips.append((now, "P101 dry-run/overflow interlock"))
            c["P101"] = 0 if lit101 < LL else c["P101"]
        if lit101 > HL:
            c["MV101"] = 0
        if lit301 < LL:
            c["P301"] = 0
        if lit601 < 100:
            c["P501"] = 0
        return c
