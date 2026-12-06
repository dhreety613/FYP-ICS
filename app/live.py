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
        self.buf: deque = deque(maxlen=400); self.layers16 = None; self.l7 = None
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
        rec = await self.engine.tick()
        out = self.pipe.process(rec)
        for a in out["alerts"]:
            self.layer_last[a.layer] = rec.t; self.layer_count[a.layer] += 1
        evs = []
        for kind, inc in out["events"]:
            d = inc.to_dict(); self.incidents[inc.id] = d
            if kind in ("opened", "closed"): evs.append(dict(kind=kind, **d)); self.feed.appendleft(dict(kind=kind, **d))
            self.layer_last[8] = rec.t; 
        l7 = self.l7.last if self.l7 and self.l7.last else None
        frame = dict(t=rec.t, mode=rec.mode, obs={k: round(v, 3) for k, v in rec.observed.items()},
                     act=rec.actuators, sp=rec.setpoints, ntx=len(rec.txs), attack=rec.label, variant=rec.variant,
                     alerts=[a.to_dict() for a in out["alerts"]][:8], incidents=evs,
                     layers={i: dict(alarm=rec.t - self.layer_last[i] < 10, count=self.layer_count[i]) for i in range(1, 9)})
        if l7 and l7["t"] == rec.t:
            frame["l7"] = dict(prob=round(l7["prob"], 3), alarm=l7["alarm"], mode=l7["mode"], cls=l7["attack_class"], contrib={k: round(v, 2) for k, v in l7["contrib"].items()})
        self.buf.append(frame)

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
