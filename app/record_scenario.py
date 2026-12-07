"""Record the deterministic demo campaign to app/frontend/public/scenario.json (replayed offline by the UI when no
live simulation slot is available). python -m app.record_scenario"""
import asyncio, json
from pathlib import Path
from app.live import FrameMaker
from data.synth.generate import fit_layers
from detect.l7_ml import L7Stacked
from detect.pipeline import Pipeline
from ledger.chain import Ledger
from net.attacks.schedule import Episode
from sim.engine import Engine

EPS = [Episode("recon", "naive", 110, 40), Episode("fdi", "naive", 205, 60), Episode("stealth_hmi", "adaptive", 315, 60),
       Episode("dos", "naive", 425, 40), Episode("spoof_hmi", "adaptive", 515, 70), Episode("mitm", "adaptive", 620, 60)]


class R(FrameMaker): ...


async def main(layers):
    r = R(); r._init_frames(); r.l7 = L7Stacked(); r.engine = Engine(11, 760, EPS); r.ledger = Ledger(); r.pipe = Pipeline(layers, r.l7, r.ledger)
    frames = []
    for _ in range(740):
        prev = dict(r.pipe.l16[5].pred) if r.pipe.l16[5].pred else None
        rec = await r.engine.tick(); frames.append(r.make_frame(rec, r.pipe.process(rec), prev))
    out = Path("app/frontend/public"); out.mkdir(parents=True, exist_ok=True)
    (out / "scenario.json").write_text(json.dumps(dict(frames=frames, ledger=dict(ok=True, n=len(r.ledger.entries))), separators=(",", ":")))
    print("frames", len(frames), "bytes", (out / "scenario.json").stat().st_size)

LAYERS = fit_layers()
asyncio.run(main(LAYERS))
