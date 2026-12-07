# ICS_FYP — Real-Time Multi-Layer Cyber-Attack Detection for a Water-Treatment ICS

A Python plant simulator (RK4 physics, soft-PLC with interlocks, real Modbus/TCP on localhost) attacked by 10 labelled attack classes (naive + adaptive), watched by **8 detection layers** (L7 = stacked ML: IsolationForest + temporal-conv AE + XGBoost → logistic meta-learner → isotonic calibration), with a Simulink-style live UI (block diagram + scopes + P&ID) and a tamper-evident Ed25519 hash-chain ledger.

* Live demo: see the Render service **ICS_FYP** (URL in the deploy section below once created).
* Results (all numbers reproducible, real vs synthetic stated): [`docs/results.md`](docs/results.md) · design: [`docs/architecture.md`](docs/architecture.md), [`docs/layers.md`](docs/layers.md), [`docs/threat_model.md`](docs/threat_model.md) · data: [`data/SOURCES.md`](data/SOURCES.md)

## Dashboard
Ten pages (Overview, Plant Simulation, Network, Detection Layers, Stacked ML, Incidents, Ledger, Evaluation, Datasets, Presentation Mode). If the server is still waking up, the UI replays a recorded scenario (`app/frontend/public/scenario.json`, regenerate with `python -m app.record_scenario`) and switches to live data when the WebSocket delivers. Style: dark navy + teal tokens in `app/frontend/src/theme.css`; the reference mock-up is not part of the repo (`docs/ui/reference.jpg`, gitignored), so the palette was implemented from the written spec.

## Run
```bash
pip install -r requirements-dev.txt && pytest -q          # 34 tests
cd app/frontend && npm ci && npm run build && cd ../..    # UI
uvicorn app.main:app --port 8000                          # http://localhost:8000
```
## Reproduce the results
```bash
pip install -r requirements-train.txt
python -m data.synth.generate     # 19 runs, disjoint seeds (data/cache, git-ignored)
python -m ml.train_stack          # trains L7, exports ONNX/joblib to ml/artifacts
python -m eval.evaluate           # synthetic benchmark + ablations
python -m data.download batadal && python -m eval.batadal_eval   # real data
python -m eval.report             # docs/results.md + plots
```
## Honest status
* Real-dataset evidence is limited to BATADAL (process view). HAI/SWaT/WADI and public Modbus network datasets were **not** used (`data/SOURCES.md`).
* The synthetic benchmark's adaptive attackers were designed by us against our own layers; treat the numbers as a stress test of the architecture, not real-world detection rates.
* Firestore dataset storage and ledger anchoring are implemented but were only unit-tested against stubs/dry-run in this build (no Firebase credentials supplied); the ledger falls back to a local anchor file.
* UI was build-tested and its WebSocket feed verified, but not visually inspected in a browser by the author tooling.
