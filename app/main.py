"""FastAPI entrypoint. Sim/PLC/detectors start as asyncio tasks in lifespan (later steps)."""
from __future__ import annotations
import asyncio, json, os
from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles


LIVE = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    global LIVE
    if os.getenv("DISABLE_LIVE") != "1":
        from app.live import LiveRunner
        LIVE = LiveRunner(); app.state.live = LIVE
        asyncio.create_task(LIVE.start())          # health check answers immediately; sim warms up in background
    yield
    if LIVE: await LIVE.stop()


app = FastAPI(title="ICS_FYP", lifespan=lifespan)


@app.get("/healthz")
def healthz() -> dict:
    return {"status": "ok", "demo": os.getenv("DEMO_MODE", "false") == "true"}


@app.get("/api/info")
def info() -> dict:
    from sim.register_map import REGISTERS
    from net.attacks.library import ATTACKS
    return dict(registers=[dict(tag=r.tag, addr=r.addr, kind=r.kind.value, unit=r.unit, lo=r.lo, hi=r.hi, stage=r.stage, desc=r.desc) for r in REGISTERS],
                attacks=list(ATTACKS), ready=bool(LIVE and LIVE.engine))


@app.get("/api/ledger")
def ledger(limit: int = 14, start: int = -1, kind: str = "") -> dict:
    if not (LIVE and LIVE.engine): return dict(entries=[])
    al = LIVE.ledger.entries
    if kind: al = [e for e in al if e.kind.startswith(kind)]
    es = al[-limit:] if start < 0 else al[start:start + limit]
    return dict(status=LIVE.ledger_status, total=len(LIVE.ledger.entries), anchor=type(LIVE.ledger.anchor).__name__ if LIVE.ledger.anchor else "none",
                entries=[dict(seq=e.seq, kind=e.kind, hash=e.hash[:16], prev=e.prev[:16], payload=e.payload, ts=e.ts) for e in es])


@app.get("/api/eval")
def eval_results() -> dict:
    from pathlib import Path
    d = Path(__file__).resolve().parents[1] / "eval" / "results"
    return {n: json.loads((d / f"{n}.json").read_text()) for n in ("synthetic_eval", "batadal", "l7_training") if (d / f"{n}.json").exists()}


@app.get("/api/assets")
def assets() -> dict:
    if not (LIVE and LIVE.layers16): return dict(assets=[])
    inv = LIVE.layers16[0].inv
    roles = {"10.0.0.10": "SCADA poller", "10.0.0.11": "HMI / operator", "10.0.0.12": "Historian"}
    return dict(assets=[dict(ip=ip, macs=sorted(a["macs"]), ports=[a["lo"], a["hi"]], role=roles.get(ip, "?"), allowlisted=True) for ip, a in inv.items()] + [dict(ip="10.0.0.1", macs=["plc"], ports=[502, 502], role="PLC (server)", allowlisted=True)])


@app.get("/api/rules")
def rules() -> dict:
    from pathlib import Path
    return dict(yaml=(Path(__file__).resolve().parents[1] / "detect" / "l3_semantic" / "rules.yaml").read_text())


@app.websocket("/ws")
async def ws(sock: WebSocket):
    await sock.accept()
    if not LIVE: await sock.close(); return
    LIVE.clients.add(sock)
    try:
        while True:
            m = json.loads(await sock.receive_text())
            if LIVE.engine: await LIVE.command(m)
    except (WebSocketDisconnect, Exception):
        LIVE.clients.discard(sock)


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
