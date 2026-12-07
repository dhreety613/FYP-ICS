import { useMemo, useState } from "react";
import ReactFlow, { Background, Controls, Handle, Position, MarkerType } from "reactflow";
import { hist, useStore } from "./store";
import { Framed } from "./components";

export const STAGES: any = {
  P1: { title: "P1 Raw water", sig: ["LIT101", "FIT101"], act: ["MV101", "P101"] },
  P2: { title: "P2 Chem dosing", sig: ["AIT201", "AIT202", "AIT203"], act: ["P201", "P202", "P203", "SP_PH", "SP_ORP"] },
  P3: { title: "P3 Ultrafiltration", sig: ["LIT301", "FIT301", "DPIT301"], act: ["P301", "MV301"] },
  P4: { title: "P4 Dechlorination", sig: ["AIT402"], act: ["UV401", "P403"] },
  P5: { title: "P5 Reverse osmosis", sig: ["FIT501", "AIT503", "LIT601"], act: ["P501"] },
};
const lvl = (v: number, lo = 0, hi = 1000) => Math.max(0, Math.min(1, (v - lo) / (hi - lo)));

function useAttacked(): Set<string> { const f = hist[hist.length - 1]; const s = new Set<string>(); (f?.atks || []).forEach((a: any) => (a[3] || []).forEach((t: string) => s.add(t))); return s; }

function PID({ f, attacked, hasAtk }: any) {
  const info = useStore((s) => s.info); const [tip, setTip] = useState<any>(null);
  const o = f?.obs, a = f?.act; if (!f) return <div className="muted" style={{ padding: 20 }}>Waiting for plant data…</div>;
  const on = (t: string) => a[t] === 1; const bl = (...tags: string[]) => (tags.some((t) => attacked.has(t)) ? "blinkred" : "");
  const reg = (t: string) => (info?.registers || []).find((r: any) => r.tag === t);
  const show = (tags: string[]) => (e: any) => { const r = e.currentTarget.getBoundingClientRect(), p = e.currentTarget.ownerSVGElement.parentElement.getBoundingClientRect(); setTip({ x: r.left - p.left + r.width / 2, y: r.top - p.top, rows: tags.map((t) => { const rg = reg(t); const v = o[t] ?? a[t] ?? f.sp?.[t]; return { t, v: typeof v === "number" ? (Number.isInteger(v) ? v : v.toFixed(2)) : "-", u: rg?.unit || "", b: rg && rg.kind === "SENSOR" ? `${rg.lo}–${rg.hi}` : "", s: rg?.kind !== "SENSOR" ? (a[t] === 1 ? "ON" : a[t] === 0 ? "off" : "") : "" }; }) }); };
  const hov = (tags: string[]) => ({ onMouseEnter: show(tags), onMouseLeave: () => setTip(null), style: { cursor: "pointer" } });
  const Tank = ({ x, y, w, h, tag, label, color = "#2b8cff" }: any) => { const v = o[tag]; return <g {...hov([tag])} className={bl(tag)}><rect x={x} y={y} width={w} height={h} fill="#0c1520" stroke="#6fa8d6" strokeWidth="2" rx="4" /><rect x={x + 2} y={y + h - h * lvl(v)} width={w - 4} height={Math.max(0, h * lvl(v) - 2)} fill={color} opacity=".75" style={{ transition: "all .8s linear" }} /><text x={x + w / 2} y={y - 8} fill="#cfe3f5" fontSize="13" textAnchor="middle">{label}</text><text x={x + w / 2} y={y + h / 2} fill="#fff" fontSize="14" textAnchor="middle" fontWeight="600">{v.toFixed(0)} mm</text></g>; };
  const Pump = ({ x, y, tag }: any) => <g transform={`translate(${x},${y})`} {...hov([tag])} className={bl(tag)}><circle r="17" fill="#10202e" stroke={on(tag) ? "#43e08a" : "#667"} strokeWidth="2.5" /><g className={on(tag) ? "spin" : ""}><path d="M0,-11 L9,6 L-9,6 Z" fill={on(tag) ? "#43e08a" : "#667"} /></g><text y="34" fill="#cfe3f5" fontSize="12" textAnchor="middle">{tag}</text></g>;
  const Valve = ({ x, y, tag }: any) => <g transform={`translate(${x},${y})`} {...hov([tag])} className={bl(tag)}><path d="M-12,-10 L12,10 L12,-10 L-12,10 Z" fill={on(tag) ? "#43e08a" : "#c33"} opacity=".9" /><text y="26" fill="#cfe3f5" fontSize="12" textAnchor="middle">{tag}</text></g>;
  const Pipe = ({ d, p }: any) => <path d={d} className={p ? "pipe flow" : "pipe"} fill="none" />;
  const Box = ({ x, y, w, h, tags, children, stroke = "#6fa8d6" }: any) => <g {...hov(tags)} className={bl(...tags)}><rect x={x} y={y} width={w} height={h} fill="#10202e" stroke={stroke} rx="4" />{children}</g>;
  return (<div style={{ position: "relative" }}>
    <svg viewBox="0 0 1180 540" className="pid" role="img" aria-label="Process and instrumentation diagram">
      <line x1="40" x2="1140" y1="34" y2="34" stroke="#4a5d70" strokeWidth="3" /><text x="44" y="22" fill="#8A99A8" fontSize="11">Modbus/TCP network bus (loopback)</text>
      {[["PLC", 520, "#D9A441"], ["HMI", 660, "#6FA8DC"], ["SCADA", 800, "#6FA8DC"]].map(([l, x, c]: any) => <g key={l}><line x1={x + 35} x2={x + 35} y1="34" y2="50" stroke="#4a5d70" strokeWidth="2" /><rect x={x} y="50" width="70" height="26" rx="4" fill="#10202e" stroke={c} /><text x={x + 35} y="68" textAnchor="middle" fill="#fff" fontSize="12">{l}</text></g>)}
      {hasAtk && <g className="blinkred"><line x1="975" x2="975" y1="34" y2="50" stroke="#D0574E" strokeWidth="2" strokeDasharray="4 3" /><rect x="935" y="50" width="80" height="26" rx="4" fill="#3a1f22" stroke="#D0574E" /><text x="975" y="68" textAnchor="middle" fill="#fff" fontSize="12">ATTACKER</text></g>}
      <g transform="translate(0,86)">
        {[["P1 Raw water", 10], ["P2 Chemical dosing", 300], ["P3 Ultrafiltration", 560], ["P4 Dechlorination", 800], ["P5 Reverse osmosis", 960]].map(([t, x]: any) => <text key={t} x={x} y="14" fill="#9fb4c7" fontSize="13">{t}</text>)}
        <Pipe p={on("MV101")} d="M0,180 H60" /><Valve x={75} y={180} tag="MV101" /><Pipe p={on("MV101")} d="M90,180 H110" />
        <Tank x={110} y={90} w={110} h={200} tag="LIT101" label="T101" /><Pipe p={on("P101")} d="M220,270 H260" /><Pump x={280} y={270} tag="P101" /><Pipe p={on("P101")} d="M298,270 H340 V235 H400" />
        <Box x={330} y={50} w={120} h={110} tags={["AIT201", "AIT202", "AIT203"]}><text x="390" y="72" fill="#cfe3f5" fontSize="12" textAnchor="middle">Dosing skid</text><text x="390" y="94" fill="#cfe3f5" fontSize="12" textAnchor="middle">pH {o.AIT201.toFixed(2)}</text><text x="390" y="114" fill="#cfe3f5" fontSize="12" textAnchor="middle">ORP {o.AIT202.toFixed(0)} mV</text><text x="390" y="134" fill="#cfe3f5" fontSize="12" textAnchor="middle">σ {o.AIT203.toFixed(0)} µS</text></Box>
        {["P201", "P202", "P203"].map((p, i) => <g key={p} {...hov([p])} className={bl(p)}><rect x={340 + i * 36} y={170} width="26" height="12" fill={on(p) ? "#43e08a" : "#334"} /><text x={353 + i * 36} y={196} fill="#9fb4c7" fontSize="10" textAnchor="middle">{p}</text></g>)}
        <Pipe p={on("P101")} d="M400,235 H520" /><Tank x={520} y={110} w={110} h={180} tag="LIT301" label="T301 (UF feed)" /><Pipe p={on("P301")} d="M630,270 H680" /><Pump x={700} y={270} tag="P301" /><Pipe p={on("P301")} d="M718,270 H760" />
        <Box x={760} y={215} w={70} h={110} tags={["DPIT301", "FIT301"]}><text x="795" y="240" fill="#cfe3f5" fontSize="12" textAnchor="middle">UF</text><text x="795" y="262" fill="#cfe3f5" fontSize="12" textAnchor="middle">ΔP</text><text x="795" y="282" fill="#fff" fontSize="13" textAnchor="middle" fontWeight="600">{o.DPIT301.toFixed(1)} kPa</text></Box>
        <Valve x={795} y={345} tag="MV301" /><Pipe p={on("P301")} d="M830,270 H870" />
        <Box x={870} y={225} w={70} h={90} tags={["AIT402", "UV401"]} stroke={on("UV401") ? "#b58cff" : "#6fa8d6"}><text x="905" y="250" fill="#cfe3f5" fontSize="12" textAnchor="middle">UV401</text><text x="905" y="272" fill="#cfe3f5" fontSize="12" textAnchor="middle">ORP</text><text x="905" y="292" fill="#fff" fontSize="13" textAnchor="middle" fontWeight="600">{o.AIT402.toFixed(0)} mV</text></Box>
        <g {...hov(["P403"])} className={bl("P403")}><rect x={885} y={322} width="40" height="12" fill={on("P403") ? "#43e08a" : "#334"} /><text x={905} y={346} fill="#9fb4c7" fontSize="10" textAnchor="middle">P403</text></g>
        <Pipe p={on("P501")} d="M940,270 H985" /><Pump x={1002} y={270} tag="P501" /><Pipe p={on("P501")} d="M1020,270 H1040" />
        <Box x={1040} y={230} w={60} h={80} tags={["FIT501", "AIT503"]}><text x="1070" y="255" fill="#cfe3f5" fontSize="12" textAnchor="middle">RO</text><text x="1070" y="275" fill="#fff" fontSize="12" textAnchor="middle">{o.FIT501.toFixed(2)} m³/h</text><text x="1070" y="295" fill="#fff" fontSize="12" textAnchor="middle">{o.AIT503.toFixed(1)} µS</text></Box>
        <Pipe p={on("P501")} d="M1070,310 V380 H1000" /><Tank x={890} y={340} w={110} h={100} tag="LIT601" label="T601 product" color="#27c3a0" />
        <g {...hov(["FIT101", "FIT301"])}><text x="20" y="440" fill="#9fb4c7" fontSize="12">FIT101 {o.FIT101.toFixed(2)} m³/h · FIT301 {o.FIT301.toFixed(2)} m³/h</text></g>
      </g></svg>
    {tip && <div className="tip" style={{ left: tip.x, top: tip.y }}>{tip.rows.map((r: any) => <div key={r.t}><b>{r.t}</b> <span className="mono">{r.v} {r.u}</span>{r.s && <span className="mono"> {r.s}</span>}{r.b && <span className="muted"> · safe {r.b}</span>}</div>)}</div>}
  </div>);
}

const Block = ({ data }: any) => (<div className={`blk ${data.cls || ""} ${data.alarm ? "alarm" : ""}`}><Handle type="target" position={Position.Left} id="l" /><Handle type="target" position={Position.Top} id="t" /><Handle type="source" position={Position.Right} id="r" /><Handle type="source" position={Position.Bottom} id="b" /><Handle type="source" position={Position.Left} id="ls" style={{ top: "75%" }} /><Handle type="target" position={Position.Right} id="rt" style={{ top: "75%" }} /><div className="blk-t">{data.title}</div>{data.lines?.map((l: string, i: number) => <div key={i} className="blk-l">{l}</div>)}</div>);
const nodeTypes = { blk: Block };
function Blocks({ attacked, hasAtk, onPin }: any) {
  const tick = useStore((s) => s.tick); const info = useStore((s) => s.info);
  const { nodes, edges } = useMemo(() => {
    const f = hist[hist.length - 1]; const o = f?.obs || {}, a = f?.act || {}; const N: any[] = [], E: any[] = [];
    const band = (t: string) => { const r = info?.registers?.find((x: any) => x.tag === t); return r ? [r.lo, r.hi] : [0, 1]; };
    const norm = (t: string) => { const [lo, hi] = band(t); return Math.max(0, Math.min(1, ((o[t] ?? 0) - lo) / (hi - lo || 1))); };
    const add = (id: string, x: number, y: number, d: any) => N.push({ id, type: "blk", position: { x, y }, data: d });
    add("SCADA", 0, 70, { title: "SCADA poller", lines: ["FC3 every 1 s"] }); add("HMI", 0, 190, { title: "HMI / operator", lines: [`SP_PH ${f?.sp?.SP_PH ?? "-"}`, `SP_ORP ${f?.sp?.SP_ORP ?? "-"}`], signals: ["SP_PH", "SP_ORP"] });
    add("PLC", 250, 130, { title: "Soft-PLC (1 s scan)", cls: "plc", lines: [`mode ${f?.mode ?? "-"}`, `${f?.ntx ?? 0} req/s`] });
    if (hasAtk) add("ATK", 0, -50, { title: "ATTACKER", cls: "atk", alarm: true, lines: [(f?.atks || []).map((x: any) => x[1]).join(", ")] });
    Object.entries(STAGES).forEach(([k, s]: any, i) => {
      const al = s.sig.concat(s.act).some((t: string) => attacked.has(t)); add(k, 520, -60 + i * 105, { title: s.title, cls: "plant", alarm: al, lines: s.sig.map((t: string) => `${t} ${o[t] !== undefined ? (+o[t]).toFixed(2) : "-"}`), signals: s.sig.concat(s.act) });
      const nv = norm(s.sig[0]);
      E.push({ id: `${k}s`, source: k, sourceHandle: "ls", target: "PLC", targetHandle: "rt", type: "smoothstep", animated: true, data: { signals: s.sig, title: `${s.title} sensors` }, style: { stroke: `hsl(${176 + 30 * nv},45%,${48 + 14 * nv}%)`, strokeWidth: 1.4 + 3 * nv }, markerEnd: { type: MarkerType.ArrowClosed, color: "#4FB3AE" } });
      E.push({ id: `${k}a`, source: "PLC", sourceHandle: "r", target: k, targetHandle: "l", type: "smoothstep", data: { signals: s.act, title: `${s.title} actuators` }, style: { stroke: s.act.some((t: string) => a[t] === 1) ? "#3AA6A0" : "#4a5d70", strokeWidth: 2 } });
    });
    E.push({ id: "es", source: "SCADA", target: "PLC", targetHandle: "l", type: "smoothstep", animated: true, data: { signals: [] }, style: { stroke: "#6FA8DC" } }); E.push({ id: "eh", source: "HMI", target: "PLC", targetHandle: "l", type: "smoothstep", data: { signals: ["SP_PH", "SP_ORP"], title: "HMI set-points" }, style: { stroke: "#6FA8DC" } });
    if (hasAtk) E.push({ id: "ea", source: "ATK", target: "PLC", targetHandle: "t", type: "smoothstep", animated: true, data: { signals: [] }, style: { stroke: "#D0574E", strokeWidth: 3 } });
    return { nodes: N, edges: E };
  }, [tick, info, hasAtk, attacked.size]);
  return <div className="flowbox"><ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView minZoom={0.25} nodesConnectable={false} proOptions={{ hideAttribution: true }}
    onEdgeClick={(_, e: any) => e.data?.signals?.length && onPin?.(e.data.signals, e.data.title || e.id)} onNodeClick={(_, n: any) => n.data?.signals?.length && onPin?.(n.data.signals.slice(0, 6), n.data.title)}><Background color="#2a3d4f" gap={22} /><Controls showInteractive={false} /></ReactFlow></div>;
}

export default function PlantPanel({ title = "Live plant", onPin, small }: any) {
  const [tab, setTab] = useState("pid"); useStore((s) => s.tick); const f = hist[hist.length - 1]; const attacked = useAttacked(); const hasAtk = (f?.atks || []).length > 0;
  return (<Framed title={title} className={small ? "smallframe" : ""} right={<div className="tabs"><button className={tab === "pid" ? "act" : ""} onClick={() => setTab("pid")}>P&ID</button><button className={tab === "blocks" ? "act" : ""} onClick={() => setTab("blocks")}>Block Diagram</button></div>}>
    {tab === "pid" ? <PID f={f} attacked={attacked} hasAtk={hasAtk} /> : <Blocks attacked={attacked} hasAtk={hasAtk} onPin={onPin} />}
    {hasAtk && <div className="atkbar"><span className="chip bad"><i className="d" />ATTACK: {(f.atks || []).map((a: any) => `${a[1]}/${a[2]}`).join(", ")}</span><span className="muted">affected tags blink red</span></div>}
  </Framed>);
}
