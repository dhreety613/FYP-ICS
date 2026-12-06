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
def ledger(limit: int = 30) -> dict:
    if not (LIVE and LIVE.engine): return dict(entries=[])
    es = LIVE.ledger.entries[-limit:]
    return dict(status=LIVE.ledger_status, entries=[dict(seq=e.seq, kind=e.kind, hash=e.hash[:16], prev=e.prev[:16], payload=e.payload) for e in es])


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
    app.mount("/", StaticFiles(directory=_dist, html=True), name="ui")
