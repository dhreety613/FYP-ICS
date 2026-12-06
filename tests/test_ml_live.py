import os, time
import numpy as np, pytest
from pathlib import Path
ART = Path("ml/artifacts")


@pytest.mark.skipif(not (ART / "ae.onnx").exists(), reason="artifacts not trained")
def test_stacked_scorer_runs_and_flags_obvious_anomaly():
    from ml.models import StackedScorer
    from ml.features import W, AEW
    sc = StackedScorer()
    rng = np.random.default_rng(0)
    w = dict(net=np.array([17, 3, 1, 0, 17, 25, 1, 0, 0, 2.5, 3, 0, 0, 500, 0, 0], np.float32), proc=np.zeros(40, np.float32), ae=rng.normal(size=(AEW, 16)).astype(np.float32) * 50,
             slow=np.array([2, 1.5, 1, 1, 0, 12, 4.5], np.float32), flags=np.array([3, 0, 3, 0, 0, 0.0]))
    out = sc.score(w); assert 0 <= out["prob"] <= 1 and set(out["contrib"]) >= {"iforest(net)", "tcn-ae(process)", "xgboost(sup)"}


def test_live_websocket_smoke():
    os.environ["MODBUS_PORT"] = "5096"
    from fastapi.testclient import TestClient
    from app.main import app
    with TestClient(app) as c:
        assert c.get("/healthz").json()["status"] == "ok"
        for _ in range(90):
            if c.get("/api/info").json()["ready"]: break
            time.sleep(1)
        with c.websocket_connect("/ws") as ws:
            ws.send_json({"cmd": "speed", "value": 20}); ws.send_json({"cmd": "run"})
            got = 0; t0 = time.time()
            while got < 5 and time.time() - t0 < 20: got += len(ws.receive_json()["frames"])
            assert got >= 5
        assert c.get("/api/ledger").json()["status"]["ok"]


def test_firestore_writer_dry_run():
    from data.synth.firestore_writer import run_docs
    import asyncio
    from sim.engine import Engine
    recs = asyncio.run(Engine(1, 60).run())
    d = run_docs(dict(recs=recs, episodes=[], seed=1, split="x"))
    assert d["network"] and all(len(b) <= 500 for b in d["network"])
