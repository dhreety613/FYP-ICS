# ICS_FYP — Real-Time Multi-Layer Cyber-Attack Detection for a Water-Treatment ICS

Python plant simulator + soft-PLC + Modbus TCP, 8 detection layers (L7 = stacked ML), live Simulink-style UI.
Status: step 1 (scaffold). See `docs/` as layers land. Every number in docs is reproducible from `eval/`.

    pip install -r requirements-dev.txt && pytest -q
    uvicorn app.main:app --port 8000   # GET /healthz
