"""FastAPI entrypoint. Sim/PLC/detectors start as asyncio tasks in lifespan (later steps)."""
from __future__ import annotations
import asyncio, json, os, time
from pydantic import BaseModel
from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles


HUB = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    global HUB
    if os.getenv("DISABLE_LIVE") != "1":
        from app.live import Hub
        HUB = Hub(); asyncio.create_task(HUB.warm())          # /healthz answers immediately; sim warms up in the background
    yield
    if HUB: await HUB.stop()


app = FastAPI(title="ICS_FYP", lifespan=lifespan)


@app.get("/healthz")
def healthz() -> dict:
    return {"status": "ok", "demo": os.getenv("DEMO_MODE", "false") == "true"}


async def _sess(sid: str):
    s = await HUB.get(sid) if HUB else None
    if s is None: raise HTTPException(status_code=409 if HUB and HUB.ready else 503, detail="no simulation slot available (read-only demo)")
    return s


@app.get("/api/info")
def info() -> dict:
    from sim.register_map import REGISTERS
    return dict(registers=[dict(tag=r.tag, addr=r.addr, kind=r.kind.value, unit=r.unit, lo=r.lo, hi=r.hi, stage=r.stage, desc=r.desc) for r in REGISTERS],
                ready=bool(HUB and HUB.ready), sessions=len(HUB.sessions) if HUB else 0, max_sessions=HUB.max if HUB else 0)


@app.get("/api/catalog")
def catalog() -> dict:
    from net.attacks.catalog import as_json
    return as_json()


class AttackReq(BaseModel):
    sid: str; name: str; variant: str = "naive"; target: str | None = None; params: dict = {}; duration: int = 90; delay: int = 0


@app.post("/api/attacks")
async def post_attack(r: AttackReq) -> dict:
    from net.attacks.catalog import CATALOG
    c = CATALOG.get(r.name)
    if not c: raise HTTPException(404, "unknown attack")
    s = await _sess(r.sid); p = dict(r.params)
    if r.target: p["target"] = r.target
    return dict(attacks=s.attack(c["cls"], r.variant, 0 if c.get("no_duration") else r.duration, r.delay, p or None), t=s.engine.t)


@app.delete("/api/attacks/{aid}")
async def del_attack(aid: int, sid: str) -> dict:
    s = await _sess(sid); return dict(stopped=s.engine.stop_attack(aid))


@app.post("/api/attacks/clear")
async def clear_attacks(sid: str) -> dict:
    s = await _sess(sid); s.engine.clear_attacks(); return dict(ok=True)


class LayersReq(BaseModel):
    sid: str; enabled: list[int]


@app.post("/api/layers")
async def post_layers(r: LayersReq) -> dict:
    s = await _sess(r.sid); s.set_layers(r.enabled); return dict(enabled=sorted(s.pipe.enabled))


class SimReq(BaseModel):
    sid: str; seed: int | None = None; value: float | None = None


@app.post("/api/sim/{action}")
async def sim(action: str, r: SimReq) -> dict:
    if action not in ("run", "pause", "reset", "speed", "step"): raise HTTPException(404, "unknown action")
    s = await _sess(r.sid); await s.command(dict(cmd=action, seed=r.seed if r.seed is not None else s.seed, value=r.value if r.value else 1))
    return dict(running=s.running, speed=s.speed, seed=s.seed)


@app.post("/api/ledger/{action}")
async def ledger_action(action: str, sid: str) -> dict:
    if action not in ("tamper", "repair", "verify"): raise HTTPException(404)
    s = await _sess(sid)
    if action != "verify": await s.command(dict(cmd=action))
    r = s.ledger.check(); s.ledger_status = dict(ok=r["ok"], reason=r["reason"], detail=r["detail"], index=r["index"], n=len(s.ledger.entries), head=s.ledger.head[:16])
    return s.ledger_status


@app.get("/api/ledger")
async def ledger(sid: str = "", limit: int = 14, start: int = -1, kind: str = "") -> dict:
    s = HUB.sessions.get(sid) if HUB else None
    if not s: return dict(entries=[], status=dict(ok=True))
    al = s.ledger.entries
    if kind: al = [e for e in al if e.kind.startswith(kind)]
    es = al[-limit:] if start < 0 else al[start:start + limit]
    return dict(status=s.ledger_status, total=len(s.ledger.entries), anchor=type(s.ledger.anchor).__name__ if s.ledger.anchor else "none",
                entries=[dict(seq=e.seq, kind=e.kind, hash=e.hash[:16], prev=e.prev[:16], payload=e.payload, ts=e.ts) for e in es])


@app.get("/api/eval")
def eval_results() -> dict:
    from pathlib import Path
    d = Path(__file__).resolve().parents[1] / "eval" / "results"
    return {n: json.loads((d / f"{n}.json").read_text()) for n in ("synthetic_eval", "batadal", "l7_training") if (d / f"{n}.json").exists()}


@app.get("/api/assets")
def assets() -> dict:
    if not (HUB and HUB.layers16): return dict(assets=[])
    inv = HUB.layers16[0].inv
    roles = {"10.0.0.10": "SCADA poller", "10.0.0.11": "HMI / operator", "10.0.0.12": "Historian"}
    return dict(assets=[dict(ip=ip, macs=sorted(a["macs"]), ports=[a["lo"], a["hi"]], role=roles.get(ip, "?"), allowlisted=True) for ip, a in inv.items()] + [dict(ip="10.0.0.1", macs=["plc"], ports=[502, 502], role="PLC (server)", allowlisted=True)])


@app.get("/api/rules")
def rules() -> dict:
    from pathlib import Path
    return dict(yaml=(Path(__file__).resolve().parents[1] / "detect" / "l3_semantic" / "rules.yaml").read_text())


@app.websocket("/ws")
async def ws(sock: WebSocket, sid: str = "default"):
    await sock.accept()
    s = await HUB.get(sid) if HUB and HUB.ready else None
    if s is None:
        await sock.send_text(json.dumps(dict(type="readonly", ready=bool(HUB and HUB.ready)))); await sock.close(); return
    s.clients.add(sock); s.last_seen = time.time()
    try:
        while True:
            m = json.loads(await sock.receive_text()); s.last_seen = time.time()
            await s.command(m)
    except (WebSocketDisconnect, Exception):
        s.clients.discard(sock)


_dist = Path(__file__).parent / "frontend" / "dist"
if _dist.is_dir():
    app.mount("/assets", StaticFiles(directory=_dist / "assets"), name="assets")

    @app.get("/{path:path}")
    def spa(path: str):
        from fastapi.responses import FileResponse, JSONResponse
        if path.startswith(("api/", "ws")): return JSONResponse({"detail": "not found"}, status_code=404)
        f = (_dist / path).resolve()
        if path and f.is_file() and _dist in f.parents: return FileResponse(f)
        return FileResponse(_dist / "index.html")
