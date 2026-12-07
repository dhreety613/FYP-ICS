"""Per-session live simulation: plant + soft-PLC + real localhost Modbus/TCP + actors + 8-layer pipeline.
Each browser session (sid) owns its own engine/pipeline/ledger; heavy read-only models (fitted layers, L7 models)
are shared. Render exposes only HTTP(S): Modbus never leaves the container."""
from __future__ import annotations
import asyncio, json, os, time
from collections import deque
import numpy as np
from detect.l7_ml import L7Stacked
from detect.pipeline import Pipeline
from ledger.chain import Ledger, default_anchor
from net.attacks.library import ATTACKS
from sim.engine import Engine, TcpTransport, SENSORS
from sim.register_map import BY_ADDR

LAYER_NAMES = {1: "Asset & access", 2: "Modbus conformance", 3: "Semantic DPI", 4: "Flow & volumetric", 5: "Cadence", 6: "Physics + twin", 7: "Stacked ML", 8: "Fusion & response"}


class FrameMaker:
    """Builds the compact JSON frame the UI consumes (shared by live sessions and the scenario recorder)."""
    def _init_frames(self):
        self.layer_last = {i: -1e9 for i in range(1, 9)}; self.layer_count = {i: 0 for i in range(1, 9)}; self.incidents: dict = {}

    def make_frame(self, rec, out, prev_pred=None) -> dict:
        for a in out["alerts"]:
            self.layer_last[a.layer] = rec.t; self.layer_count[a.layer] += 1
        evs, touched = [], {}
        for kind, inc in out["events"]:
            d = inc.to_dict(); self.incidents[inc.id] = d; touched[inc.id] = d
            if kind in ("opened", "closed"): evs.append(dict(kind=kind, **d))
            self.layer_last[8] = rec.t
        l7 = self.l7.last if self.l7 and self.l7.last else None
        by_src = {}
        for a in out["alerts"]:
            if a.src: by_src.setdefault(a.src, set()).add(a.layer)
        txs = rec.txs; srcs, fcs = {}, {}
        for tx in txs:
            srcs[tx.src_ip] = srcs.get(tx.src_ip, 0) + 1; fcs[tx.fc] = fcs.get(tx.fc, 0) + 1
        sample = [[round(tx.ts, 2), tx.src_ip, tx.fc, tx.register, BY_ADDR[tx.register].tag if tx.register in BY_ADDR else "-", tx.value_raw, tx.trans_id,
                   sorted(by_src.get(tx.src_ip, [])), tx.exception, round(tx.resp_latency_ms, 1), tx.label] for tx in txs[:10]]
        l4, l5, l6 = self.pipe.l16[3], self.pipe.l16[4], self.pipe.l16[5]
        prof = l5.prof.get("10.0.0.11", {})
        twin = {k: round(prev_pred[k], 2) for k in ("LIT101", "AIT201", "LIT301", "LIT601", "AIT202", "DPIT301")} if prev_pred else None
        frame = dict(t=rec.t, mode=rec.mode, obs={k: round(v, 3) for k, v in rec.observed.items()}, tr={k: round(v, 3) for k, v in rec.truth.items()},
                     act=rec.actuators, sp=rec.setpoints, ntx=len(txs), attack=rec.label, variant=rec.variant, mitre=rec.mitre,
                     atks=[[a[0], a[1], a[2], a[3]] for a in rec.atks], en=sorted(self.pipe.enabled),
                     alerts=[a.to_dict() for a in out["alerts"]][:8], al=[[a.layer, int(a.severity)] for a in out["alerts"]][:40], incidents=evs, inc=touched,
                     layers={i: dict(alarm=rec.t - self.layer_last[i] < 10, count=self.layer_count[i]) for i in range(1, 9)},
                     net=dict(src=srcs, fc=fcs, wr=sum(1 for t in txs if t.fc in (6, 16)), rd=sum(1 for t in txs if t.fc == 3),
                              lat=round(float(np.mean([t.resp_latency_ms for t in txs])), 2) if txs else 0), tx=sample,
                     twin=twin, cusum=round(max(max(l6.sp.values()), max(l6.sn.values())), 2), cusum_limit=round(l6.hh, 2),
                     l4=dict(cusum=round(l4.stat["cusum"], 2), h=l4.stat["h"]), l5=dict(off=l5.last_off, lo=prof.get("wlo"), hi=prof.get("whi")))
        if l7 and l7["t"] == rec.t:
            frame["l7"] = dict(prob=round(l7["prob"], 3), alarm=l7["alarm"], mode=l7["mode"], cls=l7["attack_class"], contrib={k: round(v, 2) for k, v in l7["contrib"].items()},
                               s_if=round(l7["s_if"], 3), s_ae=round(l7["s_ae"], 3), p_xgb=round(l7["p_xgb"], 3), logit=round(l7["logit"], 2), shap=l7["shap"], recon=l7["recon"],
                               thr=self.l7.scorer.cfg["thr"], classes=l7["classes"])
        return frame


class Session(FrameMaker):
    def __init__(self, hub, sid: str, slot: int):
        self.hub, self.sid, self.slot = hub, sid, slot
        self.clients: set = set(); self.running = os.getenv("DEMO_MODE", "true") == "true"; self.speed = 1.0; self.seed = 7
        self.engine = None; self.pipe = None; self.tcp = None; self.srv = None; self.l7 = None
        self.buf: deque = deque(maxlen=1000); self.tasks: list = []; self._step = 0; self._backup = None
        self.port = hub.base_port + slot; self.last_seen = time.time(); self.ledger_status = dict(ok=True, reason="intact", detail="", n=0, index=None)
        self._init_frames()

    async def start(self):
        await self._build(); self.tasks = [asyncio.create_task(self._loop()), asyncio.create_task(self._broadcast()), asyncio.create_task(self._ledger_check())]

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
        self.tcp = TcpTransport(eng.server, "127.0.0.1", self.port); eng.transport = self.tcp; self.engine = eng
        self.ledger = Ledger(anchor=default_anchor(f"{self.sid}-{int(time.time())}"))
        self.l7 = L7Stacked(self.hub.base_l7.scorer.clone()) if self.hub.base_l7 else None
        en = self.pipe.enabled if self.pipe else set(range(1, 9))
        self.pipe = Pipeline(self.hub.layers16, self.l7, self.ledger); self.pipe.enabled = set(en)
        self.buf.clear(); self._init_frames(); self._backup = None

    async def _one_tick(self):
        l6 = self.pipe.l16[5]; prev = dict(l6.pred) if l6.pred else None
        rec = await self.engine.tick(); out = self.pipe.process(rec)
        self.buf.append(self.make_frame(rec, out, prev))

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
            msg = json.dumps(dict(type="frames", frames=frames, ledger=self.ledger_status, running=self.running, speed=self.speed, seed=self.seed, sid=self.sid))
            for c in list(self.clients):
                try: await c.send_text(msg)
                except Exception: self.clients.discard(c)

    async def _ledger_check(self):
        while True:
            await asyncio.sleep(3)
            r = await asyncio.to_thread(self.ledger.check)
            self.ledger_status = dict(ok=r["ok"], reason=r["reason"], detail=r["detail"], index=r["index"], n=len(self.ledger.entries), head=self.ledger.head[:16])

    # ---- control (WS commands and REST both land here) ----------------------------------
    def attack(self, name: str, variant: str, dur: int, delay: int, params: dict | None) -> list:
        if name == "ledger_tamper":
            asyncio.get_event_loop().call_later(delay / max(self.speed, 1), lambda: asyncio.create_task(self.command(dict(cmd="tamper"))))
            return [dict(id=-1, name="ledger_tamper", variant="naive", start=self.engine.t + delay, end=self.engine.t + delay + 5, tags=[])]
        return self.engine.inject(name, variant, dur, delay, params)

    def set_layers(self, enabled: list):
        self.pipe.enabled = {int(x) for x in enabled if 1 <= int(x) <= 8}

    async def command(self, m: dict):
        c = m.get("cmd")
        if c == "run": self.running = True
        elif c == "pause": self.running = False
        elif c == "step": self.running = False; self._step = int(m.get("n", 1))
        elif c == "speed": self.speed = float(min(20, max(1, m.get("value", 1))))
        elif c == "reset": await self._build(int(m.get("seed", self.seed))); self.running = True
        elif c == "inject" and m.get("name") in ATTACKS: self.engine.inject(m["name"], m.get("variant", "naive"), int(m.get("dur", 90)))
        elif c == "clear": self.engine.clear_attacks()
        elif c == "tamper" and len(self.ledger.entries) > 4:
            i = len(self.ledger.entries) // 2; e = self.ledger.entries[i]
            self._backup = (i, json.loads(json.dumps(e.payload))); e.payload = dict(e.payload, tampered=True, val=0)
            self.ledger_status = dict(self.ledger.check(), n=len(self.ledger.entries))
        elif c == "repair" and self._backup:
            i, p = self._backup; self.ledger.entries[i].payload = p; self._backup = None


class Hub:
    def __init__(self):
        self.sessions: dict[str, Session] = {}; self.max = int(os.getenv("MAX_SESSIONS", "2")); self.base_port = int(os.getenv("MODBUS_PORT", "5020"))
        self.layers16 = None; self.base_l7 = None; self.ready = False; self.tasks: list = []

    async def warm(self):
        from data.synth.generate import fit_layers
        self.layers16 = await asyncio.to_thread(fit_layers)
        try: self.base_l7 = L7Stacked()
        except Exception as e: print("L7 unavailable:", e)
        self.ready = True; self.tasks.append(asyncio.create_task(self._reaper()))

    async def get(self, sid: str, create: bool = True):
        s = self.sessions.get(sid)
        if s: s.last_seen = time.time(); return s
        if not create or not self.ready: return None
        used = {x.slot for x in self.sessions.values()}; free = [i for i in range(self.max) if i not in used]
        if not free: return None
        s = Session(self, sid, free[0]); self.sessions[sid] = s; await s.start(); return s

    async def _reaper(self):
        while True:
            await asyncio.sleep(30)
            for sid, s in list(self.sessions.items()):
                if not s.clients and time.time() - s.last_seen > 180:
                    await s.stop(); self.sessions.pop(sid, None)

    async def stop(self):
        for t in self.tasks: t.cancel()
        for s in list(self.sessions.values()): await s.stop()
