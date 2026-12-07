import { Framed } from "../components";
import { useStore } from "../store";

export default function Datasets() {
  const ev = useStore((s) => s.evalData); const b = ev?.batadal; const t = ev?.l7_training;
  const Card = ({ name, tag, rows }: any) => <Framed title={name} tag={tag}>{rows.map(([k, v]: any) => <div key={k} className="row2" style={{ alignItems: "flex-start" }}><b style={{ width: 120, color: "#fff" }}>{k}</b><span style={{ flex: 1 }}>{v}</span></div>)}</Framed>;
  return (<div className="page"><div className="grid12">
    <div className="c6"><Card name="BATADAL" tag="real" rows={[["Source", "batadal.net/data (public competition data; URL verified at build time)"], ["Files", "dataset03 (normal, 8761 h), dataset04 (labelled attacks, 4177 h), test (88 h, unlabelled)"], ["Features", "43 process signals: tank levels, pump flows/status, junction pressures"], ["Attacks", "7 labelled events in dataset04 (single attack class: ATT_FLAG)"], ["Split used", `train dataset03[:80%], calibration dataset03[80%:], meta dataset04 first half, TEST second half (n=${b?.n_test ?? "-"})`], ["Adapter", "data/adapters/batadal.py ✔ implemented"]]} /></div>
    <div className="c6"><Card name="Synthetic (own simulator)" tag="syn" rows={[["Generator", "python -m data.synth.generate (simulator + 10 attack classes × naive/adaptive)"], ["Runs", "19 runs, disjoint seeds: layer-fit 2 · ML-train 6 (attack) · ML-normal 4 · calibration 2 (normal) · test 5 (attack) · test-normal 2"], ["Views", "Modbus transactions (network_schema) + 12 sensors/actuators per second (process_schema) with labels, MITRE ids, mode"], ["Windows (train)", t ? `${t.n_train_windows} attack-run windows, ${t.n_normal_windows} normal windows` : "-"], ["Firestore", "Writer implemented (data/synth/firestore_writer.py, ≤500 rows/doc); NOT configured on this deployment, so no runs are listed or downloadable here."]]} /></div>
    <div className="c4"><Card name="HAI" tag="todo" rows={[["Status", "Not used — adapter not written, URL/licence unverified"]]} /></div>
    <div className="c4"><Card name="SWaT / WADI" tag="todo" rows={[["Status", "Not used — access by request to iTrust; no unofficial mirrors used"]]} /></div>
    <div className="c4"><Card name="Public Modbus network sets" tag="todo" rows={[["Names", "CIC Modbus, Edge-IIoTset, WUSTL-IIoT, X-IIoTID, MSU gas-pipeline"], ["Status", "Not used — availability not verified"]]} /></div>
  </div></div>);
}
