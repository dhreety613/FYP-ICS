"""Tamper-evident forensic ledger: append-only SHA-256 hash chain, every entry Ed25519-signed.
Threat: an intruder (or insider) editing/deleting/re-ordering/forging the record of control commands,
alerts and incidents. verify() localises the first bad entry and names the failure mode.
Chain heads are periodically anchored to an external witness (Firestore, or a local file fallback)."""
from __future__ import annotations
import base64, hashlib, json, os, time
from dataclasses import dataclass
from pathlib import Path
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey

GENESIS = "0" * 64


def _canon(o) -> str: return json.dumps(o, sort_keys=True, separators=(",", ":"), default=str)


def entry_hash(seq, ts, kind, payload, prev) -> str:
    return hashlib.sha256(f"{seq}|{ts:.6f}|{kind}|{_canon(payload)}|{prev}".encode()).hexdigest()


@dataclass
class Entry:
    seq: int; ts: float; kind: str; payload: dict; prev: str; hash: str; sig: str

    def to_dict(self): return self.__dict__.copy()


class FileAnchor:
    """Local witness (used when Firestore credentials are absent)."""
    def __init__(self, path="ledger_anchors.jsonl"):
        self.path = Path(path); self.path.parent.mkdir(parents=True, exist_ok=True)
    def put(self, seq: int, head: str, ts: float):
        with open(self.path, "a") as f: f.write(json.dumps(dict(seq=seq, head=head, ts=ts)) + "\n")
    def all(self):
        return [json.loads(l) for l in self.path.read_text().splitlines()] if self.path.exists() else []


class FirestoreAnchor:
    """External witness in Firestore: collection ledger_anchors/{seq}. Needs GOOGLE_APPLICATION_CREDENTIALS."""
    def __init__(self, project=None, label="default"):
        self.label = label
        import firebase_admin
        from firebase_admin import firestore
        if not firebase_admin._apps: firebase_admin.initialize_app(options={"projectId": project} if project else None)
        self.db = firestore.client()
    def _col(self): return self.db.collection("ledger_anchors").document(self.label).collection("heads")
    def put(self, seq, head, ts): self._col().document(f"{seq:09d}").set(dict(seq=seq, head=head, ts=ts))
    def all(self): return [d.to_dict() for d in self._col().order_by("seq").stream()]


def default_anchor(label: str = "default"):
    """One anchor namespace per ledger (per browser session) so concurrent sessions/restarts never share witnesses."""
    if os.getenv("GOOGLE_APPLICATION_CREDENTIALS") and Path(os.environ["GOOGLE_APPLICATION_CREDENTIALS"]).exists():
        try: return FirestoreAnchor(os.getenv("FIRESTORE_PROJECT"), label)
        except Exception: pass
    import tempfile
    return FileAnchor(Path(os.getenv("LEDGER_ANCHOR_DIR", tempfile.gettempdir())) / "ics_fyp_anchors" / f"{label}.jsonl")


class Ledger:
    def __init__(self, key: Ed25519PrivateKey | None = None, anchor=None, anchor_every=50):
        self.key = key or Ed25519PrivateKey.generate()
        self.pub = self.key.public_key(); self.anchor, self.anchor_every = anchor, anchor_every
        self.entries: list[Entry] = []

    @property
    def head(self) -> str: return self.entries[-1].hash if self.entries else GENESIS

    def append(self, kind: str, payload: dict, ts: float | None = None) -> Entry:
        ts = time.time() if ts is None else ts
        seq, prev = len(self.entries), self.head
        h = entry_hash(seq, ts, kind, payload, prev)
        e = Entry(seq, ts, kind, payload, prev, h, base64.b64encode(self.key.sign(h.encode())).decode())
        self.entries.append(e)
        if self.anchor and (seq + 1) % self.anchor_every == 0: self.anchor.put(seq, h, ts)
        return e

    @staticmethod
    def verify(entries: list[Entry], pub: Ed25519PublicKey, anchors: list[dict] | None = None) -> dict:
        prev = GENESIS
        for i, e in enumerate(entries):
            if e.seq != i: return dict(ok=False, index=i, reason="sequence_gap_or_reorder", detail=f"expected seq {i}, found {e.seq}: entry deleted or re-ordered")
            if e.prev != prev: return dict(ok=False, index=i, reason="broken_link", detail="prev-hash does not match previous entry: entry removed/reordered/inserted")
            if entry_hash(e.seq, e.ts, e.kind, e.payload, e.prev) != e.hash: return dict(ok=False, index=i, reason="content_modified", detail="entry content does not match its hash: edited")
            try: pub.verify(base64.b64decode(e.sig), e.hash.encode())
            except Exception: return dict(ok=False, index=i, reason="bad_signature", detail="hash is consistent but signature is invalid: forged entry (attacker re-hashed the chain without the signing key)")
            prev = e.hash
        for a in anchors or []:
            if a["seq"] >= len(entries): return dict(ok=False, index=len(entries), reason="truncated", detail=f"external anchor at seq {a['seq']} but chain ends at {len(entries) - 1}: tail deleted")
            if entries[a["seq"]].hash != a["head"]: return dict(ok=False, index=a["seq"], reason="anchor_mismatch", detail="chain disagrees with the externally witnessed head: history rewritten")
        return dict(ok=True, index=None, reason="intact", detail=f"{len(entries)} entries verified")

    def check(self, anchors=None) -> dict:
        return self.verify(self.entries, self.pub, anchors if anchors is not None else (self.anchor.all() if self.anchor else None))
