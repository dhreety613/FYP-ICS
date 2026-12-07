"""Live runner: plant + soft-PLC + real localhost Modbus/TCP + actors + 8-layer pipeline as asyncio tasks.
Render exposes only HTTP(S): Modbus never leaves the container; browsers receive batched JSON over WebSocket."""
from __future__ import annotations
import asyncio, json, os, time
from collections import deque
import numpy as np
from detect.pipeline import Pipeline
from detect.l7_ml import L7Stacked
from ledger.chain import Ledger, default_anchor
from net.attacks.library import ATTACKS
from sim.engine import Engine, TcpTransport, SENSORS, ACTS
from sim.register_map import MODES
from data.synth.generate import fit_layers

LAYER_NAMES = {1: "Asset & access", 2: "Modbus conformance", 3: "Semantic DPI", 4: "Flow & volumetric", 5: "Cadence", 6: "Physics + twin", 7: "Stacked ML", 8: "Fusion & response"}


class LiveRunner:
    def __init__(self):
        self.clients: set = set()
        self.running = False; self.speed = 1.0; self.seed = int(os.getenv("SIM_SEED", "7"))
        self.engine = None; self.pipe = None; self.tcp = None; self.srv = None
        self.buf: deque = deque(maxlen=1000); self.layers16 = None; self.l7 = None
        self.layer_last = {i: -1e9 for i in range(1, 9)}; self.layer_count = {i: 0 for i in range(1, 9)}
        self.incidents: dict = {}; self.feed: deque = deque(maxlen=60)
        self.tasks: list = []; self.ledger_status = dict(ok=True, reason="intact", detail="", n=0)
        self._backup = None; self._step = 0; self.port = int(os.getenv("MODBUS_PORT", "5020"))

    async def start(self):
        self.layers16 = await asyncio.to_thread(fit_layers)
        try: self.l7 = L7Stacked()
        except Exception as e: print("L7 unavailable:", e); self.l7 = None
        await self._build()
        self.running = os.getenv("DEMO_MODE", "true") == "true"
        self.tasks = [asyncio.create_task(self._loop()), asyncio.create_task(self._broadcast()), asyncio.create_task(self._ledger_check())]

    async def stop(self):
        for t in self.tasks: t.cancel()
        if self.tcp: await self.tcp.close()
        if self.srv: self.srv.close()

    async def _build(self, seed=None):
        if seed is not None: self.seed = seed
        if self.tcp: await self.tcp.close()
        if self.srv: self.srv.close(); await self.srv.wait_closed()
        eng = Engine(self.seed, 86400)
        self.srv = await eng.server.serve("127.0.0.1", self.port)
        self.tcp = TcpTransport(eng.server, "127.0.0.1", self.port); eng.transport = self.tcp
        self.engine = eng
        self.ledger = Ledger(anchor=default_anchor())
        if self.l7: self.l7.reset()
        self.pipe = Pipeline(self.layers16, self.l7, self.ledger)
        self.incidents.clear(); self.feed.clear(); self.buf.clear()
        self.layer_last = {i: -1e9 for i in range(1, 9)}; self.layer_count = {i: 0 for i in range(1, 9)}
        self._backup = None

    async def _one_tick(self):
        l6 = self.pipe.l16[5]
        prev_pred = dict(l6.pred) if l6.pred else None
        rec = await self.engine.tick()
        out = self.pipe.process(rec)
        self.buf.append(self.make_frame(rec, out, prev_pred))

    def make_frame(self, rec, out, prev_pred=None) -> dict:
        for a in out["alerts"]:
            self.layer_last[a.layer] = rec.t; self.layer_count[a.layer] += 1
        evs = []; touched = {}
        for kind, inc in out["events"]:
            d = inc.to_dict(); self.incidents[inc.id] = d; touched[inc.id] = d
            if kind in ("opened", "closed"): evs.append(dict(kind=kind, **d)); self.feed.appendleft(dict(kind=kind, **d))
            self.layer_last[8] = rec.t
        l7 = self.l7.last if self.l7 and self.l7.last else None
        by_src = {}
        for a in out["alerts"]:
            if a.src: by_src.setdefault(a.src, set()).add(a.layer)
        txs = rec.txs
        srcs = {}
        fcs = {}
        for tx in txs:
            srcs[tx.src_ip] = srcs.get(tx.src_ip, 0) + 1; fcs[tx.fc] = fcs.get(tx.fc, 0) + 1
        from sim.register_map import BY_ADDR
        sample = [[round(tx.ts, 2), tx.src_ip, tx.fc, tx.register, BY_ADDR[tx.register].tag if tx.register in BY_ADDR else "-", tx.value_raw, tx.trans_id,
                   sorted(by_src.get(tx.src_ip, [])), tx.exception, round(tx.resp_latency_ms, 1), tx.label] for tx in txs[:12]]
        l6 = self.pipe.l16[5]
        twin = {k: round(prev_pred[k], 2) for k in ("LIT101", "AIT201", "LIT301", "LIT601", "AIT202", "DPIT301")} if prev_pred else None
        frame = dict(t=rec.t, mode=rec.mode, obs={k: round(v, 3) for k, v in rec.observed.items()},
                     act=rec.actuators, sp=rec.setpoints, ntx=len(txs), attack=rec.label, variant=rec.variant, mitre=rec.mitre,
                     alerts=[a.to_dict() for a in out["alerts"]][:8], inc=touched, al=[[a.layer, int(a.severity)] for a in out["alerts"]][:40], incidents=evs,
                     layers={i: dict(alarm=rec.t - self.layer_last[i] < 10, count=self.layer_count[i]) for i in range(1, 9)},
                     net=dict(src=srcs, fc=fcs, wr=sum(1 for t in txs if t.fc in (6, 16)), rd=sum(1 for t in txs if t.fc == 3),
                              lat=round(float(np.mean([t.resp_latency_ms for t in txs])), 2) if txs else 0), tx=sample,
                     twin=twin, cusum=round(max(max(l6.sp.values()), max(l6.sn.values())), 2), cusum_limit=round(l6.hh, 2))
        if l7 and l7["t"] == rec.t:
            frame["l7"] = dict(prob=round(l7["prob"], 3), alarm=l7["alarm"], mode=l7["mode"], cls=l7["attack_class"], contrib={k: round(v, 2) for k, v in l7["contrib"].items()},
                               s_if=round(l7["s_if"], 3), s_ae=round(l7["s_ae"], 3), p_xgb=round(l7["p_xgb"], 3), shap=l7["shap"], recon=l7["recon"], thr=self.l7.scorer.cfg["thr"], classes=l7["classes"])
        return frame

    async def _loop(self):
        while True:
            t0 = time.perf_counter()
            if self.running or self._step > 0:
                try: await self._one_tick()
                except Exception as e: print("tick error", repr(e)); await asyncio.sleep(1)
                self._step = max(0, self._step - 1)
            await asyncio.sleep(max(0.0, 1.0 / max(self.speed, 0.1) - (time.perf_counter() - t0)))

    async def _broadcast(self):
        while True:
            await asyncio.sleep(0.2)
            if not self.clients or not self.buf: continue
            frames = list(self.buf); self.buf.clear()
            msg = json.dumps(dict(type="frames", frames=frames, ledger=self.ledger_status, running=self.running, speed=self.speed, seed=self.seed))
            for c in list(self.clients):
                try: await c.send_text(msg)
                except Exception: self.clients.discard(c)

    async def _ledger_check(self):
        while True:
            await asyncio.sleep(3)
            if self._backup is None:
                r = await asyncio.to_thread(self.ledger.check)
                self.ledger_status = dict(ok=r["ok"], reason=r["reason"], detail=r["detail"], index=r["index"], n=len(self.ledger.entries), head=self.ledger.head[:16])
            else:
                r = self.ledger.check(); self.ledger_status = dict(ok=r["ok"], reason=r["reason"], detail=r["detail"], index=r["index"], n=len(self.ledger.entries), head=self.ledger.head[:16])

    # ---- commands ----------------------------------------------------------
    async def command(self, m: dict):
        c = m.get("cmd")
        if c == "run": self.running = True
        elif c == "pause": self.running = False
        elif c == "step": self.running = False; self._step = int(m.get("n", 1))
        elif c == "speed": self.speed = float(min(20, max(1, m.get("value", 1))))
        elif c == "reset": self.running = False; await self._build(int(m.get("seed", self.seed))); self.running = True
        elif c == "inject" and m.get("name") in ATTACKS:
            self.engine.inject(m["name"], m.get("variant", "naive"), int(m.get("dur", 90)))
        elif c == "clear": self.engine.clear_attacks()
        elif c == "tamper" and len(self.ledger.entries) > 4:
            i = len(self.ledger.entries) // 2; e = self.ledger.entries[i]
            self._backup = (i, json.loads(json.dumps(e.payload)))
            e.payload = dict(e.payload, tampered=True, val=0)
            self.ledger_status = dict(self.ledger.check(), n=len(self.ledger.entries))
        elif c == "repair" and self._backup:
            i, p = self._backup; self.ledger.entries[i].payload = p; self._backup = None
