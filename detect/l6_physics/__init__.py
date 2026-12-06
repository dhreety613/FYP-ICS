"""L6 Physics / process-invariant + digital twin.
(a) specification invariants from the plant design (mass balance, actuator->flow consistency,
    frozen/replayed sensors, safe bands).
(b) digital twin: a parallel copy of the plant ODE model driven by the *commanded* actuators
    seen on the wire; residual = measured - predicted, two-sided CUSUM per sensor.
Threat: false data injection / stealth sensor manipulation / MITM replay that look perfectly
legal at the protocol level. Names the violated relation in every alert."""
from collections import deque
import numpy as np
from detect.base import Layer
from detect.alert import Severity
from sim import plant
from sim.register_map import BY_TAG, Kind, REGISTERS

TWIN_SENS = ["LIT101", "LIT301", "LIT601", "AIT201", "AIT202", "AIT203", "AIT402", "FIT101", "FIT301", "FIT501", "DPIT301"]
GAIN = {"h101": 0.2, "h301": 0.2, "h601": 0.2, "ph": 0.25, "orp": 0.25, "cond": 0.25, "orp4": 0.25, "foul": 0.02}
Q = dict(FIT101=plant.Q_IN, FIT301=plant.Q_P301, FIT501=plant.Q_RO)
NOISY = ["LIT101", "LIT301", "LIT601", "AIT201", "AIT202", "AIT203", "AIT402"]


class Twin:
    def __init__(self):
        self.x = None

    def env(self, mode, t):
        mp = plant.MODE_PARAMS.get(mode, plant.MODE_PARAMS[0])
        return dict(demand=mp["demand"] * (1 + 0.12 * np.sin(2 * np.pi * t / 1800)), inflow=mp["inflow"], ph_dist=0, orp_dist=0, cond_dist=0)

    def init(self, o, a):
        x = plant.initial_state(); I = plant.IDX
        x[I["h101"]], x[I["h301"]], x[I["h601"]] = o["LIT101"], o["LIT301"], o["LIT601"]
        x[I["ph"]], x[I["orp"]], x[I["cond"]], x[I["orp4"]] = o["AIT201"], o["AIT202"], o["AIT203"], o["AIT402"]
        x[I["mv101"]], x[I["p101"]], x[I["p301"]], x[I["p501"]] = a["MV101"], a["P101"], a["P301"], a["P501"]
        x[I["foul"]] = 2 * max(0.0, o["DPIT301"] - plant.DP0 - 3 * (o["FIT301"] / plant.Q_P301) ** 2)
        self.x = x

    @staticmethod
    def u(a):
        return dict(mv101=a["MV101"], p101=a["P101"], p301=a["P301"], p501=a["P501"], p201=a["P201"], p202=a["P202"],
                    p203=a["P203"], p403=a["P403"], backwash=a["MV301"])

    def step(self, a, mode, t):
        u, env = self.u(a), self.env(mode, t)
        for _ in range(10): self.x = plant.rk4(self.x, u, env, 0.1)
        return plant.measurements(self.x, u, env), env

    def correct(self, o):
        I = plant.IDX
        for st, tag in (("h101", "LIT101"), ("h301", "LIT301"), ("h601", "LIT601"), ("ph", "AIT201"), ("orp", "AIT202"), ("cond", "AIT203"), ("orp4", "AIT402")):
            self.x[I[st]] += GAIN[st] * (o[tag] - self.x[I[st]])
        dp_foul = 2 * max(0.0, o["DPIT301"] - plant.DP0 - 3 * (o["FIT301"] / plant.Q_P301) ** 2)
        self.x[I["foul"]] += GAIN["foul"] * (dp_foul - self.x[I["foul"]])


class L6Physics(Layer):
    layer = 6
    cooldown = 8.0

    def __init__(self, k=0.8, h=None):
        super().__init__(); self.k, self.h = k, h
        self.sigma = {s: 1.0 for s in TWIN_SENS}; self.hh = 14.0; self.reset()

    def reset(self):
        super().reset(); self.twin = Twin(); self.pred = None
        self.sp = {s: 0.0 for s in TWIN_SENS}; self.sn = dict(self.sp)
        self.hist = deque(maxlen=40); self.ahist = deque(maxlen=40); self.warm = 0

    def _residuals(self, rec):
        o, a = rec.observed, rec.actuators
        if self.twin.x is None:
            self.twin.init(o, a); self.pred, _ = self.twin.step(a, rec.obs_raw[24], rec.t); return None
        r = {s: o[s] - self.pred[s] for s in TWIN_SENS}
        self.twin.correct(o)
        self.pred, _ = self.twin.step(a, rec.obs_raw[24], rec.t)
        return r

    def fit(self, runs):
        res = {s: [] for s in TWIN_SENS}; maxs = []
        for run in runs:
            self.reset()
            for rec in run[20:] if False else run:
                r = self._residuals(rec)
                if r is not None and rec.t > 30:
                    for s in TWIN_SENS: res[s].append(r[s])
        self.sigma = {s: float(max(np.std(v), 1e-3)) for s, v in res.items()}
        # pick h from the largest CUSUM seen on the normal training runs
        peak = 0.0
        for run in runs:
            self.reset()
            for rec in run:
                r = self._residuals(rec)
                if r is None or rec.t < 30: continue
                for s in TWIN_SENS:
                    z = r[s] / self.sigma[s]
                    self.sp[s] = max(0.0, self.sp[s] + z - self.k); self.sn[s] = max(0.0, self.sn[s] - z - self.k)
                    peak = max(peak, self.sp[s], self.sn[s])
        self.hh = self.h or max(8.0, 1.5 * peak)
        self.reset(); return self

    def on_tick(self, rec):
        out = []
        o, a, t = rec.observed, rec.actuators, float(rec.t)
        self.hist.append(o); self.ahist.append(a)
        r = self._residuals(rec)
        if r is not None and rec.t > 30:
            for s in TWIN_SENS:
                z = r[s] / self.sigma[s]
                self.sp[s] = max(0.0, self.sp[s] + z - self.k); self.sn[s] = max(0.0, self.sn[s] - z - self.k)
                if max(self.sp[s], self.sn[s]) > self.hh:
                    out.append(self._emit(rec, t, "twin_residual", Severity.HIGH, min(0.99, 0.7 + 0.3 * max(self.sp[s], self.sn[s]) / (3 * self.hh)), s, None,
                        f"{s} reads {o[s]:.2f} but the plant model driven by the commanded actuators predicts {o[s] - r[s]:.2f} (residual {r[s] / self.sigma[s]:+.1f}σ, CUSUM {max(self.sp[s], self.sn[s]):.0f}): measurement inconsistent with physics (false data / replay).",
                        mitre="T0856", residual=r[s]))
                    self.sp[s] = self.sn[s] = self.hh * 0.4
        out += self._invariants(rec)
        return self.out(*out)

    def _stable(self, tag, val, n=20):
        h = list(self.ahist)[-n:]
        return len(h) == n and all(x[tag] == val for x in h)

    def _invariants(self, rec):
        out, t, o, a = [], float(rec.t), rec.observed, rec.actuators
        h = list(self.hist)
        if len(h) >= 20:
            d101 = h[-1]["LIT101"] - h[-20]["LIT101"]
            if self._stable("P101", 1) and self._stable("MV101", 0) and d101 > 12:
                out.append(self._emit(rec, t, "inv_mass_balance_T101", Severity.HIGH, 0.9, "LIT101", None, f"LIT101 rose {d101:.0f} mm in 20 s although MV101 is closed and P101 is draining the tank: violates T101 mass balance.", mitre="T0856"))
            if self._stable("P101", 0) and self._stable("MV101", 1) and d101 < -12:
                out.append(self._emit(rec, t, "inv_mass_balance_T101", Severity.HIGH, 0.9, "LIT101", None, f"LIT101 fell {-d101:.0f} mm in 20 s with MV101 open and P101 off: violates T101 mass balance.", mitre="T0856"))
            for fit, act, nom in (("FIT101", "MV101", Q["FIT101"]), ("FIT301", "P301", Q["FIT301"]), ("FIT501", "P501", Q["FIT501"])):
                if self._stable(act, 0) and o[fit] > 0.5:
                    out.append(self._emit(rec, t, "inv_flow_actuator", Severity.HIGH, 0.9, fit, None, f"{fit}={o[fit]:.2f} m3/h while {act} is commanded off/closed: flow without actuation.", mitre="T0856"))
                if self._stable(act, 1, 25) and o[fit] < 0.15 * nom:
                    out.append(self._emit(rec, t, "inv_flow_actuator", Severity.MEDIUM, 0.8, fit, None, f"{fit}={o[fit]:.2f} m3/h while {act} is commanded on: no flow (blocked/spoofed).", mitre="T0856"))
        if len(h) >= 30:
            frozen = [s for s in NOISY if len({x[s] for x in h[-30:]}) == 1]
            if len(frozen) >= 3:
                out.append(self._emit(rec, t, "inv_frozen_sensors", Severity.HIGH, 0.95, frozen[0], None, f"{len(frozen)} independent noisy sensors ({', '.join(frozen[:4])}) are bit-for-bit constant for 30 s: replayed/frozen readings (MITM).", mitre="T0830"))
        if a["P101"] == 1 and o["LIT101"] < 200:
            out.append(self._emit(rec, t, "inv_dry_run", Severity.CRITICAL, 0.95, "P101", None, f"P101 is running with LIT101={o['LIT101']:.0f} mm below LL=200: pump dry-run condition.", mitre="T0831"))
        if o["LIT101"] > 900 or o["LIT301"] > 900 or o["LIT601"] > 900:
            out.append(self._emit(rec, t, "inv_overflow", Severity.CRITICAL, 0.95, "LIT101", None, "A tank level exceeds the 900 mm high-high limit: overflow risk.", mitre="T0831"))
        for tag in ("AIT201", "AIT202", "AIT203", "AIT402"):
            r = BY_TAG[tag]
            if not (r.lo <= o[tag] <= r.hi):
                out.append(self._emit(rec, t, "inv_out_of_safe_band", Severity.HIGH, 0.85, tag, None, f"{tag}={o[tag]:.2f} {r.unit} is outside the safe operating band [{r.lo:g}, {r.hi:g}].", mitre="T0836"))
        return out
