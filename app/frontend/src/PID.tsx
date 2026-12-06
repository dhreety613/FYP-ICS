// P&ID view: animated tanks, spinning pumps, valve states. Original artwork.
const lvl = (v: number, lo = 0, hi = 1000) => Math.max(0, Math.min(1, (v - lo) / (hi - lo)));

function Tank({ x, y, w, h, level, label, value, color = "#2b8cff" }: any) {
  const fh = h * level;
  return (<g>
    <rect x={x} y={y} width={w} height={h} fill="#0c1520" stroke="#6fa8d6" strokeWidth="2" rx="4" />
    <rect x={x + 2} y={y + h - fh} width={w - 4} height={Math.max(0, fh - 2)} fill={color} opacity="0.75" style={{ transition: "all .8s linear" }} />
    <text x={x + w / 2} y={y - 8} fill="#cfe3f5" fontSize="13" textAnchor="middle">{label}</text>
    <text x={x + w / 2} y={y + h / 2} fill="#fff" fontSize="14" textAnchor="middle" fontWeight="600">{value}</text>
  </g>);
}
function Pump({ x, y, on, label }: any) {
  return (<g transform={`translate(${x},${y})`}>
    <circle r="17" fill="#10202e" stroke={on ? "#43e08a" : "#667"} strokeWidth="2.5" />
    <g className={on ? "spin" : ""}><path d="M0,-11 L9,6 L-9,6 Z" fill={on ? "#43e08a" : "#667"} /></g>
    <text y="34" fill="#cfe3f5" fontSize="12" textAnchor="middle">{label}</text></g>);
}
function Valve({ x, y, open, label }: any) {
  return (<g transform={`translate(${x},${y})`}>
    <path d="M-12,-10 L12,10 L12,-10 L-12,10 Z" fill={open ? "#43e08a" : "#c33"} opacity="0.9" />
    <text y="26" fill="#cfe3f5" fontSize="12" textAnchor="middle">{label}</text></g>);
}
const Pipe = ({ d, on }: any) => <path d={d} className={on ? "pipe flow" : "pipe"} fill="none" />;

export default function PID({ f }: any) {
  if (!f) return <div className="dim" style={{ padding: 20 }}>Waiting for plant data…</div>;
  const o = f.obs, a = f.act;
  const on = (t: string) => a[t] === 1;
  return (
    <svg viewBox="0 0 1180 470" className="pid">
      <text x="10" y="22" fill="#9fb4c7" fontSize="13">P1 Raw water</text>
      <text x="300" y="22" fill="#9fb4c7" fontSize="13">P2 Chemical dosing</text>
      <text x="560" y="22" fill="#9fb4c7" fontSize="13">P3 Ultrafiltration</text>
      <text x="800" y="22" fill="#9fb4c7" fontSize="13">P4 Dechlorination</text>
      <text x="960" y="22" fill="#9fb4c7" fontSize="13">P5 Reverse osmosis</text>
      <Pipe on={on("MV101")} d="M0,180 H60" /><Valve x={75} y={180} open={on("MV101")} label="MV101" />
      <Pipe on={on("MV101")} d="M90,180 H110" />
      <Tank x={110} y={90} w={110} h={200} level={lvl(o.LIT101)} label="T101" value={`${o.LIT101.toFixed(0)} mm`} />
      <Pipe on={on("P101")} d="M220,270 H260" /><Pump x={280} y={270} on={on("P101")} label="P101" />
      <Pipe on={on("P101")} d="M298,270 H340 V235 H400" />
      <rect x="330" y="60" width="120" height="110" fill="#10202e" stroke="#6fa8d6" rx="4" />
      <text x="390" y="82" fill="#cfe3f5" fontSize="12" textAnchor="middle">Dosing skid</text>
      <text x="390" y="104" fill="#cfe3f5" fontSize="12" textAnchor="middle">pH {o.AIT201.toFixed(2)}</text>
      <text x="390" y="124" fill="#cfe3f5" fontSize="12" textAnchor="middle">ORP {o.AIT202.toFixed(0)} mV</text>
      <text x="390" y="144" fill="#cfe3f5" fontSize="12" textAnchor="middle">σ {o.AIT203.toFixed(0)} µS</text>
      {["P201", "P202", "P203"].map((p, i) => <g key={p}><rect x={340 + i * 36} y={152} width="26" height="12" fill={on(p) ? "#43e08a" : "#334"} /><text x={353 + i * 36} y={178} fill="#9fb4c7" fontSize="10" textAnchor="middle">{p}</text></g>)}
      <Pipe on={on("P101")} d="M400,235 H520" />
      <Tank x={520} y={110} w={110} h={180} level={lvl(o.LIT301)} label="T301 (UF feed)" value={`${o.LIT301.toFixed(0)} mm`} />
      <Pipe on={on("P301")} d="M630,270 H680" /><Pump x={700} y={270} on={on("P301")} label="P301" />
      <Pipe on={on("P301")} d="M718,270 H760" />
      <rect x="760" y="215" width="70" height="110" fill="#10202e" stroke="#6fa8d6" rx="4" />
      <text x="795" y="240" fill="#cfe3f5" fontSize="12" textAnchor="middle">UF</text>
      <text x="795" y="262" fill="#cfe3f5" fontSize="12" textAnchor="middle">ΔP</text>
      <text x="795" y="282" fill="#fff" fontSize="13" textAnchor="middle" fontWeight="600">{o.DPIT301.toFixed(1)} kPa</text>
      <Valve x={795} y={345} open={on("MV301")} label="MV301 backwash" />
      <Pipe on={on("P301")} d="M830,270 H870" />
      <rect x="870" y="225" width="70" height="90" fill="#10202e" stroke={on("UV401") ? "#b58cff" : "#6fa8d6"} strokeWidth={on("UV401") ? 3 : 1} rx="4" />
      <text x="905" y="250" fill="#cfe3f5" fontSize="12" textAnchor="middle">UV401</text>
      <text x="905" y="272" fill="#cfe3f5" fontSize="12" textAnchor="middle">ORP</text>
      <text x="905" y="292" fill="#fff" fontSize="13" textAnchor="middle" fontWeight="600">{o.AIT402.toFixed(0)} mV</text>
      <rect x={885} y={322} width="40" height="12" fill={on("P403") ? "#43e08a" : "#334"} /><text x={905} y={346} fill="#9fb4c7" fontSize="10" textAnchor="middle">P403</text>
      <Pipe on={on("P501")} d="M940,270 H985" /><Pump x={1002} y={270} on={on("P501")} label="P501" />
      <Pipe on={on("P501")} d="M1020,270 H1040" />
      <rect x="1040" y="230" width="60" height="80" fill="#10202e" stroke="#6fa8d6" rx="4" />
      <text x="1070" y="255" fill="#cfe3f5" fontSize="12" textAnchor="middle">RO</text>
      <text x="1070" y="275" fill="#fff" fontSize="12" textAnchor="middle">{o.FIT501.toFixed(2)} m³/h</text>
      <text x="1070" y="295" fill="#fff" fontSize="12" textAnchor="middle">{o.AIT503.toFixed(1)} µS</text>
      <Pipe on={on("P501")} d="M1070,310 V380 H1000" />
      <Tank x={890} y={340} w={110} h={100} level={lvl(o.LIT601, 0, 1000)} label="T601 product" value={`${o.LIT601.toFixed(0)} mm`} color="#27c3a0" />
      <text x="20" y="440" fill="#9fb4c7" fontSize="12">FIT101 {o.FIT101.toFixed(2)} m³/h · FIT301 {o.FIT301.toFixed(2)} m³/h</text>
    </svg>
  );
}
