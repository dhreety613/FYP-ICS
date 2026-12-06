"""L1 Asset & Access Control. Threat: rogue host on the OT LAN, IP/MAC spoofing, session hijack.
Learns the asset inventory (IP -> {MAC, src-port range, unit ids}) from normal traffic."""
from detect.base import Layer
from detect.alert import Severity


class L1Access(Layer):
    layer = 1

    def fit(self, runs):
        self.inv = {}
        for run in runs:
            for rec in run:
                for tx in rec.txs:
                    a = self.inv.setdefault(tx.src_ip, dict(macs=set(), lo=tx.src_port, hi=tx.src_port, units=set()))
                    a["macs"].add(tx.src_mac); a["units"].add(tx.unit_id)
                    a["lo"], a["hi"] = min(a["lo"], tx.src_port), max(a["hi"], tx.src_port)
        return self

    def on_tick(self, rec):
        out = []
        for tx in rec.txs:
            a = self.inv.get(tx.src_ip)
            if a is None:
                out.append(self._emit(rec, tx.ts, "unknown_host", Severity.HIGH, 0.97, None, tx.src_ip,
                    f"Unknown host {tx.src_ip} ({tx.src_mac}) opened a Modbus session to the PLC; it is not in the learned asset inventory."
                    , mitre="T0846", mac=tx.src_mac))
                continue
            if tx.src_mac not in a["macs"]:
                out.append(self._emit(rec, tx.ts, "ip_mac_mismatch", Severity.CRITICAL, 0.98, None, tx.src_ip,
                    f"IP {tx.src_ip} is bound to MAC {sorted(a['macs'])[0]} but a frame arrived from MAC {tx.src_mac}: IP spoofing.",
                    mitre="T0830", mac=tx.src_mac))
            elif not (a["lo"] - 50 <= tx.src_port <= a["hi"] + 50):
                out.append(self._emit(rec, tx.ts, "session_port_anomaly", Severity.MEDIUM, 0.8, None, tx.src_ip,
                    f"{tx.src_ip} used source port {tx.src_port}, outside its learned session range {a['lo']}-{a['hi']}: new/hijacked TCP session.",
                    mitre="T0830", port=tx.src_port))
            elif tx.unit_id not in a["units"]:
                out.append(self._emit(rec, tx.ts, "unit_id_anomaly", Severity.MEDIUM, 0.7, None, tx.src_ip,
                    f"{tx.src_ip} addressed Modbus unit {tx.unit_id}, never used by this host before.", mitre="T0846"))
        return self.out(*out)
