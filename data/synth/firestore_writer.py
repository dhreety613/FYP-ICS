"""Store synthetic runs in Firestore (free-tier friendly: batched docs <=500 rows, per-second process
aggregates). Collections: runs/{run_id}; runs/{run_id}/network/{batch}; /process/{batch}; /labels/{episode}.
Credentials: GOOGLE_APPLICATION_CREDENTIALS (never committed). `python -m data.synth.firestore_writer test 401` """
from __future__ import annotations
import hashlib, json, sys
from data.synth.generate import load_run

BATCH = 500


def run_docs(run: dict) -> dict:
    cfg = json.dumps([e.__dict__ for e in run["episodes"]], sort_keys=True)
    rid = f"{run['split']}_{run['seed']}"
    meta = dict(seed=run["seed"], split=run["split"], n_ticks=len(run["recs"]), config_hash=hashlib.sha256(cfg.encode()).hexdigest()[:16],
                mode_plan=[(r.t, r.mode) for i, r in enumerate(run["recs"]) if i == 0 or r.mode != run["recs"][i - 1].mode])
    net = [tx.row() for r in run["recs"] for tx in r.txs]
    proc = [dict(t=r.t, mode=r.mode, label=r.label, **r.observed, **r.actuators) for r in run["recs"]]
    chunk = lambda xs: [xs[i:i + BATCH] for i in range(0, len(xs), BATCH)]
    return dict(id=rid, meta=meta, network=chunk(net), process=chunk(proc), labels=[e.__dict__ for e in run["episodes"]])


def upload(run: dict, db=None, dry=False) -> dict:
    d = run_docs(run); n = 1 + len(d["network"]) + len(d["process"]) + len(d["labels"])
    if dry: return dict(run=d["id"], docs=n)
    if db is None:
        import firebase_admin
        from firebase_admin import firestore
        if not firebase_admin._apps: firebase_admin.initialize_app()
        db = firestore.client()
    ref = db.collection("runs").document(d["id"]); ref.set(d["meta"])
    for i, b in enumerate(d["network"]): ref.collection("network").document(f"{i:05d}").set(dict(rows=b))
    for i, b in enumerate(d["process"]): ref.collection("process").document(f"{i:05d}").set(dict(rows=b))
    for i, e in enumerate(d["labels"]): ref.collection("labels").document(f"{i:03d}").set(e)
    return dict(run=d["id"], docs=n)


if __name__ == "__main__":
    print(upload(load_run(sys.argv[1], int(sys.argv[2])), dry="--dry" in sys.argv))
