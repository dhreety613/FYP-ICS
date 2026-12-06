"""Single source of truth for the plant's Modbus register map.

Threat addressed: every detector layer (L1-L8) derives its notion of "legal"
from this table (safe bands, writability, rate limits), so there is exactly
one place to audit what the plant exposes.
Addressing: holding registers (FC3/FC6/FC16) for all points; 16-bit unsigned,
engineering value = raw / scale.
"""
from __future__ import annotations
from dataclasses import dataclass
from enum import Enum


class Kind(str, Enum):
    SENSOR = "SENSOR"        # read-only from the network
    ACTUATOR = "ACTUATOR"    # discrete command written by PLC (HMI may override in manual)
    SETPOINT = "SETPOINT"    # operator-writable


@dataclass(frozen=True)
class Reg:
    tag: str
    addr: int
    kind: Kind
    unit: str
    scale: float                      # raw = round(eng * scale)
    lo: float                         # safe band (engineering units)
    hi: float
    stage: str
    desc: str
    states: tuple[int, ...] = ()      # allowed discrete values (empty = continuous)
    max_rate: float | None = None     # max |d eng|/s for SETPOINT/ACTUATOR, None = n/a

    def to_raw(self, eng: float) -> int:
        return max(0, min(65535, int(round(eng * self.scale))))

    def to_eng(self, raw: int) -> float:
        return raw / self.scale


def _s(tag, addr, unit, scale, lo, hi, stage, desc):
    return Reg(tag, addr, Kind.SENSOR, unit, scale, lo, hi, stage, desc)


def _a(tag, addr, stage, desc, states=(0, 1, 2)):
    # 0=off/closed, 1=on/open, 2=auto(PLC controlled)
    return Reg(tag, addr, Kind.ACTUATOR, "state", 1, 0, max(states), stage, desc, states=states)


def _sp(tag, addr, unit, scale, lo, hi, stage, desc, max_rate):
    return Reg(tag, addr, Kind.SETPOINT, unit, scale, lo, hi, stage, desc, max_rate=max_rate)


REGISTERS: tuple[Reg, ...] = (
    # P1 raw water intake
    _s("LIT101", 0, "mm", 1, 200, 1000, "P1", "Raw water tank T101 level"),
    _s("FIT101", 1, "m3/h", 100, 0, 5, "P1", "Inlet flow"),
    _a("MV101", 2, "P1", "Inlet motorised valve", (0, 1, 2)),
    _a("P101", 3, "P1", "Raw water pump", (0, 1, 2)),
    # P2 chemical dosing
    _s("AIT201", 4, "pH", 100, 6.0, 8.5, "P2", "pH"),
    _s("AIT202", 5, "mV", 1, 150, 450, "P2", "ORP"),
    _s("AIT203", 6, "uS/cm", 10, 200, 400, "P2", "Conductivity"),
    _a("P201", 7, "P2", "NaOCl dosing pump", (0, 1, 2)),
    _a("P202", 8, "P2", "HCl dosing pump", (0, 1, 2)),
    _a("P203", 9, "P2", "NaCl dosing pump", (0, 1, 2)),
    _sp("SP_PH", 10, "pH", 100, 6.5, 8.0, "P2", "pH set-point", 0.05),
    _sp("SP_ORP", 11, "mV", 1, 200, 400, "P2", "ORP set-point", 5.0),
    # P3 ultrafiltration
    _s("LIT301", 12, "mm", 1, 200, 1000, "P3", "UF feed tank T301 level"),
    _s("FIT301", 13, "m3/h", 100, 0, 5, "P3", "UF feed flow"),
    _s("DPIT301", 14, "kPa", 10, 0, 40, "P3", "UF differential pressure (fouling)"),
    _a("P301", 15, "P3", "UF feed pump", (0, 1, 2)),
    _a("MV301", 16, "P3", "Backwash valve", (0, 1, 2)),
    # P4 dechlorination
    _s("AIT402", 17, "mV", 1, 100, 300, "P4", "Post-dechlorination ORP"),
    _a("UV401", 18, "P4", "UV unit", (0, 1)),
    _a("P403", 19, "P4", "NaHSO3 dosing pump", (0, 1, 2)),
    # P5 reverse osmosis
    _s("FIT501", 20, "m3/h", 100, 0, 4, "P5", "RO permeate flow"),
    _s("AIT503", 21, "uS/cm", 10, 0, 50, "P5", "Permeate conductivity"),
    _s("LIT601", 22, "mm", 1, 100, 900, "P5", "Product tank T601 level"),
    _a("P501", 23, "P5", "RO high-pressure pump", (0, 1, 2)),
    # Process mode (0 normal,1 high-demand,2 low-demand,3 backwash,4 maintenance)
    _sp("MODE", 24, "enum", 1, 0, 4, "ALL", "Operating mode request", 1.0),
)

BY_TAG = {r.tag: r for r in REGISTERS}
BY_ADDR = {r.addr: r for r in REGISTERS}
assert len(BY_TAG) == len(REGISTERS) == len(BY_ADDR), "duplicate tag/addr"

MODES = {0: "normal", 1: "high-demand", 2: "low-demand", 3: "backwash", 4: "maintenance"}
N_REGS = max(BY_ADDR) + 1
