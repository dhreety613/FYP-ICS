import asyncio, collections, pytest
from hypothesis import given, strategies as st
from net.attacks.schedule import Episode
from sim.engine import Engine
from detect.l1_access import L1Access
from detect.l2_protocol import L2Protocol
from detect.l3_semantic import L3Semantic
from detect.l4_flow import L4Flow
from detect.l5_cadence import L5Cadence
from detect.l6_physics import L6Physics
from detect.l8_fusion import L8Fusion
from detect.alert import Alert, Severity


@pytest.fixture(scope="module")
def normal():
    return [asyncio.run(Engine(s, 900).run()) for s in (100, 101)]


def detect(layer, normal, name, variant, seed=9, dur=60):
    layer.fit(normal); layer.reset()
    recs = asyncio.run(Engine(seed, 500, [Episode(name, variant, 300, dur)]).run())
    hits = [a for r in recs for a in layer.on_tick(r)]
    return [a for a in hits if 300 <= a.ts < 300 + dur + 20], [a for a in hits if a.ts < 290]


@pytest.mark.parametrize("layer,attack,variant", [
    (L1Access, "cmd_injection", "naive"), (L2Protocol, "fc_abuse", "naive"), (L3Semantic, "setpoint", "naive"),
    (L4Flow, "dos", "naive"), (L4Flow, "dos", "adaptive"), (L5Cadence, "spoof_hmi", "adaptive"),
    (L6Physics, "fdi", "naive"), (L6Physics, "mitm", "naive"), (L1Access, "spoof_hmi", "naive"),
])
def test_layer_detects_its_attack_and_is_quiet_before(normal, layer, attack, variant):
    hits, before = detect(layer(), normal, attack, variant)
    assert hits, f"{layer.__name__} missed {attack}/{variant}"
    assert not before, f"{layer.__name__} false alarms before attack: {[a.rule for a in before][:3]}"


def test_l1_misses_matched_identity_adaptive(normal):          # honest: L1 alone cannot see a perfect spoof
    hits, _ = detect(L1Access(), normal, "cmd_injection", "adaptive"); assert not hits


def test_alerts_explain_what_where_who_why(normal):
    hits, _ = detect(L3Semantic(), normal, "setpoint", "naive")
    a = hits[0]; assert a.src and a.tag and len(a.intent) > 40 and a.mitre_id


def test_l3_hot_reload(normal, tmp_path):
    import shutil, time
    p = tmp_path / "rules.yaml"; shutil.copy("detect/l3_semantic/rules.yaml", p)
    L = L3Semantic(p); L.fit(normal); L.reset()
    p.write_text(p.read_text().replace('["10.0.0.11"]', '["10.0.0.11", "10.0.0.66"]')); import os; os.utime(p, (time.time() + 5, time.time() + 5))
    recs = asyncio.run(Engine(9, 400, [Episode("cmd_injection", "naive", 300, 40)]).run())
    assert not [a for r in recs for a in L.on_tick(r) if a.rule.endswith("unauthorised_writer")]


@given(v=st.integers(0, 2000))
def test_l3_setpoint_band_property(v):
    from sim.register_map import BY_TAG
    r = BY_TAG["SP_PH"]; eng = v / r.scale
    assert (r.lo <= eng <= r.hi) == (650 <= v <= 800)


def test_l8_dedups_flood_into_one_incident():
    f = L8Fusion()
    for t in range(45): f.ingest([Alert(float(t), 4, "L4.rate_cusum", Severity.HIGH, 0.9, None, "10.0.0.66", None, "flood", "T0814")], float(t))
    assert f.next_id == 2
    f.ingest([Alert(46.0, 1, "L1.unknown_host", Severity.HIGH, 0.97, None, "10.0.0.66", None, "x", "T0846")], 46.0)
    inc = f.open[0]; assert len(inc.layers) == 2 and inc.confidence > 0.99 and inc.severity >= Severity.CRITICAL
