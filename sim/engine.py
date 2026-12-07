"""Simulation engine: plant + soft-PLC + Modbus server + actors + attacks.

One tick = 1 s PLC scan = 10 RK4 substeps of 0.1 s. Deterministic given seed.
Transport is pluggable: DirectTransport (offline/dataset generation) or
TcpTransport (real localhost Modbus/TCP for the live app).
"""
from __future__ import annotations
import asyncio, struct
from dataclasses import dataclass, field
import numpy as np
from net import modbus as mb
from net.actors import make_identities, BenignTraffic, Identity
from net.attacks.library import ATTACKS, Ctx
from net.attacks.schedule import Episode
from net.tx import Transaction
from sim import plant
from sim.plc import SoftPLC
from sim.register_map import REGISTERS, BY_ADDR, BY_TAG, Kind, N_REGS, MODES

NOISE = {"LIT101": 1.2, "FIT101": 0.03, "AIT201": 0.012, "AIT202": 1.5, "AIT203": 1.2, "LIT301": 1.2,
         "FIT301": 0.03, "DPIT301": 0.12, "AIT402": 1.5, "FIT501": 0.03, "AIT503": 0.15, "LIT601": 1.2}
SENSORS = [r.tag for r in REGISTERS if r.kind is Kind.SENSOR]
ACTS = [r.tag for r in REGISTERS if r.kind is Kind.ACTUATOR]


class DirectTransport:
    def __init__(self, server): self.server = server
    async def send(self, meta, frame): return self.server.handle(frame, meta)[0]
    async def close(self): ...


class TcpTransport:
    """Real Modbus/TCP over loopback: one persistent connection per identity."""
    def __init__(self, server, host="127.0.0.1", port=5020):
        self.server, self.host, self.port, self.conns = server, host, port, {}
    async def send(self, meta, frame):
        key = meta["name"]
        if key not in self.conns:
            self.conns[key] = await asyncio.open_connection(self.host, self.port)
        r, w = self.conns[key]
        self.server.peer_meta[w.get_extra_info("sockname")[1]] = meta
        w.write(frame); await w.drain()
        return await r.read(512)
    async def close(self):
        for _, w in self.conns.values(): w.close()
        self.conns.clear()


@dataclass
class TickRec:
    t: int
    mode: int
    txs: list
    observed: dict           # sensor eng values as seen on the wire by SCADA (possibly tampered)
    actuators: dict          # actuator states as seen by SCADA
    setpoints: dict
    truth: dict              # true noise-free sensor values (eval/visual only)
    atks: list = field(default_factory=list)   # active attacks [(id, name, variant, tags)]  (eval/UI only)
    label: str = "normal"    # attack class or normal  (eval only)
    variant: str = ""
    mitre: str = ""
    obs_raw: list = field(default_factory=list)


def mode_plan(seed: int, duration: int) -> list[tuple[int, int]]:
    rng = np.random.default_rng(20_000 + seed)
    plan, t, cur = [], 200, 0
    while t < duration:
        nxt = int(rng.choice([0, 1, 2, 3, 4], p=[0.3, 0.25, 0.2, 0.1, 0.15]))
        if nxt != cur:
            plan.append((t, nxt)); cur = nxt
        t += int(rng.integers(240, 600))
    return plan


class Engine:
    def __init__(self, seed: int = 0, duration: int = 3000, episodes: list[Episode] = (), transport=None):
        self.seed, self.duration = seed, duration
        self.rng = np.random.default_rng(seed)
        self.x = plant.initial_state()
        self.plc = SoftPLC()
        self.u = {k: 0.0 for k in ("mv101", "p101", "p301", "p501", "p201", "p202", "p203", "p403", "backwash")}
        self.dist = dict(ph=0.0, orp=0.0, cond=0.0)
        self.server = ModbusServerAlias(self._on_write)
        self.transport = transport or DirectTransport(self.server)
        self.ids = make_identities()
        self.plan = mode_plan(seed, duration)
        self.benign = BenignTraffic(self.ids, np.random.default_rng(30_000 + seed), duration, self.plan)
        self.attacks = [ATTACKS[e.name](e.variant, e.start, e.dur, np.random.default_rng(40_000 + seed * 100 + i))
                        for i, e in enumerate(episodes)]
        self.t = 0
        self.mode_now = 0
        self.benign_writes: list[bytes] = []
        self.obs_hist: list[list[int]] = []
        self._next_id = 1
        for a in self.attacks: a.id = self._alloc()
        self.cmd = {t: 0 for t in ACTS}

    # ---- hooks -------------------------------------------------------
    def _on_write(self, addr: int, raw: int, now: float):
        r = BY_ADDR[addr]
        if r.kind is Kind.SENSOR:
            return                                  # PLC owns inputs; write has no effect
        val = raw if r.kind is Kind.ACTUATOR else raw / r.scale
        self.plc.network_write(r.tag, val, now)

    def _alloc(self) -> int:
        i = self._next_id; self._next_id += 1; return i

    def inject(self, name: str, variant: str = "naive", dur: int = 90, delay: int = 0, params: dict | None = None) -> list:
        """Live injection (UI). Returns [{id,name,variant,start,end,tags}]. 'campaign' = recon -> spoof -> FDI in sequence."""
        start = self.t + 1 + int(delay); out = []
        plan = [("recon", "naive", dur // 4), ("spoof_hmi", "adaptive", dur // 3), ("fdi", "adaptive", dur - dur // 4 - dur // 3)] if name == "campaign" else [(name, variant, dur)]
        t0 = start
        for n, v, d in plan:
            a = ATTACKS[n](v, t0, max(10, d), np.random.default_rng(self.seed * 7 + t0 + len(self.attacks)), params if name != "campaign" else None)
            a.id = self._alloc(); self.attacks.append(a); t0 += max(10, d)
            out.append(dict(id=a.id, name=a.name, variant=v, start=a.start, end=a.start + a.dur, tags=a.tags()))
        return out

    def stop_attack(self, aid: int) -> bool:
        n = len(self.attacks); self.attacks = [a for a in self.attacks if a.id != aid]; return len(self.attacks) < n

    def clear_attacks(self):
        self.attacks = []

    # ---- tick --------------------------------------------------------
    async def tick(self) -> TickRec:
        t, rng = self.t, self.rng
        env_mode = plant.MODE_PARAMS[self.plc.mode]
        env = dict(demand=env_mode["demand"] * (1 + 0.12 * np.sin(2 * np.pi * t / 1800)),
                   inflow=env_mode["inflow"], ph_dist=self.dist["ph"], orp_dist=self.dist["orp"], cond_dist=self.dist["cond"])
        truth = plant.measurements(self.x, self.u, env)
        act = [a for a in self.attacks if a.active(t)]
        bias = {}
        for a in act:
            for k, v in a.sensor_bias(t).items(): bias[k] = bias.get(k, 0.0) + v
        y = {k: truth[k] + rng.normal(0, NOISE[k]) + bias.get(k, 0.0) for k in SENSORS}

        # requests for this tick
        ctx = Ctx(self.ids, rng, self.server.regs, self.benign_writes, obs_hist=self.obs_hist)
        reqs = self.benign.tick(t)
        for a in act: reqs += a.gen(t, ctx)
        reqs.sort(key=lambda q: q.off)
        self.server.load = len(reqs)

        # PLC scan (scan skipped under extreme request load => stale outputs)
        if len(reqs) < 250 or rng.random() > 0.5:
            self.cmd = self.plc.scan(y, t)
        # publish bank
        regs = self.server.regs
        for tag in SENSORS: regs[BY_TAG[tag].addr] = BY_TAG[tag].to_raw(y[tag])
        for tag in ACTS: regs[BY_TAG[tag].addr] = int(self.cmd.get(tag, 0))
        for tag, v in self.plc.setpoints.items(): regs[BY_TAG[tag].addr] = BY_TAG[tag].to_raw(v)
        regs[BY_TAG["MODE"].addr] = self.plc.mode
        true_raw = list(regs)
        self.obs_hist.append(true_raw); del self.obs_hist[:-150]

        txs, observed_raw = [], None
        tamper = next((a for a in act if hasattr(a, "frozen")), None)
        for q in reqs:
            frame = q.frame if q.keep_tid else struct.pack(">H", q.ident.next_tid()) + q.frame[2:]
            meta = q.ident.meta(t + q.off, rng)
            resp = await self.transport.send(meta, frame)
            tx = self.server.last_tx
            if q.label:
                tx.label, tx.attack_class, tx.mitre_id, tx.variant = 1, q.label["attack_class"], q.label["mitre_id"], q.label["variant"]
            elif tx.fc in (6, 16) and q.ident.name == "hmi":
                self.benign_writes.append(frame); del self.benign_writes[:-8]
            txs.append(tx)
            if q.ident.name == "scada" and not q.label and tx.fc == 3:
                vals = list(struct.unpack(">%dH" % N_REGS, resp[9:9 + 2 * N_REGS])) if len(resp) >= 9 + 2 * N_REGS else true_raw
                if tamper: vals = tamper.wire_tamper(t, vals, ctx)
                observed_raw = vals
        if observed_raw is None: observed_raw = true_raw
        # non-SCADA readers also see tampered data; only affects their (unlogged) view

        observed = {tag: BY_TAG[tag].to_eng(observed_raw[BY_TAG[tag].addr]) for tag in SENSORS}
        acts = {tag: observed_raw[BY_TAG[tag].addr] for tag in ACTS}
        rec = TickRec(t=t, mode=self.plc.mode, txs=txs, observed=observed, actuators=acts,
                      setpoints=dict(self.plc.setpoints), truth=truth, obs_raw=observed_raw)
        if act:
            a = act[-1]; rec.label, rec.variant, rec.mitre = a.name, a.variant, a.mitre
            rec.atks = [(x.id, x.name, x.variant, x.tags()) for x in act]

        # physics
        c = self.cmd
        self.u.update(mv101=c["MV101"], p101=c["P101"], p301=c["P301"], p501=c["P501"],
                      p201=c["P201"], p202=c["P202"], p203=c["P203"], p403=c["P403"], backwash=c["MV301"])
        for _ in range(10):
            self.x = plant.rk4(self.x, self.u, env, 0.1)
        self.x[0:3] = np.clip(self.x[0:3], 0, 1100)
        self.dist["ph"] += -0.03 * self.dist["ph"] + 0.012 * rng.normal()
        self.dist["orp"] += -0.03 * self.dist["orp"] + 1.0 * rng.normal()
        self.dist["cond"] += -0.03 * self.dist["cond"] + 0.8 * rng.normal()
        self.t += 1
        return rec

    async def run(self, n: int | None = None):
        out = []
        for _ in range(n or self.duration):
            out.append(await self.tick())
        return out


class ModbusServerAlias:
    """ModbusServer that remembers the last Transaction (for the engine to label)."""
    def __new__(cls, on_write):
        from sim.server import ModbusServer
        s = ModbusServer(on_write)
        s.taps.append(lambda tx: setattr(s, "last_tx", tx))
        return s
