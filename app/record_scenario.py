"""Record the deterministic viva scenario to app/frontend/public/scenario.json (replayed offline by the UI).
python -m app.record_scenario"""
import asyncio, json
from pathlib import Path
from app.live import LiveRunner
from data.synth.generate import fit_layers
from detect.l7_ml import L7Stacked
from detect.pipeline import Pipeline
from ledger.chain import Ledger
from net.attacks.schedule import Episode
from sim.engine import Engine

STEPS = [
    (0, 100, "Normal operation", "All eight layers are quiet. The plant cycles through its modes; operator writes ride just after the HMI poll.", "overview"),
    (110, 160, "Reconnaissance (T0846)", "An unknown host sweeps unmapped registers. L1 sees an unknown asset, L2/L3 see exceptions and unmapped reads, L4 sees the register-scan entropy.", "layers"),
    (200, 275, "False data injection (T0856)", "A level sensor is spoofed. The traffic is perfectly legal, so L1-L5 stay silent: the L6 digital twin sees the residual, and L7 corroborates.", "process"),
    (310, 385, "Stealth HMI manipulation (adaptive, T0836)", "A compromised HMI nudges the ORP set-point in small, correctly-timed steps. L3 rate rules can be evaded; L5 cadence and L7 notice.", "ml"),
    (420, 475, "Request flood (T0814)", "A volumetric flood from an unknown host. L1, L4 (CUSUM) and L7 fire; L8 fuses ~50 alerts into one incident.", "network"),
    (510, 600, "Adaptive spoof of the HMI (T0830)", "The attacker matches IP, MAC, port and transaction IDs; only off-cadence writes (L5) and the process/ML views give it away.", "timeline"),
    (610, 700, "Cool-down", "Residual transients decay; incidents close; the ledger remains INTACT.", "ledger"),
]
EPS = [Episode("recon", "naive", 110, 40), Episode("fdi", "naive", 205, 60), Episode("stealth_hmi", "adaptive", 315, 60),
       Episode("dos", "naive", 425, 40), Episode("spoof_hmi", "adaptive", 515, 70)]


async def main():
    r = LiveRunner(); r.layers16 = LAYERS; r.l7 = L7Stacked()
    r.engine = Engine(11, 720, EPS); r.ledger = Ledger(); r.pipe = Pipeline(r.layers16, r.l7, r.ledger)
    for _ in range(700): await r._one_tick()
    out = Path("app/frontend/public"); out.mkdir(parents=True, exist_ok=True)
    (out / "scenario.json").write_text(json.dumps(dict(frames=list(r.buf), steps=[dict(t0=a, t1=b, title=c, caption=d, focus=e) for a, b, c, d, e in STEPS], ledger=dict(ok=True, n=len(r.ledger.entries))), separators=(",", ":")))
    print("frames", len(r.buf), "bytes", (out / "scenario.json").stat().st_size)

LAYERS = fit_layers()
asyncio.run(main())
