import { memo, useMemo } from "react";
import ReactFlow, { Background, Controls, Handle, Position, MarkerType } from "reactflow";
import { hist, useStore } from "./store";
import { LAYERS } from "./components";

export const STAGES: any = {
  P1: { title: "P1 Raw water", sig: ["LIT101", "FIT101"], act: ["MV101", "P101"] },
  P2: { title: "P2 Chem dosing", sig: ["AIT201", "AIT202", "AIT203"], act: ["P201", "P202", "P203", "SP_PH", "SP_ORP"] },
  P3: { title: "P3 Ultrafiltration", sig: ["LIT301", "FIT301", "DPIT301"], act: ["P301", "MV301"] },
  P4: { title: "P4 Dechlorination", sig: ["AIT402"], act: ["UV401", "P403"] },
  P5: { title: "P5 Reverse osmosis", sig: ["FIT501", "AIT503", "LIT601"], act: ["P501"] },
};
const Block = memo(({ data }: any) => (
  <div className={`blk ${data.cls || ""} ${data.alarm ? "alarm" : ""}`} onDoubleClick={() => data.onDbl?.(data)}>
    <Handle type="target" position={Position.Left} id="l" /><Handle type="target" position={Position.Top} id="t" />
    <Handle type="source" position={Position.Right} id="r" /><Handle type="source" position={Position.Bottom} id="b" />
    <Handle type="source" position={Position.Left} id="ls" style={{ top: "75%" }} /><Handle type="target" position={Position.Right} id="rt" style={{ top: "75%" }} />
    <div className="blk-t">{data.title}</div>{data.lines?.map((l: string, i: number) => <div key={i} className="blk-l">{l}</div>)}
  </div>));
const nodeTypes = { blk: Block };

export default function BlockCanvas({ onPin, onDbl, className = "flowbox" }: any) {
  const tick = useStore((s) => s.tick); const info = useStore((s) => s.info); const l7 = useStore((s) => s.l7); const led = useStore((s) => s.meta.ledger); const incMap = useStore((s) => s.incMap);
  const { nodes, edges } = useMemo(() => {
    const f = hist[hist.length - 1]; const o = f?.obs || {}, a = f?.act || {}, layers = f?.layers || {};
    const band = (t: string) => { const r = info?.registers?.find((x: any) => x.tag === t); return r ? [r.lo, r.hi] : [0, 1]; };
    const norm = (t: string) => { const [lo, hi] = band(t); const v = o[t] ?? a[t] ?? 0; return Math.max(0, Math.min(1, (v - lo) / (hi - lo || 1))); };
    const N: any[] = [], E: any[] = []; const add = (id: string, x: number, y: number, d: any) => N.push({ id, type: "blk", position: { x, y }, data: { ...d, onDbl: onDbl, id } });
    const line = (t: string) => `${t} ${o[t] !== undefined ? (+o[t]).toFixed(2) : "-"}`;
    const atk = !!f?.attack && f.attack !== "normal";
    add("ATK", 0, 0, { title: "ATTACKER", cls: "atk", alarm: atk, lines: [atk ? `${f.attack}/${f.variant}` : "idle"] });
    add("SCADA", 0, 120, { title: "SCADA poller", lines: ["FC3 every 1 s"] });
    add("HMI", 0, 240, { title: "HMI / operator", lines: [`SP_PH ${f?.sp?.SP_PH ?? "-"}`, `SP_ORP ${f?.sp?.SP_ORP ?? "-"}`], signals: ["SP_PH", "SP_ORP"] });
    add("PLC", 260, 120, { title: "Soft-PLC (1 s scan)", cls: "plc", lines: [`mode ${f?.mode ?? "-"}`, `${f?.ntx ?? 0} req/s`] });
    Object.entries(STAGES).forEach(([k, s]: any, i) => {
      add(k, 540, -80 + i * 108, { title: s.title, cls: "plant", lines: s.sig.map(line), signals: s.sig.concat(s.act) });
      const nv = norm(s.sig[0]);
      E.push({ id: `${k}-s`, source: k, sourceHandle: "ls", target: "PLC", targetHandle: "rt", type: "smoothstep", animated: true, data: { signals: s.sig, title: `${s.title} sensors` }, style: { stroke: `hsl(${176 + 30 * nv},45%,${48 + 14 * nv}%)`, strokeWidth: 1.4 + 3 * nv }, markerEnd: { type: MarkerType.ArrowClosed, color: "#4FB3AE" } });
      E.push({ id: `${k}-a`, source: "PLC", sourceHandle: "r", target: k, targetHandle: "l", type: "smoothstep", data: { signals: s.act, title: `${s.title} actuators` }, style: { stroke: s.act.some((t: string) => a[t] === 1) ? "#3AA6A0" : "#4a5d70", strokeWidth: 2 }, markerEnd: { type: MarkerType.ArrowClosed, color: "#3AA6A0" } });
    });
    E.push({ id: "e-atk", source: "ATK", target: "PLC", targetHandle: "l", type: "smoothstep", animated: atk, data: { signals: [], title: "Attacker → PLC" }, style: { stroke: atk ? "#D0574E" : "#4a5d70", strokeWidth: atk ? 3 : 1 } });
    E.push({ id: "e-scada", source: "SCADA", target: "PLC", targetHandle: "l", type: "smoothstep", animated: true, data: { signals: [] }, style: { stroke: "#6FA8DC" } });
    E.push({ id: "e-hmi", source: "HMI", target: "PLC", targetHandle: "l", type: "smoothstep", data: { signals: ["SP_PH", "SP_ORP"], title: "HMI set-points" }, style: { stroke: "#6FA8DC" } });
    add("TAP", 260, 300, { title: "Modbus tap", cls: "layer", lines: ["real Modbus/TCP, loopback"] });
    E.push({ id: "e-tap", source: "PLC", sourceHandle: "b", target: "TAP", targetHandle: "t", type: "smoothstep", animated: true, style: { stroke: "#B48EAD" }, data: { signals: [] } });
    const xs = [0, 170, 340, 510, 680, 850];
    for (let i = 1; i <= 7; i++) {
      const al = layers[i]?.alarm; const x = i <= 6 ? xs[i - 1] : 340, y = i <= 6 ? 450 : 590;
      add(`L${i}`, x, y, { title: `L${i} ${LAYERS[i - 1].name}`, cls: "layer", alarm: al, lines: [`alerts ${layers[i]?.count ?? 0}`, i === 7 ? `p=${l7?.prob ?? 0}` : ""], signals: i === 7 ? ["L7_prob"] : [] });
      E.push({ id: `t${i}`, source: "TAP", sourceHandle: "b", target: `L${i}`, targetHandle: "t", type: "smoothstep", animated: !!al, data: { signals: i === 7 ? ["L7_prob"] : [], title: `Tap → L${i}` }, style: { stroke: al ? "#D0574E" : "#3b4f63", strokeWidth: al ? 3 : 1 } });
      E.push({ id: `f${i}`, source: `L${i}`, sourceHandle: "b", target: "L8", targetHandle: "t", type: "smoothstep", data: { signals: [] }, style: { stroke: al ? "#D0574E" : "#3b4f63", strokeWidth: al ? 3 : 1 } });
    }
    const open = Object.values(incMap).filter((x: any) => x.status !== "closed").length;
    add("L8", 680, 590, { title: `L8 ${LAYERS[7].name}`, cls: "layer", alarm: layers[8]?.alarm, lines: [`open incidents ${open}`] });
    add("LEDGER", 930, 590, { title: "Hash-chain ledger", cls: led?.ok ? "ledger ok" : "alarm", alarm: !led?.ok, lines: [led?.ok ? "INTACT" : "COMPROMISED", `${led?.n ?? 0} entries`] });
    E.push({ id: "e8l", source: "L8", sourceHandle: "r", target: "LEDGER", targetHandle: "l", type: "smoothstep", animated: true, style: { stroke: "#D9A441" }, data: { signals: [] } });
    return { nodes: N, edges: E };
  }, [tick, info, l7, led, incMap]);
  return <div className={className}><ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView minZoom={0.25} nodesConnectable={false} proOptions={{ hideAttribution: true }}
    onEdgeClick={(_, e: any) => e.data?.signals?.length && onPin?.(e.data.signals, e.data.title || e.id)}
    onNodeClick={(_, n: any) => n.data?.signals?.length && onPin?.(n.data.signals.slice(0, 6), n.data.title)}>
    <Background color="#2a3d4f" gap={22} /><Controls showInteractive={false} /></ReactFlow></div>;
}
