"""Streaming window featuriser shared by offline training and the live runtime (one code path).
W=10 s windows, stride 5 s. Produces: network features, process features, AE tensor (20 ticks x 16 ch),
Tier-0 slow features, and L1-L6 rule-flag counts."""
from __future__ import annotations
from collections import deque
import numpy as np
from sim.register_map import REGISTERS, Kind

SENS = [r.tag for r in REGISTERS if r.kind is Kind.SENSOR]            # 12
ACT4 = ["P101", "P301", "P501", "MV101"]
CH = SENS + ACT4                                                       # 16 AE channels
W, STRIDE, AEW, SLOW = 10, 5, 20, 60
NET_NAMES = ["n_req", "n_src", "max_src_rate", "n_write", "n_read", "uniq_regs", "uniq_fc", "n_illegal_fc", "n_exc",
             "lat_mean", "lat_max", "n_tid_nonseq", "n_malformed", "bytes", "n_diag_like", "write_frac"]
PROC_NAMES = [f"{s}_{k}" for s in SENS for k in ("mean", "std", "slope")] + [f"{a}_duty" for a in ACT4]


class WindowFeaturizer:
    def __init__(self):
        self.ticks = deque(maxlen=max(SLOW, AEW)); self.n = 0; self.last_tid = {}; self.alerts_buf = deque(maxlen=W)
        self.nonseq = deque(maxlen=W)

    def reset(self): self.__init__()

    def push(self, rec, alerts):
        ns = 0
        for tx in rec.txs:
            k = (tx.src_ip, tx.src_port)
            if k in self.last_tid and tx.trans_id != ((self.last_tid[k] + 1) & 0xFFFF): ns += 1
            self.last_tid[k] = tx.trans_id
        self.nonseq.append(ns)
        row = np.array([rec.observed[s] for s in SENS] + [rec.actuators[a] for a in ACT4], dtype=np.float32)
        self.ticks.append((rec, row))
        self.alerts_buf.append([a.layer for a in alerts])
        self.n += 1
        if self.n < max(W, AEW) or (self.n % STRIDE):
            return None
        return self._window()

    def _window(self):
        recs = [r for r, _ in list(self.ticks)[-W:]]
        txs = [tx for r in recs for tx in r.txs]
        n = max(1, len(txs))
        srcs = {}
        for tx in txs: srcs[tx.src_ip] = srcs.get(tx.src_ip, 0) + 1
        net = [len(txs), len(srcs), max(srcs.values(), default=0) / W, sum(tx.fc in (6, 16) for tx in txs),
               sum(tx.fc == 3 for tx in txs), len({tx.register for tx in txs}), len({tx.fc for tx in txs}),
               sum(tx.fc not in (3, 6, 16) for tx in txs), sum(tx.exception > 0 for tx in txs),
               float(np.mean([tx.resp_latency_ms for tx in txs])) if txs else 0.0, max((tx.resp_latency_ms for tx in txs), default=0.0),
               sum(self.nonseq), sum(bool(tx.malformed) for tx in txs), sum(tx.nbytes for tx in txs),
               sum(tx.fc in (8, 43) for tx in txs), sum(tx.fc in (6, 16) for tx in txs) / n]
        M = np.stack([row for _, row in list(self.ticks)[-W:]])               # W x 16
        proc = []
        for i in range(len(SENS)):
            c = M[:, i]; proc += [c.mean(), c.std(), (c[-1] - c[0]) / W]
        proc += list(M[:, len(SENS):].mean(0))
        ae = np.stack([row for _, row in list(self.ticks)[-AEW:]])           # AEW x 16
        slow_t = list(self.ticks)[-SLOW:]
        S = np.stack([row for _, row in slow_t])
        ix = {c: i for i, c in enumerate(CH)}
        slow = [S[:, ix["FIT301"]].mean(), S[:, ix["FIT501"]].mean(), S[:, ix["P501"]].mean(),
                S[:, ix["P301"]].mean(), np.polyfit(np.arange(len(S)), S[:, ix["LIT601"]], 1)[0] * 10 if len(S) > 5 else 0.0,
                S[:, ix["DPIT301"]].mean(), S[:, ix["LIT601"]].mean() / 100]
        flags = np.zeros(6)
        for ls in list(self.alerts_buf):
            for l in ls:
                if 1 <= l <= 6: flags[l - 1] += 1
        labs = [r.label for r in recs]
        att = [l for l in labs if l != "normal"]
        label = "normal" if not att else max(set(att), key=att.count)
        frac = len(att) / W
        var = next((r.variant for r in reversed(recs) if r.label != "normal"), "")
        return dict(t=recs[-1].t, net=np.array(net, np.float32), proc=np.array(proc, np.float32), ae=ae, slow=np.array(slow, np.float32),
                    flags=flags, label=label, frac=frac, variant=var, true_mode=recs[-1].mode)


def windows_from_run(run: dict) -> list[dict]:
    fz, by_t = WindowFeaturizer(), {}
    for a in run["alerts"]: by_t.setdefault(a.evidence.get('tick', int(a.ts)), []).append(a)
    out = []
    for r in run["recs"]:
        al = [a for t in (r.t, ) for a in by_t.get(t, [])]
        w = fz.push(r, al)
        if w: out.append(w)
    return out
