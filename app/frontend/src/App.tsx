import { useEffect } from "react";
import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";
import { Sidebar, TopBar, Toasts } from "./components";
import { bootstrap } from "./store";
import Overview from "./pages/Overview";
import Plant from "./pages/Plant";
import Network from "./pages/Network";
import Layers from "./pages/Layers";
import MLPage from "./pages/MLPage";
import Incidents from "./pages/Incidents";
import Ledger from "./pages/Ledger";
import Evaluation from "./pages/Evaluation";
import Datasets from "./pages/Datasets";
import Presentation from "./pages/Presentation";

function Shell() {
  const loc = useLocation(); const present = loc.pathname === "/present";
  return (<div className="shell">{!present && <Sidebar />}<div className="main">{!present && <TopBar />}<main className="content">
    <Routes><Route path="/" element={<Overview />} /><Route path="/plant" element={<Plant />} /><Route path="/network" element={<Network />} /><Route path="/layers" element={<Layers />} /><Route path="/ml" element={<MLPage />} />
      <Route path="/incidents" element={<Incidents />} /><Route path="/ledger" element={<Ledger />} /><Route path="/evaluation" element={<Evaluation />} /><Route path="/datasets" element={<Datasets />} /><Route path="/present" element={<Presentation />} /></Routes>
    {present && <a href="/" style={{ position: "fixed", top: 10, right: 14, zIndex: 40 }} className="pill ghost">Exit</a>}</main></div><Toasts /></div>);
}
export default function App() { useEffect(() => { bootstrap(); }, []); return <BrowserRouter><Shell /></BrowserRouter>; }
