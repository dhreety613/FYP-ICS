import asyncio
import numpy as np
from sim import plant
from sim.engine import Engine
from sim.plc import SoftPLC
from sim.register_map import BY_TAG


def run(e, n): return asyncio.run(e.run(n))


def test_mass_balance_tank():
    x = plant.initial_state(); env = dict(demand=1, inflow=1, ph_dist=0, orp_dist=0, cond_dist=0)
    u = dict(mv101=1, p101=0, p301=0, p501=0, p201=0, p202=0, p203=0, p403=0, backwash=0)
    x[plant.IDX["mv101"]] = 1.0
    h0 = x[plant.IDX["h101"]]
    for _ in range(600): x = plant.rk4(x, u, env, 0.1)         # 60 s
    expect = 1000 * plant.Q_IN / 3600 / plant.A101 * 60
    assert abs((x[plant.IDX["h101"]] - h0) - expect) < 0.5


def test_deterministic_with_seed():
    a, b = run(Engine(3, 200), 200), run(Engine(3, 200), 200)
    assert [r.observed["LIT101"] for r in a] == [r.observed["LIT101"] for r in b]
    assert [len(r.txs) for r in a] == [len(r.txs) for r in b]


def test_dry_run_interlock():
    plc = SoftPLC(); y = dict(LIT101=150, LIT301=500, LIT601=500, DPIT301=10, FIT301=2, AIT201=7.2, AIT202=300, AIT203=300, AIT402=150)
    plc.network_write("P101", 1, 0.0)
    assert plc.scan(y, 1.0)["P101"] == 0


def test_override_then_release():
    plc = SoftPLC(); y = dict(LIT101=600, LIT301=500, LIT601=500, DPIT301=10, FIT301=2, AIT201=7.2, AIT202=300, AIT203=300, AIT402=150)
    plc.network_write("P301", 0, 0.0); assert plc.scan(y, 1.0)["P301"] == 0
    plc.network_write("P301", 2, 2.0); assert plc.scan(y, 3.0)["P301"] == 1


def test_process_stays_in_safe_band_normal_run():
    recs = run(Engine(5, 1500), 1500)
    for tag in ("AIT201", "AIT202", "LIT101", "LIT301", "LIT601"):
        v = np.array([r.observed[tag] for r in recs]); r = BY_TAG[tag]
        assert v.min() > r.lo * 0.95 and v.max() < r.hi * 1.01, tag
