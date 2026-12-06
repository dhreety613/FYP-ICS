"""Minimal Modbus/TCP codec (MBAP + PDU). Real wire format, used by actors,
server, and the L2 parser. Threat addressed: L2 must analyse the *bytes*, not
pre-digested fields, so malformed/illegal frames are genuinely detectable."""
from __future__ import annotations
import struct
from dataclasses import dataclass

READ_HOLDING, WRITE_SINGLE, WRITE_MULTI, DIAG, ENCAP = 3, 6, 16, 8, 43
LEGAL_FCS = {READ_HOLDING, WRITE_SINGLE, WRITE_MULTI}


def build(tid: int, unit: int, fc: int, body: bytes = b"", *, length_override: int | None = None, proto: int = 0) -> bytes:
    pdu = bytes([fc]) + body
    ln = len(pdu) + 1 if length_override is None else length_override
    return struct.pack(">HHHB", tid & 0xFFFF, proto, ln, unit) + pdu


def read_req(tid, unit, addr, count, **kw):
    return build(tid, unit, READ_HOLDING, struct.pack(">HH", addr, count), **kw)


def write_req(tid, unit, addr, value, **kw):
    return build(tid, unit, WRITE_SINGLE, struct.pack(">HH", addr, value & 0xFFFF), **kw)


def write_multi_req(tid, unit, addr, values, **kw):
    return build(tid, unit, WRITE_MULTI, struct.pack(">HHB", addr, len(values), 2 * len(values)) + b"".join(struct.pack(">H", v & 0xFFFF) for v in values), **kw)


def diag_req(tid, unit, sub=1, data=0, **kw):
    return build(tid, unit, DIAG, struct.pack(">HH", sub, data), **kw)


def devid_req(tid, unit, **kw):
    return build(tid, unit, ENCAP, bytes([0x0E, 0x01, 0x00]), **kw)


@dataclass
class Parsed:
    tid: int = 0
    proto: int = 0
    length: int = 0
    unit: int = 0
    fc: int = 0
    addr: int = -1
    count: int = 0
    values: tuple = ()
    nbytes: int = 0
    malformed: str = ""          # "" if well-formed
    is_exception: bool = False
    exc_code: int = 0


def parse(frame: bytes) -> Parsed:
    p = Parsed(nbytes=len(frame))
    if len(frame) < 8:
        p.malformed = "short_frame"
        return p
    p.tid, p.proto, p.length, p.unit = struct.unpack(">HHHB", frame[:7])
    p.fc = frame[7]
    body = frame[8:]
    if p.proto != 0:
        p.malformed = "bad_protocol_id"
    elif p.length != len(frame) - 6:
        p.malformed = "length_mismatch"
    if p.fc & 0x80:
        p.is_exception, p.fc = True, p.fc & 0x7F
        p.exc_code = body[0] if body else 0
        return p
    try:
        if p.fc in (READ_HOLDING, WRITE_SINGLE):
            p.addr, x = struct.unpack(">HH", body[:4])
            if p.fc == READ_HOLDING:
                p.count = x
            else:
                p.count, p.values = 1, (x,)
        elif p.fc == WRITE_MULTI:
            p.addr, p.count, bc = struct.unpack(">HHB", body[:5])
            p.values = struct.unpack(">%dH" % p.count, body[5:5 + 2 * p.count])
            if bc != 2 * p.count:
                p.malformed = p.malformed or "bytecount_mismatch"
    except struct.error:
        p.malformed = p.malformed or "truncated_pdu"
    return p


def exception_resp(req: Parsed, code: int) -> bytes:
    return build(req.tid, req.unit, req.fc | 0x80, bytes([code]))
