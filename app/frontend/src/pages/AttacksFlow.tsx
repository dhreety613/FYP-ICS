import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import ReactFlow, { Background, Handle, Position, MarkerType } from "reactflow";
import { LAYERS, useWidth } from "../components";
import { hist, useStore } from "../store";

function LayerNode({ data }: any) {
  const I = data.icon;
  return (<div className={`fnode ${data.hl ? "hl" : ""} ${data.alarm ? "alarm" : ""}`} onClick={data.go} role="button" tabIndex={0}>
    {["l", "r", "t", "b"].map((id, i) => <span key={id}><Handle type="target" id={"t" + id} position={[Position.Left, Position.Right, Position.Top, Position.Bottom][i]} /><Handle type="source" id={"s" + id} position={[Position.Left, Position.Right, Position.Top, Position.Bottom][i]} /></span>)}
    <div className="fn-h">{I && <I size={20} strokeWidth={1.5} className="ic" />}<b>{data.title}</b>{data.status && <span className="st"><i />{data.alarm ? "ALERT" : "live"}</span>}</div><div className="fn-d">{data.desc}</div></div>);
}
const nodeTypes = { ln: LayerNode };

export default function AttacksFlow() {
  const nav = useNavigate(); const w = useWidth(); useStore((s) => s.tick); const layers = hist[hist.length - 1]?.layers || {}; const wide = w >= 1600;
  const { nodes, edges } = useMemo(() => {
    const N: any[] = [], E: any[] = []; const W = 215, G = 40, H = 150;
    const items: any[] = [{ id: "in", title: "Modbus traffic + plant data", desc: "Every request/response and every sensor reading enters here.", icon: null }, ...LAYERS.map((l) => ({ id: `L${l.n}`, title: `L${l.n}  ${l.name}`, desc: l.one, icon: l.icon, status: true, alarm: layers[l.n]?.alarm, go: () => nav(`/attacks/L${l.n}`) })), { id: "ov", title: "OVERALL ATTACKS", desc: "Combine layers and attacks freely.", icon: null, hl: true, go: () => nav("/attacks/overall") }];
    items.forEach((it, i) => {
      const perRow = wide ? items.length : 5; const row = Math.floor(i / perRow), col = i % perRow; const x = (row % 2 ? perRow - 1 - col : col) * (W + G), y = row * (H + 50);
      N.push({ id: it.id, type: "ln", position: { x, y }, data: it }, );
      if (i > 0) { const pr = Math.floor((i - 1) / perRow), turn = pr !== row; const rev = row % 2 === 1; E.push({ id: `e${i}`, source: items[i - 1].id, target: it.id, animated: true, type: "smoothstep",
        sourceHandle: turn ? "sb" : rev ? "sl" : "sr", targetHandle: turn ? "tt" : rev ? "tr" : "tl", style: { stroke: "#4FB3AE", strokeWidth: 2, strokeDasharray: "7 5" }, markerEnd: { type: MarkerType.ArrowClosed, color: "#4FB3AE" } }); }
    });
    return { nodes: N, edges: E };
  }, [wide, JSON.stringify(Object.values(layers).map((l: any) => l.alarm))]);
  return (<div className="page"><h1 className="ptitle">Defence in depth</h1>
    <div className="flowwrap" style={{ height: wide ? 300 : 470 }}><ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView fitViewOptions={{ padding: 0.08 }} nodesDraggable={false} nodesConnectable={false} panOnDrag={false} zoomOnScroll={false} zoomOnPinch={false} zoomOnDoubleClick={false} preventScrolling={false} proOptions={{ hideAttribution: true }}><Background color="#2a3d4f" gap={26} /></ReactFlow></div>
    <div className="band"><h3>How to read this</h3><p style={{ margin: "6px 0" }}>Traffic and plant data flow left to right through eight layers. Each layer looks at a different view, so an attack that slips past one is usually caught by another. <b>Click a layer to simulate attacks against it.</b> The teal node lets you combine layers and attacks freely.</p>
      <div className="row2"><span className="chip ok"><i className="d" />live: layer quiet</span><span className="chip bad"><i className="d" />ALERT: layer fired in the last 10 s</span><span className="chip"><i className="d" style={{ background: "#4FB3AE" }} />animated dashes = data flow</span></div></div></div>);
}
