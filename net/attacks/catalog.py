"""UI attack catalog: what each layer page offers (single source of truth for the front-end dropdowns)."""
P = lambda k, label, lo, hi, d, step=1: dict(k=k, label=label, min=lo, max=hi, default=d, step=step)
POWER = [P("duration", "Duration (s)", 20, 300, 90, 5), P("delay", "Start delay (s)", 0, 300, 0, 5)]
CATALOG = {
    "rogue_host": dict(label="Rogue host joins network", cls="rogue_host", variants=["naive"], targets=[], params=[P("rate", "Reads / s", 1, 10, 1)], mitre="T0846"),
    "spoof_hmi": dict(label="IP/MAC spoof of HMI", cls="spoof_hmi", variants=["naive", "adaptive"], targets=["P201", "P301", "P501"], params=[], mitre="T0830"),
    "malformed_frame": dict(label="Malformed Modbus frame", cls="malformed_frame", variants=["naive", "adaptive"], targets=[], params=[], mitre="T0814"),
    "illegal_fc": dict(label="Illegal function code (FC 8 / FC 43)", cls="illegal_fc", variants=["naive", "adaptive"], targets=[], params=[P("fc", "Function code (8 or 43)", 8, 43, 8, 35)], mitre="T0816"),
    "replay": dict(label="Replay of captured commands (tx-ID replay)", cls="replay", variants=["naive", "adaptive"], targets=[], params=[], mitre="T0831"),
    "cmd_injection": dict(label="Unauthorised command injection", cls="cmd_injection", variants=["naive", "adaptive"], targets=["P101", "MV101", "P301"], params=[], mitre="T0855"),
    "sensor_write": dict(label="Sensor-register write (FDI over the wire)", cls="sensor_write", variants=["naive", "adaptive"], targets=["LIT101", "AIT201", "LIT601"], params=[P("magnitude", "Value written (eng. units)", 0, 1000, 200, 1)], mitre="T0856"),
    "setpoint": dict(label="Out-of-band set-point", cls="setpoint", variants=["naive", "adaptive"], targets=["SP_PH", "SP_ORP"], params=[P("magnitude", "Set-point value", 0, 600, 6.0, 0.1)], mitre="T0836"),
    "setpoint_rate": dict(label="Set-point rate-of-change abuse", cls="setpoint_rate", variants=["naive", "adaptive"], targets=["SP_PH", "SP_ORP"], params=[], mitre="T0836"),
    "recon": dict(label="Recon / register scan (unmapped reads)", cls="recon", variants=["naive", "adaptive"], targets=[], params=[P("rate", "Reads / s (naive)", 5, 100, 40, 5)], mitre="T0846"),
    "dos": dict(label="Request flood (DoS)", cls="dos", variants=["naive"], targets=[], params=[P("rate", "Requests / s", 20, 400, 220, 10)], mitre="T0814"),
    "dos_low": dict(label="Low-rate flood under threshold", cls="dos", variants=["adaptive"], targets=[], params=[P("rate", "Extra requests / s", 1, 10, 2, 1)], mitre="T0814"),
    "off_cadence": dict(label="Off-cadence injection from spoofed HMI IP", cls="spoof_hmi", variants=["adaptive"], targets=["P201", "P301", "P501"], params=[], mitre="T0830"),
    "stealth_bias": dict(label="Stealth in-band sensor manipulation", cls="stealth_bias", variants=["naive", "adaptive"], targets=["AIT201", "LIT101", "LIT601"], params=[], mitre="T0832"),
    "fdi": dict(label="False data injection (slow ramp when adaptive)", cls="fdi", variants=["adaptive", "naive"], targets=["LIT101", "AIT201", "LIT601"], params=[], mitre="T0856"),
    "mitm": dict(label="MITM response tampering", cls="mitm", variants=["naive", "adaptive"], targets=[], params=[], mitre="T0830"),
    "stealth_hmi": dict(label="Stealth manipulation from compromised HMI", cls="stealth_hmi", variants=["adaptive", "naive"], targets=[], params=[], mitre="T0836"),
    "mode_confusion": dict(label="Operating-mode-change confusion", cls="mode_confusion", variants=["naive", "adaptive"], targets=[], params=[], mitre="T0858"),
    "campaign": dict(label="Multi-stage campaign (recon → spoof → FDI)", cls="campaign", variants=["adaptive"], targets=[], params=[], mitre="T0846/T0830/T0856"),
    "ledger_tamper": dict(label="Ledger tamper attempt", cls="ledger_tamper", variants=["naive"], targets=[], params=[], mitre="T0872", no_duration=True),
}
LAYER_ATTACKS = {
    1: ["rogue_host", "spoof_hmi"], 2: ["malformed_frame", "illegal_fc", "replay"],
    3: ["cmd_injection", "sensor_write", "setpoint", "setpoint_rate", "recon"], 4: ["dos", "dos_low", "recon"],
    5: ["replay", "off_cadence"], 6: ["stealth_bias", "fdi", "mitm"],
    7: ["stealth_hmi", "fdi", "mode_confusion", "cmd_injection", "stealth_bias", "mitm"], 8: ["campaign", "ledger_tamper"],
}
LAYER_INFO = {
    1: ("Access Control", "Blocks unknown devices and IP/MAC spoofing of trusted hosts.", "Learns each host's IP→MAC binding, session ports and unit ids from normal traffic; anything else is an alert."),
    2: ("Protocol Conformance", "Rejects malformed Modbus frames, illegal function codes, bad transaction IDs.", "Parses the raw MBAP/PDU bytes; function codes outside {3,6,16}, length mismatches and non-sequential transaction IDs are violations."),
    3: ("Semantic DPI", "Rule checks on what each command does: who writes what, and is it safe.", "YAML policy checks writer allow-list, sensor-register writes, set-point bands and rates, unmapped reads and forbidden modes."),
    4: ("Flow & Volumetric", "Detects floods, slow DoS and scanning from traffic volume patterns.", "Per-source 5 s windows; EWMA + CUSUM against the learned rate catches fast and slow floods; distinct-register counts catch scans."),
    5: ("Cadence Fingerprint", "Flags commands that break the normal timing rhythm of the HMI/PLC.", "Learns each host's poll period and where its writes sit relative to its polls; off-cadence writes and byte-identical frames are flagged."),
    6: ("Physics & Digital Twin", "Compares the plant to its physics model; catches spoofed or stealthy changes.", "A twin driven by the commanded actuators predicts every sensor; a two-sided CUSUM on measured − predicted flags inconsistencies; invariants name the violated relation."),
    7: ("Stacked ML", "Mode model + 3 detectors + meta-learner score the overall attack probability.", "Tier 0 clusters the operating mode; IsolationForest (network), temporal-conv AE (process) and XGBoost score each window; a meta-learner, calibration and a 2-of-3 rule decide."),
    8: ("Fusion & Forensics", "Merges alerts into incidents, maps MITRE ATT&CK, writes a tamper-proof log.", "Groups alerts by time and source/tag, fuses confidences (noisy-OR), escalates on independent agreement, signs every event into a hash-chain ledger."),
}
def as_json():
    return dict(attacks=CATALOG, layers={str(k): dict(name=LAYER_INFO[k][0], one=LAYER_INFO[k][1], how=LAYER_INFO[k][2], attacks=LAYER_ATTACKS[k]) for k in LAYER_INFO}, common=POWER)
