"""For each layer page: does ONLY that layer detect each attack offered there? (naive and default variants)
python -m eval.layer_check   -> eval/results/layer_check.json"""
import asyncio, json
from pathlib import Path
from data.synth.generate import fit_layers
from detect.l7_ml import L7Stacked
from detect.pipeline import Pipeline
from ledger.chain import Ledger
from net.attacks.catalog import CATALOG, LAYER_ATTACKS
from sim.engine import Engine

LAYERS = fit_layers(); BASE = L7Stacked()


async def one(layer, key, variant, seed=5, warm=120, dur=90):
    c = CATALOG[key]; v = variant
    e = Engine(seed, warm + dur + 60); p = Pipeline(LAYERS, BASE.__class__(BASE.scorer.clone()), Ledger()); p.enabled = {layer} if layer != 8 else set(range(1, 9))
    for _ in range(warm): p.process(await e.tick())
    tg = c["targets"][0] if c["targets"] else None
    e.inject(c["cls"], v, dur, 0, {"target": tg} if tg else None)
    t_start = e.t + 1; first = None; hits = set()
    for _ in range(dur + 40):
        r = await e.tick(); out = p.process(r)
        for a in out["alerts"]:
            if a.layer == layer and first is None and r.t >= t_start: first = r.t - t_start
            if r.t >= t_start: hits.add(a.layer)
    return dict(layer=layer, attack=key, variant=v, detected=first is not None, latency=first)


async def main():
    res = []
    for layer, keys in LAYER_ATTACKS.items():
        for k in keys:
            c = CATALOG[k]
            if c["cls"] == "ledger_tamper": continue
            for v in c["variants"]:
                r = await one(layer, k, v); res.append(r); print(f"L{layer} {k:16s} {v:8s} detected={r['detected']} latency={r['latency']}", flush=True)
    Path("eval/results/layer_check.json").write_text(json.dumps(res, indent=1))

LAYERS_ = None
if __name__ == "__main__":
    asyncio.run(main())
