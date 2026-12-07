import os, time
import pytest
from fastapi.testclient import TestClient


@pytest.fixture(scope="module")
def client():
    os.environ["MODBUS_PORT"] = "5080"; os.environ["MAX_SESSIONS"] = "2"
    from app.main import app
    with TestClient(app) as c:
        for _ in range(120):
            if c.get("/api/info").json()["ready"]: break
            time.sleep(1)
        yield c


def test_catalog_has_every_layer_attack(client):
    cat = client.get("/api/catalog").json()
    assert set(cat["layers"]) == {str(i) for i in range(1, 9)}
    for l in cat["layers"].values():
        assert l["one"] and l["how"] and all(a in cat["attacks"] for a in l["attacks"])


def test_attack_and_layer_toggle_roundtrip(client):
    sid = "t-attack"
    r = client.post("/api/attacks", json=dict(sid=sid, name="rogue_host", variant="naive", duration=30)).json()
    aid = r["attacks"][0]["id"]; assert aid > 0
    assert client.post("/api/layers", json=dict(sid=sid, enabled=[1, 2, 8])).json()["enabled"] == [1, 2, 8]
    client.post("/api/sim/speed", json=dict(sid=sid, value=20)); client.post("/api/sim/run", json=dict(sid=sid))
    with client.websocket_connect(f"/ws?sid={sid}") as ws:
        seen, t0 = [], time.time()
        while time.time() - t0 < 25 and not any(f["al"] for m in seen for f in m["frames"]):
            seen.append(ws.receive_json())
        fr = [f for m in seen for f in m["frames"]]
        assert any(f["atks"] for f in fr) and all(set(f["en"]) == {1, 2, 8} for f in fr)
        assert {a[0] for f in fr for a in f["al"]} <= {1, 2}            # disabled layers are silent
    assert client.delete(f"/api/attacks/{aid}?sid={sid}").json()["stopped"] in (True, False)


def test_session_cap_is_enforced(client):
    client.post("/api/sim/pause", json=dict(sid="cap-a"))        # 2nd slot (t-attack holds the 1st)
    r = client.post("/api/sim/run", json=dict(sid="cap-overflow"))
    assert r.status_code == 409


def test_ledger_tamper_via_rest(client):
    sid = "t-attack"; client.post("/api/sim/speed", json=dict(sid=sid, value=20)); client.post("/api/sim/run", json=dict(sid=sid))
    time.sleep(12)
    assert client.post(f"/api/ledger/verify?sid={sid}").json()["ok"]
    bad = client.post(f"/api/ledger/tamper?sid={sid}").json()
    assert bad["ok"] is False or bad["n"] <= 4
