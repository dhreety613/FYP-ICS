# Layers: what each addresses and why it is defensible

| layer | threat | method | known blind spot (measured, see results.md) |
|---|---|---|---|
| L1 Asset & access | rogue host, IP/MAC spoofing, hijacked session | inventory of IP→{MAC, source-port range, unit ids} learned on normal traffic | perfect identity spoof (matched IP/MAC/port) |
| L2 Modbus conformance | malformed frames, FC 8/43/90 abuse, exception bursts, replayed/injected tids | parses raw MBAP+PDU; per-session tid must be previous+1 | legal frames from a sequenced on-path attacker |
| L3 Semantic DPI | unauthorised writer, writes to sensors, out-of-band / too-fast set-points, register scans, writes in forbidden modes | YAML policy (`detect/l3_semantic/rules.yaml`, hot-reloaded) + register map | in-band, rate-limited set-point drift from the authorised writer |
| L4 Flow | floods incl. slow floods, scans, latency degradation | per-source 5 s windows; EWMA + CUSUM vs learned baseline; unique-register count; latency | very low-rate extra traffic inside an allow-listed flow's own jitter |
| L5 Cadence | injected writes from an allow-listed spoofed host, poll drift, replayed frames | learned poll period/jitter and write-offset-after-poll per host; byte-identical frame detection | attacker that learns and matches poll phase |
| L6 Physics | false data, replay/frozen sensors, actuator–flow inconsistency | invariants + digital twin (same ODE model, driven by wire-observed commands; Luenberger-style correction; two-sided CUSUM on residual, threshold from normal training runs) | attacks whose physical effect stays inside model tolerance; only sensor-side manipulation |
| L7 Stacked ML | unknown / blended attacks | Tier0 KMeans mode → Tier1 {IsolationForest(network), temporal-conv AE(process), XGBoost(supervised, naive attacks only)} → Tier2 logistic regression on **out-of-fold** Tier-1 scores + mode + L1–L6 flags → Tier3 isotonic calibration, threshold = 99th pct of NORMAL calibration set, 2-of-3 windows | weak Tier-0 purity; AE alone is poor on this data |
| L8 Fusion & forensics | alert floods, single-layer false positives, evidence tampering | incidents by time window + shared src/tag; Dempster–Shafer on {attack, unknown} (reduces to noisy-OR); severity escalation when ≥2/≥3 independent layers agree; MITRE ATT&CK for ICS mapping; **simulated** playbooks; Ed25519-signed SHA-256 hash chain, verify() localises edit/delete/reorder/forgery/truncation (external anchor) | ledger key lives in the same process (a real deployment needs an HSM/remote signer) |

L7 training detail: supervised model sees only **naive** attack windows, so adaptive-attack results are on unseen behaviour. All hyper-parameters were fixed before looking at test seeds.
