# Architecture

```
 SCADA/HMI/Historian actors ─┐                         ┌─> L1 Asset & access
 Attacker (naive/adaptive) ──┼─ Modbus/TCP (localhost)─┤   L2 Modbus conformance   ┐
                             ▼                         │   L3 Semantic DPI (YAML)  │
                     ModbusServer ── Soft-PLC (1 s) ───┤   L4 Flow & volumetric    ├─> L8 Fusion ─> Ledger (Ed25519 hash chain)
                             ▲                         │   L5 Cadence              │       │            └─> Firestore anchor
                  Plant ODEs (RK4, 0.1 s)              └─> L6 Physics + twin       │       └─> incidents / MITRE / playbook (simulated)
                  5 stages, 5 modes, noise                 L7 Stacked ML ───────────┘
```
* `sim/` — plant physics (`plant.py`), soft-PLC with interlocks (`plc.py`), register map (single source of truth), Modbus server (`server.py`), engine (`engine.py`). One tick = 1 s PLC scan = 10 RK4 steps; deterministic per seed.
* `net/` — Modbus codec, benign actors (periodic polls; operator writes ride just after an HMI poll), attack library (10 classes × naive/adaptive, MITRE-labelled), schedules.
* `detect/` — L1–L8 (all emit `detect.alert.Alert`); `pipeline.py` wires them.
* `ml/` — features (one streaming code path for training and runtime), training (torch → ONNX), runtime scorer (sklearn + xgboost + onnxruntime only).
* `app/` — FastAPI (`/healthz`, `/api/*`, `/ws`), `live.py` runner (asyncio tasks in the FastAPI lifespan), React/Vite frontend served statically.

Transport: the engine is transport-agnostic. Offline dataset generation calls the server in-process; the live app sends the **same frames over real localhost Modbus/TCP** (`TcpTransport`). A test asserts identical results. Per-request source IP/MAC are carried on an in-process side-channel (a simulated ARP/L2 table) because everything is on loopback; response latency is a simulated function of load, not wall-clock.

Simplifications (deliberate): stages 4–5 flow-through without accumulating buffers; one PLC; one Modbus unit; control loops are on/off hysteresis + time-proportional PID dosing.
