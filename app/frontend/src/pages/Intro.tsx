import { useNavigate } from "react-router-dom";
import { AlertTriangle, Factory, Layers, Brain, Cpu, Database } from "lucide-react";
import { Badge, NetworkWave } from "../components";

export default function Intro() {
  const nav = useNavigate();
  const cards = [[AlertTriangle, "Problem", "Water-treatment control systems speak unauthenticated Modbus; one forged command can reach the process."], [Factory, "Plant", "A five-stage plant with real physics and a soft-PLC, attacked and defended live in your browser."], [Layers, "8 Layers", "Access, protocol, semantics, volume, cadence, physics, ML, fusion: each catches what the others miss."], [Brain, "Stacked ML", "Mode model, three detectors and a meta-learner turn raw windows into one calibrated attack probability."]] as any[];
  return (<div className="intro">
    <section className="hero"><svg className="art big" viewBox="0 0 900 560" preserveAspectRatio="xMaxYMid slice" aria-hidden><g fill="none" stroke="#9fd6d2" strokeWidth="1.5" opacity=".75"><rect x="420" y="250" width="110" height="260"/><rect x="570" y="300" width="90" height="210"/><rect x="700" y="200" width="130" height="310"/><path d="M530 440h40M660 430h40M0 480h900"/><circle cx="475" cy="205" r="26"/><path d="M475 231v19M250 480V330h170M150 480v-90h100"/><circle cx="210" cy="350" r="16"/><path d="M730 200v-60h60v60M760 140v-50"/><rect x="740" y="250" width="70" height="40"/></g></svg>
      <div className="herotxt"><div className="eyebrow mono">FINAL-YEAR PROJECT · ICS SECURITY</div><h1>Real-time cyber-attack detection for a water-treatment ICS</h1><p>8-layer detection-in-depth with a stacked ML core</p><button className="pill big" onClick={() => nav("/plant")}>Enter Plant →</button></div></section>
    <div className="strip4">{cards.map(([I, t, d]: any) => <div key={t} className="lcard flat"><I className="ic" size={24} strokeWidth={1.5} /><h5>{t}</h5><p>{d}</p></div>)}</div>
    <div className="badges big"><Badge icon={Cpu} value="Simulated" label="plant" /><Badge icon={Layers} value="8" label="defence layers" hl /><Badge icon={Database} value="Real + synthetic" label="data" /></div>
    <section className="band wide"><h3>About the project</h3><p>We rebuilt a water-treatment cyber-defence system from scratch: a physics-based plant simulator with a soft-PLC and real Modbus/TCP traffic, a library of naive and adaptive attacks, and eight detection layers whose seventh layer is a stacked machine-learning model. Every claim in the results is produced by a reproducible script.</p>
      <div className="team"><div><b>Team</b><br />Member 1 · Member 2 · Member 3 · Member 4</div><div><b>Guide</b><br />Prof. Guide Name</div><div><b>Institute</b><br />Institute / Department Name</div></div></section>
    <footer className="foot"><NetworkWave className="" h={80} /></footer></div>);
}
