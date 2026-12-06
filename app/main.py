"""FastAPI entrypoint. Sim/PLC/detectors start as asyncio tasks in lifespan (later steps)."""
from __future__ import annotations
import os
from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles


@asynccontextmanager
async def lifespan(app: FastAPI):
    # TODO(step 2): start plant, soft-PLC, Modbus server, actors, detectors
    yield


app = FastAPI(title="ICS_FYP", lifespan=lifespan)


@app.get("/healthz")
def healthz() -> dict:
    return {"status": "ok", "demo": os.getenv("DEMO_MODE", "false") == "true"}


_dist = Path(__file__).parent / "frontend" / "dist"
if _dist.is_dir():
    app.mount("/", StaticFiles(directory=_dist, html=True), name="ui")
