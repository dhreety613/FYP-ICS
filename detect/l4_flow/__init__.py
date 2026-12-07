"""L4 Flow & volumetric. Threat: floods/DoS (incl. slow floods under a static threshold), register
scans, control-loop latency degradation. Per-source 5 s window features; EWMA + CUSUM vs learned baseline."""
import math
from collections import defaultdict
import numpy as np
from detect.base import Layer
from detect.alert import Severity

W = 5


class L4Flow(Layer):
    layer = 4
    cooldown = 10.0

    def __init__(self, cusum_k=1.0, cusum_h=10.0, ewma_l=0.3, ewma_sigma=5.0):
        super().__init__(); self.k, self.h, self.lam, self.zs = cusum_k, cusum_h, ewma_l, ewma_sigma
        self.base = {}; self.glob_rate = (1.0, 0.3); self.lat = (2.5, 0.5); self.reset()

    def reset(self):
        super().reset(); self.buf = []; self.cus = defaultdict(float); self.ew = {}; self.stat = dict(cusum=0.0, h=self.h)

    @staticmethod
    def _windows(run):
        for i in range(0, len(run) - W + 1, W):
            by = defaultdict(list)
            for rec in run[i:i + W]:
                for tx in rec.txs: by[tx.src_ip].append(tx)
            yield run[i + W - 1].t + 1, by

    @staticmethod
    def feats(txs):
        regs = {tx.register for tx in txs}
        return dict(rate=len(txs) / W, wr=sum(tx.fc in (6, 16) for tx in txs) / max(1, len(txs)), uniq=len(regs),
                    nbytes=sum(tx.nbytes for tx in txs) / W, lat=float(np.mean([tx.resp_latency_ms for tx in txs])))

    def fit(self, runs):
        acc = defaultdict(lambda: defaultdict(list)); lats = []
        for run in runs:
            for _, by in self._windows(run):
                for ip, txs in by.items():
                    f = self.feats(txs)
                    for k, v in f.items(): acc[ip][k].append(v)
                    lats.append(f["lat"])
        self.base = {ip: {k: (float(np.mean(v)), float(np.std(v)), float(np.max(v))) for k, v in d.items()} for ip, d in acc.items()}
        rates = [b["rate"][0] for b in self.base.values()]
        self.glob_rate = (float(np.mean(rates)), float(np.std(rates)))
        self.lat = (float(np.mean(lats)), float(np.std(lats)))
        return self

    def on_tick(self, rec):
        self.buf.append(rec)
        if len(self.buf) < W: return []
        win, self.buf = self.buf, []
        by = defaultdict(list)
        for r in win:
            for tx in r.txs: by[tx.src_ip].append(tx)
        ts = win[-1].t + 1.0
        out = []
        for ip in set(by) | set(self.cus):
            f = self.feats(by[ip]) if ip in by else dict(rate=0.0, wr=0, uniq=0, nbytes=0, lat=0)
            b = self.base.get(ip)
            mu_r, sd_r = (b["rate"][0], b["rate"][1]) if b else (0.0, 0.0)
            sig = max(sd_r, 0.25 * mu_r, 0.15)
            z = (f["rate"] - mu_r) / sig
            self.cus[ip] = min(2 * self.h, max(0.0, self.cus[ip] + z - self.k))
            e = self.ew[ip] = self.lam * f["rate"] + (1 - self.lam) * self.ew.get(ip, mu_r)
            if self.cus[ip] > self.h and z > 1.0:
                sev = Severity.HIGH if f["rate"] > 5 * max(mu_r, 0.5) else Severity.MEDIUM
                out.append(self._emit(rec, ts, "rate_cusum", sev, min(0.99, 0.6 + self.cus[ip] / 100), None, ip,
                    f"Request rate from {ip} is {f['rate']:.1f}/s vs learned {mu_r:.2f}/s; cumulative drift (CUSUM={self.cus[ip]:.0f}) indicates a {'flood' if f['rate'] > 5 * max(mu_r, .5) else 'slow flood'}.",
                    mitre="T0814", rate=f["rate"], baseline=mu_r))
            if e > mu_r + self.zs * sig and f["rate"] > mu_r:
                out.append(self._emit(rec, ts, "rate_ewma", Severity.HIGH, 0.9, None, ip,
                    f"EWMA request rate {e:.1f}/s from {ip} exceeds {mu_r:.2f}+{self.zs:g}σ.", mitre="T0814", ewma=e))
            if b and ip in by:
                if f["uniq"] > b["uniq"][2] + 3 and f["uniq"] >= 8:
                    out.append(self._emit(rec, ts, "register_scan", Severity.MEDIUM, 0.85, None, ip,
                        f"{ip} touched {f['uniq']} distinct register addresses in {W}s (baseline max {b['uniq'][2]:.0f}): scanning.", mitre="T0846", uniq=f["uniq"]))
            elif not b and ip in by and f["uniq"] >= 8:
                out.append(self._emit(rec, ts, "register_scan", Severity.MEDIUM, 0.85, None, ip,
                    f"Unprofiled host {ip} touched {f['uniq']} distinct registers in {W}s: scanning.", mitre="T0846", uniq=f["uniq"]))
        self.stat = dict(cusum=float(max(self.cus.values(), default=0.0)), h=self.h)
        allt = [tx for r in win for tx in r.txs]
        if allt:
            lat = float(np.mean([t.resp_latency_ms for t in allt]))
            if lat > self.lat[0] + 6 * max(self.lat[1], 0.1) + 1.0:
                out.append(self._emit(rec, ts, "latency_degradation", Severity.HIGH, 0.9, None, None,
                    f"Mean PLC response latency {lat:.1f} ms vs baseline {self.lat[0]:.1f} ms: control loop impacted (DoS effect).", mitre="T0814", latency=lat))
        return self.out(*out)
