import { useEffect, useMemo, useState } from "react";
import ReactFlow, { Background, Controls, Handle, Position, MarkerType } from "reactflow";
import { useLive } from "./useLive";
import Scope from "./Scope";
import PID from "./PID";

const STAGES: any = {
  P1: { title: "P1 Raw water", sig: ["LIT101", "FIT101"], act: ["MV101", "P101"] },
  P2: { title: "P2 Chem dosing", sig: ["AIT201", "AIT202", "AIT203"], act: ["P201", "P202", "P203", "SP_PH", "SP_ORP"] },
  P3: { title: "P3 Ultrafiltration", sig: ["LIT301", "FIT301", "DPIT301"], act: ["P301", "MV301"] },
  P4: { title: "P4 Dechlorination", sig: ["AIT402"], act: ["UV401", "P403"] },
  P5: { title: "P5 Reverse osmosis", sig: ["FIT501", "AIT503", "LIT601"], act: ["P501"] },
};
const LAYERS: any = { 1: "Asset & access", 2: "Modbus conformance", 3: "Semantic DPI", 4: "Flow & volumetric", 5: "Cadence", 6: "Physics + twin", 7: "Stacked ML", 8: "Fusion & response" };

function Block({ data }: any) {
  return (
    <div className={`blk ${data.cls || ""} ${data.alarm ? "alarm" : ""}`}>
      <Handle type="target" position={Position.Left} id="l" />
      <Handle type="target" position={Position.Top} id="t" />
      <Handle type="source" position={Position.Right} id="r" />
      <Handle type="source" position={Position.Bottom} id="b" />
      <Handle type="source" position={Position.Left} id="ls" style={{ top: "75%" }} />
      <Handle type="target" position={Position.Right} id="rt" style={{ top: "75%" }} />
      <div className="blk-t">{data.title}</div>
      {data.lines?.map((l: string, i: number) => <div key={i} className="blk-l">{l}</div>)}
    </div>
  );
}
const nodeTypes = { blk: Block };

export default function App() {
  const L = useLive();
  const [info, setInfo] = useState<any>(null);
  const [tab, setTab] = useState<"blocks" | "pid">("blocks");
  const [scope, setScope] = useState<{ signals: string[]; title: string } | null>(null);
  const [atk, setAtk] = useState("cmd_injection"); const [variant, setVariant] = useState("naive");
  useEffect(() => { const f = () => fetch("/api/info").then((r) => r.json()).then((j) => { setInfo(j); if (!j.ready) setTimeout(f, 2000); }).catch(() => setTimeout(f, 2000)); f(); }, []);

  const f = L.hist.current[L.hist.current.length - 1];
  const o = f?.obs || {}, a = f?.act || {}, layers = f?.layers || {};
  const band = (t: string) => { const r = info?.registers?.find((x: any) => x.tag === t); return r ? [r.lo, r.hi] : [0, 1]; };
  const norm = (t: string) => { const [lo, hi] = band(t); const v = o[t] ?? a[t] ?? 0; return Math.max(0, Math.min(1, (v - lo) / (hi - lo))); };

  const { nodes, edges } = useMemo(() => {
    const N: any[] = [], E: any[] = [];
    const add = (id: string, x: number, y: number, data: any) => N.push({ id, type: "blk", position: { x, y }, data, draggable: true });
    const line = (t: string) => `${t} ${o[t] !== undefined ? (+o[t]).toFixed(2) : a[t] ?? "-"}`;
    add("ATK", 0, 10, { title: "ATTACKER", cls: "atk", alarm: !!f?.attack && f.attack !== "normal", lines: [f?.attack && f.attack !== "normal" ? `${f.attack}/${f.variant}` : "idle"], signals: [] });
    add("SCADA", 0, 130, { title: "SCADA poller", cls: "cli", lines: ["FC3 @1 s"], signals: [] });
    add("HMI", 0, 250, { title: "HMI / operator", cls: "cli", lines: [`SP_PH ${f?.sp?.SP_PH ?? "-"}`, `SP_ORP ${f?.sp?.SP_ORP ?? "-"}`], signals: ["SP_PH", "SP_ORP"] });
    add("PLC", 250, 130, { title: "Soft-PLC (1 s scan)", cls: "plc", lines: [`mode ${f?.mode ?? "-"}`, `${f?.ntx ?? 0} req/s`], signals: [] });
    Object.entries(STAGES).forEach(([k, s]: any, i) => {
      add(k, 520, -70 + i * 112, { title: s.title, cls: "plant", lines: s.sig.map(line), signals: s.sig.concat(s.act) });
      E.push({ id: `${k}-s`, source: k, sourceHandle: "ls", target: "PLC", targetHandle: "rt", animated: true, data: { signals: s.sig, title: `${s.title} sensors` }, style: { stroke: `hsl(${190 + 40 * norm(s.sig[0])},90%,${45 + 15 * norm(s.sig[0])}%)`, strokeWidth: 1.5 + 3 * norm(s.sig[0]) }, markerEnd: { type: MarkerType.ArrowClosed } });
      E.push({ id: `${k}-a`, source: "PLC", sourceHandle: "r", target: k, targetHandle: "l", data: { signals: s.act, title: `${s.title} actuators` }, style: { stroke: s.act.some((t: string) => a[t] === 1) ? "#43e08a" : "#4b5b66", strokeWidth: 2 }, markerEnd: { type: MarkerType.ArrowClosed } });
    });
    const atkOn = !!f?.attack && f.attack !== "normal";
    E.push({ id: "e-atk", source: "ATK", target: "PLC", targetHandle: "l", animated: atkOn, data: { signals: [], title: "Attacker → PLC (Modbus)" }, style: { stroke: atkOn ? "#ff3b3b" : "#444", strokeWidth: atkOn ? 3 : 1 }, markerEnd: { type: MarkerType.ArrowClosed } });
    E.push({ id: "e-scada", source: "SCADA", target: "PLC", targetHandle: "l", animated: true, data: { signals: [], title: "SCADA poll" }, style: { stroke: "#6aa0ff" }, markerEnd: { type: MarkerType.ArrowClosed } });
    E.push({ id: "e-hmi", source: "HMI", target: "PLC", targetHandle: "l", data: { signals: ["SP_PH", "SP_ORP"], title: "HMI set-points" }, style: { stroke: "#6aa0ff" }, markerEnd: { type: MarkerType.ArrowClosed } });
    add("TAP", 250, 330, { title: "Modbus tap (frames+process)", cls: "tap", lines: ["real Modbus/TCP, localhost"], signals: [] });
    E.push({ id: "e-tap", source: "PLC", sourceHandle: "b", target: "TAP", targetHandle: "t", animated: true, style: { stroke: "#a98bff" }, data: { signals: [], title: "PLC traffic" } });
    const xs = [0, 190, 380, 570, 760, 950];
    for (let i = 1; i <= 7; i++) {
      const x = i <= 6 ? xs[i - 1] : 380, y = i <= 6 ? 500 : 660;
      const al = layers[i]?.alarm;
      add(`L${i}`, x, y, { title: `L${i} ${LAYERS[i]}`, cls: "layer", alarm: al, lines: [`alerts ${layers[i]?.count ?? 0}`, i === 7 && L.l7 ? `p=${L.l7.prob} mode ${L.l7.mode}` : ""], signals: i === 7 ? ["L7_prob"] : [] });
      E.push({ id: `e-tap-${i}`, source: "TAP", sourceHandle: "b", target: `L${i}`, targetHandle: "t", animated: !!al, data: { signals: i === 7 ? ["L7_prob"] : [], title: `Tap → L${i}` }, style: { stroke: al ? "#ff3b3b" : "#3a4750", strokeWidth: al ? 3 : 1 } });
      E.push({ id: `e-l${i}-8`, source: `L${i}`, sourceHandle: "b", target: "L8", targetHandle: "t", data: { signals: [], title: `L${i} → fusion` }, style: { stroke: al ? "#ff3b3b" : "#3a4750", strokeWidth: al ? 3 : 1 } });
    }
    add("L8", 760, 700, { title: `L8 ${LAYERS[8]}`, cls: "layer", alarm: layers[8]?.alarm, lines: [`incidents ${L.incidents.filter((x: any) => x.kind === "opened").length}`] });
    add("LEDGER", 1000, 700, { title: "Hash-chain ledger", cls: L.meta.ledger.ok ? "ledger ok" : "ledger bad", alarm: !L.meta.ledger.ok, lines: [L.meta.ledger.ok ? "INTACT" : "COMPROMISED", `${L.meta.ledger.n} entries`] });
    E.push({ id: "e-8-led", source: "L8", sourceHandle: "r", target: "LEDGER", targetHandle: "l", animated: true, style: { stroke: "#d6b84a" }, data: { signals: [], title: "" } });
    return { nodes: N, edges: E };
  }, [L.tick, info]);

  const send = L.send;
  const l7 = L.l7;
  return (
    <div className="app">
      <header>
        <b className="logo">ICS_FYP</b><span className="dim">water-treatment ICS · 8-layer detection</span>
        <div className="tb">
          <button onClick={() => send({ cmd: "run" })} className={L.meta.running ? "on" : ""}>▶ Run</button>
          <button onClick={() => send({ cmd: "pause" })}>⏸ Pause</button>
          <button onClick={() => send({ cmd: "step", n: 1 })}>⏭ Step</button>
          <select value={L.meta.speed} onChange={(e) => send({ cmd: "speed", value: +e.target.value })}>{[1, 2, 5, 10, 20].map((s) => <option key={s} value={s}>{s}×</option>)}</select>
          <button onClick={() => { send({ cmd: "reset", seed: Math.floor(Math.random() * 1000) }); L.clear(); }}>⟲ Reset seed</button>
          <span className="sep" />
          <select value={atk} onChange={(e) => setAtk(e.target.value)}>{(info?.attacks || ["cmd_injection"]).map((x: string) => <option key={x}>{x}</option>)}</select>
          <select value={variant} onChange={(e) => setVariant(e.target.value)}><option>naive</option><option>adaptive</option></select>
          <button className="danger" onClick={() => send({ cmd: "inject", name: atk, variant, dur: 90 })}>☠ Inject</button>
          <button onClick={() => send({ cmd: "clear" })}>Clear</button>
        </div>
        <span className="dim">t={f?.t ?? "-"} s · seed {L.meta.seed} · {L.connected ? "● live" : "○ connecting"}</span>
      </header>
      <div className="main">
        <div className="center">
          <div className="tabs"><button className={tab === "blocks" ? "act" : ""} onClick={() => setTab("blocks")}>Block diagram</button><button className={tab === "pid" ? "act" : ""} onClick={() => setTab("pid")}>P&ID</button><span className="dim">click any wire or block to open a scope</span></div>
          {tab === "blocks" ? (
            <div className="flow"><ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView minZoom={0.3}
              onEdgeClick={(_, e: any) => e.data?.signals?.length && setScope({ signals: e.data.signals, title: e.data.title })}
              onNodeClick={(_, n: any) => n.data?.signals?.length && setScope({ signals: n.data.signals.slice(0, 6), title: n.data.title })}>
              <Background color="#14221b" gap={24} /><Controls showInteractive={false} />
            </ReactFlow></div>
          ) : <div className="flow pidwrap"><PID f={f} /></div>}
          {scope && <Scope signals={scope.signals} title={scope.title} hist={L.hist} info={info} tick={L.tick} paused={false} onClose={() => setScope(null)} />}
        </div>
        <aside>
          <section><h4>Layer status</h4><div className="lights">{Object.entries(LAYERS).map(([i, n]: any) => <div key={i} className={`light ${layers[i]?.alarm ? "red" : "green"}`} title={n}><i />L{i}<small>{n}</small></div>)}</div></section>
          <section><h4>Stacked ML (L7)</h4>
            <div className="gauge"><div className="gbar" style={{ width: `${(l7?.prob ?? 0) * 100}%`, background: l7?.alarm ? "#ff3b3b" : "#43e08a" }} /></div>
            <div className="dim">p(anomaly) = {l7?.prob ?? "-"} · mode {l7?.mode ?? "-"} · {l7?.alarm ? `ALARM (${l7.cls})` : "normal"}</div>
            {l7 && Object.entries(l7.contrib).map(([k, v]: any) => <div key={k} className="contrib"><span>{k}</span><div className="cb"><div style={{ width: `${Math.min(100, Math.abs(v) * 12)}%`, background: v > 0 ? "#ff7b3b" : "#3b9bff", marginLeft: v > 0 ? "50%" : `${50 - Math.min(50, Math.abs(v) * 6)}%` }} /></div><em>{v}</em></div>)}
          </section>
          <section><h4>Forensic ledger</h4>
            <div className={`badge ${L.meta.ledger.ok ? "ok" : "bad"}`}>{L.meta.ledger.ok ? "INTACT" : "COMPROMISED"}</div>
            <div className="dim">{L.meta.ledger.detail}</div>
            <div className="row"><button onClick={() => send({ cmd: "tamper" })}>Tamper (demo)</button><button onClick={() => send({ cmd: "repair" })}>Restore</button></div>
          </section>
          <section className="feed"><h4>Incident feed (L8)</h4>
            {L.incidents.length === 0 && <div className="dim">No incidents. Inject an attack from the toolbar.</div>}
            {L.incidents.map((x: any, i: number) => <div key={i} className={`inc ${x.severity}`}><b>#{x.id} {x.kind}</b> <span className="sev">{x.severity}</span> <span className="dim">conf {x.confidence} · layers {x.layers.join(",")}</span><div>{x.summary}</div><div className="dim">Response (simulated): {x.playbook?.[0]}</div></div>)}
          </section>
        </aside>
      </div>
    </div>
  );
}
