"""Water-treatment plant physics (SWaT-inspired, 5 stages).

Continuous ODEs integrated with fixed-step RK4 (dt=0.1 s). Threat addressed:
gives the digital twin (L6) and the attack library a physically consistent
process so false data / actuator abuse produce *real* physical consequences.

State vector x (order = STATES):
 h101  T101 level [mm]        h301 T301 level [mm]     h601 T601 level [mm]
 mv101 valve position 0..1    p101/p301/p501 pump speed 0..1 (actuator lag)
 ph, orp, cond   dosing-line chemistry (AIT201/202/203)
 foul  UF membrane fouling [kPa]
 orp4  post-dechlorination ORP (AIT402)
Mass balance: dh/dt[mm/s] = 1000*(Qin-Qout)[m3/h]/3600/A[m2].
"""
from __future__ import annotations
import math
import numpy as np

STATES = ["h101", "h301", "h601", "mv101", "p101", "p301", "p501", "ph", "orp", "cond", "foul", "orp4"]
IDX = {n: i for i, n in enumerate(STATES)}

# --- design parameters -------------------------------------------------
A101, A301, A601 = 0.5, 0.5, 1.5          # tank areas m2
Q_IN, Q_P101, Q_P301, Q_RO = 2.4, 2.2, 2.0, 1.5  # m3/h at full command
C_DEM = 0.060                              # demand Torricelli coefficient (m3/h per sqrt(mm))
TAU_VALVE, TAU_PUMP = 8.0, 3.0
TAU_CHEM, TAU_ORP4 = 25.0, 20.0
K_FOUL = 4.0e-4                            # kPa/s at full flow
DP0 = 8.0                                  # clean-membrane dP [kPa]

MODE_PARAMS = {  # demand factor, raw inflow factor
    0: dict(demand=1.0, inflow=1.0),   # normal
    1: dict(demand=1.35, inflow=1.0),   # high-demand
    2: dict(demand=0.5, inflow=1.0),   # low-demand
    3: dict(demand=0.9, inflow=1.0),   # backwash (forced)
    4: dict(demand=0.6, inflow=0.8),   # maintenance (RO off)
}


def ph_in(t: float, dist: float) -> float:
    return 7.6 + dist


def derivs(x: np.ndarray, u: dict, env: dict) -> np.ndarray:
    """u: commands in [0,1] (mv101,p101,p301,p501,p201,p202,p203,p403,backwash)
    env: demand, inflow, ph_dist, orp_dist, cond_dist."""
    d = np.zeros_like(x)
    h101, h301, h601, mv, p1, p3, p5, ph, orp, cond, foul, orp4 = x
    q_in = Q_IN * env["inflow"] * mv
    q_p1 = Q_P101 * p1 * (1.0 if h101 > 50 else 0.0)
    q_p3 = Q_P301 * p3 * (1.0 if h301 > 50 else 0.0)
    q_ro = Q_RO * p5 * max(0.55, 1.0 - 0.01 * max(0.0, foul - DP0))
    q_dem = C_DEM * env["demand"] * math.sqrt(max(h601, 0.0))
    d[0] = 1000 * (q_in - q_p1) / 3600 / A101
    d[1] = 1000 * (q_p1 - q_p3) / 3600 / A301
    d[2] = 1000 * (q_ro - q_dem) / 3600 / A601
    d[3] = (u["mv101"] - mv) / TAU_VALVE
    d[4] = (u["p101"] - p1) / TAU_PUMP
    d[5] = (u["p301"] - p3) / TAU_PUMP
    d[6] = (u["p501"] - p5) / TAU_PUMP
    d[7] = (ph_in(0, env["ph_dist"]) - 1.6 * u["p202"] + 0.5 * u["p201"] - ph) / TAU_CHEM
    d[8] = (260.0 + env["orp_dist"] + 190.0 * u["p201"] - 40.0 * u["p202"] * 0 - orp) / TAU_CHEM
    d[9] = (240.0 + env["cond_dist"] + 140.0 * u["p203"] - cond) / TAU_CHEM
    flow_ratio = q_p3 / Q_P301
    d[10] = K_FOUL * flow_ratio - (u["backwash"] * 0.05 * max(foul, 0.0))
    d[11] = (0.62 * orp - 175.0 * u["p403"] * 1.0 - orp4) / TAU_ORP4
    return d


def rk4(x: np.ndarray, u: dict, env: dict, dt: float) -> np.ndarray:
    k1 = derivs(x, u, env)
    k2 = derivs(x + 0.5 * dt * k1, u, env)
    k3 = derivs(x + 0.5 * dt * k2, u, env)
    k4 = derivs(x + dt * k3, u, env)
    return x + dt / 6 * (k1 + 2 * k2 + 2 * k3 + k4)


def initial_state() -> np.ndarray:
    x = np.zeros(len(STATES))
    x[IDX["h101"]], x[IDX["h301"]], x[IDX["h601"]] = 600, 550, 500
    x[IDX["ph"]], x[IDX["orp"]], x[IDX["cond"]] = 7.2, 300, 300
    x[IDX["foul"]], x[IDX["orp4"]] = 2.0, 150
    return x


def measurements(x: np.ndarray, u: dict, env: dict) -> dict[str, float]:
    """True (noise-free) sensor values in engineering units."""
    s = {n: float(x[IDX[n]]) for n in STATES}
    q_in = Q_IN * env["inflow"] * s["mv101"]
    q_p3 = Q_P301 * s["p301"] * (1.0 if s["h301"] > 50 else 0.0)
    q_ro = Q_RO * s["p501"] * max(0.55, 1.0 - 0.01 * max(0.0, s["foul"] - DP0))
    dp = DP0 + s["foul"] * 0.5 + 3.0 * (q_p3 / Q_P301) ** 2
    return {
        "LIT101": s["h101"], "FIT101": q_in, "AIT201": s["ph"], "AIT202": s["orp"],
        "AIT203": s["cond"], "LIT301": s["h301"], "FIT301": q_p3, "DPIT301": dp,
        "AIT402": s["orp4"], "FIT501": q_ro, "AIT503": 4.0 + 0.0009 * s["cond"] * 10 + 0.1 * max(0, s["foul"] - DP0),
        "LIT601": s["h601"],
    }
