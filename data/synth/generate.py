"""Synthetic dataset generator: simulator + attack library over many seeds.
Output per run: data/cache/run_<kind>_<seed>.pkl = {recs, alerts, episodes}.
Splits are by seed so train / calibration / test never share a run.
Optional Firestore upload (batched, see data/synth/firestore_writer.py)."""
from __future__ import annotations
import asyncio, copy, pickle, sys, time
from multiprocessing import Pool
from pathlib import Path
import numpy as np
from net.attacks.schedule import make_schedule
from sim.engine import Engine
from detect.l1_access import L1Access
from detect.l2_protocol import L2Protocol
from detect.l3_semantic import L3Semantic
from detect.l4_flow import L4Flow
from detect.l5_cadence import L5Cadence
from detect.l6_physics import L6Physics

CACHE = Path(__file__).resolve().parents[1] / "cache"
NORMAL_DUR = 3000
SPLITS = {
    "layerfit":    dict(seeds=[100, 101], attack=False),
    "ml_train":    dict(seeds=[1, 2, 3, 4, 5, 6], attack=True),
    "ml_normal":   dict(seeds=[201, 202, 203, 204], attack=False),
    "cal":         dict(seeds=[301, 302], attack=False),
    "test":        dict(seeds=[401, 402, 403, 404, 405], attack=True),
    "test_normal": dict(seeds=[411, 412], attack=False),
}


def simulate(seed: int, attack: bool):
    eps, dur = make_schedule(seed) if attack else ([], NORMAL_DUR)
    return asyncio.run(Engine(seed, dur, eps).run()), eps


def layer_stack():
    return [L1Access(), L2Protocol(), L3Semantic(), L4Flow(), L5Cadence(), L6Physics()]


def fit_layers() -> list:
    runs = [simulate(s, False)[0] for s in SPLITS["layerfit"]["seeds"]]
    layers = layer_stack()
    for L in layers: L.fit(runs); L.reset()
    return layers


def _work(args):
    split, seed, attack, layers = args
    recs, eps = simulate(seed, attack)
    layers = copy.deepcopy(layers)
    for L in layers: L.reset()
    alerts = []
    for r in recs:
        for L in layers:
            for a in L.on_tick(r):
                a.evidence['tick'] = r.t
                alerts.append(a)
    for r in recs:                      # frames are only needed by L2/L3/L5 at detection time
        for tx in r.txs: tx.frame = tx.resp_frame = b""
    out = CACHE / f"run_{split}_{seed}.pkl"
    with open(out, "wb") as f: pickle.dump(dict(recs=recs, alerts=alerts, episodes=eps, seed=seed, split=split), f)
    return str(out)


def build_all(splits=None, procs=6):
    CACHE.mkdir(parents=True, exist_ok=True)
    layers = fit_layers()
    with open(CACHE / "layers.pkl", "wb") as f: pickle.dump(layers, f)
    jobs = [(sp, s, cfg["attack"], layers) for sp, cfg in SPLITS.items() if splits is None or sp in splits for s in cfg["seeds"]]
    with Pool(procs) as p:
        for o in p.imap_unordered(_work, jobs): print("wrote", o, flush=True)


def load_run(split: str, seed: int) -> dict:
    with open(CACHE / f"run_{split}_{seed}.pkl", "rb") as f: return pickle.load(f)


if __name__ == "__main__":
    t0 = time.time(); build_all(); print("done in %.0fs" % (time.time() - t0))
