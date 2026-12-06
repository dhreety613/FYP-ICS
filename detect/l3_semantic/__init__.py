"""L3 Semantic DPI / policy rules (YAML, hot-reload). Threat: unauthorised command, writes to
sensor tags, out-of-band/too-fast set-point changes, recon of unmapped registers.
Every alert is a PA-NIDS-style sentence."""
from pathlib import Path
import yaml
from net import modbus as mb
from detect.base import Layer
from detect.alert import Severity
from sim.register_map import BY_ADDR, BY_TAG, Kind, N_REGS, MODES

RULES = Path(__file__).with_name("rules.yaml")


class L3Semantic(Layer):
    layer = 3

    def __init__(self, rules_path=RULES):
        super().__init__(); self.path = Path(rules_path); self._mt = 0; self.cfg = {}; self._load(); self.reset()

    def _load(self):
        mt = self.path.stat().st_mtime
        if mt != self._mt:
            self.cfg = yaml.safe_load(self.path.read_text()); self._mt = mt

    def reset(self):
        super().reset(); self.last_sp = {}; self.last_sp_t = {}; self.prev_obs = {}

    def on_tick(self, rec):
        self._load()
        c, out = self.cfg, []
        mode = rec.obs_raw[24] if rec.obs_raw else 0
        for tx in rec.txs:
            p = mb.parse(tx.frame)
            if p.fc == mb.READ_HOLDING and c.get("alert_unmapped_reads") and any(a not in BY_ADDR for a in range(p.addr, p.addr + p.count)):
                out.append(self._emit(rec, tx.ts, "unmapped_read", Severity.MEDIUM, 0.85, None, tx.src_ip,
                    f"{tx.src_ip} read registers {p.addr}..{p.addr + p.count - 1}, beyond the mapped range 0..{N_REGS - 1}: register scanning.", mitre="T0846", addr=p.addr))
            if p.fc in (mb.WRITE_SINGLE, mb.WRITE_MULTI):
                for i, v in enumerate(p.values):
                    r = BY_ADDR.get(p.addr + i)
                    if r is None: continue
                    if tx.src_ip not in c["allowed_writers"]:
                        out.append(self._emit(rec, tx.ts, "unauthorised_writer", Severity.CRITICAL, 0.96, r.tag, tx.src_ip,
                            f"Host {tx.src_ip} wrote {r.tag}={v}, but only {c['allowed_writers']} may write control registers.", mitre="T0855", value=v))
                    if r.kind is Kind.SENSOR and c.get("alert_write_to_sensor"):
                        out.append(self._emit(rec, tx.ts, "write_to_sensor", Severity.HIGH, 0.95, r.tag, tx.src_ip,
                            f"{tx.src_ip} attempted to write sensor register {r.tag}, which is read-only by design (false data injection).", mitre="T0856"))
                    elif r.kind is Kind.ACTUATOR and v not in r.states:
                        out.append(self._emit(rec, tx.ts, "illegal_state", Severity.HIGH, 0.9, r.tag, tx.src_ip,
                            f"{tx.src_ip} wrote illegal state {v} to {r.tag} (allowed {list(r.states)}).", mitre="T0855"))
                    elif r.kind is Kind.SETPOINT and r.tag != "MODE":
                        eng = v / r.scale
                        if not (r.lo <= eng <= r.hi):
                            out.append(self._emit(rec, tx.ts, "setpoint_out_of_band", Severity.HIGH, 0.93, r.tag, tx.src_ip,
                                f"{tx.src_ip} set {r.tag} to {eng:g} {r.unit}, outside the safe band [{r.lo:g}, {r.hi:g}].", mitre="T0836", value=eng))
                        prev = self.last_sp.get(r.tag, self.prev_obs.get(r.tag))
                        if prev is not None and r.max_rate:
                            dt = max(1.0, tx.ts - self.last_sp_t.get(r.tag, tx.ts - 60))
                            if abs(eng - prev) / dt > r.max_rate * c["setpoint_rate_factor"]:
                                out.append(self._emit(rec, tx.ts, "setpoint_rate", Severity.HIGH, 0.88, r.tag, tx.src_ip,
                                    f"{r.tag} moved {prev:g}->{eng:g} in {dt:.0f} s, faster than the {r.max_rate:g} {r.unit}/s limit.", mitre="T0836", rate=abs(eng - prev) / dt))
                        self.last_sp[r.tag], self.last_sp_t[r.tag] = eng, tx.ts
                        if mode in c["forbid_setpoint_writes_in_modes"]:
                            out.append(self._emit(rec, tx.ts, "write_in_forbidden_mode", Severity.MEDIUM, 0.8, r.tag, tx.src_ip,
                                f"Set-point {r.tag} written while plant is in {MODES.get(mode, mode)} mode, where set-point changes are not permitted.", mitre="T0836"))
        for t in ('SP_PH', 'SP_ORP'):
            if rec.obs_raw: self.prev_obs[t] = rec.obs_raw[BY_TAG[t].addr] / BY_TAG[t].scale
        return self.out(*out)
