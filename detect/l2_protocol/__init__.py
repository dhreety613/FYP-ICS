"""L2 Protocol conformance (Modbus/TCP). Threat: malformed frames, illegal function codes
(FC 8/43/90), exception bursts (probing), replay/injection via transaction-ID anomalies.
Parses the raw request bytes with the real MBAP/PDU codec."""
from collections import deque
from net import modbus as mb
from detect.base import Layer
from detect.alert import Severity


class L2Protocol(Layer):
    layer = 2
    FC_NAMES = {8: "Diagnostics", 43: "Encapsulated Interface (Read Device ID)", 90: "vendor-specific"}

    def reset(self):
        super().reset(); self.last_tid = {}; self.exc = {}; self.seen = {}

    def fit(self, runs):
        self.reset(); return self

    def on_tick(self, rec):
        out = []
        for tx in rec.txs:
            p = mb.parse(tx.frame)
            if p.malformed:
                out.append(self._emit(rec, tx.ts, "malformed_frame", Severity.HIGH, 0.95, None, tx.src_ip,
                    f"Malformed Modbus frame from {tx.src_ip}: {p.malformed} (MBAP length={p.length}, actual={len(tx.frame) - 6}).", mitre="T0814", why=p.malformed))
            if p.fc not in mb.LEGAL_FCS:
                nm = self.FC_NAMES.get(p.fc, "unknown")
                out.append(self._emit(rec, tx.ts, "illegal_function_code", Severity.HIGH, 0.93, None, tx.src_ip,
                    f"{tx.src_ip} sent function code {p.fc} ({nm}), which is not used by this plant's HMI/SCADA profile.", mitre="T0816", fc=p.fc))
            if p.unit != 1:
                out.append(self._emit(rec, tx.ts, "unit_id_abuse", Severity.MEDIUM, 0.8, None, tx.src_ip, f"Request addressed to unit id {p.unit}; PLC unit is 1.", mitre="T0846"))
            if tx.exception:
                q = self.exc.setdefault(tx.src_ip, deque())
                q.append(tx.ts)
                while q and tx.ts - q[0] > 10: q.popleft()
                if len(q) >= 4:
                    out.append(self._emit(rec, tx.ts, "exception_burst", Severity.MEDIUM, 0.85, None, tx.src_ip,
                        f"{len(q)} Modbus exception responses to {tx.src_ip} in 10 s: probing for unmapped registers or illegal values.", mitre="T0846", n=len(q)))
            sess = (tx.src_ip, tx.src_port)
            last = self.last_tid.get(sess)
            if last is not None and p.tid != ((last + 1) & 0xFFFF):
                why = "reused/duplicate" if (sess, p.tid) in self.seen else "non-sequential"
                out.append(self._emit(rec, tx.ts, "transaction_id_anomaly", Severity.MEDIUM, 0.75, None, tx.src_ip,
                    f"Transaction ID {p.tid} from {tx.src_ip}:{tx.src_port} is {why} (expected {(last + 1) & 0xFFFF}): replay or injected frame.", mitre="T0831", tid=p.tid))
            self.last_tid[sess] = p.tid
            self.seen[(sess, p.tid)] = tx.ts
            if len(self.seen) > 50000: self.seen.clear()
        return self.out(*out)
