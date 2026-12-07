"""L5 Temporal / cadence fingerprinting. ICS traffic is periodic. Learns each host's poll period+jitter
and where its writes sit relative to its polls. Threat: injected writes from a spoofed (allow-listed)
host that arrive off-cadence, poll-rate drift, byte-identical replayed frames."""
from collections import defaultdict
import numpy as np
from detect.base import Layer
from detect.alert import Severity
from net import modbus as mb


class L5Cadence(Layer):
    layer = 5

    def __init__(self, k=6.0):
        super().__init__(); self.k = k; self.prof = {}; self.reset()

    def reset(self):
        super().reset(); self.last_poll = {}; self.frames = {}; self.last_off = None

    def fit(self, runs):
        per = defaultdict(lambda: dict(dts=[], woff=[]))
        for run in runs:
            lp = {}
            for rec in run:
                for tx in rec.txs:
                    if tx.fc == 3 and tx.count > 1:
                        if tx.src_ip in lp: per[tx.src_ip]["dts"].append(tx.ts - lp[tx.src_ip])
                        lp[tx.src_ip] = tx.ts
                    elif tx.fc in (6, 16) and tx.src_ip in lp:
                        per[tx.src_ip]["woff"].append(tx.ts - lp[tx.src_ip])
        self.prof = {}
        for ip, d in per.items():
            dts = np.array(d["dts"])
            if len(dts) < 20: continue
            P = float(np.median(dts)); sj = float(max(1.4826 * np.median(np.abs(dts - P)), 0.005))
            w = np.array(d["woff"]) if d["woff"] else None
            self.prof[ip] = dict(P=P, sj=sj, wlo=float(w.min()) if w is not None else None, whi=float(w.max()) if w is not None else None)
        return self

    def on_tick(self, rec):
        out = []; self.last_off = None
        for tx in rec.txs:
            key = (tx.src_ip, tx.frame)
            if key in self.frames and tx.fc != 3 and tx.ts - self.frames[key] > 0.01:
                out.append(self._emit(rec, tx.ts, "duplicate_frame", Severity.HIGH, 0.92, None, tx.src_ip,
                    f"Byte-identical frame (tid {tx.trans_id}) from {tx.src_ip} seen {tx.ts - self.frames[key]:.0f}s earlier: replayed command.", mitre="T0831"))
            self.frames[key] = tx.ts
            pf = self.prof.get(tx.src_ip)
            if pf is None: continue
            lp = self.last_poll.get(tx.src_ip)
            if tx.fc == 3 and tx.count > 1:
                if lp is not None:
                    dt = tx.ts - lp
                    tol = max(self.k * pf["sj"] * 1.5, 0.12 * pf["P"])
                    if abs(dt - pf["P"]) > tol and dt < 5 * pf["P"]:
                        out.append(self._emit(rec, tx.ts, "poll_cadence_drift", Severity.MEDIUM, 0.8, None, tx.src_ip,
                            f"{tx.src_ip} polled after {dt:.2f}s; its learned period is {pf['P']:.2f}±{pf['sj']:.3f}s: extra/off-cadence traffic on its flow.", mitre="T0814", dt=dt))
                self.last_poll[tx.src_ip] = tx.ts
            elif tx.fc in (6, 16):
                if pf["wlo"] is None:
                    out.append(self._emit(rec, tx.ts, "write_from_reader", Severity.MEDIUM, 0.75, None, tx.src_ip,
                        f"{tx.src_ip} never issued writes in training but now wrote a register.", mitre="T0855")); continue
                off = tx.ts - lp if lp is not None else 99.0
                self.last_off = float(min(off, 5.0))
                m = 0.03 + self.k * pf["sj"] * 0.5
                if not (pf["wlo"] - m <= off <= pf["whi"] + m):
                    out.append(self._emit(rec, tx.ts, "off_cadence_write", Severity.HIGH, 0.88, None, tx.src_ip,
                        f"Write from {tx.src_ip} landed {off:.2f}s after its last poll; legitimate writes from this host follow a poll by {pf['wlo']:.2f}-{pf['whi']:.2f}s: injected command (possible spoofed host).", mitre="T0855", offset=off))
        return self.out(*out)
