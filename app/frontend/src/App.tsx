import { useEffect } from "react";
import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";
import { layersApi } from "./api";
import { TopBar, Toasts } from "./components";
import { bootstrap, hist, useStore } from "./store";
import Intro from "./pages/Intro";
import Plant from "./pages/Plant";
import AttacksFlow from "./pages/AttacksFlow";
import LayerSim from "./pages/LayerSim";
import Overall from "./pages/Overall";
import Results from "./pages/Results";

// Layer enable-state lives in the server session; only /attacks/L{n} pages may narrow it. Everywhere else: all layers ON.
function AllLayers() {
  const loc = useLocation(); const conn = useStore((s) => s.conn);
  useEffect(() => { if (conn !== "live" || /^\/attacks\/L\d/.test(loc.pathname)) return; const en = hist[hist.length - 1]?.en; if (!en || en.length !== 8) layersApi.set([1, 2, 3, 4, 5, 6, 7, 8]).catch(() => 0); }, [loc.pathname, conn]);
  return null;
}
export default function App() {
  useEffect(() => { bootstrap(); }, []);
  return (<BrowserRouter><AllLayers /><div className="shell"><TopBar /><main className="content"><Routes>
    <Route path="/" element={<Intro />} /><Route path="/plant" element={<Plant />} /><Route path="/attacks" element={<AttacksFlow />} /><Route path="/attacks/overall" element={<Overall />} /><Route path="/attacks/:l" element={<LayerSim />} /><Route path="/results" element={<Results />} />
    <Route path="*" element={<Intro />} /></Routes></main><Toasts /></div></BrowserRouter>);
}
