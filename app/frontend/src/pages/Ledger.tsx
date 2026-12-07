import { useEffect, useState } from "react";
import { Framed } from "../components";
import { send, useStore } from "../store";

export default function Ledger() {
  const meta = useStore((s) => s.meta); const [d, setD] = useState<any>(null); const conn = useStore((s) => s.conn);
  const load = () => { const idx = meta.ledger?.index; fetch(`/api/ledger?limit=10${idx != null ? `&start=${Math.max(0, idx - 4)}` : ""}`).then((r) => r.json()).then(setD).catch(() => 0); };
  useEffect(() => { load(); const t = setInterval(load, 3000); return () => clearInterval(t); }, [meta.ledger?.index]);
  const L = meta.ledger || {};
  return (<div className="page"><Framed title="Tamper-evident ledger" right={<div className="row2"><button className="pill" onClick={load}>Verify now</button><button className="pill danger" onClick={() => { send({ cmd: "tamper" }); setTimeout(load, 1500); }}>Tamper (demo)</button><button className="pill ghost" onClick={() => { send({ cmd: "repair" }); setTimeout(load, 1500); }}>Restore</button></div>}>
    <div className="row2"><span className={`sev ${L.ok ? "" : "CRITICAL"}`} style={{ fontSize: 14, padding: "4px 12px", background: L.ok ? "#3AA6A0" : undefined }}>{L.ok ? "INTACT" : "COMPROMISED"}</span><span className="mono">{L.detail}</span></div>
    {conn === "replay" && <p className="muted">Replay mode: ledger shown is from the live server, tamper controls need a live connection.</p>}
    <div className="muted" style={{ margin: "8px 0" }}>Entries {d?.total ?? "-"} · external anchor: <b>{d?.anchor === "FirestoreAnchor" ? "Firestore" : d?.anchor === "FileAnchor" ? "local file (Firestore not configured; lost on restart)" : d?.anchor ?? "-"}</b> · each entry: SHA-256(seq|ts|kind|payload|prev) signed with Ed25519</div>
    <div className="chain">{(d?.entries || []).map((e: any, i: number) => <div key={e.seq} style={{ display: "flex" }}><div className={`blkc ${L.index === e.seq ? "bad" : ""}`}><b>#{e.seq} · {e.kind}</b><div>hash {e.hash}…</div><div>prev {e.prev}…</div><div style={{ color: "#6B7680" }}>{JSON.stringify(e.payload).slice(0, 70)}</div>{L.index === e.seq && <div style={{ color: "#D0574E", fontWeight: 700 }}>FIRST BROKEN BLOCK: {L.reason}</div>}</div>{i < (d.entries.length - 1) && <span className="arrow">→</span>}</div>)}</div>
  </Framed></div>);
}
