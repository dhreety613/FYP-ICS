import asyncio, numpy as np
from net import modbus as mb
from sim.engine import Engine, TcpTransport
from net.attacks.schedule import make_schedule, Episode


def test_codec_roundtrip():
    p = mb.parse(mb.write_req(7, 1, 10, 720)); assert (p.tid, p.fc, p.addr, p.values, p.malformed) == (7, 6, 10, (720,), "")
    assert mb.parse(mb.read_req(1, 1, 0, 5, length_override=3)).malformed == "length_mismatch"
    assert mb.parse(mb.diag_req(1, 1)).fc == 8


def test_schedule_covers_all_combos():
    eps, dur = make_schedule(1); assert len(eps) == 20 and len({(e.name, e.variant) for e in eps}) == 20
    assert all(a.start + a.dur < b.start for a, b in zip(eps, eps[1:]))


def test_attacks_are_labelled():
    eps = [Episode("cmd_injection", "naive", 50, 40), Episode("recon", "adaptive", 150, 40)]
    recs = asyncio.run(Engine(2, 260, eps).run())
    lab = {(tx.attack_class, tx.variant) for r in recs for tx in r.txs if tx.label}
    assert ("cmd_injection", "naive") in lab and ("recon", "adaptive") in lab
    assert all(tx.label == 0 for r in recs[:40] for tx in r.txs)


def test_real_tcp_transport_matches_direct():
    async def go():
        e = Engine(4, 30); srv = await e.server.serve("127.0.0.1", 5097)
        e.transport = TcpTransport(e.server, "127.0.0.1", 5097)
        recs = await e.run(30); await e.transport.close(); srv.close(); return recs
    tcp = asyncio.run(go()); direct = asyncio.run(Engine(4, 30).run(30))
    assert [r.observed["LIT101"] for r in tcp] == [r.observed["LIT101"] for r in direct]
