import copy
from ledger.chain import Ledger, FileAnchor


def make(n=12, tmp=None):
    L = Ledger(anchor=FileAnchor(tmp) if tmp else None, anchor_every=5)
    for i in range(n): L.append("command", dict(i=i, v=i * 2), ts=float(i))
    return L


def test_intact():
    assert make().check()["ok"]


def test_edit_localised():
    L = make(); L.entries[5].payload["v"] = 999
    r = L.check(); assert (r["ok"], r["index"], r["reason"]) == (False, 5, "content_modified")


def test_delete_and_reorder():
    L = make(); del L.entries[4]
    assert L.check()["reason"] == "sequence_gap_or_reorder"
    L = make(); L.entries[3], L.entries[4] = L.entries[4], L.entries[3]
    assert not L.check()["ok"]


def test_forgery_without_key_detected():
    from ledger.chain import entry_hash
    L = make(); e = L.entries[6]; e.payload["v"] = -1
    e.hash = entry_hash(e.seq, e.ts, e.kind, e.payload, e.prev)       # attacker re-hashes only that entry
    for nxt in L.entries[7:]:
        nxt.prev = L.entries[nxt.seq - 1].hash; nxt.hash = entry_hash(nxt.seq, nxt.ts, nxt.kind, nxt.payload, nxt.prev)
    assert L.check()["reason"] == "bad_signature"


def test_truncation_detected_by_external_anchor(tmp_path):
    L = make(12, str(tmp_path / "a.jsonl"))
    anchors = L.anchor.all(); assert anchors
    L.entries = L.entries[:6]
    assert L.check(anchors)["reason"] == "truncated"
