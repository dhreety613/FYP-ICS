"""Modbus/TCP server over the register bank. `handle()` is transport-agnostic:
called directly (offline / dataset generation) or via a real asyncio TCP
socket (live demo, localhost only). Every handled request yields a Transaction.
"""
from __future__ import annotations
import asyncio, struct
from typing import Callable
from net import modbus as mb
from net.tx import Transaction
from sim.register_map import BY_ADDR, N_REGS, Kind

PLC_IP, PLC_PORT, PLC_UNIT = "10.0.0.1", 502, 1


class ModbusServer:
    def __init__(self, on_write: Callable[[int, int, float], None]):
        self.regs = [0] * N_REGS
        self.on_write = on_write
        self.taps: list[Callable[[Transaction], None]] = []
        self.peer_meta: dict[int, dict] = {}     # local client port -> identity (simulated ARP/L2 side-channel)
        self.load = 0.0                           # requests/s in the current tick, drives latency model

    # -- core ---------------------------------------------------------
    def handle(self, frame: bytes, meta: dict) -> tuple[bytes, Transaction]:
        p = mb.parse(frame)
        resp, exc = self._execute(p, meta["t"])
        lat = self._latency(meta)
        tx = Transaction(
            ts=meta["t"], src_ip=meta["ip"], src_mac=meta["mac"], src_port=meta["port"],
            dst_ip=PLC_IP, dst_port=PLC_PORT, trans_id=p.tid, unit_id=p.unit, fc=p.fc,
            register=p.addr, count=p.count, value_raw=p.values[0] if p.values else -1,
            resp_latency_ms=lat, exception=exc, malformed=p.malformed, nbytes=p.nbytes,
            frame=frame, resp_frame=resp,
        )
        for t in self.taps:
            t(tx)
        return resp, tx

    def _latency(self, meta) -> float:
        rng = meta["rng"]
        return 2.0 + abs(rng.normal(0, 0.4)) + max(0.0, self.load - 30.0) * 0.12

    def _execute(self, p: mb.Parsed, now: float) -> tuple[bytes, int]:
        if p.malformed in ("short_frame", "bad_protocol_id", "length_mismatch", "truncated_pdu", "bytecount_mismatch"):
            return mb.exception_resp(p, 3), 3
        if p.unit != PLC_UNIT:
            return mb.exception_resp(p, 11), 11            # gateway target failed to respond
        fc = p.fc
        if fc == mb.READ_HOLDING:
            if p.count < 1 or p.count > 125:
                return mb.exception_resp(p, 3), 3
            if p.addr < 0 or p.addr + p.count > N_REGS:
                return mb.exception_resp(p, 2), 2
            vals = self.regs[p.addr:p.addr + p.count]
            return mb.build(p.tid, p.unit, fc, bytes([2 * p.count]) + struct.pack(">%dH" % p.count, *vals)), 0
        if fc in (mb.WRITE_SINGLE, mb.WRITE_MULTI):
            for i, v in enumerate(p.values):
                a = p.addr + i
                if a not in BY_ADDR:
                    return mb.exception_resp(p, 2), 2
                r = BY_ADDR[a]
                if r.kind is Kind.ACTUATOR and v not in r.states:
                    return mb.exception_resp(p, 3), 3
            for i, v in enumerate(p.values):
                self.on_write(p.addr + i, v, now)
            body = struct.pack(">HH", p.addr, p.values[0] if fc == mb.WRITE_SINGLE else p.count)
            return mb.build(p.tid, p.unit, fc, body), 0
        if fc == mb.DIAG:
            return mb.build(p.tid, p.unit, fc, struct.pack(">HH", 1, 0)), 0
        if fc == mb.ENCAP:
            return mb.build(p.tid, p.unit, fc, bytes([0x0E, 0x01, 0x01, 0, 0, 1, 0, 8]) + b"ICS_FYPv1"), 0
        return mb.exception_resp(p, 1), 1

    # -- real TCP ------------------------------------------------------
    async def serve(self, host: str, port: int) -> asyncio.AbstractServer:
        async def client(reader: asyncio.StreamReader, writer: asyncio.StreamWriter):
            peer_port = writer.get_extra_info("peername")[1]
            try:
                while True:
                    data = await reader.read(512)      # one frame per write on loopback
                    if not data:
                        break
                    meta = self.peer_meta.get(peer_port)
                    if meta is None:
                        continue
                    resp, _ = self.handle(data, meta)
                    writer.write(resp)
                    await writer.drain()
            except ConnectionError:
                pass
            finally:
                writer.close()
        return await asyncio.start_server(client, host, port)
